#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::fs::OpenOptions;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::StateFlags;



static EMBEDDED_SERVER: &[u8] = include_bytes!(env!("DERMAVE_SERVER_BIN"));

const DEFAULT_ENTRY_ROUTE: &str = "/staff-portal";


const WEB_BASE_URL: &str = "https://dermave.id";



static LAST_AUTH_STATE: Mutex<Option<String>> = Mutex::new(None);

static LAST_BROWSER_LOGIN_URL: Mutex<Option<String>> = Mutex::new(None);

struct ServerState {
    child: Mutex<Option<Child>>,
    closing: AtomicBool,
    ready: AtomicBool,
    pending_route: Mutex<Option<String>>,
    port: Mutex<Option<u16>>,
    
    revealed: AtomicBool,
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



const ALLOWED_ACTIONS: [(&str, &str); 5] = [
    ("download-pdf", "invoice"),
    ("open-payment", "invoice"),
    ("view-patient", "patientId"),
    ("view-prescription", "prescriptionId"),
    ("view-booking", "ticketId"),
];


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



fn route_from_deep_link(url: &Url) -> Option<String> {
    if url.scheme() != "dermave" {
        return None;
    }
    
    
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


const AUTH_NONCE_TTL_MS: u64 = 10 * 60 * 1000;
const KEYRING_SERVICE: &str = "DERMA VE";
const KEYRING_USER: &str = "desktop-session";
const SESSION_SECRET_ACCOUNT: &str = "session-secret";
const PDF_OWNER_SECRET_ACCOUNT: &str = "pdf-owner-secret";

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as u64)
        .unwrap_or(0)
}


fn app_local_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            if !local.trim().is_empty() {
                return Path::new(&local).join("DermaVe");
            }
        }
    }
    std::env::temp_dir().join("DermaVe")
}


fn log_startup(message: &str) {
    let path = app_local_dir().join("startup.log");
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    
    if fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0) > 1_000_000 {
        let _ = fs::remove_file(&path);
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let line = format!("[{}] {}\n", now_ms(), message);
        let _ = file.write_all(line.as_bytes());
    }
}



#[cfg(windows)]
fn show_error_dialog(message: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(
            hwnd: *mut core::ffi::c_void,
            text: *const u16,
            caption: *const u16,
            utype: u32,
        ) -> i32;
    }
    let title: Vec<u16> = "DERMA VE".encode_utf16().chain(std::iter::once(0)).collect();
    let body: Vec<u16> = message.encode_utf16().chain(std::iter::once(0)).collect();
    
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            body.as_ptr(),
            title.as_ptr(),
            0x0000_0010 | 0x0004_0000,
        );
    }
}

#[cfg(not(windows))]
fn show_error_dialog(message: &str) {
    eprintln!("DERMA VE: {message}");
}



#[cfg(windows)]
fn kill_image(image_name: &str) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = Command::new("taskkill")
        .args(["/F", "/T", "/IM", image_name])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(not(windows))]
fn kill_image(_image_name: &str) {}

#[cfg(windows)]
fn kill_pid_tree(pid: u32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = Command::new("taskkill")
        .args(["/F", "/T", "/PID", &pid.to_string()])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(not(windows))]
fn kill_pid_tree(_pid: u32) {}


fn create_splash(app: &tauri::AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    WebviewWindowBuilder::new(app, "splash", WebviewUrl::App("splash.html".into()))
        .title("DERMA VE")
        .inner_size(360.0, 220.0)
        .resizable(false)
        .decorations(false)
        .transparent(false)
        
        
        
        .visible(false)
        
        .background_color(tauri::window::Color(250, 248, 245, 255))
        .center()
        .always_on_top(true)
        .skip_taskbar(true)
        .build()
}


#[tauri::command]
fn show_splash(app: tauri::AppHandle) {
    if let Some(splash) = app.get_webview_window("splash") {
        if splash.show().is_ok() {
            log_startup("Splash ditampilkan.");
        }
        let _ = splash.set_focus();
    }
}


fn set_splash_status(app: &tauri::AppHandle, text: &str) {
    if let Some(splash) = app.get_webview_window("splash") {
        let script = format!(
            "(() => {{ const el = document.getElementById('dv-status'); if (el) el.textContent = {}; const bar = document.getElementById('dv-progress'); if (bar) bar.classList.add('dv-progress-active'); }})()",
            serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string())
        );
        let _ = splash.eval(&script);
    }
}


