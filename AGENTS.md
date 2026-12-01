# AGENTS.md

Panduan kerja untuk agent di repo **klinik-system**.

## Proyek

Prototype klinik Dermatologi, Venereologi & Estetika (Klinik Aura) sesuai `PRD.md`:

- Astro v5+ (`output: 'static'`) + React 19 islands (`@astrojs/react`), TypeScript strict.
- Tailwind CSS v4 lewat plugin `@tailwindcss/vite`, semua token di `src/styles/global.css` pada blok `@theme`.
- State: nanostores + `@nanostores/persistent` (prefix `dv_clinic:`). Zustand tidak dipakai.
- Ikon: `lucide-react` di island React, inline SVG di komponen `.astro`.
- Semua warna, radius, font, dan shadow wajib dari token di `@theme`. Jangan pakai palette default Tailwind, gradient, `backdrop-blur`, atau `shadow-lg`.

Detail spesifikasi lengkap (seed data, per-halaman, interaction contract, acceptance criteria) ada di `PRD.md` — ikuti apa adanya, jangan menambah fitur atau halaman di luar itu.

## Perintah

```bash
npm install      # install dependency
npm run dev      # dev server
npm run build    # build produksi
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

Jangan mengubah konfigurasi git global, jangan push ke remote lain selain `origin`, dan jangan commit `node_modules`, `dist`, `.astro`, atau file `.env`.
