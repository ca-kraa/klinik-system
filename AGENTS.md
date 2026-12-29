# AGENTS.md

Panduan kerja untuk agent di repo **klinik-system**.

## Proyek

Prototype klinik Dermatologi, Venereologi & Estetika sesuai `PRD.md`. Nama praktik diambil dari env `PUBLIC_CLINIC_NAME` (default `DERMA VE`); jangan menulis nama praktik hardcode — pakai `CLINIC.name` dari `src/stores/seed.ts`.

- Astro (`output: 'static'`) + React 19 islands (`@astrojs/react`), TypeScript strict.
- Tailwind CSS v4 lewat plugin `@tailwindcss/vite`; semua token desain ada di `src/styles/global.css` pada blok `@theme`.
- State: nanostores + `@nanostores/persistent` (key `localStorage` berprefix `dv_clinic:`). Zustand tidak dipakai.
- Ikon: `lucide-react` di island React. Komponen `.astro` sekarang hanya pembungkus layout/primitif tanpa teks UI baru.
- Bahasa: semua teks UI publik ada di kamus `src/lib/i18n.ts` (default `id`, alternatif `en`), jangan menulis teks hardcode di komponen.
- Navigasi antar halaman memakai `ClientRouter` dari `astro:transitions` (padanan View Transitions; paket `@astrojs/client-router` tidak tersedia untuk Astro 5+).

Semua warna, radius, font, dan shadow wajib berasal dari token `@theme`. Scrollbar dikustom di `global.css` (tipis, warna `#D9D4C9`); pakai kelas `.scroll-slim` untuk area scroll di dalam panel seperti drawer, sidebar, dan daftar jadwal. Jangan memakai palette default Tailwind, gradient, `backdrop-blur`, `rounded-full` (kecuali dot status/avatar), atau shadow selain `shadow-hairline`.

Spesifikasi lengkap (seed data, per halaman, interaction contract, acceptance criteria) ada di `PRD.md` — ikuti apa adanya, jangan menambah fitur atau halaman di luar itu.

## Struktur

```
prisma/schema.prisma           skema Prisma untuk Cloudflare D1 (belum dipakai runtime)
prisma/d1/0001_init.sql        SQL migrasi D1 hasil prisma migrate diff

src/
├── styles/global.css          token @theme, base, print
├── layouts/                   PublicLayout, AuthLayout, WorkspaceLayout
├── components/
│   ├── ui/                    primitives .astro
│   ├── ui/react/              Drawer, Select, Toast, Segmented, StatusPill, Calendar, LangSwitcher, Skeleton
│   ├── public/react/          SiteHeader, Hero, PulseStrip, DoctorCard, SlotGrid, HowItWorks, SiteFooter, BookingStatusModal, PreviewSwitcher
│   ├── booking/react/         SchedulePicker, PatientForm, TicketCard, BookingSteps, QrCode
│   ├── auth/react/            LoginCard
│   └── workspace/             Sidebar, Topbar, register/, dokter/, apoteker/, staf/
├── stores/                    seed.ts (data seed), clinic.ts (persistent atoms + aksi)
├── lib/                       i18n.ts (kamus ID/EN), date.ts (tanggal dinamis), format.ts, queue.ts
└── pages/                     index, staff-portal, booking/{index,data,tiket}, workspace/*
```

## Akses & peran

Login memakai **Staff ID** (bukan email) di `/staff-portal`; tidak ada pendaftaran mandiri. Setiap peran hanya membuka menu yang menjadi kewenangannya, sidebar menyaring menu dari `$sessionId`, dan setiap view memeriksa `canAccess()` lalu menampilkan `AccessDenied` bila tidak berhak.

| Peran | Contoh Staff ID | Menu |
| --- | --- | --- |
| Register / Front Desk | `RG-0021` | `/workspace/register` |
| Dokter Utama | `NK-0142` | dokter, pasien |
| Apoteker | `AP-0033` | `/workspace/apoteker` (resep, serah obat, dan kasir apotek) |
| Super Admin | `SA-0001` | semua menu (register, dokter, apoteker) + `/workspace/staf` untuk membuat & menonaktifkan staf |

