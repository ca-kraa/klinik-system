# Cloudflare — Setup dan Audit Kesiapan

Status: **sudah di-deploy dengan API Pages Functions (sementara)** ke project
`klinik-system` (https://dermave.id). Domain produksi `dermave.id` sudah
dipakai; origin default (`robots.txt`, `sitemap.xml`, `llms.txt`) diarahkan ke
`https://dermave.id`.

Yang berjalan di produksi:

- `functions/api/[[path]].js` — API pengganti `server/` untuk Pages Functions.
  Login/logout/refresh (cookie HttpOnly bertanda tangan `SESSION_SECRET`), state
  per peran, pasien, booking, rekam medis, resep, tagihan + pembayaran, panggilan
  antrean, stok, layanan, pengaturan, upload/media R2, log transaksi, riwayat
  terapis, audit.
- D1 `klinik-db` — binding `DB`. State disimpan sebagai satu dokumen JSON di tabel
  `ClinicState` (migrasi `prisma/d1/0002_state_doc.sql`), audit di `ClinicAudit`
  (`0003_audit.sql`). Tabel Prisma `0001_init.sql` juga sudah diterapkan.
- R2 `klinik-media` — binding `MEDIA_BUCKET`; upload foto resep/avatar, media
  hanya bisa dibaca staf, ada `X-Robots-Tag: noindex, nofollow, noarchive`.

Keterbatasan sementara (belum setara `server/`):

- PDF vector (`/api/pdf/*`) memakai Cloudflare Browser Rendering (binding
  `BROWSER` di `wrangler.jsonc`). Tanpa binding/paket Workers Paid endpoint
  membalas 503. Penguncian izin edit qpdf belum berjalan di Workers.
- SSE `/api/events` tidak ada; klien memakai polling tiap 4 detik.
- Rate limit hanya di memori isolate (bukan D1/KV).
- Validasi beberapa endpoint lebih ringkas daripada `server/api.js`.
- Akun `admin`/`admin` masih wajib ganti password saat login pertama.

Dokumen ini menjelaskan apa yang sudah dipasang, apa yang aman untuk sekarang,
dan apa yang masih memblokir pemakaian produksi.

## 1. Yang sudah dikonfigurasi

| Berkas | Fungsi |
| --- | --- |
| `wrangler.jsonc` | Proyek Pages `klinik-system`, output `dist/`, binding D1 `DB` (`klinik-db`), R2 `MEDIA_BUCKET` (`klinik-media`), dan Browser Rendering `BROWSER` |
| `public/_headers` | Header keamanan (CSP, HSTS, X-Frame-Options, dll.) dan aturan cache untuk Pages |
| `public/_redirects` | Rewrite `/booking/tiket/:token` → `/booking/tiket/` agar tiket dengan token tetap bisa dibuka |
| `src/pages/404.astro` | `dist/404.html`; tanpa ini Pages menyajikan `index.html` dengan status 200 untuk URL tak dikenal |
| `src/pages/[code].astro` | Halaman error 4xx/5xx lain (400, 401, 403, 405, 408, 409, 413, 415, 422, 429, 500, 501, 502, 503, 504) |
| `package.json` | `npm run cf:dev` dan `npm run cf:deploy` (keduanya butuh Wrangler) |
| `prisma/d1/0001_init.sql` | Skema D1 (belum diterapkan ke database mana pun) |

Wrangler terpasang sebagai devDependency. Tidak ada akun, project, database,
atau deployment yang dibuat oleh setup ini.

## 2. Status fitur bila hanya di-deploy sebagai situs statis

| Fitur | Status di Pages statis | Catatan |
| --- | --- | --- |
| Beranda, profil dokter, info klinik | Berjalan | Murni statis |
| Booking online & tiket | Berjalan per perangkat | Data masuk `localStorage`; API ketersediaan gagal lalu memakai slot lokal |
| Cek status booking | Berjalan per perangkat | Membaca `localStorage` |
| Login staf | **Tidak berjalan** | `POST /api/auth/login` tidak ada; muncul "Server tidak terjangkau" |
| Workspace register/dokter/apoteker | **Tidak berjalan** | Bergantung pada sesi dari login |
| Sinkronisasi antar perangkat | **Tidak berjalan** | `src/lib/sync.ts` memanggil `/api/state` |
| Buka layar antrean | Sebagian | Fallback kode lokal; panggilan tidak sampai ke perangkat lain |
| D1 | Berjalan | Pages Functions membaca binding `DB`; database `klinik-db` sudah berisi skema dan dokumen state |

Kesimpulan: deploy statis hanya cocok sebagai **demo publik**. Jangan dipakai
untuk operasional klinik karena login, rekam medis, dan sinkronisasi tidak ada.

## 3. Audit keamanan singkat

Aman untuk repo/publikasi statis saat ini:

- `.data/` (state klinik lokal, hash password, audit log) diabaikan `.gitignore`
  dan tidak pernah masuk `dist/`.
- `dist/` dan `.astro/` diabaikan git.
- `.env`, `.dev.vars`, dan `.wrangler/` diabaikan git.
- Bundle produksi tidak memuat `passwordHash`, hash scrypt, API key, atau state
  pasien. Pemeriksaan `grep` pada `dist/` tidak menemukan string tersebut.
- Seed staf di bundle hanya berisi Staff ID `admin` tanpa password; verifikasi
  password dilakukan server.

Yang belum aman untuk produksi:

1. **API masih Express (`server/`)** dan tidak bisa jalan di Cloudflare Pages.
   Login, otorisasi per peran, rate limit, sesi, dan audit hanya ada di sana.
2. **Belum ada Pages Functions** di `functions/`. Semua `/api/*` di deployment
   statis akan ditangani sebagai URL tak dikenal (404 setelah `404.html` ada).
3. **D1 belum punya runtime.** Skema Prisma dan SQL sudah ada, tetapi belum ada
   binding aktif, migrasi belum diterapkan, dan tidak ada kode akses database.
4. **Halaman 5xx platform tidak bisa diganti di Pages.** Cloudflare menampilkan
   halaman error miliknya untuk kegagalan platform; `dist/500.html` hanya dipakai
   oleh server lokal (`npm start`). Endpoint API nanti mengembalikan JSON 5xx.
5. **Auth produksi belum dipindahkan.** `server/auth.js` memakai `node:crypto`
   scrypt; Worker perlu Web Crypto (PBKDF2/argon2 wasm) dan sesi `HttpOnly`
   cookie yang ditandatangani.
6. **CSP masih `'unsafe-inline'`** untuk script/style karena Astro menyisipkan
   style View Transitions. Bisa diperketat dengan hash/nonce setelah backend
   selesai.
7. **Rate limit Cloudflare** belum dikonfigurasi. Endpoint publik nanti perlu
   Rate Limiting Rules atau pembatas berbasis D1/KV.
8. **Backup D1** belum dijadwalkan; data rekam medis tidak boleh hanya ada di
   satu database tanpa ekspor berkala.

## 4. Perintah lokal (tanpa deploy)

```bash
npm ci
npm run build
npm run cf:dev        # http://localhost:8788, memakai dist/ + _headers + _redirects
```

`cf:dev` hanya menjalankan server Pages lokal. Login tetap gagal karena belum
ada Functions; itu sesuai status di atas.

## 5. Langkah deploy (jalankan sendiri saat sudah siap)

Jangan dijalankan sebelum backend Pages Functions selesai bila targetnya
operasional klinik.

```bash
# 1. Bangun output produksi
npm run build

# 2. Login ke akun Cloudflare (interaktif, sekali)
npx wrangler login

# 3. Buat project Pages (sekali)
npx wrangler pages project create klinik-system --production-branch main

# 4. Deploy
npm run cf:deploy
```

Untuk build di CI/Pages, set build command `npm run build`, output directory
`dist`, dan environment variable `PUBLIC_CLINIC_NAME` bila nama klinik berbeda
dari default. Nama klinik dibaca saat build (`src/stores/seed.ts`).

## 6. Rencana D1 (belum diaktifkan)

```bash
npx wrangler d1 create klinik-db
# salin database_id ke wrangler.jsonc, buka blok d1_databases
npx wrangler d1 migrations apply klinik-db --local
npx wrangler d1 migrations apply klinik-db --remote   # nanti, setelah backup & review
```

`migrations_dir` diarahkan ke `prisma/d1` agar SQL yang sudah ada dipakai
langsung. Sebelum mengaktifkan, buat `functions/api/...` dan ganti klien
`src/lib/api.ts`/`src/lib/sync.ts` agar memakai endpoint itu.

## 7. Urutan pekerjaan backend yang disarankan

1. Pindahkan auth + sesi ke Pages Function (`/api/auth/*`) dengan cookie
   `HttpOnly`, `Secure`, `SameSite=Lax`, dan pengecekan `Origin`.
2. Implementasikan endpoint baca/tulis yang dipakai UI, dengan otorisasi per
   peran di server dan validasi yang sama seperti `server/api.js`.
3. Ganti penyimpanan state penuh (`PUT /api/state`) dengan endpoint per resource
   agar dua perangkat tidak saling menimpa data.
4. Aktifkan D1, terapkan `0001_init.sql`, lalu migrasikan data dari
   `localStorage` bila ada data demo yang perlu dipertahankan.
5. Tambahkan rate limit, audit log, backup/export, dan monitoring sebelum data
   pasien asli masuk.
