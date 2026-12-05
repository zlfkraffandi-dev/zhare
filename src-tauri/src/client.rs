use crate::protocol::{
    FileMetadata, HistoryItem, NearbyDevice, PrepareUploadRequest, PrepareUploadResponse,
    TransferProgressEvent,
};
use crate::state::AppState;
use chrono::Utc;
use futures_util::StreamExt;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::Emitter;
use tokio_util::io::ReaderStream;
use uuid::Uuid;
use walkdir::WalkDir;

struct ExpandedFile {
    id: String,
    disk_path: PathBuf,
    relative_name: String,
    size: u64,
    mime_type: String,
}

pub async fn send_files_to_peer(
    state: Arc<AppState>,
    device: NearbyDevice,
    paths: Vec<String>,
    text_message: Option<String>,
) -> Result<String, String> {
    let transfer_id = Uuid::new_v4().to_string();
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut flags = state.send_cancel_flags.write().await;
        flags.insert(transfer_id.clone(), cancel_flag.clone());
    }

    let own_info = state.device_info().await;
    let mut files_meta = HashMap::new();
    let mut expanded_files = Vec::new();
    let mut total_bytes: u64 = 0;

    if let Some(ref txt) = text_message {
        let id = Uuid::new_v4().to_string();
        let len = txt.len() as u64;
        total_bytes += len;
        files_meta.insert(
            id.clone(),
            FileMetadata {
                id,
                file_name: "message.txt".to_string(),
                size: len,
                file_type: "text/plain".to_string(),
                sha256: None,
                preview: Some(txt.clone()),
            },
        );
    }

    for raw_path in &paths {
        let p = PathBuf::from(raw_path);
        if !p.exists() {
            continue;
        }
        if p.is_file() {
            if let Ok(md) = std::fs::metadata(&p) {
                let id = Uuid::new_v4().to_string();
                let name = p
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| "file".to_string());
                let mime = mime_guess::from_path(&p)
                    .first_or_octet_stream()
                    .essence_str()
                    .to_string();
                let size = md.len();
                total_bytes = total_bytes.saturating_add(size);

                files_meta.insert(
                    id.clone(),
                    FileMetadata {
                        id: id.clone(),
                        file_name: name.clone(),
                        size,
                        file_type: mime.clone(),
                        sha256: None,
                        preview: None,
                    },
                );
                expanded_files.push(ExpandedFile {
                    id,
                    disk_path: p,
                    relative_name: name,
                    size,
                    mime_type: mime,
                });
            }
        } else if p.is_dir() {
            let root_name = p
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "folder".to_string());
            for entry in WalkDir::new(&p).into_iter().filter_map(|e| e.ok()) {
                if !entry.file_type().is_file() {
                    continue;
                }
                let fpath = entry.path().to_path_buf();
                if let Ok(md) = entry.metadata() {
                    let rel = fpath
                        .strip_prefix(&p)
                        .unwrap_or(&fpath)
                        .to_string_lossy()
                        .replace('\\', "/");
                    let rel_name = format!("{root_name}/{rel}");
                    let id = Uuid::new_v4().to_string();
                    let mime = mime_guess::from_path(&fpath)
                        .first_or_octet_stream()
                        .essence_str()
                        .to_string();
                    let size = md.len();
                    total_bytes = total_bytes.saturating_add(size);

                    files_meta.insert(
                        id.clone(),
                        FileMetadata {
                            id: id.clone(),
                            file_name: rel_name.clone(),
                            size,
                            file_type: mime.clone(),
                            sha256: None,
                            preview: None,
                        },
                    );
                    expanded_files.push(ExpandedFile {
                        id,
                        disk_path: fpath,
                        relative_name: rel_name,
                        size,
                        mime_type: mime,
                    });
                }
            }
        }
    }

    if files_meta.is_empty() {
        cleanup_flag(&state, &transfer_id).await;
        return Err("No valid files selected".to_string());
    }

    let files_total = files_meta.len();
    let first_name = expanded_files
        .first()
        .map(|f| f.relative_name.clone())
        .unwrap_or_else(|| "Shared text".to_string());

    emit_progress(
        &state,
        TransferProgressEvent {
            transfer_id: transfer_id.clone(),
            direction: "send".to_string(),
            peer_alias: device.alias.clone(),
            peer_fingerprint: device.fingerprint.clone(),
            status: "waiting".to_string(),
            current_file: first_name.clone(),
            files_done: 0,
            files_total,
            bytes_transferred: 0,
            total_bytes,
            speed_bps: 0,
            error_message: None,
            saved_dir: None,
            saved_file_path: None,
            thumbnail: None,
            file_summary: None,
        },
    );

    let base_url = format!("{}://{}:{}", device.protocol, device.ip, device.port);
    let prepare_url = format!("{base_url}/api/localsend/v2/prepare-upload");
    let prepare_req = PrepareUploadRequest {
        info: own_info,
        files: files_meta,
    };

    let prep_resp = match state
        .http_client
        .post(&prepare_url)
        .json(&prepare_req)
        .timeout(std::time::Duration::from_secs(95))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            cleanup_flag(&state, &transfer_id).await;
            let msg = format!("Could not reach {}: {e}", device.alias);
            emit_error(&state, &transfer_id, &device, files_total, total_bytes, &msg);
            return Err(msg);
        }
    };

    let status = prep_resp.status();
    if status == reqwest::StatusCode::NO_CONTENT {
        // Text-only or immediate completion
        cleanup_flag(&state, &transfer_id).await;
        emit_progress(
            &state,
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                direction: "send".to_string(),
                peer_alias: device.alias.clone(),
                peer_fingerprint: device.fingerprint.clone(),
                status: "completed".to_string(),
                current_file: first_name,
                files_done: files_total,
                files_total,
                bytes_transferred: total_bytes,
                total_bytes,
                speed_bps: 0,
                error_message: None,
                saved_dir: None,
                saved_file_path: None,
                thumbnail: None,
                file_summary: None,
            },
        );
        state
            .add_history(HistoryItem {
                id: transfer_id.clone(),
                direction: "send".to_string(),
                peer_alias: device.alias.clone(),
                file_names: vec!["Shared text".to_string()],
                file_count: 1,
                total_size: total_bytes,
                timestamp: Utc::now().timestamp(),
                status: "completed".to_string(),
                saved_dir: None,
                text_preview: text_message,
            })
            .await;
        let _ = state
            .app_handle
            .emit("history-updated", &*state.history.read().await);
        return Ok(transfer_id);
    }

    if status == reqwest::StatusCode::FORBIDDEN {
        cleanup_flag(&state, &transfer_id).await;
        emit_progress(
            &state,
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                direction: "send".to_string(),
                peer_alias: device.alias.clone(),
                peer_fingerprint: device.fingerprint.clone(),
                status: "declined".to_string(),
                current_file: first_name,
                files_done: 0,
                files_total,
                bytes_transferred: 0,
                total_bytes,
                speed_bps: 0,
                error_message: Some(format!("{} declined the transfer", device.alias)),
                saved_dir: None,
                saved_file_path: None,
                thumbnail: None,
                file_summary: None,
            },
        );
        return Err("Declined by receiver".to_string());
    }

    if !status.is_success() {
        cleanup_flag(&state, &transfer_id).await;
        let msg = format!("Receiver returned HTTP {}", status.as_u16());
        emit_error(&state, &transfer_id, &device, files_total, total_bytes, &msg);
        return Err(msg);
    }

    let prep_body: PrepareUploadResponse = match prep_resp.json().await {
        Ok(b) => b,
        Err(e) => {
            cleanup_flag(&state, &transfer_id).await;
            let msg = format!("Invalid response from receiver: {e}");
            emit_error(&state, &transfer_id, &device, files_total, total_bytes, &msg);
            return Err(msg);
        }
    };

    let session_id = prep_body.session_id;
    let started_at = std::time::Instant::now();
    let bytes_sent = Arc::new(AtomicU64::new(0));
    let mut files_done = 0usize;

    for ef in &expanded_files {
        if cancel_flag.load(Ordering::Relaxed) {
            let cancel_url = format!("{base_url}/api/localsend/v2/cancel?sessionId={session_id}");
            let _ = state.http_client.post(&cancel_url).send().await;
            cleanup_flag(&state, &transfer_id).await;
            emit_progress(
                &state,
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    direction: "send".to_string(),
                    peer_alias: device.alias.clone(),
                    peer_fingerprint: device.fingerprint.clone(),
                    status: "cancelled".to_string(),
                    current_file: ef.relative_name.clone(),
                    files_done,
                    files_total,
                    bytes_transferred: bytes_sent.load(Ordering::Relaxed),
                    total_bytes,
                    speed_bps: 0,
                    error_message: Some("Cancelled".to_string()),
                    saved_dir: None,
                    saved_file_path: None,
                    thumbnail: None,
                    file_summary: None,
                },
            );
            return Err("Cancelled".to_string());
        }

        let Some(token) = prep_body.files.get(&ef.id) else {
            files_done += 1;
            continue;
        };

        let file = match tokio::fs::File::open(&ef.disk_path).await {
            Ok(f) => f,
            Err(e) => {
                cleanup_flag(&state, &transfer_id).await;
                let msg = format!("Cannot open {}: {e}", ef.relative_name);
                emit_error(&state, &transfer_id, &device, files_total, total_bytes, &msg);
                return Err(msg);
            }
        };

        // Stream with 256KB buffer for high-speed LAN transfers (100+ MB/s)
        let reader_stream = ReaderStream::with_capacity(file, 256 * 1024);
        let bytes_counter = bytes_sent.clone();
        let cancel_check = cancel_flag.clone();
        let state_clone = state.clone();
        let tid = transfer_id.clone();
        let peer_alias = device.alias.clone();
        let peer_fp = device.fingerprint.clone();
        let current_name = ef.relative_name.clone();
        let last_emit = Arc::new(std::sync::Mutex::new(std::time::Instant::now()));

        let progress_stream = reader_stream.map(move |chunk| {
            if cancel_check.load(Ordering::Relaxed) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::Interrupted,
                    "Cancelled",
                ));
            }
            if let Ok(ref b) = chunk {
                let sent = bytes_counter.fetch_add(b.len() as u64, Ordering::Relaxed) + b.len() as u64;
                if let Ok(mut guard) = last_emit.try_lock() {
                    if guard.elapsed().as_millis() >= 90 {
                        *guard = std::time::Instant::now();
                        let elapsed = started_at.elapsed().as_secs_f64().max(0.05);
                        let speed_bps = (sent as f64 / elapsed) as u64;
                        emit_progress(
                            &state_clone,
                            TransferProgressEvent {
                                transfer_id: tid.clone(),
                                direction: "send".to_string(),
                                peer_alias: peer_alias.clone(),
                                peer_fingerprint: peer_fp.clone(),
                                status: "transferring".to_string(),
                                current_file: current_name.clone(),
                                files_done,
                                files_total,
                                bytes_transferred: sent,
                                total_bytes,
                                speed_bps,
                                error_message: None,
                                saved_dir: None,
                                saved_file_path: None,
                                thumbnail: None,
                                file_summary: None,
                            },
                        );
                    }
                }
            }
            chunk
        });

        let upload_url = format!(
            "{base_url}/api/localsend/v2/upload?sessionId={session_id}&fileId={}&token={token}",
            ef.id
        );

        let upload_res = state
            .http_client
            .post(&upload_url)
            .header("Content-Type", &ef.mime_type)
            .header("Content-Length", ef.size)
            .body(reqwest::Body::wrap_stream(progress_stream))
            .send()
            .await;

        match upload_res {
            Ok(r) if r.status().is_success() => {
                files_done += 1;
            }
            Ok(r) => {
                cleanup_flag(&state, &transfer_id).await;
                let msg = format!("Upload failed for {} (HTTP {})", ef.relative_name, r.status());
                emit_error(&state, &transfer_id, &device, files_total, total_bytes, &msg);
                return Err(msg);
            }
            Err(e) => {
                if cancel_flag.load(Ordering::Relaxed) {
                    let cancel_url =
                        format!("{base_url}/api/localsend/v2/cancel?sessionId={session_id}");
                    let _ = state.http_client.post(&cancel_url).send().await;
                    cleanup_flag(&state, &transfer_id).await;
                    return Err("Cancelled".to_string());
                }
                cleanup_flag(&state, &transfer_id).await;
                let msg = format!("Network error uploading {}: {e}", ef.relative_name);
                emit_error(&state, &transfer_id, &device, files_total, total_bytes, &msg);
                return Err(msg);
            }
        }
    }

    cleanup_flag(&state, &transfer_id).await;
    let elapsed = started_at.elapsed().as_secs_f64().max(0.05);
    let speed_bps = (total_bytes as f64 / elapsed) as u64;

    emit_progress(
        &state,
        TransferProgressEvent {
            transfer_id: transfer_id.clone(),
            direction: "send".to_string(),
            peer_alias: device.alias.clone(),
            peer_fingerprint: device.fingerprint.clone(),
            status: "completed".to_string(),
            current_file: expanded_files
                .last()
                .map(|f| f.relative_name.clone())
                .unwrap_or_default(),
            files_done: files_total,
            files_total,
            bytes_transferred: total_bytes,
            total_bytes,
            speed_bps,
            error_message: None,
            saved_dir: None,
            saved_file_path: None,
            thumbnail: None,
            file_summary: None,
        },
    );

    state
        .add_history(HistoryItem {
            id: transfer_id.clone(),
            direction: "send".to_string(),
            peer_alias: device.alias.clone(),
            file_names: expanded_files
                .iter()
                .take(5)
                .map(|f| f.relative_name.clone())
                .collect(),
            file_count: files_total,
            total_size: total_bytes,
            timestamp: Utc::now().timestamp(),
            status: "completed".to_string(),
            saved_dir: None,
            text_preview: None,
        })
        .await;

    let _ = state
        .app_handle
        .emit("history-updated", &*state.history.read().await);

    Ok(transfer_id)
}

