# Konfigurasi Endpoint & Port — DERMA VE

Semua alamat yang bisa berubah dikumpulkan di dua berkas:

| Berkas | Isi |
| --- | --- |
| `src-tauri/config/endpoints.toml` | Daftar acuan endpoint & port (API, update, LAN chat). |
| `src-tauri/tauri.conf.json` | Nilai yang dipakai saat build: `plugins.updater` (`endpoints`, `pubkey`, `active`, `dialog`), `productName`, `version`, ukuran jendela. |

## Daftar Konfigurasi

| Kunci | Default | Dipakai oleh | Cara mengubah |
| --- | --- | --- | --- |
| `api_base_url` | `https://dermave.id/api` | Web (Cloudflare Pages) | Referensi operator; URL web mengikuti domain deploy. |
| `update_endpoint` | `https://dermave.id/updates/latest.json` | Server lokal + Tauri Updater | Diatur Super Admin dari **Pengaturan → Pembaruan Aplikasi** (SQLite). Samakan dengan `plugins.updater.endpoints[0]` di `src-tauri/tauri.conf.json` agar unduh/instal berjalan. |
| `update_api_secret`, `update_api_header`, `update_api_header_format`, `update_auto_check` | kosong / `Authorization` / `Bearer {{secret}}` / mati | Server lokal (`/api/local/app-config/update*`) | Diatur Super Admin di aplikasi desktop; secret disimpan terenkripsi di SQLite. |
| `update_pubkey` | kunci publik minisign | Tauri Updater | Ubah `plugins.updater.pubkey` di `src-tauri/tauri.conf.json` (samakan dengan isi `*.key.pub`). |
| `chat_udp_port` | `45454` | LAN chat (`server/chat.js`) | Konstanta `UDP_PORT` di `server/chat.js` + `endpoints.toml`. |
| `chat_ws_port` | `8090` | LAN chat (`server/chat.js`) | Konstanta `WS_PORT` di `server/chat.js` + `endpoints.toml`; naik otomatis bila port sibuk. |

Catatan:

- `endpoints.toml` adalah berkas acuan operator. Nilai yang benar-benar dibaca
  runtime ada di `src-tauri/tauri.conf.json` (updater) dan `server/chat.js`
  (port chat). Samakan keduanya saat mengubah endpoint.
- Kunci privat penandatangan update **tidak boleh** di-commit. Simpan di
  `.keys/tauri-updater.key` (diabaikan git) atau di CI/CD sebagai
  `TAURI_SIGNING_PRIVATE_KEY`.
- Port server lokal desktop dibaca dari env `PORT` (default `3000`, naik
  otomatis bila terpakai). Data tetap di `%APPDATA%\DermaVe\data\`.
