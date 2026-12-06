use crate::client::{generate_thumbnail_data_url, inspect_staged_path};
use crate::discovery::upsert_device_from_info;
use crate::protocol::{
    DeviceInfo, HistoryItem, IncomingFileSummary, IncomingTransferEvent, PrepareUploadRequest,
    PrepareUploadResponse, TransferProgressEvent, DEFAULT_PORT,
};
use crate::state::{
    position_and_show_banner, AppState, PendingIncoming, ReceiveFileEntry, ReceiveSession,
};
use axum::{
    body::Body,
    extract::{ConnectInfo, Query, State},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use axum_server::tls_rustls::RustlsConfig;
use chrono::Utc;
use futures_util::StreamExt;
use serde::Deserialize;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{Emitter, Manager};
use tokio::io::AsyncWriteExt;
use tokio::sync::{oneshot, Mutex};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadQuery {
    session_id: String,
    file_id: String,
    token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CancelQuery {
    session_id: String,
}

fn describe_files(files: &[IncomingFileSummary]) -> String {
    let count = files.len();
    if count == 0 {
        return "a file".to_string();
    }
    let all_images = files.iter().all(|f| f.file_type.starts_with("image/"));
    let all_videos = files.iter().all(|f| f.file_type.starts_with("video/"));
    if count == 1 {
        if all_images {
            "a photo".to_string()
        } else if all_videos {
            "a video".to_string()
        } else {
            files[0].file_name.clone()
        }
    } else if all_images {
        format!("{count} photos")
    } else if all_videos {
        format!("{count} videos")
    } else {
        format!("{count} files")
    }
}

pub async fn start_server(state: Arc<AppState>, tls_config: RustlsConfig) -> Result<u16, String> {
    let app = Router::new()
        .route("/api/localsend/v2/info", get(handle_info))
        .route("/api/localsend/v2/register", post(handle_register))
        .route("/api/localsend/v2/prepare-upload", post(handle_prepare_upload))
        .route("/api/localsend/v2/upload", post(handle_upload))
        .route("/api/localsend/v2/cancel", post(handle_cancel))
        .layer(axum::extract::DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(state.clone());

    let mut chosen_listener = None;
    let mut chosen_port = DEFAULT_PORT;
    for port in DEFAULT_PORT..=(DEFAULT_PORT + 8) {
        let addr = SocketAddr::from(([0, 0, 0, 0], port));
        if let Ok(std_listener) = std::net::TcpListener::bind(addr) {
            chosen_listener = Some(std_listener);
            chosen_port = port;
            break;
        }
    }

    let std_listener =
        chosen_listener.ok_or_else(|| "Could not bind any port in 53317..53325".to_string())?;
    state.port.store(chosen_port, Ordering::Relaxed);

    // Start tiny loopback-only IPC server on 127.0.0.1:53316 for instant Explorer/Shell Extension staging
    let ipc_state = state.clone();
    tokio::spawn(async move {
        let ipc_router = Router::new()
            .route("/stage", post(handle_local_stage))
            .route("/debug", get(handle_local_debug))
            .with_state(ipc_state);
        if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", 53316)).await {
            let _ = axum::serve(listener, ipc_router).await;
        }
    });

    tokio::spawn(async move {
        let res = axum_server::from_tcp_rustls(std_listener, tls_config)
            .serve(app.into_make_service_with_connect_info::<SocketAddr>())
            .await;
        if let Err(e) = res {
            eprintln!("[zhare] HTTPS server error: {e}");
        }
    });

    Ok(chosen_port)
}

#[derive(Deserialize)]
struct LocalStageRequest {
    paths: Vec<String>,
}

async fn handle_local_debug(State(state): State<Arc<AppState>>) -> Json<serde_json::Value> {
    let staged = state.pending_cli_paths.lock().await.len();
    if let Some(win) = state.app_handle.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        let size = win.outer_size().ok().map(|s| (s.width, s.height));
        let pos = win.outer_position().ok().map(|p| (p.x, p.y));
        Json(serde_json::json!({
            "windowFound": true,
            "visible": visible,
            "minimized": minimized,
            "outerSize": size,
            "outerPos": pos,
            "stagedCount": staged
        }))
    } else {
        Json(serde_json::json!({ "windowFound": false, "stagedCount": staged }))
    }
}

async fn handle_local_stage(
    State(state): State<Arc<AppState>>,
    Json(req): Json<LocalStageRequest>,
) -> StatusCode {
    let items: Vec<_> = req
        .paths
        .iter()
        .filter_map(|p| inspect_staged_path(p))
        .collect();

    if !items.is_empty() {
        {
            let mut lock = state.pending_cli_paths.lock().await;
            *lock = req.paths.clone();
        }
        let _ = state.app_handle.emit("cli-files", &items);
        crate::show_as_airdrop_sheet(&state.app_handle);
    } else {
        crate::show_as_full_window(&state.app_handle);
    }

    StatusCode::OK
}

async fn handle_info(State(state): State<Arc<AppState>>) -> Json<DeviceInfo> {
    Json(state.device_info().await)
}

async fn handle_register(
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(peer_info): Json<DeviceInfo>,
) -> Json<DeviceInfo> {
    let ip = addr.ip().to_string();
    upsert_device_from_info(&state, &ip, &peer_info).await;
    Json(state.device_info().await)
}

async fn handle_prepare_upload(
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    Json(req): Json<PrepareUploadRequest>,
) -> impl IntoResponse {
    let settings = state.settings.read().await.clone();
    let is_fav = settings.favorites.iter().any(|f| f == &req.info.fingerprint);

    if settings.visibility == "off" {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({"message": "Device is hidden"})),
        )
            .into_response();
    }
    if settings.visibility == "favorites" && !is_fav {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({"message": "Favorites only"})),
        )
            .into_response();
    }

    let sender_ip = addr.ip().to_string();
    upsert_device_from_info(&state, &sender_ip, &req.info).await;

    let session_id = Uuid::new_v4().to_string();
    let mut files_summary = Vec::new();
    let mut total_size: u64 = 0;

    for meta in req.files.values() {
        total_size = total_size.saturating_add(meta.size);
        files_summary.push(IncomingFileSummary {
            id: meta.id.clone(),
            file_name: meta.file_name.clone(),
            size: meta.size,
            file_type: meta.file_type.clone(),
            preview: meta.preview.clone(),
        });
    }
    files_summary.sort_by(|a, b| a.file_name.cmp(&b.file_name));

    let human_summary = describe_files(&files_summary);
    let auto_accept = settings.auto_accept || (settings.quick_save_favorites && is_fav);

    let accepted = if auto_accept {
        true
    } else {
        let (tx, rx) = oneshot::channel::<bool>();
        {
            let mut pending = state.pending_incoming.lock().await;
            pending.insert(
                session_id.clone(),
                PendingIncoming {
                    responder: tx,
                    sender_fingerprint: req.info.fingerprint.clone(),
                },
            );
        }

        let event = IncomingTransferEvent {
            session_id: session_id.clone(),
            sender_alias: req.info.alias.clone(),
            sender_model: req
                .info
                .device_model
                .clone()
                .unwrap_or_else(|| "Device".to_string()),
            sender_type: req
                .info
                .device_type
                .clone()
                .unwrap_or_else(|| "desktop".to_string()),
            sender_fingerprint: req.info.fingerprint.clone(),
            sender_ip: sender_ip.clone(),
            is_favorite: is_fav,
            files: files_summary.clone(),
            total_size,
        };

        // Show sleek top-right AirDrop banner WITHOUT opening the full Zhare app window!
        position_and_show_banner(&state.app_handle);
        let _ = state.app_handle.emit("incoming-transfer", &event);

        match tokio::time::timeout(std::time::Duration::from_secs(90), rx).await {
            Ok(Ok(val)) => val,
            _ => {
                let mut pending = state.pending_incoming.lock().await;
                pending.remove(&session_id);
                let _ = state.app_handle.emit("incoming-expired", &session_id);
                false
            }
        }
    };

    if !accepted {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({"message": "Rejected"})),
        )
            .into_response();
    }

    // Text-only share
    let all_text_preview = !req.files.is_empty()
        && req
            .files
            .values()
            .all(|f| f.file_type == "text/plain" && f.preview.is_some());

    if all_text_preview {
        let text_content = req
            .files
            .values()
            .filter_map(|f| f.preview.clone())
            .collect::<Vec<_>>()
            .join("\n\n");

        state
            .add_history(HistoryItem {
                id: session_id.clone(),
                direction: "receive".to_string(),
                peer_alias: req.info.alias.clone(),
                file_names: vec!["Shared text".to_string()],
                file_count: 1,
                total_size: text_content.len() as u64,
                timestamp: Utc::now().timestamp(),
                status: "completed".to_string(),
                saved_dir: None,
                text_preview: Some(text_content.clone()),
            })
            .await;

        position_and_show_banner(&state.app_handle);
        let _ = state.app_handle.emit(
            "text-received",
            serde_json::json!({
                "id": session_id,
                "senderAlias": req.info.alias,
                "text": text_content,
            }),
        );
        let _ = state
            .app_handle
            .emit("history-updated", &*state.history.read().await);

        return StatusCode::NO_CONTENT.into_response();
    }

    let mut tokens_map = HashMap::new();
    let mut entries = HashMap::new();

    for (id, meta) in req.files {
        let token = Uuid::new_v4().to_string();
        tokens_map.insert(id.clone(), token.clone());
        entries.insert(
            id,
            Arc::new(ReceiveFileEntry {
                token,
                metadata: meta,
                completed: AtomicBool::new(false),
            }),
        );
    }

    let save_dir = PathBuf::from(&settings.download_dir);
    let _ = tokio::fs::create_dir_all(&save_dir).await;

    let files_total = entries.len();
    let session = Arc::new(ReceiveSession {
        session_id: session_id.clone(),
        sender_alias: req.info.alias.clone(),
        sender_fingerprint: req.info.fingerprint.clone(),
        save_dir: save_dir.clone(),
        file_summary: human_summary.clone(),
        first_saved_path: Mutex::new(None),
        files: entries,
        total_bytes: total_size,
        received_bytes: Arc::new(AtomicU64::new(0)),
        files_done: Arc::new(AtomicU64::new(0)),
        cancelled: Arc::new(AtomicBool::new(false)),
        started_at: std::time::Instant::now(),
    });

    {
        let mut sessions = state.receive_sessions.write().await;
        sessions.insert(session_id.clone(), session);
    }

    // Pop in the top-right AirDrop Receiving banner without stealing focus!
    position_and_show_banner(&state.app_handle);
    let _ = state.app_handle.emit(
        "transfer-progress",
        TransferProgressEvent {
            transfer_id: session_id.clone(),
            direction: "receive".to_string(),
            peer_alias: req.info.alias,
            peer_fingerprint: req.info.fingerprint,
            status: "transferring".to_string(),
            current_file: files_summary
                .first()
                .map(|f| f.file_name.clone())
                .unwrap_or_default(),
            files_done: 0,
            files_total,
            bytes_transferred: 0,
            total_bytes: total_size,
            speed_bps: 0,
            error_message: None,
            saved_dir: Some(save_dir.to_string_lossy().to_string()),
            saved_file_path: None,
            thumbnail: None,
            file_summary: Some(human_summary),
        },
    );

    (
        StatusCode::OK,
        Json(PrepareUploadResponse {
            session_id,
            files: tokens_map,
        }),
    )
        .into_response()
}

