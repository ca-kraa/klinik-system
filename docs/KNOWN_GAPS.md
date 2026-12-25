# Known Gaps — Validasi Pages Functions vs Server Express

Hasil audit paritas validasi `server/api.js` (referensi) dan
`functions/api/[[path]].js` (produksi). Gap kritis sudah diperbaiki; daftar ini
mencatat perbedaan minor yang belum ditangani.

## Sudah diperbaiki

- `applyState()` mengembalikan wrapper `{ state, version, out }`, sedangkan
  puluhan handler memperlakukannya sebagai nilai `out` langsung. Akibatnya
  respons beberapa endpoint tulis bisa membawa seluruh state internal (termasuk
  hash password staf) dan pengecekan `not_found` tidak berjalan. Kini
  `applyState()` mengembalikan `out` saja; pemanggil baru di `PUT /state`,
  `auth/password`, `auth/profile` disesuaikan.
- `POST /invoices`: create-only, tolak invoice `Paid` (409 `invoice_locked`)
  dan duplikat (409 `invoice_exists`), dokter hanya bisa membuat invoice `Open`.
- `PATCH /invoices/:id`: dokter hanya boleh mengubah `items`/`stage`; `items`
  divalidasi; kunci invoice `Paid` tetap berlaku.
- `POST /invoices/:id/pay`: invoice `Paid` ditolak (409 `already_paid`).
- `POST /bookings`, `PATCH /bookings/:code`: validasi field, jam/tanggal/hari
  tutup/kuota, antrean aktif ganda, terapis aktif, dan aturan peran untuk status
  `Completed`.
- `POST /public/bookings`: batas panjang keluhan/resep, NIK 16 digit,
  `phone_mismatch`/`patient_not_found`, logika terapis/`skipPatient`, memberNo
  Estetika, `slot_full` 409.
- `GET /state`, `GET /media/*key`: tidak lagi melewati gerbang
  `mustChangePassword`.
- `GET /auth/sessions`: hanya mengembalikan Login/Logout milik staf sendiri.
- `POST /staff`, `PATCH /staff/:id`: validasi id/peran/nama/password/aktif/username.
- `POST /auth/password`: nama wajib saat onboarding dan tidak bisa diubah setelahnya.
- `PATCH /auth/profile`: menolak body tanpa `avatarUrl`.
- Role stok (`GET/POST /stock`, `/stock-entry`, `/drugs`): kembali
  `apoteker`/`superadmin`; validasi jumlah stok.
- `GET /patients`: `includeDeleted=1` hanya untuk `superadmin`; validasi
  `frontDesk` dan hari tutup; validasi NIK/nama/telepon saat PATCH.
- `PUT /settings`: `displayCode` wajib 4–12 digit; `PUT /soap`: menolak booking
  terapis; `POST /slots`: validasi `state`.
- Rate limit 120/menit untuk `/public/settings`, `/public/services`,
  `/public/availability`.

## Gap minor / di luar cakupan

1. **Konversi WebP upload** (`POST /upload/resep`, `POST /upload/avatar`):
   Workers tidak punya `sharp`; file disimpan dengan format asli (JPG/PNG/WEBP)
   setelah cek magic bytes. Nama file `.webp` untuk avatar tetap memakai MIME
   asli dari R2. Dampak: ukuran file tidak dikompresi ke WebP. Rekomendasi:
   konversi di klien atau layanan gambar terpisah.
2. **HEIC** belum terdeteksi oleh `detectImage`; upload HEIC ditolak 415.
3. **Header `Retry-After`** pada respons 429 belum disertakan (Express menyertakannya).
4. **Rate limit in-memory per isolate** (best-effort). Dampak: batas efektif
   bisa lebih longgar antar-isolate. Rekomendasi: Durable Object/KV/D1 jika perlu ketat.
5. **Validasi `/settings`**: penggabungan `closedDays`, `holidays`, `consultation`
   belum seketat `normalizeClinicSettings` di Express; role `terapis` ditambahkan
   pada `GET /settings` dan `/staff/username-check`. Rekomendasi: port
   `normalizeClinicSettings`.
6. **`/prescriptions`**: validasi panjang `id`/`patient`/`note`/`items`/`expiryDate`
   belum di-port dari Express.
7. **`/calls`**: validasi panjang field dan dedupe idempoten 2 detik belum di-port.
8. **`/services`**: validasi nama, kategori, harga, dan `handledBy` belum di-port.
9. **Upload avatar**: file avatar lama di R2 belum dihapus saat diganti.
10. **Endpoint integrasi API key** (`GET /integration/bookings`,
    `GET /integration/availability`) belum diimplementasikan di Pages Functions;
    manajemen `/keys` sudah ada. Dampak: integrasi tidak bisa memakai API key.
11. **Sesi setelah ganti password** (sudah diperbaiki): halaman ganti password
    dulu menghapus cookie dan memaksa login ulang. Sekarang Pages Functions dan
    Express sama-sama menerbitkan sesi baru setelah password berhasil diubah,
    sehingga staf tetap masuk (termasuk setelah onboarding login pertama).
12. **`PUT /state`**: belum ada pemeriksaan konflik versi (sama seperti Express).
