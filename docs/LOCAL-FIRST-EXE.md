# Local-First EXE — DERMA VE

Status: **diimplementasikan (server lokal + `dermave.exe`)**. Aplikasi lokal
memakai ulang API Express di `server/` dan frontend hasil build Astro (`dist/`),
dengan penyimpanan SQLite lokal. Cloudflare Pages + D1 + R2 tetap menjadi
deployment online terpisah (data tidak disinkronkan otomatis).

## 1. Tujuan

Bangun satu aplikasi `.exe` yang berjalan di komputer utama klinik (Windows):

- Semua data klinik tersimpan lokal di komputer utama dan selamat saat listrik
  padam.
- Perangkat lain di WiFi/LAN yang sama (HP, tablet, laptop) membuka aplikasi
  lewat browser: `http://<IP-komputer-utama>:3000`.
- Cloudflare (`https://dermave.id`) tetap bisa dipakai sebagai cadangan/online
  (data terpisah, belum ada sinkronisasi).

## 2. Arsitektur

```text
┌─────────────────────────────────────────────────────────────┐
│  KOMPUTER UTAMA KLINIK (Windows)                            │
│                                                             │
│  ┌──────────────────────────────────────────────────┐       │
│  │  dermave.exe  (Node 24 + Express)                │       │
│  │  - Menyajikan frontend Astro (dist/ statis)     │       │
│  │  - API lokal (server/api.js, sama dengan server) │       │
│  │  - SQLite: %APPDATA%\DermaVe\data\dermave.db    │       │
│  │    (mode WAL)                                    │       │
│  │  - Media: %APPDATA%\DermaVe\data\media\          │       │
│  │  - Auth: cookie HMAC stateless (dv_session)      │       │
│  │  - Listen: 0.0.0.0:3000                          │       │
│  └──────────────────────────────────────────────────┘       │
│                                                             │
│  Buka di browser PC ini: http://localhost:3000              │
└─────────────────────────────────────────────────────────────┘
        │
        │  WiFi / LAN yang sama
        ▼
   HP / Tablet / Laptop lain → http://192.168.1.100:3000
```

Berkas utama:

| Berkas | Fungsi |
| --- | --- |
| `server/index.js` | Entry point lokal (Express, static `dist/`, LAN, graceful shutdown) |
| `server/sqlite-store.js` | SQLite `ClinicState` + `ClinicAudit`, WAL mode |
| `server/local-auth.js` | Cookie sesi/refresh/display HMAC stateless |
| `server/local-image.js` | Konversi gambar via `sharp`; fallback validasi byte di `.exe` |
| `server/r2.js` | Mode lokal `LOCAL_MEDIA_DIR` untuk media di filesystem |
| `server/pdf.js` | PDF vector via Chrome/Edge headless + kunci izin qpdf |
| `scripts/build-exe.sh` | Build frontend + bundle server + `pkg` → `build/dermave.exe` |
| `scripts/set-exe-icon.mjs` | Pasang icon logo DERMA VE (dari favicon) ke `dermave.exe` |
| `scripts/setup-firewall.ps1` | Aturan Windows Firewall port 3000 |
| `scripts/install-service.ps1` | Windows Service auto-start via `nssm` |
| `scripts/install-startup.ps1` | Alternatif shortcut folder Startup |
| `scripts/backup.sh` / `scripts/backup.bat` | Backup `dermave.db` + media |

### Catatan implementasi (beda dari rencana awal)

- **SQLite memakai `node:sqlite` bawaan Node 24**, bukan `better-sqlite3` sebagai
  modul native. Tujuannya agar `.exe` tidak bergantung pada binary native yang
  sulit dikemas `pkg`.
- **`dist/` tidak dibundel ke `.exe`**; folder `dist/` disalin di sebelah
  `dermave.exe` (sudah disiapkan di folder `build/`).
- **PDF memakai Chrome/Edge yang terpasang** di PC (Windows 10/11 sudah punya
  Microsoft Edge). Chromium opsional bisa diletakkan di
  `%LOCALAPPDATA%\DermaVe\chromium\chrome.exe`, atau atur env `PDF_CHROME_PATH`.
  Tidak ada unduhan Chromium otomatis saat pertama dijalankan.
- **Upload gambar di dalam `.exe`** tidak mengonversi ke WebP (modul native
  `sharp` tidak tersedia di paket `pkg`). Byte asli JPG/PNG/WEBP disimpan dengan
  nama `.webp`; `Content-Type` dideteksi dari isi berkas. Di server Node biasa
  (`npm run start:local`) `sharp` tetap dipakai dan mengonversi ke WebP.
- **Ukuran `.exe`** sekitar 130 MB (runtime Node 24 + dependensi).

## 3. Build

Prasyarat: Node.js 24+, npm, dan Git Bash (di Windows).

```bash
npm install
bash scripts/build-exe.sh
```

Hasil:

- `build/dermave.exe`
- `build/dist/` (frontend Astro)
- `build/scripts/` (script firewall/auto-start/backup)

Langkah manual yang sama:

```bash
npm run build
npx esbuild server/index.js --bundle --platform=node --format=cjs \
  --target=node24 --packages=external --outfile=build/server.cjs
npx @yao-pkg/pkg build/server.cjs --targets node24-win-x64 \
  --output dermave.exe --public
node scripts/set-exe-icon.mjs dermave.exe
```

Icon aplikasi memakai logo yang sama dengan favicon (`public/favicon-*.png` dan
`public/apple-touch-icon.png`), dipasang ke resource icon Windows dalam ukuran
16, 24, 32, 48, 64, 128, dan 256 px.

