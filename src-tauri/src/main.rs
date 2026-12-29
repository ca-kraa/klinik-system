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

/// Backend Express + SQLite dibundel ke dalam satu executable. Saat mulai,
/// binary diekstrak ke folder runtime lokal (versi-hash) lalu dijalankan.
static EMBEDDED_SERVER: &[u8] = include_bytes!(env!("DERMAVE_SERVER_BIN"));

const DEFAULT_ENTRY_ROUTE: &str = "/staff-portal";
/// Alamat web produksi (Cloudflare Pages + D1 `klinik-db`). Login lewat
/// browser dibuka di alamat ini agar token diterbitkan backend produksi.
const WEB_BASE_URL: &str = "https://dermave.id";

/// Guard agar callback login browser yang sama tidak diproses dua kali
/// (single-instance + plugin deep-link sama-sama menerima URL).
static LAST_AUTH_STATE: Mutex<Option<String>> = Mutex::new(None);

struct ServerState {
    child: Mutex<Option<Child>>,
    closing: AtomicBool,
    ready: AtomicBool,
    pending_route: Mutex<Option<String>>,
    port: Mutex<Option<u16>>,
    /// Jendela utama sudah ditampilkan (splash sudah ditutup).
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

/// Folder aplikasi di `%LOCALAPPDATA%\DermaVe` (log mulai & runtime).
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

/// Catat kejadian startup ke `%LOCALAPPDATA%\DermaVe\startup.log`.
fn log_startup(message: &str) {
    let path = app_local_dir().join("startup.log");
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    // Batasi ukuran log agar tidak terus membesar.
    if fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0) > 1_000_000 {
        let _ = fs::remove_file(&path);
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let line = format!("[{}] {}\n", now_ms(), message);
        let _ = file.write_all(line.as_bytes());
    }
}

/// Dialog galat Windows native. Dipakai saat WebView/sidecar gagal dimulai,
/// ketika jendela aplikasi belum bisa tampil.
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
    // MB_OK | MB_ICONERROR | MB_TOPMOST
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

/// Hentikan proses berdasarkan nama image (Windows). Dipakai untuk membersihkan
/// sidecar lama yang tertinggal saat aplikasi ditutup paksa.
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

/// Jendela splash native kecil (360x220) di tengah layar.
fn create_splash(app: &tauri::AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    WebviewWindowBuilder::new(app, "splash", WebviewUrl::App("splash.html".into()))
        .title("DERMA VE")
        .inner_size(360.0, 220.0)
        .resizable(false)
        .decorations(false)
        .transparent(false)
        // Jangan tampilkan jendela sebelum HTML selesai paint: cegah kedipan
        // kotak hitam default WebView2. splash.html memanggil `show_splash`
        // setelah DOMContentLoaded + frame pertama siap.
        .visible(false)
        // Warna solid agar frame awal pun sudah warm ivory, bukan hitam.
        .background_color(tauri::window::Color(250, 248, 245, 255))
        .center()
        .always_on_top(true)
        .skip_taskbar(true)
        .build()
}

/// Tampilkan jendela splash yang dibuat tersembunyi setelah kontennya siap.
#[tauri::command]
fn show_splash(app: tauri::AppHandle) {
    if let Some(splash) = app.get_webview_window("splash") {
        if splash.show().is_ok() {
            log_startup("Splash ditampilkan.");
        }
        let _ = splash.set_focus();
    }
}

/// Perbarui teks status pada jendela splash.
fn set_splash_status(app: &tauri::AppHandle, text: &str) {
    if let Some(splash) = app.get_webview_window("splash") {
        let script = format!(
            "(() => {{ const el = document.getElementById('dv-status'); if (el) el.textContent = {}; const bar = document.getElementById('dv-progress'); if (bar) bar.classList.add('dv-progress-active'); }})()",
            serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string())
        );
        let _ = splash.eval(&script);
    }
}

/// Tutup splash lalu tampilkan jendela utama di depan. Aman dipanggil berulang.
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

/// Galat fatal sebelum jendela siap: tulis log, tampilkan dialog, lalu keluar.
fn fatal_startup(app: &tauri::AppHandle, message: &str) {
    log_startup(&format!("GALAT FATAL: {message}"));
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
    show_error_dialog(message);
    app.exit(1);
}

/// Fokus ke jendela yang sudah ada saat aplikasi diluncurkan lagi.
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

/// Sinyal dari frontend bahwa halaman siap dirender: tutup splash dan tampilkan
/// jendela utama. Sinyal dari halaman awal sebelum server lokal siap diabaikan,
/// karena jendela utama masih akan diarahkan ke server lokal.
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
    // Hindari pemrosesan ganda untuk URL callback yang sama.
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
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
    // Beri tahu frontend bahwa callback login browser telah diterima. Frontend
    // tetap memverifikasi token sendiri agar status/error terlihat jelas.
    let _ = app.emit("desktop-auth", accepted);
    true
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
    app_local_dir().join("runtime")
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

