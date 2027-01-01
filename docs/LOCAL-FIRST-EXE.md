# Desktop App (Tauri) — Instalasi Lokal

Status: **aplikasi desktop Tauri v2 satu executable** (backend Express + SQLite
di-embed ke dalam `dermave.exe` dan diekstrak ke folder runtime lokal saat
mulai). Double-click ikon
**DERMA VE** membuka jendela aplikasi langsung (tanpa terminal, tanpa browser).
Data tetap di `%APPDATA%\DermaVe\data\` sehingga data dari mode server lama
langsung terbaca.

> Mode server EXE lama tidak dipakai lagi. Windows Service (`install-service.ps1`)
> tidak diperlukan karena aplikasi dibuka dari shortcut.

## 1. Arsitektur

```
DERMA VE (dermave.exe, Tauri Rust)            WebView2 (jendela native)
  ├─ embed backend server (satu executable)
  ├─ ekstrak ke %LOCALAPPDATA%\DermaVe\runtime\ saat mulai
  └─ jalankan server lokal  ──►  Express + SQLite (node:sqlite)
       ├─ frontend statis: <install>\dist
       ├─ data: %APPDATA%\DermaVe\data\dermave.db + media\
       └─ HTTP 127.0.0.1:<port> (default port 3000, naik otomatis bila sibuk)
```

Aplikasi langsung membuka `/staff-portal`: tanpa sesi tampil halaman login,
bila sesi masih aktif langsung ke workspace sesuai peran. Pembaruan aplikasi
memakai Tauri Updater (lihat `docs/AUTO-UPDATE.md`).

Saat dibuka, aplikasi menampilkan splash native kecil (360×220, tanpa bingkai,
selalu di atas) sampai frontend mengirim sinyal siap, lalu menutup splash dan
menampilkan jendela utama. Startup dan galat dicatat ke
`%LOCALAPPDATA%\DermaVe\startup.log`; galat fatal (sidecar/WebView2 gagal)
ditampilkan lewat dialog Windows. Peluncuran kedua memfokuskan jendela yang
sudah berjalan. Sidecar lama `dermave-server-*.exe` dihapus otomatis saat mulai
(prosesnya dihentikan lebih dulu) dan sidecar hasil build diberi icon DERMA VE.

- **Rust shell** (`src-tauri/src/main.rs`): menjalankan sidecar, membaca baris
  `LISTENING_PORT=<port>` dari stdout, menunggu `/api/ping` siap (maks. 15
  detik), lalu mengarahkan jendela ke `http://127.0.0.1:<port>/`. Jendela
  ditutup → sidecar dimatikan. Sidecar mati tak terduga → dialog error.
- **Sidecar Node** (`server/index.js`): Express, SQLite WAL, media filesystem,
  PDF Chrome/Edge headless, auth cookie HMAC stateless. Dibundel dengan esbuild
  + `@yao-pkg/pkg --sea` (Node 24) menjadi satu `.exe`, tanpa modul native.
- **Frontend**: Astro build (`dist/`) disalin ke folder instalasi dan disajikan
  sidecar; berkas yang sama juga di-embed Tauri untuk halaman awal.
- **Port**: `PORT` (default 3000). Bila terpakai, server mencoba 3001, 3002, …
  sampai 20 kali dan mencetak `LISTENING_PORT=<port>`.
- **WebView2**: memakai Microsoft Edge WebView2 yang sudah ada di Windows 11.
  Di Windows 10 yang belum punya WebView2, installer Tauri memasangnya.

## 2. Ikon & Shortcut

- Ikon aplikasi, installer, jendela, Start Menu, dan Desktop memakai logo
  DERMA VE (sumber `public/apple-touch-icon.png`, di-generate ke
  `src-tauri/icons/` lewat `npx tauri icon`).
- Installer membuat shortcut **DERMA VE** di Start Menu dan Desktop.

## 3. Build