fn reveal_main_window(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<ServerState>() {
        if state.revealed.swap(true, Ordering::SeqCst) {
            return;
        }
    }
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    log_startup("Jendela utama ditampilkan.");
}


fn fatal_startup(app: &tauri::AppHandle, message: &str) {
    log_startup(&format!("GALAT FATAL: {message}"));
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
    show_error_dialog(message);
    app.exit(1);
}


fn focus_existing_window(app: &tauri::AppHandle) {
    let (ready, revealed) = app
        .try_state::<ServerState>()
        .map(|state| {
            (
                state.ready.load(Ordering::SeqCst),
                state.revealed.load(Ordering::SeqCst),
            )
        })
        .unwrap_or((false, false));
    if ready && revealed {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
        return;
    }
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.show();
        let _ = splash.set_focus();
    }
}




#[tauri::command]
fn app_ready(app: tauri::AppHandle) {
    let server_ready = app
        .try_state::<ServerState>()
        .map(|state| state.ready.load(Ordering::SeqCst))
        .unwrap_or(false);
    if server_ready {
        reveal_main_window(&app);
    }
}

#[tauri::command]
async fn save_pdf_file(app: tauri::AppHandle, suggested_name: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    use std::sync::mpsc;
    let dialog = app
        .dialog()
        .file()
        .add_filter("PDF", &["pdf"])
        .set_file_name(&suggested_name);
    let (tx, rx) = mpsc::channel::<Option<tauri_plugin_dialog::FilePath>>();
    dialog.save_file(move |path| {
        let _ = tx.send(path);
    });
    let chosen = rx.recv().map_err(|error| error.to_string())?;
    match chosen {
        Some(file_path) => {
            let target = file_path.into_path().map_err(|error| error.to_string())?;
            std::fs::write(&target, bytes).map_err(|error| error.to_string())?;
            Ok(Some(target.to_string_lossy().to_string()))
        }
        None => Ok(None),
    }
}

fn nonce_path() -> PathBuf {
    runtime_dir().join("auth-nonce.json")
}

fn device_id_path() -> PathBuf {
    runtime_dir().join("device-id")
}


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


fn consume_browser_nonce(candidate: &str) -> bool {
    let path = nonce_path();
    let Ok(raw) = fs::read_to_string(&path) else {
        return false;
    };
    
    let _ = fs::remove_file(&path);
    let Ok(record) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return false;
    };
    let saved = record.get("nonce").and_then(|value| value.as_str()).unwrap_or("");
    let exp = record.get("exp").and_then(|value| value.as_u64()).unwrap_or(0);
    saved == candidate && exp > now_ms()
}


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



fn handle_auth_deep_link(app: &tauri::AppHandle, url: &Url) -> bool {
    if url.scheme() != "dermave" || url.host_str() != Some("auth") {
        return false;
    }
    
    if let Some((_, state)) = auth_from_deep_link(url) {
        let mut last = LAST_AUTH_STATE.lock().unwrap();
        if last.as_deref() == Some(state.as_str()) {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
            return true;
        }
        *last = Some(state);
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
        
        "/staff-portal?auth_error=state"
    };
    if let Some(state) = app.try_state::<ServerState>() {
        if state.ready.load(Ordering::SeqCst) {
            navigate_route(app, route);
        } else {
            *state.pending_route.lock().unwrap() = Some(route.to_string());
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
    
    
    let _ = app.emit("desktop-auth", accepted);
    true
}

fn navigate_route(handle: &tauri::AppHandle, route: &str) {
    if let Some(window) = handle.get_webview_window("main") {
        
        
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
    app_local_dir().join("runtime")
}

fn legacy_data_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.trim().is_empty() {
            return Path::new(&appdata).join("DermaVe").join("data");
        }
    }
    app_local_dir().join("data")
}

fn generate_secret() -> String {
    format!(
        "{}{}{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}

fn secure_delete(path: &Path) {
    if let Ok(meta) = fs::metadata(path) {
        let _ = fs::write(path, vec![0u8; meta.len() as usize]);
    }
    let _ = fs::remove_file(path);
}

fn get_or_create_secret(account: &str, legacy_path: &Path) -> Result<String, String> {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, account) {
        if let Ok(value) = entry.get_password() {
            if !value.trim().is_empty() {
                return Ok(value);
            }
        }
    }
    if legacy_path.exists() {
        if let Ok(saved) = fs::read_to_string(legacy_path) {
            let trimmed = saved.trim().to_string();
            if !trimmed.is_empty() {
                if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, account) {
                    let _ = entry.set_password(&trimmed);
                }
                secure_delete(legacy_path);
                return Ok(trimmed);
            }
        }
    }
    let secret = generate_secret();
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, account) {
        entry
            .set_password(&secret)
            .map_err(|error| format!("Secret gagal disimpan ke Credential Manager: {error}"))?;
    }
    Ok(secret)
}

