# AGENTS.md

Panduan kerja untuk agent di repo **klinik-system**.

## Proyek

Prototype klinik Dermatologi, Venereologi & Estetika (Klinik Aura) sesuai `PRD.md`:

- Astro (`output: 'static'`) + React 19 islands (`@astrojs/react`), TypeScript strict.
- Tailwind CSS v4 lewat plugin `@tailwindcss/vite`; semua token desain ada di `src/styles/global.css` pada blok `@theme`.
- State: nanostores + `@nanostores/persistent` (key `localStorage` berprefix `dv_clinic:`). Zustand tidak dipakai.
- Ikon: `lucide-react` di island React, inline SVG di komponen `.astro`.
- Navigasi antar halaman memakai `ClientRouter` dari `astro:transitions` (padanan View Transitions; paket `@astrojs/client-router` tidak tersedia untuk Astro 5+).

Semua warna, radius, font, dan shadow wajib berasal dari token `@theme`. Jangan memakai palette default Tailwind, gradient, `backdrop-blur`, `rounded-full` (kecuali dot status/avatar), atau shadow selain `shadow-hairline`.

Spesifikasi lengkap (seed data, per halaman, interaction contract, acceptance criteria) ada di `PRD.md` — ikuti apa adanya, jangan menambah fitur atau halaman di luar itu.

## Struktur

```
src/
├── styles/global.css          token @theme, base, print
├── layouts/                   PublicLayout, AuthLayout, WorkspaceLayout
├── components/
│   ├── ui/                    primitives .astro
│   ├── ui/react/              Modal, Drawer, Toast, Segmented, StatusPill
│   ├── public/                Hero, PulseStrip, DoctorProfile, Footer
│   ├── public/react/          SlotGrid, BookingDrawer, BookingStatusModal, PreviewSwitcher
│   ├── auth/react/            LoginCard
│   └── workspace/             Sidebar, Topbar, register/, dokter/, apoteker/, kasir/
├── stores/                    seed.ts (data seed), clinic.ts (persistent atoms + aksi)
├── lib/                       format.ts (formatIDR, maskName, maskNik), queue.ts
└── pages/                     index, staff-portal, workspace/{register,dokter,apoteker,kasir}
```

## Akses & peran

Login memakai **Staff ID** (bukan email) di `/staff-portal`; tidak ada pendaftaran mandiri. Setiap peran hanya membuka menu yang menjadi kewenangannya, sidebar menyaring menu dari `$sessionId`, dan setiap view memeriksa `canAccess()` lalu menampilkan `AccessDenied` bila tidak berhak.

| Peran | Contoh Staff ID | Menu |
| --- | --- | --- |
| Register / Front Desk | `RG-0021` | `/workspace/register` |
| Dokter Utama | `NK-0142` | register, dokter, apoteker, kasir |
| Apoteker | `AP-0033` | `/workspace/apoteker` |
| Kasir | `KS-0008` | `/workspace/kasir` |
| Super Admin | `SA-0001` | semua menu (register, dokter, apoteker, kasir) + `/workspace/staf` untuk membuat & menonaktifkan staf |

Password demo semua akun: `aura2026` (`DEMO_PASSWORD` di `src/stores/seed.ts`). Data staf ada di `$staff`, sesi aktif di `$sessionId` (keduanya persistent). Staf baru hanya bisa dibuat Super Admin lewat `addStaff()`.

## Perintah

```bash
npm install      # install dependency
npm run dev      # dev server
npm run build    # build produksi
npm run check    # astro check (TypeScript)
```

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

Jangan mengubah konfigurasi git global, jangan push ke remote selain `origin`, dan jangan commit `node_modules`, `dist`, `.astro`, atau file `.env`.
