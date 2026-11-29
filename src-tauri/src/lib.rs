use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const DEFAULT_PORT: u16 = 3847;

struct BackendState {
    port: u16,
    sidecar: Mutex<Option<CommandChild>>,
    exiting: AtomicBool,
    close_in_progress: AtomicBool,
}

#[tauri::command]
fn get_backend_port(state: State<'_, BackendState>) -> u16 {
    state.port
}

#[tauri::command]
fn safe_shutdown_and_exit(app: AppHandle) {
    let state = app.state::<BackendState>();
    if state
        .close_in_progress
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let app_handle = app.clone();
    std::thread::spawn(move || {
        perform_safe_shutdown_and_exit(&app_handle);
    });
}

fn pick_backend_port() -> u16 {
    if cfg!(debug_assertions) {
        return DEFAULT_PORT;
    }

    if let Ok(listener) = TcpListener::bind(("127.0.0.1", DEFAULT_PORT)) {
        let port = listener
            .local_addr()
            .map(|a| a.port())
            .unwrap_or(DEFAULT_PORT);
        drop(listener);
        return port;
    }

    if let Ok(listener) = TcpListener::bind(("127.0.0.1", 0)) {
        let port = listener
            .local_addr()
            .map(|a| a.port())
            .unwrap_or(DEFAULT_PORT);
        drop(listener);
        return port;
    }

    DEFAULT_PORT
}

fn is_port_accepting(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(120)).is_ok()
}

fn decode_chunked_body(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    loop {
        let Some(crlf_idx) = rest.find("\r\n") else {
            break;
        };
        let size_str = rest[..crlf_idx].trim();
        let size_hex = size_str.split(';').next().unwrap_or("").trim();
        let Ok(chunk_size) = usize::from_str_radix(size_hex, 16) else {
            break;
        };
        if chunk_size == 0 {
            break;
        }
        rest = &rest[crlf_idx + 2..];
        if rest.len() < chunk_size {
            out.push_str(rest);
            break;
        }
        out.push_str(&rest[..chunk_size]);
        rest = &rest[chunk_size..];
        if let Some(after) = rest.strip_prefix("\r\n") {
            rest = after;
        }
    }
    out
}

fn http_local_request(port: u16, method: &str, path: &str) -> Option<String> {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(1200)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));

    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).ok()?;

    let mut response = String::new();
    let _ = stream.read_to_string(&mut response);

    let (headers, body) = response.split_once("\r\n\r\n")?;
    let is_chunked = headers
        .to_ascii_lowercase()
        .contains("transfer-encoding: chunked");
    if is_chunked {
        Some(decode_chunked_body(body))
    } else {
        Some(body.to_string())
    }
}

fn count_running_servers(port: u16) -> usize {
    let Some(body) = http_local_request(port, "GET", "/api/servers") else {
        return 0;
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) else {
        return 0;
    };
    let Some(servers) = json.get("servers").and_then(|v| v.as_array()) else {
        return 0;
    };

    servers
        .iter()
        .filter(|srv| {
            matches!(
                srv.get("status").and_then(|s| s.as_str()),
                Some("running") | Some("starting")
            )
        })
        .count()
}

fn kill_sidecar_if_running(app: &AppHandle) {
    let state = app.state::<BackendState>();
    let child = state
        .sidecar
        .lock()
        .ok()
        .and_then(|mut guard| guard.take());
    if let Some(child) = child {
        let _ = child.kill();
    }
}

