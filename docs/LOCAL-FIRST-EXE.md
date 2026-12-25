# Roadmap Local-First EXE — DERMA VE

Status: **rencana (belum diimplementasikan)**. Dokumen ini menyimpan rancangan
aplikasi desktop local-first untuk praktik agar sesi berikutnya punya konteks
lengkap. Tidak ada kode local-first yang ditambahkan pada tugas ini.

## 1. Tujuan

Bangun satu aplikasi `.exe` yang berjalan di komputer utama klinik (Windows):

- Semua data klinik tersimpan lokal di komputer utama dan selamat saat listrik
  padam.
- Perangkat lain di WiFi/LAN yang sama (HP, tablet, laptop) membuka aplikasi
  lewat browser.
- Cloudflare Pages + D1 + R2 tetap bisa dipakai sebagai cadangan/fallback
  (opsional, ditunda).

## 2. Arsitektur

```text
┌─────────────────────────────────────────────────────────────┐
│  KOMPUTER UTAMA KLINIK (Windows)                            │
│                                                             │
│  ┌──────────────────────────────────────────────────┐       │
│  │  dermave.exe                                     │       │
│  │  - Menyajikan frontend Astro (dist/ statis)     │       │
│  │  - API lokal (port dari functions/api)          │       │
│  │  - SQLite: data/dermave.db (mode WAL)           │       │
│  │  - Media: data/media/ (foto, resep, tanda tgn)  │       │
│  │  - Listen: 0.0.0.0:3000                         │       │
│  └──────────────────────────────────────────────────┘       │
│                                                             │
│  Buka di browser PC ini: http://localhost:3000              │
└─────────────────────────────────────────────────────────────┘
        │
        │  WiFi / LAN yang sama
        ▼
   HP / Tablet / Laptop lain → http://192.168.1.100:3000
```

Catatan implementasi saat ini: API produksi ada di `functions/api/[[path]].js`
(Pages Functions) dengan binding D1 (`DB`), R2 (`MEDIA_BUCKET`), dan Browser
Rendering (`BROWSER`). Versi lokal Express ada di `server/` dan `server.js`.
Keduanya menjadi sumber kode yang diport ke server lokal `.exe`.

## 3. Pilihan teknologi

### Opsi A — Node.js + pkg + SQLite (paling mudah)

- Reuse API JS yang sudah ada (port `functions/api/[[path]].js` atau `server/api.js`
  ke Express lokal).
- `pkg` atau `nexe` mengompilasi Node menjadi satu `.exe`.
- SQLite via `better-sqlite3`.
- Menyajikan folder hasil build Astro (`dist/`).
- Ukuran `.exe`: sekitar 50–80 MB.
- Tidak perlu Node runtime di komputer target.

**Kelebihan:** paling cepat karena kode API sudah JavaScript; logika validasi
dan format data bisa dipakai ulang. **Kekurangan:** ukuran besar, build `pkg`
kadang rewel untuk modul native (`better-sqlite3`, `sharp`), butuh effort
membundel aset.

### Opsi B — Rust + Axum + SQLite (paling baik jangka panjang)

- Tulis ulang API di Rust (Axum).
- SQLite via `rusqlite` atau `sqlx`.
- Ukuran `.exe`: sekitar 20–30 MB.
- Tanpa runtime dependency, cepat, stabil.

**Kelebihan:** binary kecil, performa tinggi, tidak butuh Node. **Kekurangan:**
rewrite seluruh endpoint dari JS ke Rust (effort besar, risiko paritas
validasi).

### Opsi C — Tauri (pengalaman aplikasi desktop)

- Jendela native (mirip Slack/VS Code).
- Backend Rust + frontend web.
- Akses LAN tetap butuh sidecar HTTP server.
- Ukuran `.exe`: sekitar 10–20 MB.

**Kelebihan:** UX desktop paling rapi dan kecil. **Kekurangan:** effort paling
tinggi; akses LAN dari HP/tablet tetap perlu server HTTP terpisah.

## 4. Checklist migrasi

- [ ] Port handler `functions/api/[[path]].js` ke server lokal (Express atau Rust).
- [ ] Ganti D1 dengan SQLite (skema sama: `ClinicState`, `ClinicAudit`, `Staff`,
      `StaffSession`, dst.; pertimbangkan tetap memakai dokumen `ClinicState`
      atau memindah ke tabel relasional).
- [ ] Ganti R2 dengan filesystem lokal (`data/media/`) untuk foto klinis, foto
      resep, dan avatar.
- [ ] Embed hasil build Astro (`dist/`) ke dalam paket aplikasi.
- [ ] Dengarkan di `0.0.0.0:3000` agar bisa diakses dari LAN.
- [ ] Tambah aturan Windows Firewall untuk port 3000 (inbound).
- [ ] Set IP statis atau DHCP reservation untuk komputer utama di router.
- [ ] Auto-start `dermave.exe` (shortcut Startup Windows atau Windows Service
      lewat `nssm`).
- [ ] Skrip backup: salin `data/dermave.db` harian ke drive eksternal.
- [ ] Aktifkan SQLite WAL mode (`PRAGMA journal_mode=WAL`) untuk pemulihan
      setelah listrik padam.
- [ ] Port endpoint PDF (Browser Rendering di Cloudflare) ke Chrome headless
      lokal (pola `server/pdf.js` sudah ada).
- [ ] Opsional: sinkronisasi ke Cloudflare D1/R2 saat online.

## 5. Catatan penting

- **Listrik padam:** SQLite mode WAL memulihkan transaksi yang sudah commit saat
  aplikasi dijalankan lagi. Data tidak hilang.
- **Akses LAN:** perangkat lain di WiFi yang sama cukup membuka
  `http://<IP-komputer-utama>:3000` di browser. Tidak perlu internet.
- **HTTPS lokal:** pertimbangkan sertifikat self-signed untuk LAN. Ini opsional,
  tetapi disarankan agar cookie `Secure` dan keamanan sesi tetap berjalan.
- **Backup wajib:** jangan andalkan satu berkas saja; salin database harian ke
  drive eksternal atau lokasi lain.
- **Migrasi bertahap:** jangan hapus deployment Cloudflare sampai versi
  local-first stabil dan sudah diuji dengan data nyata.
- **Jangan commit sisa data:** `data/`, `.data/`, `.exe`, dan media tidak boleh
  masuk git.
