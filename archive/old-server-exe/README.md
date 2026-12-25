# Arsip: Server EXE Lama

Folder ini menyimpan berkas mode server lama (Express-only `dermave.exe`) sebelum
aplikasi desktop Tauri. Jangan dipakai untuk instalasi baru; gunakan installer
Tauri di `src-tauri/target/release/bundle/`.

- `build/dermave.exe` / `build/dermave-root.exe`: salinan `dermave.exe` lama (tidak
  di-commit; file biner diabaikan git).
- `build/dist/`: frontend statis lama untuk mode server (tidak di-commit).
- `build-exe.sh`: skrip build lama berbasis pkg.
- `set-exe-icon.mjs`: skrip pemasang icon untuk EXE lama.
- `install-service.ps1`, `install-startup.ps1`: skrip auto-start Windows Service
  lama; tidak dipakai lagi karena Tauri diluncurkan dari shortcut.