#[tauri::command]
fn get_session_secret() -> Result<String, String> {
    get_or_create_secret(
        SESSION_SECRET_ACCOUNT,
        &legacy_data_dir().join("session-secret"),
    )
}

#[tauri::command]
fn get_pdf_owner_secret() -> Result<String, String> {
    get_or_create_secret(
        PDF_OWNER_SECRET_ACCOUNT,
        &legacy_data_dir().join("pdf-owner-secret"),
    )
}

fn remove_with_retry(path: &Path) {
    for _ in 0..5 {
        if !path.exists() || fs::remove_file(path).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(120));
    }
    log_startup(&format!(
        "Gagal menghapus berkas runtime lama: {}",
        path.display()
    ));
}



fn cleanup_old_sidecars(dir: &Path, keep_name: &str) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("dermave-server-") || name == keep_name {
            continue;
        }
        let path = entry.path();
        if name.ends_with(".exe") {
            kill_image(&name);
        }
        remove_with_retry(&path);
    }
}


fn kill_lingering_sidecars() {
    #[cfg(windows)]
    {
        
        kill_image("dermave-server-*.exe");
        if let Ok(entries) = fs::read_dir(runtime_dir()) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with("dermave-server-") && name.ends_with(".exe") {
                    kill_image(&name);
                }
            }
        }
    }
}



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
    let mut valid = false;
    if target.exists() {
        if let Ok(saved) = fs::read_to_string(&stamp) {
            if saved.trim() == hash
                && fs::metadata(&target).map(|meta| meta.len()).unwrap_or(0)
                    == EMBEDDED_SERVER.len() as u64
            {
                valid = true;
            }
        }
    }
    if !valid {
        let temp = dir.join(format!("{file_name}.tmp"));
        fs::write(&temp, EMBEDDED_SERVER)
            .map_err(|error| format!("Backend aplikasi gagal diekstrak: {error}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&temp, fs::Permissions::from_mode(0o755));
        }
        if fs::rename(&temp, &target).is_err() {
            
            kill_image(&file_name);
            fs::copy(&temp, &target)
                .map_err(|error| format!("Backend aplikasi gagal disalin: {error}"))?;
            let _ = fs::remove_file(&temp);
        }
        let _ = fs::write(&stamp, hash);
    }
    cleanup_old_sidecars(&dir, &file_name);
    Ok(target)
}

