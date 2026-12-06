use crate::protocol::{
    AppSettings, DeviceInfo, FileMetadata, HistoryItem, NearbyDevice, PROTOCOL_VERSION,
};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, LogicalPosition, Manager, Position};
use tokio::sync::{oneshot, Mutex, RwLock};

pub fn position_and_show_banner(app: &AppHandle) {
    let Some(win) = app.get_webview_window("banner") else {
        return;
    };
    if let Ok(Some(monitor)) = win.primary_monitor() {
        let scale = monitor.scale_factor();
        let screen_w = monitor.size().width as f64 / scale;
        let x = (screen_w - 368.0 - 16.0).max(16.0);
        let y = if cfg!(target_os = "macos") {
            42.0
        } else {
            18.0
        };
        let _ = win.set_position(Position::Logical(LogicalPosition::new(x, y)));
    }
    let _ = win.set_always_on_top(true);
    let _ = win.show();
}

pub struct PendingIncoming {
    pub responder: oneshot::Sender<bool>,
    pub sender_fingerprint: String,
}

pub struct ReceiveFileEntry {
    pub token: String,
    pub metadata: FileMetadata,
    pub completed: AtomicBool,
}

pub struct ReceiveSession {
    pub session_id: String,
    pub sender_alias: String,
    pub sender_fingerprint: String,
    pub save_dir: PathBuf,
    pub file_summary: String,
    pub first_saved_path: Mutex<Option<PathBuf>>,
    pub files: HashMap<String, Arc<ReceiveFileEntry>>,
    pub total_bytes: u64,
    pub received_bytes: Arc<AtomicU64>,
    pub files_done: Arc<AtomicU64>,
    pub cancelled: Arc<AtomicBool>,
    pub started_at: std::time::Instant,
}

pub struct AppState {
    pub app_handle: AppHandle,
    pub fingerprint: String,
    pub device_model: String,
    pub device_type: String,
    pub port: AtomicU16,
    pub settings: RwLock<AppSettings>,
    pub devices: RwLock<HashMap<String, NearbyDevice>>,
    pub pending_incoming: Mutex<HashMap<String, PendingIncoming>>,
    pub receive_sessions: RwLock<HashMap<String, Arc<ReceiveSession>>>,
    pub send_cancel_flags: RwLock<HashMap<String, Arc<AtomicBool>>>,
    pub history: RwLock<Vec<HistoryItem>>,
    pub pending_cli_paths: Mutex<Vec<String>>,
    pub http_client: reqwest::Client,
}

impl AppState {
    pub fn new(app_handle: AppHandle, fingerprint: String) -> Arc<Self> {
        let settings = load_settings();
        let history = load_history();
        let device_model = detect_device_model();
        let http_client = reqwest::Client::builder()
            .danger_accept_invalid_certs(true)
            .connect_timeout(std::time::Duration::from_secs(5))
            .build()
            .expect("Failed to build HTTP client");

        Arc::new(Self {
            app_handle,
            fingerprint,
            device_model,
            device_type: "desktop".to_string(),
            port: AtomicU16::new(crate::protocol::DEFAULT_PORT),
            settings: RwLock::new(settings),
            devices: RwLock::new(HashMap::new()),
            pending_incoming: Mutex::new(HashMap::new()),
            receive_sessions: RwLock::new(HashMap::new()),
            send_cancel_flags: RwLock::new(HashMap::new()),
            history: RwLock::new(history),
            pending_cli_paths: Mutex::new(Vec::new()),
            http_client,
        })
    }

    pub async fn device_info(&self) -> DeviceInfo {
        let s = self.settings.read().await;
        DeviceInfo {
            alias: s.alias.clone(),
            version: PROTOCOL_VERSION.to_string(),
            device_model: Some(self.device_model.clone()),
            device_type: Some(self.device_type.clone()),
            fingerprint: self.fingerprint.clone(),
            port: self.port.load(Ordering::Relaxed),
            protocol: "https".to_string(),
            download: false,
        }
    }

