#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::{BufRead, BufReader};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Manager, RunEvent, Url, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::StateFlags;

/// Backend Express + SQLite dibundel ke dalam satu executable. Saat mulai,
/// binary diekstrak ke folder runtime lokal (versi-hash) lalu dijalankan.
static EMBEDDED_SERVER: &[u8] = include_bytes!(env!("DERMAVE_SERVER_BIN"));

const DEFAULT_ENTRY_ROUTE: &str = "/staff-portal";
/// Alamat web produksi (Cloudflare Pages + D1 `klinik-db`). Login lewat
/// browser dibuka di alamat ini agar token diterbitkan backend produksi.
const WEB_BASE_URL: &str = "https://dermave.id";

struct ServerState {
    child: Mutex<Option<Child>>,
    closing: AtomicBool,
    ready: AtomicBool,
    pending_route: Mutex<Option<String>>,
    port: Mutex<Option<u16>>,
}

fn sanitize_route(route: &str) -> Option<String> {
    let trimmed = route.trim();
    if !trimmed.starts_with('/') || trimmed.starts_with("//") || trimmed.len() > 200 {
        return None;
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c == '\\') {
        return None;
    }
    let allowed = ["/workspace/", "/booking", "/staff-portal", "/"];
    if !allowed.iter().any(|prefix| trimmed.starts_with(prefix)) {
        return None;
    }
    Some(trimmed.to_string())
}

/// Aksi deep link yang diizinkan beserta parameter wajibnya. Sama dengan
/// whitelist di `src/lib/deepLink.ts`; aksi/parameter lain diabaikan.
const ALLOWED_ACTIONS: [(&str, &str); 5] = [
    ("download-pdf", "invoice"),
    ("open-payment", "invoice"),
    ("view-patient", "patientId"),
    ("view-prescription", "prescriptionId"),
    ("view-booking", "ticketId"),
];

/// Nilai parameter hanya boleh huruf, angka, titik, garis bawah, atau strip.
fn safe_param(value: &str) -> Option<String> {
    if value.is_empty() || value.len() > 40 {
        return None;
    }
    if !value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return None;
    }
    Some(value.to_string())
}

/// dermave://open?route=%2Fworkspace%2Fregister&action=... ->
/// /workspace/register?dv_action=...&dv_<param>=... (fallback /staff-portal).
fn route_from_deep_link(url: &Url) -> Option<String> {
    if url.scheme() != "dermave" {
        return None;
    }
    // Login lewat browser memakai host `auth` dan ditangani terpisah oleh
    // `handle_auth_deep_link`; bukan rute halaman biasa.
    if url.host_str() == Some("auth") {
        return None;
    }
    let mut route: Option<String> = None;
    let mut action: Option<String> = None;
    let mut params: Vec<(String, String)> = Vec::new();
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "route" => route = sanitize_route(&value),
            "action" => action = safe_param(&value),
            other => {
                if let Some(clean) = safe_param(&value) {
                    params.push((other.to_string(), clean));
                }
            }
        }
    }
    let route = route.unwrap_or_else(|| DEFAULT_ENTRY_ROUTE.to_string());
    let route = if route == "/" {
        DEFAULT_ENTRY_ROUTE.to_string()
    } else {
        route
    };
    let Some(action) = action else {
        return Some(route);
    };
    let Some((_, param_key)) = ALLOWED_ACTIONS
        .iter()
        .find(|(name, _)| *name == action.as_str())
    else {
        return Some(route);
    };
    let Some(value) = params
        .iter()
        .find(|(key, _)| key.as_str() == *param_key)
        .map(|(_, value)| value.clone())
    else {
        return Some(route);
    };
    Some(format!(
        "{route}?dv_action={action}&dv_{param_key}={value}"
    ))
}

/// Token sesi desktop: base64url + titik pemisah tanda tangan, panjang wajar.
fn safe_token(value: &str) -> Option<String> {
    if value.len() < 20 || value.len() > 4096 {
        return None;
    }
    if !value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' || c == '~')
    {
        return None;
    }
    Some(value.to_string())
}