Tidak ada peran kasir terpisah: seluruh pembayaran dilakukan di meja apotek (`PharmacyPayment`, drawer **Serah obat & pembayaran** di halaman apoteker), karena obat diserahkan dan dilunasi di tempat yang sama. Akun Super Admin juga bisa dibuat dari UI lewat pemilih peran (register, dokter, apoteker, superadmin). Sesi workspace otomatis logout setelah 2 jam tanpa aktivitas, dengan hitung mundur pada 60 detik terakhir (`src/components/workspace/SessionTimeout.tsx`). Seeder hanya berisi satu akun Super Admin: Staff ID `admin` dengan password `admin` (env `SEED_ADMIN_PASSWORD` untuk server). Tidak ada data pasien, booking, stok, atau katalog obat dummy di seeder. Data staf ada di `$staff`, sesi aktif di `$sessionId` (keduanya persistent). Staf baru hanya bisa dibuat Super Admin lewat `addStaff()`, dan **password awalnya adalah Staff ID itu sendiri**; staf dipaksa mengganti password saat login pertama lewat `/staff-portal/ganti-password` (`mustChangePassword` + `CredentialGate`). Staff ID dibuat otomatis oleh `generateStaffId(role)`: prefix peran (`RG`, `DK`, `AP`, `SA`) + tanda hubung + 5 karakter acak tanpa `0/O/1/I`, contoh `RG-K7M2Q`. Tidak ada input ID manual di UI; tombol "Acak" memanggil generator ulang.

## Keamanan

- `GET /api/state` dan `GET /api/bootstrap` menyaring state per peran (`STATE_KEYS_BY_ROLE` di `server/api.js`): sesi register tidak menerima `medicalRecords`/`soap`, apoteker tidak menerima rekam medis, hanya superadmin yang menerima semuanya. Jangan menambah field sensitif ke daftar peran yang tidak membutuhkannya. Masking nama pasien hanya berlaku di layar antrean publik (`publicDisplayStateOf()`); workspace dokter menerima nama dan NIK lengkap, jadi jangan memakai `maskName()`/`maskNik()` di halaman internal. `maskName(nama, role)` mengembalikan nama asli untuk semua peran staf internal dan hanya menyamarkan layar publik, akun pasien, atau permintaan tanpa sesi. Sesi workspace memakai cookie HttpOnly; `POST /api/auth/refresh` memperbarui sesi dari cookie refresh bertanda tangan (`dv_refresh`, 30 hari, secret disimpan di `.data/auth-refresh-secret`). `apiFetch` di `src/lib/api.ts` mengulang permintaan sekali setelah 401 — pakai wrapper itu untuk semua endpoint `/api` yang butuh sesi, jangan `fetch` langsung.
- `POST /api/booking/lookup` menerima No. HP, NIK, atau No. RM; No. HP/NIK wajib disertai tanggal lahir yang cocok. Token booking ditandatangani (HMAC), berlaku 10 menit, terikat pada identifier, dan respons hanya berisi data tersamarkan. Jangan melonggarkan ini tanpa verifikasi, karena No. RM berurutan dan mudah ditebak.
- Login dibatasi per Staff ID (8 kegagalan / 15 menit) plus batas per IP (40 / 15 menit); hanya percobaan gagal yang dihitung agar staf sah tidak terkunci. Pesan 429 menyertakan `Retry-After`.
- Akun admin bawaan wajib mengganti password: seed menandai `mustChangePassword`, dan `migrateState` menandainya juga bila hash yang tersimpan masih cocok dengan password bawaan `admin`. Staf diarahkan ke `/staff-portal/ganti-password`.
- Analitik: Google Tag Manager (`PUBLIC_GTM_ID`) dan Microsoft Clarity (`PUBLIC_CLARITY_PROJECT_ID`) dimuat dari `src/components/ui/Analytics.astro` di semua layout. Area yang menampilkan data pasien/staf (workspace, auth, display antrean, halaman booking data/tiket/resep/reschedule) wajib bertanda `data-clarity-mask="true"` supaya Clarity tidak merekam teks sensitif; halaman publik tanpa data pribadi dibiarkan tidak dimasker agar heatmap tetap berguna.
- `server.js` mengirim header keamanan (`CSP` yang mengizinkan `www.googletagmanager.com` dan `*.clarity.ms`/`c.bing.com`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `COOP`) dan `Strict-Transport-Security` hanya saat `TRUST_PROXY` aktif (tunnel/HTTPS).

## Bahasa (i18n)

Aplikasi hanya berbahasa Indonesia. Seluruh teks UI publik ada di `src/lib/locales/id.json` (bukan di dalam file TS), lalu dipanggil lewat hook:

