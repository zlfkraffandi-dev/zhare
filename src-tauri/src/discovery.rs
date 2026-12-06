use crate::protocol::{DeviceInfo, MulticastDto, NearbyDevice, DEFAULT_PORT, MULTICAST_ADDR};
use crate::state::AppState;
use chrono::Utc;
use socket2::{Domain, Protocol, Socket, Type};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV4};
use std::sync::Arc;
use tauri::Emitter;
use tokio::net::UdpSocket;

pub fn start_discovery(state: Arc<AppState>) {
    let listener_state = state.clone();
    tokio::spawn(async move {
        if let Err(e) = run_multicast_listener(listener_state).await {
            eprintln!("[zhare] Multicast listener error: {e}");
        }
    });

    // Periodic re-announce + stale device cleanup
    let periodic_state = state.clone();
    tokio::spawn(async move {
        // Initial burst announcements so peers find us immediately
        tokio::time::sleep(std::time::Duration::from_millis(600)).await;
        announce_now(&periodic_state, true).await;
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        announce_now(&periodic_state, true).await;

        let mut interval = tokio::time::interval(std::time::Duration::from_secs(30));
        loop {
            interval.tick().await;
            prune_stale_devices(&periodic_state).await;
            let vis = periodic_state.settings.read().await.visibility.clone();
            if vis != "off" {
                announce_now(&periodic_state, true).await;
            }
        }
    });
}

async fn run_multicast_listener(state: Arc<AppState>) -> Result<(), String> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))
        .map_err(|e| format!("Socket::new failed: {e}"))?;
    socket
        .set_reuse_address(true)
        .map_err(|e| format!("set_reuse_address failed: {e}"))?;

    #[cfg(not(target_os = "windows"))]
    {
        let _ = socket.set_reuse_port(true);
    }

    let bind_addr = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, DEFAULT_PORT);
    socket
        .bind(&bind_addr.into())
        .map_err(|e| format!("UDP bind 0.0.0.0:{DEFAULT_PORT} failed: {e}"))?;

    let multicast_ip: Ipv4Addr = MULTICAST_ADDR.parse().unwrap();
    let _ = socket.join_multicast_v4(&multicast_ip, &Ipv4Addr::UNSPECIFIED);

    // Join multicast on every non-loopback IPv4 interface so multi-NIC Windows/Mac works reliably
    if let Ok(ifaces) = if_addrs::get_if_addrs() {
        for iface in ifaces {
            if iface.is_loopback() {
                continue;
            }
            if let IpAddr::V4(v4) = iface.ip() {
                let _ = socket.join_multicast_v4(&multicast_ip, &v4);
            }
        }
    }

    socket
        .set_nonblocking(true)
        .map_err(|e| format!("set_nonblocking failed: {e}"))?;

    let std_udp: std::net::UdpSocket = socket.into();
    let udp = UdpSocket::from_std(std_udp).map_err(|e| format!("UdpSocket::from_std: {e}"))?;

    let mut buf = vec![0u8; 65535];
    loop {
        match udp.recv_from(&mut buf).await {
            Ok((len, src)) => {
                let data = &buf[..len];
                if let Ok(dto) = serde_json::from_slice::<MulticastDto>(data) {
                    if dto.fingerprint == state.fingerprint {
                        continue;
                    }
                    let src_ip = src.ip().to_string();
                    upsert_device(&state, &src_ip, &dto).await;

                    if dto.is_announce() {
                        let vis = state.settings.read().await.visibility.clone();
                        if vis != "off" {
                            let reply_state = state.clone();
                            let target_ip = src_ip.clone();
                            let target_port = dto.port;
                            let target_proto = dto.protocol.clone();
                            tokio::spawn(async move {
                                // Reply via HTTP register (standard v2.1)
                                let _ = register_with_peer(
                                    &reply_state,
                                    &target_proto,
                                    &target_ip,
                                    target_port,
                                )
                                .await;
                                // Also send multicast response (announce: false) as fallback
                                announce_now(&reply_state, false).await;
                            });
                        }
                    }
                }
            }
            Err(e) => {
                eprintln!("[zhare] UDP recv error: {e}");
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
        }
    }
}

pub async fn announce_now(state: &Arc<AppState>, announce: bool) {
    let info = state.device_info().await;
    let dto = MulticastDto::from_device_info(&info, announce);
    let Ok(payload) = serde_json::to_vec(&dto) else {
        return;
    };

    let multicast_ip: Ipv4Addr = MULTICAST_ADDR.parse().unwrap();
    let dest: SocketAddr = SocketAddrV4::new(multicast_ip, DEFAULT_PORT).into();

    // Collect all local IPv4 interfaces to broadcast on
    let mut local_v4s = Vec::new();
    if let Ok(ifaces) = if_addrs::get_if_addrs() {
        for iface in ifaces {
            if iface.is_loopback() {
                continue;
            }
            if let IpAddr::V4(v4) = iface.ip() {
                if !local_v4s.contains(&v4) {
                    local_v4s.push(v4);
                }
            }
        }
    }

    if local_v4s.is_empty() {
        local_v4s.push(Ipv4Addr::UNSPECIFIED);
    }

    for v4 in local_v4s {
        if let Ok(sock) = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)) {
            let _ = sock.set_multicast_ttl_v4(2);
            let _ = sock.set_multicast_loop_v4(false);
            let _ = sock.set_multicast_if_v4(&v4);
            let bind_addr = SocketAddrV4::new(v4, 0);
            if sock.bind(&bind_addr.into()).is_ok() {
                let _ = sock.send_to(&payload, &dest.into());
            }
        }
    }
}

