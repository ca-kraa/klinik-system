use std::path::PathBuf;

fn main() {
    let target = std::env::var("TARGET").unwrap_or_default();
    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let binaries = manifest_dir.join("binaries");
    let exe_name = format!("dermave-server-{target}.exe");
    let plain_name = format!("dermave-server-{target}");
    let candidate = binaries.join(&exe_name);
    let server_bin = if candidate.exists() {
        candidate
    } else {
        binaries.join(&plain_name)
    };
    if !server_bin.exists() {
        panic!(
            "Binary server belum ada: {}. Jalankan `npm run build:sidecar` sebelum build Tauri.",
            server_bin.display()
        );
    }
    println!("cargo:rustc-env=DERMAVE_SERVER_BIN={}", server_bin.display());
    println!("cargo:rerun-if-changed={}", server_bin.display());
    // Daftarkan command aplikasi agar bisa dipanggil dari halaman remote
    // (http://127.0.0.1:<port>) lewat capability `remote`.
    let attributes = tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "app_ready",
            "save_pdf_file",
            "show_splash",
            "sidecar_port",
            "update_install_custom",
            "open_display_window",
            "open_browser_login",
            "reopen_browser_login",
            "cancel_browser_login",
            "desktop_session",
            "desktop_store_session",
            "desktop_device_id",
            "desktop_sign_out",
            "desktop_clear_cookies",
        ]),
    );
    tauri_build::try_build(attributes).expect("error while running tauri-build");
}