async fn handle_upload(
    State(state): State<Arc<AppState>>,
    Query(q): Query<UploadQuery>,
    body: Body,
) -> impl IntoResponse {
    let session = {
        let sessions = state.receive_sessions.read().await;
        sessions.get(&q.session_id).cloned()
    };

    let Some(session) = session else {
        return (StatusCode::BAD_REQUEST, "Unknown session").into_response();
    };

    if session.cancelled.load(Ordering::Relaxed) {
        return (StatusCode::FORBIDDEN, "Cancelled").into_response();
    }

    let Some(entry) = session.files.get(&q.file_id).cloned() else {
        return (StatusCode::BAD_REQUEST, "Unknown fileId").into_response();
    };

    if entry.token != q.token {
        return (StatusCode::FORBIDDEN, "Invalid token").into_response();
    }

    let dest_path = resolve_unique_path(&session.save_dir, &entry.metadata.file_name);
    if let Some(parent) = dest_path.parent() {
        if let Err(e) = tokio::fs::create_dir_all(parent).await {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to create dir: {e}"),
            )
                .into_response();
        }
    }

    let mut file = match tokio::fs::File::create(&dest_path).await {
        Ok(f) => f,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to create file: {e}"),
            )
                .into_response();
        }
    };

    {
        let mut first = session.first_saved_path.lock().await;
        if first.is_none() {
            *first = Some(dest_path.clone());
        }
    }

    let mut stream = body.into_data_stream();
    let mut last_emit = std::time::Instant::now();

    while let Some(chunk_res) = stream.next().await {
        if session.cancelled.load(Ordering::Relaxed) {
            drop(file);
            let _ = tokio::fs::remove_file(&dest_path).await;
            return (StatusCode::FORBIDDEN, "Cancelled").into_response();
        }

        match chunk_res {
            Ok(bytes) => {
                if let Err(e) = file.write_all(&bytes).await {
                    drop(file);
                    let _ = tokio::fs::remove_file(&dest_path).await;
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        format!("Write error: {e}"),
                    )
                        .into_response();
                }

                let received = session
                    .received_bytes
                    .fetch_add(bytes.len() as u64, Ordering::Relaxed)
                    + bytes.len() as u64;

                if last_emit.elapsed().as_millis() >= 75 {
                    last_emit = std::time::Instant::now();
                    let elapsed = session.started_at.elapsed().as_secs_f64().max(0.05);
                    let speed_bps = (received as f64 / elapsed) as u64;
                    let _ = state.app_handle.emit(
                        "transfer-progress",
                        TransferProgressEvent {
                            transfer_id: session.session_id.clone(),
                            direction: "receive".to_string(),
                            peer_alias: session.sender_alias.clone(),
                            peer_fingerprint: session.sender_fingerprint.clone(),
                            status: "transferring".to_string(),
                            current_file: entry.metadata.file_name.clone(),
                            files_done: session.files_done.load(Ordering::Relaxed) as usize,
                            files_total: session.files.len(),
                            bytes_transferred: received,
                            total_bytes: session.total_bytes,
                            speed_bps,
                            error_message: None,
                            saved_dir: Some(session.save_dir.to_string_lossy().to_string()),
                            saved_file_path: None,
                            thumbnail: None,
                            file_summary: Some(session.file_summary.clone()),
                        },
                    );
                }
            }
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&dest_path).await;
                return (StatusCode::BAD_REQUEST, format!("Stream error: {e}")).into_response();
            }
        }
    }

    let _ = file.flush().await;
    drop(file);

    entry.completed.store(true, Ordering::Relaxed);
    let done = session.files_done.fetch_add(1, Ordering::Relaxed) + 1;
    let total_files = session.files.len();
    let received = session.received_bytes.load(Ordering::Relaxed);
    let elapsed = session.started_at.elapsed().as_secs_f64().max(0.05);
    let speed_bps = (received as f64 / elapsed) as u64;

    if done as usize >= total_files {
        let mut names: Vec<String> = session
            .files
            .values()
            .map(|e| e.metadata.file_name.clone())
            .collect();
        names.sort();

        let saved_dir_str = session.save_dir.to_string_lossy().to_string();
        let first_path = session.first_saved_path.lock().await.clone();
        let saved_file_str = first_path
            .as_ref()
            .map(|p| p.to_string_lossy().to_string());

        // Generate real photo thumbnail for the AirDrop Complete banner!
        let thumbnail = first_path.as_ref().and_then(|p| {
            let mime = mime_guess::from_path(p)
                .first_or_octet_stream()
                .essence_str()
                .to_string();
            let sz = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            generate_thumbnail_data_url(p, &mime, sz)
        });

        position_and_show_banner(&state.app_handle);
        let _ = state.app_handle.emit(
            "transfer-progress",
            TransferProgressEvent {
                transfer_id: session.session_id.clone(),
                direction: "receive".to_string(),
                peer_alias: session.sender_alias.clone(),
                peer_fingerprint: session.sender_fingerprint.clone(),
                status: "completed".to_string(),
                current_file: entry.metadata.file_name.clone(),
                files_done: total_files,
                files_total: total_files,
                bytes_transferred: session.total_bytes.max(received),
                total_bytes: session.total_bytes.max(received),
                speed_bps,
                error_message: None,
                saved_dir: Some(saved_dir_str.clone()),
                saved_file_path: saved_file_str,
                thumbnail,
                file_summary: Some(session.file_summary.clone()),
            },
        );

        state
            .add_history(HistoryItem {
                id: session.session_id.clone(),
                direction: "receive".to_string(),
                peer_alias: session.sender_alias.clone(),
                file_names: names.into_iter().take(5).collect(),
                file_count: total_files,
                total_size: session.total_bytes.max(received),
                timestamp: Utc::now().timestamp(),
                status: "completed".to_string(),
                saved_dir: Some(saved_dir_str),
                text_preview: None,
            })
            .await;

        let _ = state
            .app_handle
            .emit("history-updated", &*state.history.read().await);

        let mut sessions = state.receive_sessions.write().await;
        sessions.remove(&session.session_id);
    }

    StatusCode::OK.into_response()
}