pub async fn upsert_device(state: &Arc<AppState>, ip: &str, dto: &MulticastDto) {
    if dto.fingerprint == state.fingerprint {
        return;
    }
    let is_fav = state.is_favorite(&dto.fingerprint).await;
    let device = NearbyDevice {
        alias: dto.alias.clone(),
        version: dto.version.clone(),
        device_model: dto
            .device_model
            .clone()
            .unwrap_or_else(|| "Device".to_string()),
        device_type: dto
            .device_type
            .clone()
            .unwrap_or_else(|| "desktop".to_string()),
        fingerprint: dto.fingerprint.clone(),
        ip: ip.to_string(),
        port: dto.port,
        protocol: if dto.protocol.is_empty() {
            "https".to_string()
        } else {
            dto.protocol.clone()
        },
        last_seen: Utc::now().timestamp(),
        is_favorite: is_fav,
    };

    {
        let mut map = state.devices.write().await;
        map.insert(dto.fingerprint.clone(), device);
    }

    emit_devices(state).await;
}

pub async fn upsert_device_from_info(state: &Arc<AppState>, ip: &str, info: &DeviceInfo) {
    if info.fingerprint == state.fingerprint {
        return;
    }
    let dto = MulticastDto::from_device_info(info, false);
    upsert_device(state, ip, &dto).await;
}

pub async fn emit_devices(state: &Arc<AppState>) {
    let list = sorted_devices(state).await;
    let _ = state.app_handle.emit("devices-updated", &list);
}

pub async fn sorted_devices(state: &Arc<AppState>) -> Vec<NearbyDevice> {
    let favs = state.settings.read().await.favorites.clone();
    let map = state.devices.read().await;
    let mut list: Vec<NearbyDevice> = map
        .values()
        .cloned()
        .map(|mut d| {
            d.is_favorite = favs.iter().any(|f| f == &d.fingerprint);
            d
        })
        .collect();

    list.sort_by(|a, b| {
        b.is_favorite
            .cmp(&a.is_favorite)
            .then_with(|| a.alias.to_lowercase().cmp(&b.alias.to_lowercase()))
    });
    list
}

async fn prune_stale_devices(state: &Arc<AppState>) {
    let now = Utc::now().timestamp();
    let mut changed = false;
    {
        let mut map = state.devices.write().await;
        let before = map.len();
        map.retain(|_, d| now - d.last_seen < 180);
        if map.len() != before {
            changed = true;
        }
    }
    if changed {
        emit_devices(state).await;
    }
}

pub async fn register_with_peer(
    state: &Arc<AppState>,
    protocol: &str,
    ip: &str,
    port: u16,
) -> Result<NearbyDevice, String> {
    let own_info = state.device_info().await;
    let url = format!("{protocol}://{ip}:{port}/api/localsend/v2/register");

    let resp = state
        .http_client
        .post(&url)
        .json(&own_info)
        .timeout(std::time::Duration::from_secs(4))
        .send()
        .await
        .map_err(|e| format!("Register failed ({url}): {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Peer responded with {}", resp.status()));
    }

    let mut peer_info: DeviceInfo = resp
        .json()
        .await
        .map_err(|e| format!("Invalid register response: {e}"))?;
    // LocalSend's register/info reply omits port & protocol; use what actually worked.
    peer_info.port = port;
    peer_info.protocol = protocol.to_string();

    upsert_device_from_info(state, ip, &peer_info).await;

    let devices = state.devices.read().await;
    devices
        .get(&peer_info.fingerprint)
        .cloned()
        .ok_or_else(|| "Device matched self".to_string())
}

pub async fn probe_ip(state: &Arc<AppState>, raw_ip: &str, port: u16) -> Result<NearbyDevice, String> {
    let ip = resolve_shorthand_ip(raw_ip.trim());
    // Try HTTPS first, then HTTP fallback
    match register_with_peer(state, "https", &ip, port).await {
        Ok(dev) => Ok(dev),
        Err(https_err) => register_with_peer(state, "http", &ip, port)
            .await
            .map_err(|_| https_err),
    }
}

fn resolve_shorthand_ip(input: &str) -> String {
    // Allow LocalSend-style last octet shorthand like "55" -> "192.168.120.55"
    if !input.contains('.') {
        if let Ok(octet) = input.parse::<u8>() {
            if let Some(local) = crate::state::get_local_ipv4s().first() {
                let parts: Vec<&str> = local.split('.').collect();
                if parts.len() == 4 {
                    return format!("{}.{}.{}.{}", parts[0], parts[1], parts[2], octet);
                }
            }
        }
    }
    input.to_string()
}