Prasyarat build:

- Node.js 24+ dan npm
- Rust (`rustup`) + Cargo
- Toolchain C untuk Windows:
  - Standar: Visual Studio Build Tools (MSVC) + Windows SDK
  - Alternatif tanpa admin: Rust target `x86_64-pc-windows-gnu` + MinGW-w64
    (mis. w64devkit di `.tools/w64devkit/`)
- Git Bash di Windows
- Tauri CLI sudah ada di devDependencies (`@tauri-apps/cli`)

```bash
npm install
npm run tauri:build
```

Perintah `npm run tauri:build` menjalankan:
1. `npm run build` — build frontend Astro ke `dist/`
2. `npm run build:sidecar` — bundle `server/index.js` + dependensi ke
   `src-tauri/binaries/dermave-server-<target-triple>.exe`
3. `npx tauri build` — build Rust + bundle installer

Hasil:

- `src-tauri/target/release/bundle/msi/DERMA VE_1.0.0_x64_en-US.msi` (~44 MB)
- `src-tauri/target/release/bundle/nsis/DERMA VE_1.0.0_x64-setup.exe` (~31 MB)
- `src-tauri/target/release/dermave.exe` — executable untuk uji lokal

Catatan toolchain:

- Target triple sidecar mengikuti host `rustc` (`x86_64-pc-windows-msvc` pada
  mesin dengan MSVC; `x86_64-pc-windows-gnu` pada mesin GNU).
- Build GNU membutuhkan `libgcc_eh.a` di MinGW (w64devkit GCC 16 tidak
  menyediakannya; buat arsip kosong dengan `ar rcs .../libgcc_eh.a`).
- Build GNU tidak mendukung path yang mengandung spasi (windres). Pindahkan
  proyek ke path tanpa spasi (mis. `E:\\CakweTeam\\klinik-system`) sebelum
  menjalankan `npm run tauri:build`. Jangan gunakan `subst`.
- Build GNU menyertakan `WebView2Loader.dll` di folder instalasi; installer
  Tauri menyalinnya otomatis.

Menjalankan server tanpa GUI (mode pengembangan):

```bash
npm run build
npm run start:local        # http://localhost:3000 (LAN aktif seperti sebelumnya)
```

Mode `start:local` biasa tetap bind `0.0.0.0`; mode desktop (`DERMAVE_DESKTOP=1`)
default bind `127.0.0.1` sesuai pengaturan LAN.

## 4. Instalasi di PC klinik

1. Salin installer `.msi` atau `-setup.exe` ke PC klinik.
2. Double-click installer → ikuti wizard → selesai. NSIS memakai mode
   `currentUser` (tanpa UAC/admin).
3. Klik ikon **DERMA VE** di Desktop atau Start Menu → jendela aplikasi terbuka.
4. Login memakai Staff ID. Akun awal: `admin` / `admin`; aplikasi meminta ganti
   password saat login pertama.
5. Menu **Panggilan** membuka jendela kecil **Layar Panggilan** (920×600) di
   samping jendela utama. Jendela ini memakai sesi staf, jadi tidak meminta
   kode akses layar, dan ikut menerima panggilan baru secara otomatis (SSE).

Data tersimpan di `%APPDATA%\DermaVe\data\`:
- `dermave.db` + `dermave.db-wal`, `dermave.db-shm` (SQLite WAL)
- `media/` (foto, tanda tangan, berkas media lokal)
- `session-secret`, `pdf-owner-secret` (legacy; dimigrasikan ke Windows Credential Manager lalu file dihapus)

Data ini tidak dihapus saat update atau uninstall. Pada uninstall, pengguna ditanya apakah ingin menghapus data klinik lokal; default mempertahankan data.

## 5. Akses LAN (opsional, default mati)

- Default: sidecar bind `127.0.0.1` — hanya bisa dibuka dari komputer itu.
- Buka **Pengaturan → Akses Jaringan (LAN)** di workspace, aktifkan toggle
  **Izinkan akses dari perangkat lain di WiFi yang sama**.
- Status disimpan di tabel SQLite `ClinicSettings` (key `lan`). Server langsung
  bind ulang ke `0.0.0.0` tanpa restart aplikasi, dan menampilkan alamat LAN
  (mis. `http://192.168.18.17:3000`).