async fn handle_cancel(
    State(state): State<Arc<AppState>>,
    Query(q): Query<CancelQuery>,
) -> StatusCode {
    cancel_receive_session(&state, &q.session_id, "Cancelled by sender").await;
    StatusCode::OK
}

/// Drops a receive session, aborts its in-flight upload and tells the UI.
pub async fn cancel_receive_session(state: &Arc<AppState>, session_id: &str, reason: &str) {
    let session = {
        let mut sessions = state.receive_sessions.write().await;
        sessions.remove(session_id)
    };
    if let Some(s) = session {
        s.cancelled.store(true, Ordering::Relaxed);
        let _ = state.app_handle.emit(
            "transfer-progress",
            TransferProgressEvent {
                transfer_id: s.session_id.clone(),
                direction: "receive".to_string(),
                peer_alias: s.sender_alias.clone(),
                peer_fingerprint: s.sender_fingerprint.clone(),
                status: "cancelled".to_string(),
                current_file: String::new(),
                files_done: s.files_done.load(Ordering::Relaxed) as usize,
                files_total: s.files.len(),
                bytes_transferred: s.received_bytes.load(Ordering::Relaxed),
                total_bytes: s.total_bytes,
                speed_bps: 0,
                error_message: Some(reason.to_string()),
                saved_dir: None,
                saved_file_path: None,
                thumbnail: None,
                file_summary: Some(s.file_summary.clone()),
            },
        );
    }
}

