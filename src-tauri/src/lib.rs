mod certs;
mod client;
mod commands;
mod discovery;
mod protocol;
mod server;
mod state;

use crate::client::inspect_staged_path;
use crate::state::AppState;
use std::path::Path;
#[cfg(target_os = "macos")]
use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, LogicalSize, Manager, Size, WindowEvent,
};

pub fn show_as_airdrop_sheet(app: &tauri::AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = handle.get_webview_window("main") {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_resizable(false);
            let _ = win.set_size(Size::Logical(LogicalSize::new(432.0, 304.0)));
            let _ = win.center();
            let _ = win.set_always_on_top(true);
            let _ = win.set_focus();
        }
    });
}

pub fn show_as_full_window(app: &tauri::AppHandle) {
    let _ = app.emit("switch-window-mode", "full");
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = handle.get_webview_window("main") {
            let _ = win.set_always_on_top(false);
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_resizable(true);
            let _ = win.set_size(Size::Logical(LogicalSize::new(468.0, 640.0)));
            let _ = win.center();
            let _ = win.set_focus();
        }
    });
}

fn extract_cli_paths(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| Path::new(arg).exists())
        .cloned()
        .collect()
}

pub fn run() {
    // Install ring crypto provider for rustls before any TLS operations
    let _ = rustls::crypto::ring::default_provider().install_default();

    let initial_args: Vec<String> = std::env::args().collect();
    let start_hidden = initial_args.iter().any(|a| a == "--hidden");
    let no_tray = initial_args.iter().any(|a| a == "--no-tray");
    let initial_paths = extract_cli_paths(&initial_args);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let paths = extract_cli_paths(&argv);
            if !paths.is_empty() {
                let items: Vec<_> = paths.iter().filter_map(|p| inspect_staged_path(p)).collect();
                if !items.is_empty() {
                    let _ = app.emit("cli-files", &items);
                    show_as_airdrop_sheet(app);
                    return;
                }
            }
            show_as_full_window(app);
        }))
        .setup(move |app| {
            let handle = app.handle().clone();

            let started_with_files = !initial_paths.is_empty();

            // Load or generate TLS cert + fingerprint synchronously inside Tauri's async runtime
            let (state, tls_config) = tauri::async_runtime::block_on(async {
                let identity = certs::load_or_create_identity()
                    .await
                    .expect("Failed to initialize TLS identity");
                let st = AppState::new(handle.clone(), identity.fingerprint);
                if !initial_paths.is_empty() {
                    let mut lock = st.pending_cli_paths.lock().await;
                    *lock = initial_paths;
                }
                (st, identity.tls_config)
            });

            app.manage(state.clone());

            if started_with_files {
                show_as_airdrop_sheet(&handle);
            } else if !start_hidden {
                show_as_full_window(&handle);
            }

            // Start LocalSend v2.1 HTTPS server + UDP multicast discovery
            let srv_state = state.clone();
            tauri::async_runtime::spawn(async move {
                match server::start_server(srv_state.clone(), tls_config).await {
                    Ok(port) => {
                        println!("[zhare] HTTPS server listening on port {port}");
                        discovery::start_discovery(srv_state);
                    }
                    Err(e) => {
                        eprintln!("[zhare] Failed to start server: {e}");
                    }
                }
            });

            // Build system tray / menu bar icon (skipped when --no-tray is passed, e.g. under macOS ZhareMenu)
            if !no_tray {
                let show_item = MenuItem::with_id(app, "show", "Open Zhare", true, None::<&str>)?;
                let downloads_item =
                    MenuItem::with_id(app, "downloads", "Open Downloads", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit Zhare", true, None::<&str>)?;
                let tray_menu = Menu::with_items(app, &[&show_item, &downloads_item, &quit_item])?;

                let tray_state = state.clone();
                let mut tray_builder = TrayIconBuilder::new()
                    .menu(&tray_menu)
                    .tooltip("Zhare — Local AirDrop")
                    .on_menu_event(move |app, event| match event.id.as_ref() {
                        "show" => {
                            show_as_full_window(app);
                        }
                        "downloads" => {
                            let st = tray_state.clone();
                            tauri::async_runtime::spawn(async move {
                                let dir = st.settings.read().await.download_dir.clone();
                                let _ = commands::open_folder(dir).await;
                            });
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            show_as_full_window(tray.app_handle());
                        }
                    });

                if let Some(icon) = app.default_window_icon() {
                    tray_builder = tray_builder.icon(icon.clone());
                }
                let _ = tray_builder.build(app);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            // Keep Zhare running silently in tray/menu bar when closed so incoming transfers always work
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_devices,
            commands::scan_devices,
            commands::probe_device_ip,
            commands::stage_paths,
            commands::take_pending_cli_paths,
            commands::send_to_device,
            commands::cancel_transfer,
            commands::respond_incoming,
            commands::toggle_favorite,
            commands::update_settings,
            commands::get_history,
            commands::clear_history,
            commands::open_folder,
            commands::set_window_mode,
            commands::hide_banner,
            commands::reveal_file,
            commands::open_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Zhare")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            match event {
                tauri::RunEvent::Opened { urls } => {
                    let paths: Vec<String> = urls
                        .into_iter()
                        .filter_map(|u| u.to_file_path().ok())
                        .map(|p| p.to_string_lossy().to_string())
                        .collect();
                    if !paths.is_empty() {
                        let items: Vec<_> =
                            paths.iter().filter_map(|p| inspect_staged_path(p)).collect();
                        if !items.is_empty() {
                            let _ = app.emit("cli-files", &items);
                        }
                        if let Some(st) = app.try_state::<Arc<AppState>>() {
                            let st_clone = st.inner().clone();
                            tauri::async_runtime::spawn(async move {
                                let mut lock = st_clone.pending_cli_paths.lock().await;
                                lock.extend(paths);
                            });
                        }
                        show_as_airdrop_sheet(app);
                    }
                }
                tauri::RunEvent::Reopen {
                    has_visible_windows: false,
                    ..
                } => {
                    show_as_full_window(app);
                }
                _ => {}
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