/// Nonce + token handoff login lewat browser.
const AUTH_NONCE_TTL_MS: u64 = 5 * 60 * 1000;
const KEYRING_SERVICE: &str = "DERMA VE";
const KEYRING_USER: &str = "desktop-session";

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as u64)
        .unwrap_or(0)
}

fn nonce_path() -> PathBuf {
    runtime_dir().join("auth-nonce.json")
}

fn device_id_path() -> PathBuf {
    runtime_dir().join("device-id")
}

/// Device ID unik per pemasangan aplikasi. Dibuat sekali lalu disimpan.
fn device_id() -> Result<String, String> {
    let path = device_id_path();
    if let Ok(saved) = fs::read_to_string(&path) {
        let trimmed = saved.trim();
        if safe_param(trimmed).is_some() {
            return Ok(trimmed.to_string());
        }
    }
    let created = uuid::Uuid::new_v4().simple().to_string();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("Folder runtime gagal dibuat: {error}"))?;
    }
    fs::write(&path, &created).map_err(|error| format!("Device ID gagal disimpan: {error}"))?;
    Ok(created)
}

/// Buat nonce sekali pakai untuk satu percobaan login lewat browser.
fn create_browser_nonce() -> Result<String, String> {
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    let record = serde_json::json!({ "nonce": nonce, "exp": now_ms() + AUTH_NONCE_TTL_MS });
    let path = nonce_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("Folder runtime gagal dibuat: {error}"))?;
    }
    fs::write(&path, record.to_string())
        .map_err(|error| format!("Nonce login gagal disimpan: {error}"))?;
    Ok(nonce)
}

/// Pakai nonce: harus cocok, belum kedaluwarsa, dan hanya sekali.
fn consume_browser_nonce(candidate: &str) -> bool {
    let path = nonce_path();
    let Ok(raw) = fs::read_to_string(&path) else {
        return false;
    };
    // Selalu hapus: nonce yang dipakai (atau basi) tidak boleh dipakai ulang.
    let _ = fs::remove_file(&path);
    let Ok(record) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return false;
    };
    let saved = record.get("nonce").and_then(|value| value.as_str()).unwrap_or("");
    let exp = record.get("exp").and_then(|value| value.as_u64()).unwrap_or(0);
    saved == candidate && exp > now_ms()
}

/// Simpan token sesi di Windows Credential Manager (bukan localStorage).
fn store_session_token(token: &str) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|error| format!("Credential Manager tidak tersedia: {error}"))?;
    entry
        .set_password(token)
        .map_err(|error| format!("Token gagal disimpan: {error}"))
}

fn read_session_token() -> Option<String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()?;
    match entry.get_password() {
        Ok(token) if !token.trim().is_empty() => Some(token),
        _ => None,
    }
}

/// `dermave://auth?token=<TOKEN>&state=<NONCE>` -> token + nonce.
fn auth_from_deep_link(url: &Url) -> Option<(String, String)> {
    if url.scheme() != "dermave" || url.host_str() != Some("auth") {
        return None;
    }
    let mut token: Option<String> = None;
    let mut state: Option<String> = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "token" => token = safe_token(&value),
            "state" => state = safe_param(&value),
            _ => {}
        }
    }
    Some((token?, state?))
}

/// Terima callback login browser. Nonce wajib cocok dan belum dipakai.
/// Mengembalikan `true` bila tautan adalah callback auth (sudah ditangani).
fn handle_auth_deep_link(app: &tauri::AppHandle, url: &Url) -> bool {
    if url.scheme() != "dermave" || url.host_str() != Some("auth") {
        return false;
    }
    let accepted = match auth_from_deep_link(url) {
        Some((token, state)) if consume_browser_nonce(&state) => {
            store_session_token(&token).is_ok()
        }
        _ => false,
    };
    let route = if accepted {
        "/staff-portal?desktop_auth=1"
    } else {
        // Nonce salah, sudah dipakai, atau kedaluwarsa: kembali ke login.
        "/staff-portal?auth_error=state"
    };
    if let Some(state) = app.try_state::<ServerState>() {
        if state.ready.load(Ordering::SeqCst) {
            navigate_route(app, route);
        } else {
            *state.pending_route.lock().unwrap() = Some(route.to_string());
        }
    }
    true
}