/// Hentikan sidecar lama yang tertinggal (mis. setelah aplikasi ditutup paksa)
/// lalu hapus semua `dermave-server-*` kecuali versi yang sedang dipakai.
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

/// Bersihkan semua proses sidecar yang masih berjalan sebelum aplikasi mulai.
fn kill_lingering_sidecars() {
    #[cfg(windows)]
    {
        // Wildcard menutup proses yang file exe-nya sudah terhapus.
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

/// Ekstrak backend dari executable (sekali per versi build) dan kembalikan path-nya.
/// Versi lama `dermave-server-*.exe` langsung dihapus agar tidak menumpuk.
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
            // Windows: berkas lama mungkin masih terkunci oleh instance sebelumnya.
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

/// Buka halaman login di browser sistem lewat plugin opener. Staf masuk di
/// sana, lalu browser mengalihkan ke `dermave://auth?token=...` dan aplikasi
/// menerima sesinya.
#[tauri::command]
fn open_browser_login(app: tauri::AppHandle) -> Result<(), String> {
    // Nonce sekali pakai (5 menit) + Device ID: deep link balik hanya diterima
    // bila membawa nonce yang sama dan dari perangkat ini.
    let state = create_browser_nonce()?;
    let device = device_id()?;
    let url = format!(
        "{WEB_BASE_URL}/staff-portal?from=desktop&state={state}&device={device}"
    );
    match app.opener().open_url(url.clone(), None::<&str>) {
        Ok(()) => {
            log_startup(&format!("Browser dibuka untuk login: {url}"));
            Ok(())
        }
        Err(error) => {
            let message = format!("Browser gagal dibuka: {error}");
            log_startup(&message);
            Err(message)
        }
    }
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

/// Simpan token sesi desktop (hasil login ke backend produksi) ke Windows
/// Credential Manager. Mengembalikan token + Device ID untuk dipakai frontend.
#[tauri::command]
fn desktop_store_session(token: String) -> Result<serde_json::Value, String> {
    let clean = safe_token(&token).ok_or_else(|| "Token sesi tidak valid.".to_string())?;
    let device = device_id()?;
    store_session_token(&clean)?;
    Ok(serde_json::json!({ "token": clean, "deviceId": device }))
}

/// Device ID pemasangan aplikasi (dipakai sebagai header X-Derma-Device).
#[tauri::command]
fn desktop_device_id() -> Result<serde_json::Value, String> {
    let device = device_id()?;
    Ok(serde_json::json!({ "deviceId": device }))
}

/// Hapus cookie dan data browsing WebView2 (dipanggil saat Keluar).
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
        kill_pid_tree(child.id());
        let _ = child.kill();
        let _ = child.wait();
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
            focus_existing_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Jangan pulihkan status "visible": jendela harus tetap tersembunyi
        // sampai server lokal siap dan frontend mengirim sinyal siap, supaya
        // halaman bawaan (landing) tidak sempat tampil di aplikasi desktop.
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
            show_splash,
            update_install_custom,
            open_display_window,
            open_browser_login,
            desktop_session,
            desktop_store_session,
            desktop_device_id,
            desktop_sign_out,
            desktop_clear_cookies
        ])
        .setup(|app| {
            let handle = app.handle().clone();

            // Splash native tampil segera saat aplikasi dibuka.
            if let Err(error) = create_splash(&handle) {
                log_startup(&format!("Jendela splash gagal dibuat: {error}"));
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

            // Bersihkan sidecar lama yang tertinggal sebelum ekstrak versi baru.
            kill_lingering_sidecars();

            let server_bin = match ensure_server_binary() {
                Ok(bin) => bin,
                Err(message) => {
                    fatal_startup(&handle, &message);
                    return Ok(());
                }
            };
            log_startup(&format!("Backend siap: {}", server_bin.display()));

            let (child, port_rx) = match spawn_server(&server_bin, &dist) {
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

            // Pantau backend: bila berhenti tak terduga, tulis log dan dialog.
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
                log_startup(&format!("Navigasi ke {target}; menunggu frontend siap."));

                // Cadangan: bila frontend tidak pernah mengirim sinyal siap,
                // tampilkan jendela utama setelah 20 detik agar aplikasi tidak
                // tersembunyi selamanya.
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
                    // Splash tidak boleh ditutup manual sebelum jendela utama siap.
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
            // WebView2 gagal dibuat / konfigurasi rusak: jangan keluar diam-diam.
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
