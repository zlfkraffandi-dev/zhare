use crate::client::{inspect_staged_path, send_files_to_peer};
use crate::discovery::{announce_now, emit_devices, probe_ip, sorted_devices};
use crate::protocol::{AppInfoResponse, HistoryItem, NearbyDevice, StagedItem, DEFAULT_PORT};
use crate::state::{get_local_ipv4s, AppState};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, Size, State};

#[tauri::command]
pub async fn get_app_info(state: State<'_, Arc<AppState>>) -> Result<AppInfoResponse, String> {
    let settings = state.settings.read().await.clone();
    let platform = if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    };

    Ok(AppInfoResponse {
        alias: settings.alias.clone(),
        device_model: state.device_model.clone(),
        device_type: state.device_type.clone(),
        fingerprint: state.fingerprint.clone(),
        port: state.port.load(Ordering::Relaxed),
        local_ips: get_local_ipv4s(),
        settings,
        platform: platform.to_string(),
    })
}

#[tauri::command]
pub async fn get_devices(state: State<'_, Arc<AppState>>) -> Result<Vec<NearbyDevice>, String> {
    Ok(sorted_devices(&state).await)
}

#[tauri::command]
pub async fn scan_devices(state: State<'_, Arc<AppState>>) -> Result<Vec<NearbyDevice>, String> {
    announce_now(&state, true).await;
    Ok(sorted_devices(&state).await)
}

#[tauri::command]
pub async fn probe_device_ip(
    state: State<'_, Arc<AppState>>,
    ip: String,
    port: Option<u16>,
) -> Result<NearbyDevice, String> {
    probe_ip(&state, &ip, port.unwrap_or(DEFAULT_PORT)).await
}

#[tauri::command]
pub async fn stage_paths(paths: Vec<String>) -> Result<Vec<StagedItem>, String> {
    let items: Vec<StagedItem> = paths.iter().filter_map(|p| inspect_staged_path(p)).collect();
    Ok(items)
}

#[tauri::command]
pub async fn take_pending_cli_paths(
    state: State<'_, Arc<AppState>>,
) -> Result<Vec<StagedItem>, String> {
    let raw = {
        let mut lock = state.pending_cli_paths.lock().await;
        std::mem::take(&mut *lock)
    };
    let items: Vec<StagedItem> = raw.iter().filter_map(|p| inspect_staged_path(p)).collect();
    Ok(items)
}

#[tauri::command]
pub async fn send_to_device(
    state: State<'_, Arc<AppState>>,
    fingerprint: String,
    paths: Vec<String>,
    text_message: Option<String>,
) -> Result<String, String> {
    let device = {
        let map = state.devices.read().await;
        map.get(&fingerprint).cloned()
    }
    .ok_or_else(|| "Target device not found".to_string())?;

    let state_arc = state.inner().clone();
    tokio::spawn(async move {
        let _ = send_files_to_peer(state_arc, device, paths, text_message).await;
    });

    Ok("started".to_string())
}

#[tauri::command]
pub async fn cancel_transfer(
    state: State<'_, Arc<AppState>>,
    transfer_id: String,
) -> Result<(), String> {
    if let Some(flag) = state.send_cancel_flags.read().await.get(&transfer_id) {
        flag.store(true, Ordering::Relaxed);
    }
    crate::server::cancel_receive_session(state.inner(), &transfer_id, "Cancelled").await;
    Ok(())
}

#[tauri::command]
pub async fn respond_incoming(
    state: State<'_, Arc<AppState>>,
    session_id: String,
    accept: bool,
    add_favorite: bool,
) -> Result<(), String> {
    let pending = {
        let mut map = state.pending_incoming.lock().await;
        map.remove(&session_id)
    };

    if let Some(p) = pending {
        if add_favorite && accept {
            let mut s = state.settings.write().await;
            if !s.favorites.contains(&p.sender_fingerprint) {
                s.favorites.push(p.sender_fingerprint.clone());
            }
            drop(s);
            state.save_current_settings().await;
            emit_devices(&state).await;
        }
        let _ = p.responder.send(accept);
    }
    Ok(())
}

#[tauri::command]
pub async fn toggle_favorite(
    state: State<'_, Arc<AppState>>,
    fingerprint: String,
) -> Result<Vec<NearbyDevice>, String> {
    {
        let mut s = state.settings.write().await;
        if let Some(pos) = s.favorites.iter().position(|f| f == &fingerprint) {
            s.favorites.remove(pos);
        } else {
            s.favorites.push(fingerprint);
        }
    }
    state.save_current_settings().await;
    let list = sorted_devices(&state).await;
    let _ = state.app_handle.emit("devices-updated", &list);
    Ok(list)
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, Arc<AppState>>,
    alias: Option<String>,
    download_dir: Option<String>,
    visibility: Option<String>,
    quick_save_favorites: Option<bool>,
    auto_accept: Option<bool>,
) -> Result<AppInfoResponse, String> {
    {
        let mut s = state.settings.write().await;
        if let Some(a) = alias {
            let trimmed = a.trim();
            if !trimmed.is_empty() {
                s.alias = trimmed.to_string();
            }
        }
        if let Some(d) = download_dir {
            if !d.trim().is_empty() {
                s.download_dir = d;
            }
        }
        if let Some(v) = visibility {
            if matches!(v.as_str(), "everyone" | "favorites" | "off") {
                s.visibility = v;
            }
        }
        if let Some(q) = quick_save_favorites {
            s.quick_save_favorites = q;
        }
        if let Some(aa) = auto_accept {
            s.auto_accept = aa;
        }
    }
    state.save_current_settings().await;
    announce_now(&state, true).await;
    get_app_info(state).await
}

#[tauri::command]
pub async fn get_history(state: State<'_, Arc<AppState>>) -> Result<Vec<HistoryItem>, String> {
    Ok(state.history.read().await.clone())
}

#[tauri::command]
pub async fn clear_history(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    {
        let mut h = state.history.write().await;
        h.clear();
        crate::state::save_history(&h);
    }
    let _ = state.app_handle.emit("history-updated", Vec::<HistoryItem>::new());
    Ok(())
}

#[tauri::command]
pub async fn open_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn set_window_mode(app: AppHandle, mode: String) -> Result<(), String> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(());
    };
    match mode.as_str() {
        "sheet" => {
            let _ = win.set_resizable(false);
            let _ = win.set_size(Size::Logical(LogicalSize::new(432.0, 304.0)));
            let _ = win.set_always_on_top(true);
            let _ = win.center();
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
        "full" => {
            let _ = win.set_always_on_top(false);
            let _ = win.set_resizable(true);
            let _ = win.set_size(Size::Logical(LogicalSize::new(468.0, 640.0)));
            let _ = win.center();
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
        "hide" => {
            let _ = win.set_always_on_top(false);
            let _ = win.hide();
        }
        _ => {}
    }
    Ok(())
}

#[tauri::command]
pub async fn hide_banner(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("banner") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
pub async fn reveal_file(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let win_path = path.replace('/', "\\");
        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{win_path}\""))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let parent = std::path::Path::new(&path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or(path);
        std::process::Command::new("xdg-open")
            .arg(parent)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn open_file(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        // explorer.exe opens with the default app; no cmd.exe parsing of &^% and no console flash.
        std::process::Command::new("explorer")
            .arg(path.replace('/', "\\"))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