fn perform_safe_shutdown_and_exit(app: &AppHandle) {
    let state = app.state::<BackendState>();
    state.exiting.store(true, Ordering::SeqCst);
    let port = state.port;

    // Request graceful shutdown (save-all + stop on all MC servers, stop tunnels, close DB)
    let _ = http_local_request(port, "POST", "/api/app/shutdown");

    // Wait up to 25 seconds for graceful backend shutdown
    let deadline = Instant::now() + Duration::from_secs(25);
    while Instant::now() < deadline {
        let sidecar_gone = state
            .sidecar
            .lock()
            .map(|guard| guard.is_none())
            .unwrap_or(true);
        if sidecar_gone && !is_port_accepting(port) {
            break;
        }
        if !is_port_accepting(port) {
            // Give sidecar a brief moment to finish closing SQLite before exit
            std::thread::sleep(Duration::from_millis(150));
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }

    kill_sidecar_if_running(app);
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let port = pick_backend_port();

    let app = tauri::Builder::default()
        // Single-instance MUST be registered first
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(BackendState {
            port,
            sidecar: Mutex::new(None),
            exiting: AtomicBool::new(false),
            close_in_progress: AtomicBool::new(false),
        })
        .invoke_handler(tauri::generate_handler![
            get_backend_port,
            safe_shutdown_and_exit
        ])
        .setup(move |app| {
            // In release builds, spawn the bundled Bun backend as a hidden sidecar.
            // In debug builds (`tauri dev`), `bun scripts/dev.ts` runs the backend on port 3847.
            if !cfg!(debug_assertions) {
                let sidecar_cmd = app
                    .shell()
                    .sidecar("craftuserver-backend")
                    .map_err(|e| format!("No se pudo preparar el sidecar backend: {e}"))?
                    .env("CRAFTDOCK_PORT", port.to_string())
                    .env("CRAFTDOCK_NO_BROWSER", "1")
                    .env("CRAFTDOCK_SIDECAR", "1");

                let (mut rx, child) = sidecar_cmd
                    .spawn()
                    .map_err(|e| format!("No se pudo iniciar el sidecar backend: {e}"))?;

                {
                    let state = app.state::<BackendState>();
                    if let Ok(mut guard) = state.sidecar.lock() {
                        *guard = Some(child);
                    };
                }

                // Drain sidecar stdout/stderr pipes so Windows pipe buffers never block
                let drain_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    while let Some(event) = rx.recv().await {
                        if let CommandEvent::Terminated(_) = event {
                            let state = drain_handle.state::<BackendState>();
                            if let Ok(mut guard) = state.sidecar.lock() {
                                *guard = None;
                            };
                            break;
                        }
                    }
                });
            }

            // Show the main window as soon as the backend accepts connections (or after max 4s)
            let show_handle = app.handle().clone();
            std::thread::spawn(move || {
                let deadline = Instant::now() + Duration::from_secs(4);
                while Instant::now() < deadline {
                    if is_port_accepting(port) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(50));
                }
                if let Some(window) = show_handle.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }

            if let WindowEvent::CloseRequested { api, .. } = event {
                let app_handle = window.app_handle().clone();
                let state = app_handle.state::<BackendState>();

                if state.exiting.load(Ordering::SeqCst) {
                    return;
                }

                api.prevent_close();

                if state
                    .close_in_progress
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_err()
                {
                    return;
                }

                let port = state.port;
                std::thread::spawn(move || {
                    let running_count = count_running_servers(port);
                    if running_count > 0 {
                        let msg = if running_count == 1 {
                            "Hay 1 servidor de Minecraft encendido.\n\n¿Deseas guardar el mundo (save-all), detenerlo de forma segura y cerrar CraftUServer?".to_string()
                        } else {
                            format!(
                                "Hay {running_count} servidores de Minecraft encendidos.\n\n¿Deseas guardar los mundos (save-all), detenerlos de forma segura y cerrar CraftUServer?"
                            )
                        };

                        let confirmed = app_handle
                            .dialog()
                            .message(msg)
                            .title("Cerrar CraftUServer")
                            .kind(MessageDialogKind::Warning)
                            .buttons(MessageDialogButtons::OkCancelCustom(
                                "Guardar y cerrar".to_string(),
                                "Cancelar".to_string(),
                            ))
                            .blocking_show();

                        if !confirmed {
                            let state = app_handle.state::<BackendState>();
                            state.close_in_progress.store(false, Ordering::SeqCst);
                            return;
                        }
                    }

                    perform_safe_shutdown_and_exit(&app_handle);
                });
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building CraftUServer Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            kill_sidecar_if_running(app_handle);
        }
    });
}