```tsx
const { lang, t } = useI18n();
t('booking.title');
```

`src/lib/i18n.ts` hanya berisi pemuat kamus, `useI18n`, dan `localeOf` yang selalu mengembalikan `id-ID`; tidak ada tombol bahasa atau kamus `en`. Tambahkan kunci baru langsung di `id.json`. Tanggal memakai `Intl` lewat `src/lib/date.ts`/`src/lib/format.ts` dengan locale `id-ID`. Area workspace internal juga berbahasa Indonesia.

## Pasien & rekam medis

No. RM dibuat otomatis oleh `nextRm()`: `RM-DDMMYY-NNN` (tanggal registrasi + urutan pasien pada tanggal itu), contoh `RM-081226-001`. Tidak ada input RM manual. Satu orang (NIK + No. HP) boleh memiliki beberapa No. RM: identitas orang dikunci lewat `personKeyOf()`/`personIdOf()`, No. RM baru dibuat oleh `addPatientRmForPerson()`, dan `findPatientByPhone()`/`findPatientByNik()` tetap dipakai untuk mencocokkan pasien. `createBooking()` memakai ulang pasien yang cocok alih-alih membuat duplikat.

## Booking & tanggal

- Alur booking sekarang halaman bertahap: `/booking` (pilih tanggal & jam) → `/booking/data` (data pasien) → `/booking/tiket` (tiket + cetak). Tombol Book adalah link yang membawa `?date=` & `?time=`, jadi perpindahan terasa seperti pindah halaman.
- Kalender (`src/components/ui/react/Calendar.tsx`) mengikuti bulan berjalan, menandai hari ini, menonaktifkan tanggal lampau dan hari Minggu. Tidak ada tanggal hardcode.
- Slot disimpan per tanggal ISO: `$slots[iso][time]`, dengan helper `slotsOn`, `slotsForDay`, `availableSlotsOn(slots, bookings, iso)`. `createBooking()` menerima `date` (ISO); bila kosong, memakai `DATE_BY_DAY` untuk walk-in.
- Satu jam praktik menampung `SLOT_CAPACITY = 4` pasien; `seatsLeft()`/`seatsTaken()` menghitung kursi dari `$bookings`, dan slot baru ditandai `booked` setelah kursinya penuh.
- Jam yang sudah lewat tidak bisa dipesan (`isSlotPast()`); `availableSlotsOn()` mengembalikan array kosong untuk hari tutup/lampau, dan `nextOpenDate()` memberi tanggal buka terdekat yang masih punya kursi.

## Performa & loading

- Build produksi sudah meminify HTML, CSS, dan JS (`compressHTML` + minifier bawaan Vite). Jangan set `vite.build.minify: 'esbuild'`: paket `esbuild` tidak tersedia di stack ini dan build akan gagal.
- `server.js` mengompres respons teks (HTML/CSS/JS/JSON/SVG) dengan brotli atau gzip memakai `node:zlib`, tanpa dependency tambahan; CSS ~44 KB turun ke ~8 KB, HTML ~31 KB ke ~6,5 KB.
- Dokumen non-UI dikecualikan dari pemindaian Tailwind lewat `@source not` di `src/styles/global.css` (`PRD.md`, `AGENTS.md`, `docs/`, `prisma/`) supaya contoh kelas di dokumentasi tidak ikut ter-generate ke CSS.
- `prefetch` Astro aktif (`prefetchAll`, strategi `hover`) sehingga halaman tujuan di-prefetch saat link disentuh.
- Island publik di bawah lipatan memakai `client:idle`; header dan hero tetap `client:load`. Halaman booking tetap `client:load` karena membaca `?date`/`?time`.
- Loading state memakai skeleton (`src/components/ui/react/Skeleton.tsx`, kelas `.skeleton` di `global.css`), bukan spinner teks.

## Perintah

```bash
npm install      # install dependency
npm run dev      # dev server (sekaligus API state lokal di /api/state)
npm run build    # build produksi
npm start        # server lokal: dist + API state (.data/clinic-state.json)
npm run check    # astro check (TypeScript)
```

