# Auto-Update Aplikasi Desktop DERMA VE

Aplikasi desktop memakai `tauri-plugin-updater` (Tauri v2) dan tombol
**Cek Pembaruan** di **Pengaturan → Pembaruan Aplikasi**.

## 1. Kunci Penandatangan (sekali saja)

```bash
npx tauri signer generate --ci -w .keys/tauri-updater.key
```

- Kunci privat: `.keys/tauri-updater.key` — **jangan di-commit** (sudah masuk
  `.gitignore`). Simpan cadangan di penyimpanan aman.
- Kunci publik: `.keys/tauri-updater.key.pub` — salin isinya ke
  `plugins.updater.pubkey` di `src-tauri/tauri.conf.json`.

Kunci yang sudah dibuat untuk repo ini ada di `.keys/` (lokal, tidak di-commit).

## 2. Konfigurasi Update (SQLite, Super Admin, desktop saja)

Endpoint, secret, header, dan opsi cek otomatis disimpan di tabel SQLite
`ClinicSettings` (key `update_*`) di `%APPDATA%\DermaVe\data\dermave.db`.
Super Admin mengubahnya dari **Pengaturan → Pembaruan Aplikasi** di aplikasi
desktop:

- Endpoint manifest (`latest.json`)
- Secret API (disimpan terenkripsi AES-256-GCM dengan kunci turunan
  `session-secret`; tidak pernah dikirim balik ke frontend)
- Header (`Authorization` / `X-API-Key` / kustom) dan format (`Bearer {{secret}}`)
- Cek pembaruan otomatis saat aplikasi dibuka

Endpoint dan secret juga dipakai server lokal untuk `POST
/api/local/app-config/update/check`. Endpoint ini hanya bisa diakses Super Admin
lewat aplikasi desktop (`X-Derma-App: tauri-desktop`); role lain dan web
mendapat `403`.

`plugins.updater.endpoints` di `src-tauri/tauri.conf.json` tetap dipakai plugin
Tauri sebagai endpoint unduh/instal. Samakan endpoint di SQLite dengan endpoint
fallback itu (`https://dermave.id/updates/latest.json`) agar **Unduh & Pasang**
berhasil. Lihat juga `docs/CONFIG.md`.

## 3. Menerbitkan Rilis

1. Naikkan versi di `src-tauri/tauri.conf.json` dan `src-tauri/Cargo.toml`
   (mis. `1.0.0` → `1.1.0`), lalu `npm run build`.
2. Set kunci privat saat build agar Tauri membuat tanda tangan update:

   ```bash
   export TAURI_SIGNING_PRIVATE_KEY="$(cat .keys/tauri-updater.key)"
   export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""   # kosong bila tanpa password
   npx tauri build --config '{"bundle":{"createUpdaterArtifacts":true}}'
   ```

   Hasil tanda tangan ada di samping installer:
   `src-tauri/target/release/bundle/nsis/*.exe.sig`.
3. Buat `latest.json`:

   ```json
   {
     "version": "1.1.0",
     "notes": "Perbaikan bug + fitur baru",
     "pub_date": "2026-01-01T00:00:00Z",
     "platforms": {
       "windows-x86_64": {
         "signature": "<isi file .sig>",
         "url": "https://dermave.id/updates/CAKWE%20TEAM_1.1.0_x64-setup.exe"
       }
     }
   }
   ```

4. Unggah installer `.exe` dan `latest.json` ke `https://dermave.id/updates/`.
5. Aplikasi lama akan menerima versi baru saat pengguna menekan
   **Cek Pembaruan** → **Unduh & Pasang**.

## 4. Menguji Alur Update

1. Build versi `1.0.0`, pasang, lalu buka aplikasi.
2. Naikkan versi jadi `1.0.1`, siapkan `latest.json` + installer bertanda
   tangan di server lokal (mis. `npx serve public-updates`).
3. Ubah sementara `plugins.updater.endpoints` ke `http://127.0.0.1:3000/latest.json`,
   build ulang versi `1.0.0`, lalu tekan **Cek Pembaruan**.
4. Alur harus menampilkan versi baru, catatan rilis, progress unduh, lalu
   memulai ulang aplikasi ke versi baru.

## 5. Rollback

Terbitkan kembali `latest.json` dengan versi lama dan URL installer lama
(`version` harus lebih tinggi dari versi terpasang agar dianggap update).
Untuk paksa turun versi, unggah installer versi target secara manual.

## 6. Catatan Keamanan

- Jangan pernah commit `.keys/tauri-updater.key` atau menaruhnya di repo.
- Paket update tanpa tanda tangan valid akan ditolak Tauri.
- Tombol **Cek Pembaruan** hanya muncul di aplikasi desktop; di web tampil
  pesan "hanya tersedia di aplikasi desktop".