async fn cleanup_flag(state: &Arc<AppState>, transfer_id: &str) {
    let mut flags = state.send_cancel_flags.write().await;
    flags.remove(transfer_id);
}

fn emit_progress(state: &Arc<AppState>, ev: TransferProgressEvent) {
    let _ = state.app_handle.emit("transfer-progress", ev);
}

fn emit_error(
    state: &Arc<AppState>,
    transfer_id: &str,
    device: &NearbyDevice,
    files_total: usize,
    total_bytes: u64,
    msg: &str,
) {
    emit_progress(
        state,
        TransferProgressEvent {
            transfer_id: transfer_id.to_string(),
            direction: "send".to_string(),
            peer_alias: device.alias.clone(),
            peer_fingerprint: device.fingerprint.clone(),
            status: "error".to_string(),
            current_file: String::new(),
            files_done: 0,
            files_total,
            bytes_transferred: 0,
            total_bytes,
            speed_bps: 0,
            error_message: Some(msg.to_string()),
            saved_dir: None,
            saved_file_path: None,
            thumbnail: None,
            file_summary: None,
        },
    );
}

pub fn generate_thumbnail_data_url(p: &Path, mime: &str, size: u64) -> Option<String> {
    if !mime.starts_with("image/") || size == 0 || size > 40 * 1024 * 1024 {
        return None;
    }
    let img = image::open(p).ok()?;
    let thumb = img.thumbnail(128, 128).to_rgb8();
    let mut buf = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(thumb)
        .write_to(&mut buf, image::ImageFormat::Jpeg)
        .ok()?;
    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(buf.into_inner());
    Some(format!("data:image/jpeg;base64,{b64}"))
}

