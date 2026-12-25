#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent, Url, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

struct ServerState {
    child: Mutex<Option<CommandChild>>,
    closing: AtomicBool,
}

fn wait_for_server(port: u16) -> bool {
    let addr = format!("127.0.0.1:{port}");
    let socket = addr.parse().ok();
    let Some(socket) = socket else {
        return false;
    };
    for _ in 0..60 {
        if TcpStream::connect_timeout(&socket, Duration::from_millis(250)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    false
}

fn stop_sidecar(state: &ServerState) {
    if let Some(child) = state.child.lock().unwrap().take() {
        let _ = child.kill();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let resource_dir = app.path().resource_dir()?;
            let dist = resource_dir.join("dist");
            println!("[dermave] resource_dir={}", resource_dir.display());

            std::env::set_var("DERMAVE_DESKTOP", "1");
            std::env::set_var("DERMAVE_DIST", dist.to_string_lossy().to_string());

            let sidecar = match app.shell().sidecar("dermave-server") {
                Ok(command) => command,
                Err(error) => {
                    handle
                        .dialog()
                        .message(format!("Server DERMA VE tidak ditemukan: {error}"))
                        .title("DERMA VE")
                        .blocking_show();
                    return Err(error.into());
                }
            };

            let (mut rx, child) = match sidecar.spawn() {
                Ok(pair) => pair,
                Err(error) => {
                    handle
                        .dialog()
                        .message(format!("Server DERMA VE gagal dijalankan: {error}"))
                        .title("DERMA VE")
                        .blocking_show();
                    return Err(error.into());
                }
            };

            app.manage(ServerState {
                child: Mutex::new(Some(child)),
                closing: AtomicBool::new(false),
            });

            tauri::async_runtime::spawn(async move {
                let mut buffer = String::new();
                let mut ready = false;
                while let Some(event) = rx.recv().await {
                    match event {
                        CommandEvent::Stdout(bytes) => {
                            buffer.push_str(&String::from_utf8_lossy(&bytes));
                            while let Some(index) = buffer.find('\n') {
                                let line = buffer[..index].trim().to_string();
                                buffer.drain(..=index);
                                if let Some(port) = line.strip_prefix("LISTENING_PORT=") {
                                    let port = port.trim().parse::<u16>().ok();
                                    if let (Some(port), false) = (port, ready) {
                                        ready = true;
                                        let handle = handle.clone();
                                        tauri::async_runtime::spawn_blocking(move || {
                                            let ok = wait_for_server(port);
                                            if let Some(window) =
                                                handle.get_webview_window("main")
                                            {
                                                if ok {
                                                    if let Ok(url) = Url::parse(&format!(
                                                        "http://127.0.0.1:{port}/"
                                                    )) {
                                                        let _ = window.navigate(url);
                                                    }
                                                    let _ = window.show();
                                                    let _ = window.set_focus();
                                                } else {
                                                    let _ = window.show();
                                                    handle
                                                        .dialog()
                                                        .message(
                                                            "Server DERMA VE tidak merespons dalam 15 detik.",
                                                        )
                                                        .title("DERMA VE")
                                                        .blocking_show();
                                                }
                                            }
                                        });
                                    }
                                }
                            }
                        }
                        CommandEvent::Stderr(bytes) => {
                            eprintln!("[sidecar] {}", String::from_utf8_lossy(&bytes).trim());
                        }
                        CommandEvent::Terminated(payload) => {
                            let closing = handle
                                .try_state::<ServerState>()
                                .map(|state| state.closing.load(Ordering::SeqCst))
                                .unwrap_or(true);
                            if !closing && !ready {
                                handle
                                    .dialog()
                                    .message(format!(
                                        "Server DERMA VE berhenti tak terduga (kode {:?}).",
                                        payload.code
                                    ))
                                    .title("DERMA VE")
                                    .blocking_show();
                            }
                            break;
                        }
                        _ => {}
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                if let Some(state) = window.try_state::<ServerState>() {
                    state.closing.store(true, Ordering::SeqCst);
                    stop_sidecar(&state);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<ServerState>() {
                    state.closing.store(true, Ordering::SeqCst);
                    stop_sidecar(&state);
                }
            }
        });
}