/// Makes one path segment valid on NTFS too (a Mac can send `a:b?.txt`, `CON`, trailing dots).
fn sanitize_segment(seg: &str) -> String {
    let mut s: String = seg
        .chars()
        .map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c })
        .collect();
    s = s.trim_end_matches(['.', ' ']).to_string();
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.len() == 4
            && stem.as_bytes()[3].is_ascii_digit());
    if reserved {
        s.insert(0, '_');
    }
    s
}

fn sanitize_relative_path(raw: &str) -> PathBuf {
    let normalized = raw.replace('\\', "/");
    let mut clean = PathBuf::new();
    for seg in normalized.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            continue;
        }
        let seg = sanitize_segment(seg);
        if !seg.is_empty() {
            clean.push(seg);
        }
    }
    if clean.as_os_str().is_empty() {
        clean.push("file");
    }
    clean
}

fn resolve_unique_path(base_dir: &Path, raw_name: &str) -> PathBuf {
    let rel = sanitize_relative_path(raw_name);
    let candidate = base_dir.join(&rel);
    if !candidate.exists() {
        return candidate;
    }

    let parent = candidate.parent().unwrap_or(base_dir);
    let stem = candidate
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let ext = candidate
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    for i in 1..10000 {
        let alt = parent.join(format!("{stem} ({i}){ext}"));
        if !alt.exists() {
            return alt;
        }
    }
    parent.join(format!("{stem}-{}{ext}", Uuid::new_v4()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_paths_for_ntfs() {
        assert_eq!(sanitize_relative_path("../../etc/passwd"), PathBuf::from("etc").join("passwd"));
        assert_eq!(sanitize_relative_path("a:b?.txt"), PathBuf::from("a_b_.txt"));
        assert_eq!(sanitize_relative_path("CON.txt"), PathBuf::from("_CON.txt"));
        assert_eq!(sanitize_relative_path("com1"), PathBuf::from("_com1"));
        assert_eq!(sanitize_relative_path(r"dir\name. "), PathBuf::from("dir").join("name"));
        assert_eq!(sanitize_relative_path(r"C:\x.jpg"), PathBuf::from("C_").join("x.jpg"));
        assert_eq!(sanitize_relative_path(".."), PathBuf::from("file"));
        assert_eq!(sanitize_relative_path("photo.jpg"), PathBuf::from("photo.jpg"));
    }
}