/// Buka URL di browser sistem (dipakai tombol "Masuk lewat browser").
#[cfg(windows)]
fn open_in_browser(url: &str) -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(url)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
}

#[cfg(target_os = "macos")]
fn open_in_browser(url: &str) -> std::io::Result<()> {
    Command::new("open").arg(url).spawn().map(|_| ())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn open_in_browser(url: &str) -> std::io::Result<()> {
    Command::new("xdg-open").arg(url).spawn().map(|_| ())
}

fn navigate_route(handle: &tauri::AppHandle, route: &str) {
    if let Some(window) = handle.get_webview_window("main") {
        // Aplikasi desktop tidak pernah menampilkan halaman pemasaran ("/"):
        // rute itu selalu dialihkan ke pintu masuk internal.
        let target = if route == "/" { DEFAULT_ENTRY_ROUTE } else { route };
        let script = format!(
            "window.location.assign({})",
            serde_json::to_string(target).unwrap_or_else(|_| "\"/\"".to_string())
        );
        let _ = window.eval(&script);
        let _ = window.show();
        let _ = window.set_focus();
    }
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

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in bytes {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn runtime_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            if !local.trim().is_empty() {
                return Path::new(&local).join("DermaVe").join("runtime");
            }
        }
    }
    std::env::temp_dir().join("dermave-runtime")
}

/// Ekstrak backend dari executable (sekali per versi build) dan kembalikan path-nya.
fn ensure_server_binary() -> Result<PathBuf, String> {
    let dir = runtime_dir();
    fs::create_dir_all(&dir).map_err(|error| format!("Folder runtime gagal dibuat: {error}"))?;
    let hash = format!("{:016x}", fnv1a(EMBEDDED_SERVER));
    let file_name = if cfg!(windows) {
        format!("dermave-server-{}.exe", &hash[..12])
    } else {
        format!("dermave-server-{}", &hash[..12])
    };
    let target = dir.join(&file_name);
    let stamp = dir.join(format!("{file_name}.stamp"));
    if target.exists() {
        if let Ok(saved) = fs::read_to_string(&stamp) {
            if saved.trim() == hash
                && fs::metadata(&target).map(|meta| meta.len()).unwrap_or(0)
                    == EMBEDDED_SERVER.len() as u64
            {
                return Ok(target);
            }
        }
    }
    let temp = dir.join(format!("{file_name}.tmp"));
    fs::write(&temp, EMBEDDED_SERVER)
        .map_err(|error| format!("Backend aplikasi gagal diekstrak: {error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&temp, fs::Permissions::from_mode(0o755));
    }
    if fs::rename(&temp, &target).is_err() {
        // Windows: berkas lama mungkin masih terkunci oleh instance sebelumnya.
        fs::copy(&temp, &target)
            .map_err(|error| format!("Backend aplikasi gagal disalin: {error}"))?;
        let _ = fs::remove_file(&temp);
    }
    let _ = fs::write(&stamp, hash);
    Ok(target)
}

fn spawn_server(bin: &Path, dist: &Path) -> Result<(Child, mpsc::Receiver<u16>), String> {
    let mut command = Command::new(bin);
    command
        .env("DERMAVE_DESKTOP", "1")
        .env("DERMAVE_DIST", dist)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Server aplikasi gagal dijalankan: {error}"))?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Stdout server tidak tersedia.".to_string())?;
    if let Some(stderr) = child.stderr.take() {
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                eprintln!("[server] {line}");
            }
        });
    }
    let (tx, rx) = mpsc::channel::<u16>();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        let mut sent = false;
        for line in reader.lines().map_while(Result::ok) {
            if let Some(port) = line.trim().strip_prefix("LISTENING_PORT=") {
                if let Ok(port) = port.trim().parse::<u16>() {
                    let _ = tx.send(port);
                    sent = true;
                }
            } else if !sent {
                eprintln!("[server] {}", line.trim());
            }
        }
    });
    Ok((child, rx))
}