fn spawn_server(
    bin: &Path,
    dist: &Path,
    session_secret: &str,
    pdf_owner_secret: &str,
) -> Result<(Child, mpsc::Receiver<u16>), String> {
    let mut command = Command::new(bin);
    command
        .env("DERMAVE_DESKTOP", "1")
        .env("DERMAVE_DIST", dist)
        .env("SESSION_SECRET", session_secret)
        .env("PDF_OWNER_PASSWORD", pdf_owner_secret)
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




#[tauri::command]
fn open_browser_login(app: tauri::AppHandle) -> Result<String, String> {
    let state = create_browser_nonce()?;
    let device = device_id()?;
    let url = format!(
        "{WEB_BASE_URL}/staff-portal?from=desktop&state={state}&device={device}"
    );
    if let Ok(mut stored) = LAST_BROWSER_LOGIN_URL.lock() {
        *stored = Some(url.clone());
    }
    match app.opener().open_url(url.clone(), None::<&str>) {
        Ok(()) => {
            log_startup(&format!("Browser dibuka untuk login: {url}"));
            Ok(url)
        }
        Err(error) => {
            let message = format!("Browser gagal dibuka: {error}");
            log_startup(&message);
            Err(message)
        }
    }
}


#[tauri::command]
fn reopen_browser_login(app: tauri::AppHandle) -> Result<(), String> {
    let url = LAST_BROWSER_LOGIN_URL
        .lock()
        .ok()
        .and_then(|stored| stored.clone())
        .ok_or_else(|| "Tautan login belum tersedia.".to_string())?;
    match app.opener().open_url(url.clone(), None::<&str>) {
        Ok(()) => {
            log_startup(&format!("Browser dibuka ulang untuk login: {url}"));
            Ok(())
        }
        Err(error) => {
            let message = format!("Browser gagal dibuka: {error}");
            log_startup(&message);
            Err(message)
        }
    }
}


#[tauri::command]
fn cancel_browser_login() -> Result<(), String> {
    let path = nonce_path();
    let _ = fs::remove_file(&path);
    if let Ok(mut stored) = LAST_BROWSER_LOGIN_URL.lock() {
        *stored = None;
    }
    Ok(())
}


#[tauri::command]
fn desktop_session() -> Result<serde_json::Value, String> {
    let Some(token) = read_session_token() else {
        return Ok(serde_json::Value::Null);
    };
    let device = device_id()?;
    Ok(serde_json::json!({ "token": token, "deviceId": device }))
}


#[tauri::command]
fn desktop_sign_out() -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|error| format!("Credential Manager tidak tersedia: {error}"))?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(format!("Token gagal dihapus: {error}")),
    }
}



#[tauri::command]
fn desktop_store_session(token: String) -> Result<serde_json::Value, String> {
    let clean = safe_token(&token).ok_or_else(|| "Token sesi tidak valid.".to_string())?;
    let device = device_id()?;
    store_session_token(&clean)?;
    Ok(serde_json::json!({ "token": clean, "deviceId": device }))
}


#[tauri::command]
fn desktop_device_id() -> Result<serde_json::Value, String> {
    let device = device_id()?;
    Ok(serde_json::json!({ "deviceId": device }))
}


#[tauri::command]
fn desktop_clear_cookies(app: tauri::AppHandle) -> Result<(), String> {
    let mut cleared = false;
    for label in ["main", "display"] {
        if let Some(window) = app.get_webview_window(label) {
            window
                .clear_all_browsing_data()
                .map_err(|error| format!("Data WebView2 gagal dihapus: {error}"))?;
            cleared = true;
        }
    }
    if !cleared {
        return Err("Jendela aplikasi tidak ditemukan.".to_string());
    }
    Ok(())
}



#[tauri::command]
async fn open_display_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("display") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return Ok(());
    }
    let target = Url::parse("http://tauri.localhost/workspace/panggilan")
        .map_err(|error| format!("Alamat layar tidak valid: {error}"))?;

    // Buat jendela di main thread agar WebView2 pada Windows tidak deadlock.
    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    let app_for_build = app.clone();
    app.run_on_main_thread(move || {
        let result = tauri::WebviewWindowBuilder::new(
            &app_for_build,
            "display",
            tauri::WebviewUrl::External(target),
        )
        .title("Layar Panggilan")
        .inner_size(920.0, 600.0)
        .min_inner_size(640.0, 420.0)
        .resizable(true)
        .center()
        .build()
        .map(|_| ())
        .map_err(|error| format!("Jendela layar gagal dibuka: {error}"));
        let _ = tx.send(result);
    })
    .map_err(|error| format!("Gagal menjadwalkan pembuatan jendela: {error}"))?;

    let result = rx.recv()
        .map_err(|error| format!("Gagal menerima hasil pembuatan jendela: {error}"))?;

    #[cfg(windows)]
    if result.is_ok() {
        if let Some(window) = app.get_webview_window("display") {
            let _ = window.with_webview(|webview| {
                register_camera_permission(&webview);
            });
        }
    }

    result
}

#[tauri::command]
fn sidecar_port(app: tauri::AppHandle) -> Option<u16> {
    app.try_state::<ServerState>()
        .and_then(|state| *state.port.lock().unwrap())
}