    pub async fn is_favorite(&self, fp: &str) -> bool {
        self.settings.read().await.favorites.iter().any(|f| f == fp)
    }

    pub async fn add_history(&self, item: HistoryItem) {
        let mut h = self.history.write().await;
        h.insert(0, item);
        if h.len() > 60 {
            h.truncate(60);
        }
        save_history(&h);
    }

    pub async fn save_current_settings(&self) {
        let s = self.settings.read().await;
        save_settings(&s);
    }
}

fn config_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("zhare");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_download_dir() -> String {
    dirs::download_dir()
        .unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from(".")))
        .to_string_lossy()
        .to_string()
}

fn default_alias() -> String {
    let host = hostname::get()
        .ok()
        .and_then(|h| h.into_string().ok())
        .unwrap_or_else(|| {
            if cfg!(target_os = "macos") {
                "Mac".to_string()
            } else {
                "Windows PC".to_string()
            }
        });
    host.trim_end_matches(".local").to_string()
}

fn detect_device_model() -> String {
    if cfg!(target_os = "macos") {
        "macOS".to_string()
    } else if cfg!(target_os = "windows") {
        "Windows".to_string()
    } else {
        "Linux".to_string()
    }
}

fn load_settings() -> AppSettings {
    let path = config_dir().join("settings.json");
    let raw = fs::read_to_string(&path).ok();
    if let Some(parsed) = raw.as_deref().and_then(|r| serde_json::from_str::<AppSettings>(r).ok()) {
        return parsed;
    }
    let defaults = AppSettings {
        alias: default_alias(),
        download_dir: default_download_dir(),
        visibility: "everyone".to_string(),
        quick_save_favorites: true,
        auto_accept: true,
        favorites: Vec::new(),
    };
    // Partial file (e.g. ZhareMenu wrote only {"visibility": ...}): keep its keys over the defaults.
    let merged = raw
        .as_deref()
        .and_then(|r| serde_json::from_str::<serde_json::Value>(r).ok())
        .and_then(|partial| {
            let mut base = serde_json::to_value(&defaults).ok()?;
            if let (Some(b), Some(p)) = (base.as_object_mut(), partial.as_object()) {
                for (k, v) in p {
                    b.insert(k.clone(), v.clone());
                }
            }
            serde_json::from_value::<AppSettings>(base).ok()
        })
        .unwrap_or(defaults);
    save_settings(&merged);
    merged
}

fn save_settings(settings: &AppSettings) {
    let path = config_dir().join("settings.json");
    if let Ok(raw) = serde_json::to_string_pretty(settings) {
        let _ = fs::write(path, raw);
    }
}

fn load_history() -> Vec<HistoryItem> {
    let path = config_dir().join("history.json");
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<Vec<HistoryItem>>(&raw) {
            return parsed;
        }
    }
    Vec::new()
}

pub(crate) fn save_history(items: &[HistoryItem]) {
    let path = config_dir().join("history.json");
    if let Ok(raw) = serde_json::to_string_pretty(items) {
        let _ = fs::write(path, raw);
    }
}

pub fn get_local_ipv4s() -> Vec<String> {
    let mut ips = Vec::new();
    if let Ok(ifaces) = if_addrs::get_if_addrs() {
        for iface in ifaces {
            if iface.is_loopback() {
                continue;
            }
            if let std::net::IpAddr::V4(v4) = iface.ip() {
                let octets = v4.octets();
                // Skip link-local 169.254.x.x
                if octets[0] == 169 && octets[1] == 254 {
                    continue;
                }
                let s = v4.to_string();
                if !ips.contains(&s) {
                    ips.push(s);
                }
            }
        }
    }
    // Prefer 192.168 / 10.x LAN IPs first over virtual/tailscale IPs
    ips.sort_by_key(|ip| {
        if ip.starts_with("192.168.") {
            0
        } else if ip.starts_with("10.") {
            1
        } else if ip.starts_with("172.") {
            2
        } else {
            3
        }
    });
    ips
}