/// Bangun updater dengan endpoint + header dari konfigurasi SQLite (dinamis).
fn build_updater(
    app: &tauri::AppHandle,
    endpoint: &str,
    headers: &[(String, String)],
) -> Result<tauri_plugin_updater::Updater, String> {
    let url = Url::parse(endpoint).map_err(|error| format!("Endpoint tidak valid: {error}"))?;
    let mut builder = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| error.to_string())?;
    for (name, value) in headers {
        builder = builder
            .header(name.as_str(), value.as_str())
            .map_err(|error| error.to_string())?;
    }
    builder.build().map_err(|error| error.to_string())
}

/// Unduh dan pasang pembaruan dari endpoint SQLite, dengan progres ke UI.
#[tauri::command]
async fn update_install_custom(
    app: tauri::AppHandle,
    endpoint: String,
    headers: Vec<(String, String)>,
    on_progress: tauri::ipc::Channel<serde_json::Value>,
) -> Result<(), String> {
    let updater = build_updater(&app, &endpoint, &headers)?;
    let update = updater
        .check()
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Tidak ada pembaruan yang tersedia.".to_string())?;
    let progress = on_progress.clone();
    let finish = on_progress;
    update
        .download_and_install(
            move |chunk, total| {
                let _ = progress.send(serde_json::json!({
                    "event": "progress",
                    "chunk": chunk,
                    "total": total
                }));
            },
            move || {
                let _ = finish.send(serde_json::json!({ "event": "finished" }));
            },
        )
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// Buka halaman login di browser sistem. Staf masuk di sana, lalu browser
/// mengalihkan ke `dermave://auth?token=...` dan aplikasi menerima sesinya.
#[tauri::command]
fn open_browser_login(_app: tauri::AppHandle) -> Result<(), String> {
    // Nonce sekali pakai (5 menit) + Device ID: deep link balik hanya diterima
    // bila membawa nonce yang sama dan dari perangkat ini.
    let state = create_browser_nonce()?;
    let device = device_id()?;
    let url = format!(
        "{WEB_BASE_URL}/staff-portal?from=desktop&state={state}&device={device}"
    );
    open_in_browser(&url).map_err(|error| format!("Browser gagal dibuka: {error}"))
}

/// Token sesi desktop dari Windows Credential Manager + Device ID pemasangan.
#[tauri::command]
fn desktop_session() -> Result<serde_json::Value, String> {
    let Some(token) = read_session_token() else {
        return Ok(serde_json::Value::Null);
    };
    let device = device_id()?;
    Ok(serde_json::json!({ "token": token, "deviceId": device }))
}

/// Hapus token sesi desktop dari Windows Credential Manager.
#[tauri::command]
fn desktop_sign_out() -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|error| format!("Credential Manager tidak tersedia: {error}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        // Belum ada token tersimpan: bukan galat.
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Token gagal dihapus: {error}")),
    }
}

/// Buka layar panggilan di jendela kecil terpisah (hanya mode aplikasi desktop).
/// Jendela memakai sesi staf yang sama, jadi front desk tidak perlu kode akses.
#[tauri::command]
fn open_display_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("display") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return Ok(());
    }
    let port = app
        .try_state::<ServerState>()
        .and_then(|state| *state.port.lock().unwrap())
        .ok_or_else(|| "Server lokal belum siap.".to_string())?;
    let url = Url::parse(&format!("http://127.0.0.1:{port}/workspace/panggilan?app=1"))
        .map_err(|error| format!("Alamat layar tidak valid: {error}"))?;
    tauri::WebviewWindowBuilder::new(&app, "display", tauri::WebviewUrl::External(url))
        .title("Layar Panggilan")
        .inner_size(920.0, 600.0)
        .min_inner_size(640.0, 420.0)
        .resizable(true)
        .center()
        .build()
        .map_err(|error| format!("Jendela layar gagal dibuka: {error}"))?;
    Ok(())
}