Untuk menjalankan server tanpa `.exe` (mode pengembangan lokal):

```bash
npm run build
npm run start:local        # http://localhost:3000
```

Variabel env opsional: `PORT` (default 3000), `HOST` (default `0.0.0.0`),
`DERMAVE_DATA_DIR` (default `%APPDATA%\DermaVe\data`), `SESSION_SECRET`,
`PDF_CHROME_PATH`.

## 4. Instalasi di PC klinik

1. Salin seluruh isi folder `build/` (`dermave.exe`, `dist/`, `scripts/`) ke
   `C:\DermaVe\`.
2. (Disarankan) Jalankan PowerShell **as Administrator**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\DermaVe\scripts\setup-firewall.ps1
   ```
3. Pasang auto-start. Pilih salah satu:
   - **Windows Service (disarankan)**: unduh `nssm.exe` dari
     <https://nssm.cc/download>, taruh di `C:\DermaVe\scripts\`, lalu:
     ```powershell
     powershell -ExecutionPolicy Bypass -File C:\DermaVe\scripts\install-service.ps1
     ```
   - **Shortcut Startup** (tanpa nssm, jalan setelah user login):
     ```powershell
     powershell -ExecutionPolicy Bypass -File C:\DermaVe\scripts\install-startup.ps1
     ```
   - **Manual**: klik dua kali `dermave.exe`.
4. Buka `http://localhost:3000` di browser PC utama.
5. Login `admin` / `admin`, lalu ganti password saat diminta onboarding.
6. Catat alamat LAN yang tampil di jendela/log (mis.
   `http://192.168.1.100:3000`) dan bagikan ke staf. Disarankan memberi IP
   statis/DHCP reservation untuk PC utama di router.

Data tersimpan di `%APPDATA%\DermaVe\data\`:

- `dermave.db` (+ `dermave.db-wal`, `dermave.db-shm`)
- `media/` (`resep/`, `avatars/`)
- `session-secret` (kunci HMAC, dibuat otomatis; jangan dibagikan)
- `api-keys.json`, `pdf-owner-secret`

## 5. Backup & restore

Backup manual:

```bat
scripts\backup.bat D:\Backups\DermaVe
```

atau di Git Bash:

```bash
bash scripts/backup.sh /d/Backups/DermaVe
```

Script menyalin `dermave.db`, `dermave.db-wal`, `dermave.db-shm`, `media/`, dan
`session-secret` ke folder bercap waktu. Jadwalkan harian (mis. jam 23:00) lewat
Windows Task Scheduler:

```bat
schtasks /Create /TN "Backup DermaVe" /TR "C:\DermaVe\scripts\backup.bat D:\Backups\DermaVe" /SC DAILY /ST 23:00 /RU SYSTEM
```

Restore: hentikan service/aplikasi, salin isi folder backup kembali ke
`%APPDATA%\DermaVe\data\`, lalu jalankan lagi `dermave.exe`.

## 6. Pemulihan setelah listrik padam

- Database dibuka dengan `PRAGMA journal_mode=WAL`,
  `PRAGMA synchronous=NORMAL`, `PRAGMA wal_autocheckpoint=1000`.
- Transaksi yang sudah commit tersimpan di file WAL dan dipulihkan otomatis
  saat SQLite dibuka lagi.
- `dermave.exe` menangani `SIGINT`/`SIGTERM` dengan menutup server dan
  melakukan checkpoint WAL sebelum keluar.

## 7. Update aplikasi

1. Hentikan service (`nssm stop DermaVeLocal`) atau tutup `dermave.exe`.
2. Ganti `dermave.exe`, `dist/`, dan `scripts/` dengan versi baru.
3. Jangan hapus `%APPDATA%\DermaVe\data\` (data & kunci sesi).
4. Jalankan lagi service/aplikasi.

## 8. Troubleshooting

- **Port 3000 sudah dipakai**: jalankan dengan env `PORT=3001`, atau hentikan
  proses lain yang memakai port 3000 (`netstat -ano | findstr :3000`).
- **Tidak bisa dibuka dari HP/tablet**: pastikan `dermave.exe` dan perangkat
  ada di WiFi yang sama, firewall mengizinkan TCP 3000
  (`setup-firewall.ps1`), dan IP LAN benar (tampil di log startup).
- **`.exe` tidak mau start**: jalankan dari Command Prompt agar pesan error
  terlihat; pastikan folder `dist/` ada di sebelah `dermave.exe`; pastikan
  Windows tidak memblokir berkas (Properties → Unblock).
- **PDF gagal dibuat**: pastikan Chrome atau Edge terpasang, atau set
  `PDF_CHROME_PATH` ke `chrome.exe`/`msedge.exe`. Chromium lokal opsional di
  `%LOCALAPPDATA%\DermaVe\chromium\chrome.exe`.
- **Login gagal setelah ganti password**: cookie sesi baru sudah dikeluarkan
  oleh endpoint ganti password; muat ulang halaman. Bila masih gagal, hapus
  cookie `dv_session`/`dv_refresh` situs lokal lalu login ulang.
- **Lupa password admin**: hapus `%APPDATA%\DermaVe\data\dermave.db` hanya bila
  data boleh hilang; seed baru akan membuat `admin`/`admin`. Untuk data asli,
  restore dari backup.

## 9. Batasan saat ini

- Tidak ada sinkronisasi otomatis antara data lokal dan Cloudflare D1/R2.
- SSE real-time tersedia di server lokal; klien tetap punya polling cadangan.
- Migrasi data dari D1 ke SQLite lokal belum disediakan.
- Cetak/PDF di `.exe` butuh Chrome/Edge terpasang di PC.