pub fn inspect_staged_path(raw: &str) -> Option<crate::protocol::StagedItem> {
    let p = Path::new(raw);
    if !p.exists() {
        return None;
    }
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| raw.to_string());

    if p.is_file() {
        let size = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        let mime = mime_guess::from_path(p)
            .first_or_octet_stream()
            .essence_str()
            .to_string();
        let thumbnail = generate_thumbnail_data_url(p, &mime, size);
        Some(crate::protocol::StagedItem {
            id: Uuid::new_v4().to_string(),
            path: raw.to_string(),
            name,
            size,
            is_dir: false,
            file_count: 1,
            mime_type: mime,
            thumbnail,
        })
    } else if p.is_dir() {
        let mut total_size = 0u64;
        let mut count = 0usize;
        for entry in WalkDir::new(p).into_iter().filter_map(|e| e.ok()) {
            if entry.file_type().is_file() {
                count += 1;
                if let Ok(md) = entry.metadata() {
                    total_size = total_size.saturating_add(md.len());
                }
            }
        }
        Some(crate::protocol::StagedItem {
            id: Uuid::new_v4().to_string(),
            path: raw.to_string(),
            name,
            size: total_size,
            is_dir: true,
            file_count: count,
            mime_type: "inode/directory".to_string(),
            thumbnail: None,
        })
    } else {
        None
    }
}