- Matikan toggle → server kembali bind `127.0.0.1`.
- Jika perangkat lain tidak bisa terhubung, izinkan port di Windows Firewall
  (PowerShell sebagai Admin):

```powershell
New-NetFirewallRule -DisplayName "DERMA VE" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
```

- Saat LAN aktif, siapa pun di jaringan yang sama dapat membuka halaman publik
  dan halaman login staf. Nyalakan hanya di jaringan tepercaya.

## 6. Update

1. Build installer baru (`npm run tauri:build`).
2. Jalankan installer baru di atas instalasi lama.
3. Data di `%APPDATA%\DermaVe\data\` tetap dipakai (tidak ada migrasi data).

## 7. Uninstall

**Settings → Apps → DERMA VE → Uninstall** (atau Control Panel). Folder data
`%APPDATA%\DermaVe\data\` tidak dihapus; hapus manual hanya bila data memang
ingin dibuang.

## 8. Backup & pemulihan

Skrip `scripts/backup.sh` dan `scripts/backup.bat` tetap dipakai untuk menyalin
`dermave.db` (termasuk WAL) dan folder `media/`. SQLite memakai
`journal_mode=WAL` + `synchronous=NORMAL` + `wal_autocheckpoint`, sehingga aman
untuk mati listrik mendadak.

## 9. Troubleshooting

- **Jendela kosong/putih**: tunggu 3–5 detik karena sidecar butuh ~2–3 detik
  untuk start. Jika tetap kosong, tutup lalu buka lagi; cek port 3000 tidak
  dipakai proses lain (server otomatis pindah ke 3001+).
- **"WebView2 tidak ditemukan"**: pasang Microsoft Edge WebView2 Runtime
  (Windows 11 sudah punya; Windows 10 diinstal otomatis oleh installer).
- **Antivirus memblokir**: exe tidak ditandatangani (unsigned); tambahkan
  pengecualian folder instalasi bila perlu.
- **PDF gagal**: pastikan Microsoft Edge atau Chrome terpasang. Chromium
  opsional di `%LOCALAPPDATA%\DermaVe\chromium\chrome.exe` atau env
  `PDF_CHROME_PATH`.
- **Upload gambar di desktop**: modul native `sharp` tidak tersedia di sidecar;
  byte asli JPG/PNG/WEBP disimpan dengan nama `.webp` dan `Content-Type`
  dideteksi dari isi berkas. Di server Node biasa (`npm run start:local`) `sharp`
  tetap dipakai dan mengonversi ke WebP.
- **Akses LAN dari HP/tablet gagal**: pastikan toggle LAN aktif, perangkat di
  WiFi yang sama, dan firewall mengizinkan port yang ditampilkan.
- **Data tidak muncul setelah install**: pastikan menjalankan aplikasi dengan
  akun Windows yang sama (data ada di `%APPDATA%\DermaVe\data\` akun tersebut).

## 10. Catatan keamanan

- Cloudflare production (`https://dermave.id`) tidak diubah oleh build desktop;
  `functions/api/*`, `wrangler.jsonc`, dan `astro.config.mjs` tidak disentuh.
- Tidak ada secret yang di-commit; file `.exe`, installer, `src-tauri/target/`,
  `src-tauri/binaries/`, `.tools/`, dan arsip build lama ada di `.gitignore`.
- Login sidecar memakai cookie HttpOnly HMAC stateless; `Secure` hanya aktif di
  HTTPS (false di HTTP lokal).