fn stop_server(state: &ServerState) {
    if let Some(mut child) = state.child.lock().unwrap().take() {
        kill_pid_tree(child.id());
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(windows)]
fn register_camera_permission(webview: &tauri::webview::PlatformWebview) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND_CAMERA, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
        COREWEBVIEW2_PERMISSION_STATE_ALLOW, ICoreWebView2,
    };
    use webview2_com::{take_pwstr, PermissionRequestedEventHandler};
    use windows::core::PWSTR;

    unsafe {
        let core = match webview.controller().CoreWebView2() {
            Ok(core) => core,
            Err(error) => {
                log_startup(&format!("WebView2 inti tidak tersedia: {error}"));
                return;
            }
        };

        let mut token: i64 = 0;
        let handler = PermissionRequestedEventHandler::create(Box::new(
            move |_webview, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let mut kind = webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PERMISSION_KIND(0);
                if args.PermissionKind(&mut kind).is_err() {
                    return Ok(());
                }

                if kind != COREWEBVIEW2_PERMISSION_KIND_CAMERA
                    && kind != COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                {
                    return Ok(());
                }

                let mut uri = PWSTR::null();
                if args.Uri(&mut uri).is_ok() {
                    let origin = take_pwstr(uri);
                    if origin.starts_with("http://tauri.localhost")
                        || origin.starts_with("https://tauri.localhost")
                    {
                        let _ = args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                    }
                }

                Ok(())
            },
        ));

        if let Err(error) = core.add_PermissionRequested(&handler, &mut token) {
            log_startup(&format!("Pendaftaran izin kamera WebView2 gagal: {error}"));
        } else {
            log_startup("Pendaftaran izin kamera WebView2 berhasil.");
        }
    }
}