Untuk membuka aplikasi dari perangkat lain atau lewat tunnel publik, jangan arahkan tunnel ke `npm run dev`. Dev server menyajikan source mentah (`/src/...` termasuk kamus JSON, `/node_modules/vite/dist/client/env.mjs`, CSS hasil Tailwind inline) dan—tanpa guard—file proyek lain seperti `.data/`. Pakai build produksi: `npm run build && npm start`, lalu arahkan tunnel ke port 4321. Di sana kamus bahasa ikut ter-bundle ke JS, tidak ada `env.mjs`, dan CSS berupa satu file `/dv/*.css` (`build.assets: 'dv'`, bukan `_astro`). Guard `blockInternalPaths` di `astro.config.mjs` tetap menolak `.data/`, `server/`, `prisma/`, `docs/`, dotfile, dan `/@fs/` di luar `src/`/`public/`/`node_modules` saat mode dev/preview.

Backend lokal (Express) ada di `server.js`, `server/api.js`, `server/store.js`. Sinkronisasi klien di `src/lib/sync.ts` memakai **SSE** `GET /api/events` untuk perubahan real-time (panggilan pasien, antrean, status) dan **polling 1,5 detik** sebagai cadangan; layar antrean (`DisplayLayout`) wajib memanggil `startSync()` — tanpa itu panggilan dari perangkat lain tidak akan pernah tampil. Event SSE hanya membawa versi, klien menarik state terfilter lewat `/api/state`, dan indikator koneksi (`$syncStatus`) tampil di layar panggilan. Tanpa API, aplikasi tetap berjalan dengan `localStorage`. Struktur ini sementara; target produksi tetap Cloudflare Pages + D1 (`docs/BACKEND.md`).

Dokumen rekam medis, nota pembayaran, dan tiket memakai satu template HTML/CSS bersama untuk Cetak dan PDF. **Unduh PDF** memanggil endpoint server `/api/pdf/{medical-record,nota,ticket}/...`; server merender HTML dengan Chrome headless (`server/pdf.js`, `page.pdf`) menjadi PDF vector lalu mengunci izin edit dengan qpdf-wasm (cetak dan salin boleh, ubah/anotasi/form/rakit ulang ditolak; tanpa user password). Jangan memakai html2canvas, jsPDF, atau rasterisasi halaman. Peta tubuh tetap SVG inline vector; hanya tanda tangan yang berupa gambar. Riwayat memakai data yang sama lewat `visitSections()`/`buildVisitRecordBody()`. Jangan mengurangi field dokumen (termasuk obat/terapi yang tersimpan sebagai item) atau mengganti layout saat mengubah format tampilan.

## Konvensi commit

Satu commit = satu perubahan yang jelas. Format pesan:

```
<type>(<scope>): <ringkasan singkat>

<penjelasan opsional: kenapa perubahan ini dibuat>
```

`type`: `feat`, `fix`, `refactor`, `style`, `docs`, `chore`, `test`.

Setiap commit **wajib** menyertakan co-author berikut di baris paling akhir pesan commit:

```
Co-authored-by: nbmuf <nbmuf@users.noreply.github.com>
```

Contoh:

```bash
git commit -m "$(cat <<'EOF'
feat(register): tambah aksi check in dan call to room

Tombol antrean sekarang memutasi store persistent dan re-render otomatis.

Co-authored-by: nbmuf <nbmuf@users.noreply.github.com>
EOF
)"
```

Jangan menambahkan trailer atau footer co-author lain. Satu-satunya co-author adalah `nbmuf` dengan email noreply di atas — jangan pakai email asli siapa pun.

## Virtual Drive (`subst`) and Temporary File Cleanup Rules
- You **ARE ALLOWED** to create a temporary virtual drive (for example `subst V:`, `subst X:`, or any other drive letter) to work around space-related path issues in `E:\Cakwe Team\...` during Tauri/Rust builds or testing.
- However, if you create one, you **MUST remove it immediately with `subst <DRIVE>: /D`** as soon as the build or test process finishes — whether it succeeds or fails.
- **Never** leave a `subst` virtual drive active after the task is complete, and **never** add it to a permanent build script or Windows startup.
- **Verify**: after running `subst <DRIVE>: /D`, run `subst` with no arguments to confirm the virtual drive is no longer listed. If it still appears, remove it again and report this to the user.
- Also delete all temporary test files/folders (`tmp-*`, `.tmp-*`) after verification is complete.

Jangan mengubah konfigurasi git global, jangan push ke remote selain `origin`, dan jangan commit `node_modules`, `dist`, `.astro`, atau file `.env`.
