# Deploy Cloudflare Pages — Env Var & PDF

Panduan singkat untuk environment variable Cloudflare Pages (Production dan
Preview) serta syarat Browser Rendering untuk PDF vector.

## 1. Variabel yang dibutuhkan

| Nama | Contoh / sumber | Wajib | Dipakai oleh |
| --- | --- | --- | --- |
| `SESSION_SECRET` | `openssl rand -hex 32` | Ya (Production & Preview) | Pages Functions (`functions/api/_store.js`) untuk menandatangani cookie sesi, token lookup, dan tautan nota |
| `PUBLIC_CLINIC_NAME` | `DERMA VE` | Tidak (default `DERMA VE`) | Build (`src/stores/seed.ts`) |
| `CLOUDFLARE_ACCOUNT_ID` | Dashboard Cloudflare | Untuk upload R2 via server lokal/wrangler | Upload foto resep/avatar |
| `CLOUDFLARE_API_TOKEN` | Token R2 edit + bucket admin | Untuk wrangler/CLI; Pages Functions memakai binding `MEDIA_BUCKET` | Upload/deploy |
| `CLOUDFLARE_R2_BUCKET` | `klinik-media` | Ya bila memakai R2 lewat API | Binding R2 |
| `APP_BASE_URL` | `https://klinik-system.pages.dev` | Opsional (default origin request) | Tautan absolut |
| `PUBLIC_SITE_URL` | `https://klinik-system.pages.dev` | Opsional | URL canonical/OG |
| `PUBLIC_GTM_ID` | `GTM-...` | Opsional | Analitik |
| `PUBLIC_CLARITY_PROJECT_ID` | id Clarity | Opsional | Analitik |
| `PDF_OWNER_PASSWORD` | `openssl rand -hex 32` | Disarankan (Production & Preview) | Mengunci izin edit PDF vector di Pages Functions (`functions/api/_pdf-lock.js`) |

Jangan pernah commit nilai rahasia. Hanya nama variabel yang boleh ada di repo.

## 2. Set env var Preview

`wrangler pages secret put` tidak punya flag `--env=preview`; perintah itu
mengisi environment **Production**. Untuk environment **Preview**, pakai
dashboard.

### Opsi A — Dashboard Cloudflare (disarankan)

1. Buka Cloudflare dashboard → Workers & Pages → `klinik-system` → Settings →
   Environment variables.
2. Pilih environment **Preview** → Add variable.
3. Isi:
   - `SESSION_SECRET` = hasil `openssl rand -hex 32` (disarankan **berbeda**
     dari Production agar cookie sesi Preview tidak bisa dipakai di Production).
   - `CLOUDFLARE_API_TOKEN` = token R2 edit + bucket admin (boleh sama dengan
     Production bila belum ada token terpisah).
   - `CLOUDFLARE_ACCOUNT_ID` = account ID Cloudflare.
   - `CLOUDFLARE_R2_BUCKET` = `klinik-media`.
   - `PDF_OWNER_PASSWORD` = `openssl rand -hex 32` (owner password kunci izin PDF).
   - `APP_BASE_URL` = `https://<branch>.klinik-system.pages.dev` (opsional).
4. Centang **Secret** untuk `SESSION_SECRET` dan `CLOUDFLARE_API_TOKEN`.
5. Simpan, lalu trigger deploy preview baru (push ke branch atau retry deploy
   di tab Deployments).

### Opsi B — CLI (Production)

```bash
npx wrangler pages secret put SESSION_SECRET --project-name=klinik-system
npx wrangler pages secret put CLOUDFLARE_API_TOKEN --project-name=klinik-system
npx wrangler pages secret put CLOUDFLARE_ACCOUNT_ID --project-name=klinik-system
npx wrangler pages secret put PDF_OWNER_PASSWORD --project-name=klinik-system
```

Untuk non-secret var seperti `CLOUDFLARE_R2_BUCKET`, set lewat dashboard atau
`vars` di `wrangler.jsonc`.

## 3. Browser Rendering untuk PDF vector

Endpoint `/api/pdf/*` (medical record, nota, tiket, kartu stok) merender HTML
yang sama dengan tampilan Cetak lewat Chrome headless Cloudflare.

1. Buka Cloudflare dashboard → Workers & Pages → **Browser Rendering** →
   aktifkan untuk akun (butuh paket Workers Paid).
2. Binding sudah ada di `wrangler.jsonc`:

   ```jsonc
   "browser": { "binding": "BROWSER" }
   ```

3. Bila binding tidak tersedia, endpoint membalas `503 pdf_unavailable` dengan
   pesan yang jelas; aplikasi tidak crash.

Penguncian izin PDF memakai **Opsi A: `@cantoo/pdf-lib`** (pure JS, jalan di
Workers). Setelah `page.pdf()` menghasilkan PDF vector, `lockPdf()` mengenkripsi
AES-256 dengan owner password dari env `PDF_OWNER_PASSWORD`: cetak resolusi
tinggi dan salin/aksesibilitas diizinkan; ubah konten, annotasi, isi form, dan
rakit ulang ditolak; tanpa user password sehingga PDF terbuka tanpa prompt. Bila
`PDF_OWNER_PASSWORD` kosong, dipakai default bawaan (`derma-ve-pdf-owner`) —
sebaiknya isi nilainya di dashboard untuk Production dan Preview. Server lokal
tetap memakai `@arshad-shah/qpdf-wasm`. Dokumen tetap memakai header
`X-Robots-Tag: noindex, nofollow, noarchive` dan `Cache-Control: no-store`.

## 4. Verifikasi setelah deploy

Preview:

- `/staff-portal/` terbuka dan login berhasil (cookie `dv_session` /
  `dv_refresh` terpasang).
- `GET /api/state` → `200` saat login, `401` tanpa sesi.
- `GET /api/ping` → `200`.
- Upload foto resep/avatar berhasil (R2).
- `GET /api/pdf/ticket/<publicId>` → `200` dengan `Content-Type: application/pdf`
  dan `X-Robots-Tag: noindex, nofollow, noarchive`.

Production (setelah merge ke `main`):

```bash
curl -i https://klinik-system.pages.dev/api/ping
curl -i https://klinik-system.pages.dev/api/state   # 401 tanpa sesi
```

Lalu login sebagai dokter/superadmin dan unduh PDF Rekam Medis, Nota, Tiket,
dan Kartu Stok. Pastikan berkas PDF terbuka dan teks bisa dipilih (vector).
Apoteker harus mendapat `403` bila memanggil `/api/pdf/medical-record/:id`.