fn stop_server(state: &ServerState) {
    if let Some(mut child) = state.child.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn main() {
    tauri::Builder::default()
        // Wajib didaftarkan paling awal: tautan yang diklik saat aplikasi sudah
        // berjalan harus diteruskan ke jendela yang ada, bukan membuka instance
        // kedua (server + database lokal akan bentrok).
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(raw) = args.iter().find(|arg| arg.starts_with("dermave://")) {
                if let Ok(url) = Url::parse(raw) {
                    // Callback login lewat browser ditangani lebih dulu; tautan
                    // biasa tetap memakai rute halaman.
                    if !handle_auth_deep_link(app, &url) {
                        if let Some(route) = route_from_deep_link(&url) {
                            if let Some(state) = app.try_state::<ServerState>() {
                                if state.ready.load(Ordering::SeqCst) {
                                    navigate_route(app, &route);
                                } else {
                                    *state.pending_route.lock().unwrap() = Some(route);
                                }
                            }
                        }
                    }
                }
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Jangan pulihkan status "visible": jendela harus tetap tersembunyi
        // sampai server lokal siap, supaya halaman bawaan (landing) tidak
        // sempat tampil di aplikasi desktop.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::SIZE
                        | StateFlags::POSITION
                        | StateFlags::MAXIMIZED
                        | StateFlags::FULLSCREEN,
                )
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            update_install_custom,
            open_display_window,
            open_browser_login,
            desktop_session,
            desktop_sign_out
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            let deep_link_handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if handle_auth_deep_link(&deep_link_handle, &url) {
                        continue;
                    }
                    let Some(route) = route_from_deep_link(&url) else {
                        continue;
                    };
                    if let Some(state) = deep_link_handle.try_state::<ServerState>() {
                        if state.ready.load(Ordering::SeqCst) {
                            navigate_route(&deep_link_handle, &route);
                        } else {
                            *state.pending_route.lock().unwrap() = Some(route);
                        }
                    }
                }
            });

            app.manage(ServerState {
                child: Mutex::new(None),
                closing: AtomicBool::new(false),
                ready: AtomicBool::new(false),
                pending_route: Mutex::new(None),
                port: Mutex::new(None),
            });

            // Peluncuran lewat tautan (cold start): URL tersedia sebelum server
            // siap, jadi simpan sebagai rute yang ditunggu.
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                if let Some(url) = urls.first() {
                    if !handle_auth_deep_link(app.handle(), url) {
                        if let Some(route) = route_from_deep_link(url) {
                            if let Some(state) = app.try_state::<ServerState>() {
                                *state.pending_route.lock().unwrap() = Some(route);
                            }
                        }
                    }
                }
            }

            let resource_dir = app.path().resource_dir()?;
            let dist = resource_dir.join("dist");
            let server_bin = ensure_server_binary().map_err(|message| {
                handle
                    .dialog()
                    .message(message.clone())
                    .title("DERMA VE")
                    .blocking_show();
                std::io::Error::new(std::io::ErrorKind::Other, message)
            })?;

            let (child, port_rx) = spawn_server(&server_bin, &dist).map_err(|message| {
                handle
                    .dialog()
                    .message(message.clone())
                    .title("DERMA VE")
                    .blocking_show();
                std::io::Error::new(std::io::ErrorKind::Other, message)
            })?;

            if let Some(state) = handle.try_state::<ServerState>() {
                *state.child.lock().unwrap() = Some(child);
            }

            // Pantau backend: bila berhenti tak terduga, tampilkan dialog.
            let monitor_handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(2));
                let Some(state) = monitor_handle.try_state::<ServerState>() else {
                    break;
                };
                if state.closing.load(Ordering::SeqCst) {
                    break;
                }
                let exited = {
                    let mut guard = state.child.lock().unwrap();
                    match guard.as_mut() {
                        Some(child) => match child.try_wait() {
                            Ok(Some(status)) => Some(status.code()),
                            _ => None,
                        },
                        None => None,
                    }
                };
                if let Some(code) = exited {
                    if !state.closing.load(Ordering::SeqCst) {
                        if let Some(window) = monitor_handle.get_webview_window("main") {
                            let _ = window.show();
                        }
                        monitor_handle
                            .dialog()
                            .message(format!(
                                "Server aplikasi berhenti tak terduga (kode {:?}).",
                                code
                            ))
                            .title("DERMA VE")
                            .blocking_show();
                    }
                    break;
                }
            });

            let ready_handle = app.handle().clone();
            std::thread::spawn(move || {
                let port = port_rx.recv_timeout(Duration::from_secs(20)).ok();
                let Some(port) = port else {
                    if let Some(window) = ready_handle.get_webview_window("main") {
                        let _ = window.show();
                    }
                    ready_handle
                        .dialog()
                        .message("Server aplikasi tidak merespons dalam 20 detik.")
                        .title("DERMA VE")
                        .blocking_show();
                    return;
                };
                if let Some(state) = ready_handle.try_state::<ServerState>() {
                    *state.port.lock().unwrap() = Some(port);
                }
                let ok = wait_for_server(port);
                if let Some(window) = ready_handle.get_webview_window("main") {
                    if !ok {
                        let _ = window.show();
                        ready_handle
                            .dialog()
                            .message("Server aplikasi tidak merespons dalam 15 detik.")
                            .title("DERMA VE")
                            .blocking_show();
                        return;
                    }
                    let pending = ready_handle
                        .try_state::<ServerState>()
                        .and_then(|state| state.pending_route.lock().unwrap().take());
                    // Langsung ke login (atau workspace bila sesi masih aktif):
                    // server mengarahkan /staff-portal sesuai sesi.
                    let path = pending.unwrap_or_else(|| DEFAULT_ENTRY_ROUTE.to_string());
                    let path = if path == "/" { DEFAULT_ENTRY_ROUTE.to_string() } else { path };
                    let target = format!("http://127.0.0.1:{port}{path}");
                    let navigated = Url::parse(&target)
                        .map(|url| window.navigate(url).is_ok())
                        .unwrap_or(false);
                    if !navigated {
                        let script = format!(
                            "window.location.replace({})",
                            serde_json::to_string(&target)
                                .unwrap_or_else(|_| "\"/staff-portal\"".to_string())
                        );
                        let _ = window.eval(&script);
                    }
                    if let Some(state) = ready_handle.try_state::<ServerState>() {
                        state.ready.store(true, Ordering::SeqCst);
                    }
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } = event {
                if let Some(state) = window.try_state::<ServerState>() {
                    state.closing.store(true, Ordering::SeqCst);
                    stop_server(&state);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<ServerState>() {
                    state.closing.store(true, Ordering::SeqCst);
                    stop_server(&state);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nonce handoff: cocok, sekali pakai, dan kedaluwarsa ditolak.
    #[test]
    fn nonce_handoff_only_once_and_not_expired() {
        let dir = std::env::temp_dir().join(format!("dermave-nonce-{}", std::process::id()));
        std::env::set_var("LOCALAPPDATA", &dir);
        let _ = fs::remove_file(nonce_path());

        // Belum ada nonce: semua ditolak.
        assert!(!consume_browser_nonce("apapun"));

        let nonce = create_browser_nonce().expect("nonce dibuat");
        assert!(!consume_browser_nonce("nonce-lain-yang-panjang-1234"));
        assert!(consume_browser_nonce(&nonce));
        // Nonce yang sama tidak boleh dipakai dua kali.
        assert!(!consume_browser_nonce(&nonce));

        // Nonce kedaluwarsa ditolak.
        let expired = create_browser_nonce().expect("nonce dibuat");
        let path = nonce_path();
        let record = serde_json::json!({ "nonce": expired, "exp": now_ms() - 1000 });
        fs::write(&path, record.to_string()).expect("tulis nonce");
        assert!(!consume_browser_nonce(&expired));

        let _ = fs::remove_dir_all(&dir);
    }
}
