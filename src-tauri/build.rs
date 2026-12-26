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
    tauri_build::build()
}
