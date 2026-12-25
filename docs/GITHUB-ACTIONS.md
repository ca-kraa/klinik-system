# GitHub Actions — Auto-Deploy ke Cloudflare Pages

Workflow `.github/workflows/deploy-cloudflare.yml` men-deploy otomatis ke
Cloudflare Pages setiap push ke `main`. Pull request ke `main` membuat
deployment preview dengan nama branch PR. Workflow juga bisa dijalankan manual
lewat tab **Actions** → **Deploy to Cloudflare Pages** → **Run workflow**.

Produksi: `https://dermave.id` (project Pages `klinik-system`).
Build memakai Node.js 24 (syarat Astro 7) dan `npm ci` (lockfile tersedia).
Variabel build `PUBLIC_SITE_URL=https://dermave.id` dipakai untuk canonical,
sitemap, robots, dan `llms.txt`.

## 1. Buat Cloudflare API Token

1. Buka Cloudflare Dashboard → **My Profile** → **API Tokens**.
2. Klik **Create Token**.
3. Pilih template **Edit Cloudflare Workers**, atau buat custom token dengan
   izin:
   - **Account** → **Cloudflare Pages** → **Edit**
   - **Account** → **Account Settings** → **Read** (opsional, untuk mencari
     Account ID)
   - Account resources: pilih akun klinik.
4. Simpan token (hanya tampil sekali).

## 2. Ambil Account ID

Buka Cloudflare Dashboard → **Workers & Pages** (atau halaman utama akun) →
lihat sisi kanan → **Account ID** (32 karakter heksadesimal).

## 3. Tambahkan Secrets ke GitHub

Repo → **Settings** → **Secrets and variables** → **Actions** → **New
repository secret**:

| Nama | Nilai |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | token dari langkah 1 |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID dari langkah 2 |

Variabel runtime aplikasi (mis. `SESSION_SECRET`, `PDF_OWNER_PASSWORD`,
`CLOUDFLARE_API_TOKEN` untuk R2) tetap diatur di Cloudflare Pages → Settings →
Environment variables. Jangan masukkan nilai rahasia ke repo.

## 4. Uji workflow

1. Push commit ke `main` (atau trigger manual lewat **workflow_dispatch**).
2. Buka repo → tab **Actions** → lihat job **Deploy to Cloudflare Pages**.
3. Tunggu sekitar 2–3 menit.
4. Cek:
   - `https://dermave.id/` menampilkan perubahan terbaru.
   - `https://dermave.id/api/ping` → `200`.
   - `https://dermave.id/api/state` → `401` tanpa sesi.
   - `https://dermave.id/robots.txt` → `Sitemap: https://dermave.id/sitemap.xml`.
5. Lihat juga Cloudflare Dashboard → **Workers & Pages** → `klinik-system` →
   **Deployments**.

Bila secret belum diisi, job berhenti di langkah **Check Cloudflare secrets**
dengan pesan error yang menyebut nama secret yang kurang.

## 5. Rollback

- Cloudflare Dashboard → **Workers & Pages** → `klinik-system` →
  **Deployments** → pilih deployment sukses sebelumnya → **Rollback**.
- Atau revert commit di git lalu push ke `main`; workflow akan men-deploy
  ulang versi sebelumnya.

## 6. Preview deployment untuk Pull Request

Pull request ke `main` menjalankan workflow dengan branch = nama branch sumber
PR. URL preview: `https://<nama-branch>.klinik-system.pages.dev` (branch dengan
`/` dapat ditampilkan sebagai subdomain bertingkat). Komentar otomatis ke PR
belum diaktifkan; tambahkan langkah `actions/github-script` bila diperlukan.

## 7. Catatan

- Deploy manual tetap bisa dilakukan:
  `npx wrangler pages deploy dist --project-name=klinik-system --branch=main`.
- Jika workflow gagal saat build, tidak ada deployment baru; versi lama tetap
  live.
- Workflow ini hanya menambah otomasi deploy; aplikasi, `functions/`,
  `wrangler.jsonc`, dan `astro.config.mjs` tidak diubah.