fn main() {
    std::panic::set_hook(Box::new(|info| {
        let message = format!("Aplikasi mengalami galat tak terduga: {info}");
        log_startup(&message);
        show_error_dialog(&message);
    }));
    log_startup("Proses dermave.exe dimulai.");

    let context = tauri::generate_context!();
    let builder = tauri::Builder::default()
        
        
        
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(raw) = args.iter().find(|arg| arg.starts_with("dermave://")) {
                if let Ok(url) = Url::parse(raw) {
                    
                    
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
            focus_existing_window(app);
        }))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        
        
        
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
            app_ready,
            save_pdf_file,
            show_splash,
            sidecar_port,
            update_install_custom,
            open_display_window,
            open_browser_login,
            reopen_browser_login,
            cancel_browser_login,
            desktop_session,
            desktop_store_session,
            get_session_secret,
            get_pdf_owner_secret,
            desktop_device_id,
            desktop_sign_out,
            desktop_clear_cookies
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            
            if let Err(error) = create_splash(&handle) {
                log_startup(&format!("Jendela splash gagal dibuat: {error}"));
            }

            #[cfg(windows)]
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.with_webview(|webview| {
                    register_camera_permission(&webview);
                });
            }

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
                revealed: AtomicBool::new(false),
            });

            
            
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

            let resource_dir = match app.path().resource_dir() {
                Ok(dir) => dir,
                Err(error) => {
                    fatal_startup(
                        &handle,
                        &format!("Folder instalasi aplikasi tidak ditemukan: {error}"),
                    );
                    return Ok(());
                }
            };
            let dist = resource_dir.join("dist");

            
            kill_lingering_sidecars();

            let session_secret = match get_or_create_secret(
                SESSION_SECRET_ACCOUNT,
                &legacy_data_dir().join("session-secret"),
            ) {
                Ok(value) => value,
                Err(message) => {
                    fatal_startup(&handle, &message);
                    return Ok(());
                }
            };
            let pdf_owner_secret = match get_or_create_secret(
                PDF_OWNER_SECRET_ACCOUNT,
                &legacy_data_dir().join("pdf-owner-secret"),
            ) {
                Ok(value) => value,
                Err(message) => {
                    fatal_startup(&handle, &message);
                    return Ok(());
                }
            };

            let server_bin = match ensure_server_binary() {
                Ok(bin) => bin,
                Err(message) => {
                    fatal_startup(&handle, &message);
                    return Ok(());
                }
            };
            log_startup(&format!("Backend siap: {}", server_bin.display()));

            let (child, port_rx) = match spawn_server(&server_bin, &dist, &session_secret, &pdf_owner_secret) {
                Ok(result) => result,
                Err(message) => {
                    fatal_startup(&handle, &message);
                    return Ok(());
                }
            };

            if let Some(state) = handle.try_state::<ServerState>() {
                *state.child.lock().unwrap() = Some(child);
            }
            log_startup("Backend dijalankan.");

            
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
                        let message =
                            format!("Server aplikasi berhenti tak terduga (kode {:?}).", code);
                        log_startup(&message);
                        reveal_main_window(&monitor_handle);
                        show_error_dialog(&message);
                    }
                    break;
                }
            });

            let ready_handle = app.handle().clone();
            std::thread::spawn(move || {
                let port = port_rx.recv_timeout(Duration::from_secs(20)).ok();
                let Some(port) = port else {
                    fatal_startup(
                        &ready_handle,
                        "Server aplikasi tidak merespons dalam 20 detik.",
                    );
                    return;
                };
                if let Some(state) = ready_handle.try_state::<ServerState>() {
                    *state.port.lock().unwrap() = Some(port);
                }
                set_splash_status(&ready_handle, "Preparing workspace...");
                log_startup(&format!("Backend mendengarkan di port {port}."));
                let ok = wait_for_server(port);
                if !ok {
                    fatal_startup(
                        &ready_handle,
                        "Server aplikasi tidak merespons dalam 15 detik.",
                    );
                    return;
                }
                let Some(window) = ready_handle.get_webview_window("main") else {
                    log_startup("Jendela utama tidak ditemukan.");
                    return;
                };
                let pending = ready_handle
                    .try_state::<ServerState>()
                    .and_then(|state| state.pending_route.lock().unwrap().take());
                
                
                let path = pending.unwrap_or_else(|| DEFAULT_ENTRY_ROUTE.to_string());
                let path = if path == "/" { DEFAULT_ENTRY_ROUTE.to_string() } else { path };
                let target = format!("http://tauri.localhost{path}");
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
                log_startup(&format!("Navigasi ke {target}; menunggu frontend siap."));

                
                
                
                let fallback_handle = ready_handle.clone();
                std::thread::spawn(move || {
                    for _ in 0..200 {
                        std::thread::sleep(Duration::from_millis(100));
                        let revealed = fallback_handle
                            .try_state::<ServerState>()
                            .map(|state| state.revealed.load(Ordering::SeqCst))
                            .unwrap_or(true);
                        if revealed {
                            return;
                        }
                    }
                    log_startup(
                        "Sinyal siap frontend tidak diterima dalam 20 detik; jendela utama ditampilkan.",
                    );
                    reveal_main_window(&fallback_handle);
                });
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "splash" {
                    
                    let revealed = window
                        .try_state::<ServerState>()
                        .map(|state| state.revealed.load(Ordering::SeqCst))
                        .unwrap_or(false);
                    if !revealed {
                        api.prevent_close();
                    }
                } else if window.label() == "main" {
                    if let Some(state) = window.try_state::<ServerState>() {
                        state.closing.store(true, Ordering::SeqCst);
                        stop_server(&state);
                    }
                }
            }
        });

    match builder.build(context) {
        Ok(app) => app.run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<ServerState>() {
                    state.closing.store(true, Ordering::SeqCst);
                    stop_server(&state);
                }
                log_startup("Aplikasi berhenti.");
            }
        }),
        Err(error) => {
            
            let message = format!("DERMA VE gagal dimulai: {error}");
            log_startup(&message);
            show_error_dialog(&message);
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    
    #[test]
    fn nonce_handoff_only_once_and_not_expired() {
        let dir = std::env::temp_dir().join(format!("dermave-nonce-{}", std::process::id()));
        std::env::set_var("LOCALAPPDATA", &dir);
        let _ = fs::remove_file(nonce_path());

        
        assert!(!consume_browser_nonce("apapun"));

        let nonce = create_browser_nonce().expect("nonce dibuat");
        assert!(!consume_browser_nonce("nonce-lain-yang-panjang-1234"));
        assert!(consume_browser_nonce(&nonce));
        
        assert!(!consume_browser_nonce(&nonce));

        
        let expired = create_browser_nonce().expect("nonce dibuat");
        let path = nonce_path();
        let record = serde_json::json!({ "nonce": expired, "exp": now_ms() - 1000 });
        fs::write(&path, record.to_string()).expect("tulis nonce");
        assert!(!consume_browser_nonce(&expired));

        let _ = fs::remove_dir_all(&dir);
    }
}
