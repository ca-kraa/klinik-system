# Panduan Lengkap Analisis Fitur & Pengujian — Klinik System

Dokumen ini adalah acuan tunggal untuk **analisis sistem** dan **pengujian manual
end-to-end** tiga role utama (Register/Front Desk, Dokter, Apoteker) plus Super Admin
dan alur publik. Isinya dirancang agar bisa dipindahkan langsung ke Excel: satu baris
checklist = satu test case.

- Aplikasi: Astro `output: static` + React islands + API lokal Express.
- Bahasa: UI publik Indonesia (default) dan Inggris; workspace berbahasa Indonesia.
- Nama klinik: env `PUBLIC_CLINIC_NAME` (default `Klinik Badag`).
- Tanggal dan jam: zona WIB (GMT+7).
- Tidak ada pendaftaran mandiri staf; akun dibuat Super Admin.

---

## Daftar Isi

1. [Cara Memakai Dokumen dan Memetakan ke Excel](#1-cara-memakai-dokumen-dan-memetakan-ke-excel)
2. [Ringkasan Sistem](#2-ringkasan-sistem)
3. [Arsitektur dan Alur Data](#3-arsitektur-dan-alur-data)
4. [Peran, Akun, dan Matriks Akses](#4-peran-akun-dan-matriks-akses)
5. [Analisis Lengkap per Modul](#5-analisis-lengkap-per-modul)
6. [Aturan Bisnis yang Wajib Diuji](#6-aturan-bisnis-yang-wajib-diuji)
7. [Data Uji dan Skenario Penyiapan](#7-data-uji-dan-skenario-penyiapan)
8. [Struktur Workbook Excel](#8-struktur-workbook-excel)
9. [Checklist Test Case per Sheet](#9-checklist-test-case-per-sheet)
10. [Urutan Eksekusi dan Dependensi](#10-urutan-eksekusi-dan-dependensi)
11. [Kriteria Lulus, Severity, dan Format Bug](#11-kriteria-lulus-severity-dan-format-bug)
12. [Batasan, Risiko, dan Catatan Prototype](#12-batasan-risiko-dan-catatan-prototype)
13. [Lampiran Teknis](#13-lampiran-teknis)

---

## 1. Cara Memakai Dokumen dan Memetakan ke Excel

1. Buat satu file Excel dengan **satu sheet per area**: `Ringkasan`, `Publik`,
   `Resep`, `Register`, `Dokter`, `Apoteker`, `SuperAdmin`, `Integrasi`, `DataUji`.
2. Salin tabel checklist dari Bagian 9 ke sheet yang sesuai. Satu baris tabel = satu
   baris Excel. Jangan menggabungkan baris.
3. Tambahkan kolom kerja berikut di kanan tabel:
   `Status`, `Bukti`, `Catatan`, `Penguji`, `Tanggal Uji`.
4. Isi `Status` memakai dropdown: `Belum`, `Lulus`, `Gagal`, `Blocked`.
5. Beri warna: hijau untuk `Lulus`, merah untuk `Gagal`, kuning untuk `Blocked`,
   abu-abu untuk `Belum`.
6. Untuk setiap `Gagal`, isi kolom `Bukti` dengan nama file screenshot
   (`REG-16_lihat-resep.png`) dan tulis langkah reproduksi di `Catatan`.
7. Sheet `Ringkasan` menghitung otomatis status (formula ada di Bagian 8).

**Arti prioritas**

| Prioritas | Arti | Dampak jika gagal |
| --- | --- | --- |
| P1 | Wajib, alur inti | Demo tidak bisa dilanjutkan |
| P2 | Penting, alur pendukung | Fitur utama jalan, ada risiko data |
| P3 | Tambahan, kenyamanan | Tidak menghambat demo |

---

## 2. Ringkasan Sistem

Sistem adalah prototype klinik Dermatologi, Venereologi & Estetika dengan tiga area:

| Area | Pengguna | Fungsi utama |
| --- | --- | --- |
| Publik | Pasien | Melihat klinik, memilih jadwal, mengisi data, mendapat tiket, mengirim resep |
| Workspace | Staf klinik | Register, dokter, apoteker, kasir, stok, staf, pengaturan, log |
| Layar antrean | Ruang tunggu | Menampilkan panggilan pasien dan status antrean |

**Alur besar**

```
Pasien booking online
   → pilih tanggal & jam
   → isi data pasien (baru/lama/member)
   → tiket + QR
   → datang, verifikasi & check-in di register
   → antrean dokter
   → konsultasi, SOAP, rekam medis, resep
   → resep masuk apoteker
   → serah obat & pembayaran di apotek
   → selesai, transaksi tercatat di kasir

Pasien tebus resep
   → kirim foto resep (tanpa data pasien lengkap)
   → tiket resep
   → datang bawa resep asli
   → front desk cek foto & verifikasi resep
   → resep masuk antrean apoteker
   → serah obat & pembayaran
```

---

## 3. Arsitektur dan Alur Data

| Lapisan | Teknologi | Catatan pengujian |
| --- | --- | --- |
| Halaman | Astro static | Semua rute berupa halaman statis; data dimuat di browser |
| Island | React 19 | Form dan tabel interaktif di-hydrate `client:load` atau `client:idle` |
| State | nanostores + persistent atom | Prefix `localStorage` `dv_clinic:` |
| API | Express lokal (`server/`) | Aktif saat `npm run dev` atau `npm start`; tanpa API aplikasi tetap jalan lokal |
| Sinkronisasi | SSE + polling 1,5 detik | Butuh login/cookie layar; perubahan antar perangkat muncul seketika, polling menjadi cadangan |
| Backend target | Cloudflare Pages + D1 | Belum dipakai runtime |

**Kunci data penting di `localStorage`**

| Kunci | Isi |
| --- | --- |
| `dv_clinic:bookings` | Semua booking/antrean |
| `dv_clinic:patients` | Data pasien & member |
| `dv_clinic:prescriptions` | Resep dari dokter |
| `dv_clinic:invoices` | Tagihan & pembayaran |
| `dv_clinic:slots:v2` | Status slot per tanggal |
| `dv_clinic:staff` | Akun staf |
| `dv_clinic:session` | Sesi login aktif |
| `dv_clinic:settings` | Jam praktik & hari tutup |
| `dv_clinic:medical-records` | Rekam medis per kode booking |
| `dv_clinic:soap` | Catatan SOAP |
| `dv_clinic:rx-drafts` | Draft resep dokter |
| `dv_clinic:stock` | Stok obat |
| `dv_clinic:catalog` | Katalog obat |
| `dv_clinic:lang` | Bahasa publik |
| `dv_clinic:data-revision` | Penanda migrasi data lokal |

**Implikasi untuk tester**

- Data bertahan setelah reload dan pindah halaman (sudah diperbaiki; dulu terhapus).
- Membuka dua browser dengan sesi berbeda membutuhkan API aktif agar data sama.
- Menghapus `localStorage` mengosongkan data di perangkat tersebut, bukan data server.
- Untuk reset total: hapus `.data/clinic-state.json` **dan** `localStorage`.

---

## 4. Peran, Akun, dan Matriks Akses

**Akun demo (password semua: `aura2026`)**

| Peran | Staff ID | Halaman awal |
| --- | --- | --- |
| Register / Front Desk | `RG-0021` | `/workspace/register` |
| Dokter Utama | `NK-0142` | `/workspace/dokter` |
| Apoteker | `AP-0033` | `/workspace/apoteker` |
| Super Admin | `SA-0001` | `/workspace/staf` |

**Peta halaman**

| Rute | Fungsi | Akses |
| --- | --- | --- |
| `/` | Landing publik | Semua |
| `/booking` | Pilih tanggal & jam | Publik |
| `/booking/data` | Data pasien | Publik |
| `/booking/tiket/<uuid>` | Tiket digital | Publik (dengan ID acak) |
| `/booking/resep` | Tebus resep (foto) | Publik |
| `/staff-portal` | Login staf | Publik |
| `/workspace/register` | Front desk | Register, Super Admin |
| `/workspace/dokter` | Konsultasi dokter | Dokter, Super Admin |
| `/workspace/pasien` | Basis data pasien | Dokter, Super Admin |
| `/workspace/apoteker` | Resep & serah obat | Apoteker, Dokter, Super Admin |
| `/workspace/kasir` | Log transaksi apotek | Apoteker, Super Admin |
| `/workspace/stok` | Stok obat | Apoteker, Super Admin |
| `/workspace/staf` | Manajemen staf | Super Admin |
| `/workspace/pengaturan` | Jam praktik, hari tutup, kode display | Super Admin |
| `/workspace/log` | Log aktivitas | Super Admin |
| `/workspace/panggilan` | Layar antrean publik | Publik di ruang tunggu |

**Matriks menu**

| Menu | Register | Dokter | Apoteker | Super Admin |
| --- | --- | --- | --- | --- |
| Register | Ya | Tidak | Tidak | Ya |
| Dokter | Tidak | Ya | Tidak | Ya |
| Pasien | Tidak | Ya | Tidak | Ya |
| Apoteker | Tidak | Tidak | Ya | Ya |
| Kasir | Tidak | Tidak | Ya | Ya |
| Stok | Tidak | Tidak | Ya | Ya |
| Staf | Tidak | Tidak | Tidak | Ya |
| Pengaturan | Tidak | Tidak | Tidak | Ya |
| Log | Tidak | Tidak | Tidak | Ya |
| Panggilan | Ya | Ya | Ya | Ya |

**Aturan sesi**

- Sesi login disimpan sampai logout atau 2 jam tanpa aktivitas.
- Pada 60 detik terakhir muncul hitung mundur; setelah habis otomatis logout.
- Menu disaring berdasarkan role; membuka URL terlarang menampilkan `AccessDenied`.

---

## 5. Analisis Lengkap per Modul

### 5.1 Publik

**5.1.1 Landing page (`/`)**

- Header: navigasi, tombol bahasa ID/EN, tautan Staff Portal.
- Hero: nilai klinik + CTA booking.
- Pulse strip: informasi singkat layanan/jam.
- Kartu dokter, alur kunjungan, lokasi klinik, footer.
- Semua teks berasal dari kamus i18n; nama klinik dari `CLINIC.name`.

**5.1.2 Booking jadwal (`/booking`)**

- Kalender mengikuti bulan berjalan; hari ini ditandai.
- Tanggal lampau, hari tutup (default Minggu), dan tanggal di luar **7 hari ke depan**
  tidak bisa dipilih.
- Slot mengikuti pengaturan jam praktik (default 09:00–21:00, 30 menit).
- Kapasitas 4 pasien per jam; slot penuh ditandai `booked` dan tidak bisa dipilih.
- Jam yang sudah lewat hari ini tidak bisa dipilih.
- Jika API aktif, ketersediaan diambil dari server; jika tidak, dihitung dari data lokal.
- Tombol Book membawa `?date=` dan `?time=` ke halaman data pasien.

**5.1.3 Data pasien (`/booking/data`)**

- Mode **Pasien Baru**: nama, WhatsApp, jenis kunjungan, keluhan.
- Mode **Pasien Lama**: cari dengan No. RM atau No. Member **dan No. HP terdaftar**; data baru tampil setelah nomor HP cocok, dan data ditampilkan tersensor.
- Data lama yang cocok dipakai ulang; tidak membuat pasien duplikat.
- Validasi: nama minimal 3 karakter, WhatsApp 9–13 digit, keluhan wajib.
- Slot dari URL divalidasi ulang (tanggal harus bisa dibooking dan dalam 7 hari).
- Setelah submit, booking dibuat (API dahulu, fallback lokal) lalu diarahkan ke tiket.

**5.1.4 Tiket digital (`/booking/tiket/<uuid>`)**

- URL memakai `publicId` acak, bukan kode antrean dan bukan query `?code=`.
- Menampilkan kode antrean, tanggal, jam, dokter, jenis kunjungan, nama pasien.
- QR berisi kode antrean, RM (jika ada), nama, HP, jadwal, dokter.
- Tombol unduh PDF (jsPDF) dan cetak.
- Jika UUID tidak cocok, tampil “Data booking tidak ditemukan”.
- Untuk booking Resep, tiket menampilkan instruksi membawa resep asli dan status
  verifikasi front desk.

**5.1.5 Tebus resep (`/booking/resep`)**

- Field: nama, WhatsApp, foto resep. Tidak ada field dokter/nama obat/aturan pakai.
- Foto wajib; file dikompres menjadi JPEG maksimal 900px lalu disimpan di booking.
- Tidak membuat data pasien/RM baru.
- Slot pengambilan otomatis: tanggal buka terdekat dalam 7 hari.
- Tiket resep dibuat dengan kategori `Resep` dan `prescriptionVerified = false`.

**5.1.6 Bahasa publik**

- Tombol ID/EN di header publik dan halaman login.
- Tanggal dan format angka mengikuti bahasa melalui `Intl`.

### 5.2 Register / Front Desk

**5.2.1 Dashboard & live queue**

- KPI: total booking hari ini, checked-in/waiting, in room, sisa slot walk-in.
- Tabel live queue hari ini: kode, pasien, HP, jenis kunjungan, jam, status, aksi.
- Aksi: check-in, verifikasi data, lihat/verifikasi resep, batalkan booking.
- Tombol Refresh memuat ulang data.
- Data sensitif bisa disamarkan/ditampilkan dengan ikon mata.

**5.2.2 Verifikasi booking**

- Input kode booking, No. RM, No. HP, atau QR.
- Hasil menampilkan data pasien tersensor dan daftar booking terkait.
- Booking hari ini bisa langsung check-in.
- Booking dengan data belum lengkap membuka drawer pelengkapan data.
- Booking resep tidak membuka pelengkapan data; diarahkan ke drawer resep.
- Setelah check-in, teks/panel hasil verifikasi dibersihkan.

**5.2.3 Pendaftaran pasien**

Tab: Pasien Lama, Pasien Baru, Member Baru.

- **Pasien Baru**: semua data wajib; No. RM dibuat otomatis `RM-DDMMYY-NNN` (mis. `RM-081226-001`).
- **Pasien Lama**: dicari berdasarkan nama/RM/No. Member/HP/alamat, lalu data dipakai ulang.
- **Member Baru**: tidak membuat No. RM; No. Member otomatis ditampilkan sebagai
  preview dan dipakai saat simpan. Member boleh dihubungkan ke No. RM kemudian.
- Validasi: nama minimal 3 karakter, NIK 16 digit, HP 9–13 digit, HP dan NIK unik.
- Setelah simpan: bisa “Simpan Saja” atau “Lanjut Ambil Nomor” (antrean walk-in).

**5.2.4 Verifikasi resep online**

- Booking resep hari ini tampil di live queue dengan badge `Cek resep`.
- Tombol **Lihat Resep** membuka drawer berisi foto resep, kode, nama, HP, jam.
- Tombol **Verifikasi & Kirim ke Apotek**:
  - menandai `prescriptionVerified = true`,
  - mengubah status menjadi Checked-In,
  - menghapus kebutuhan verifikasi data pasien,
  - mengirim resep ke daftar Resep Online apoteker,
  - menampilkan toast.
- Resep yang belum diverifikasi tidak boleh muncul di apoteker.
- Resep tidak masuk antrean dokter.

**5.2.5 Sesi**

- Auto logout 2 jam tanpa aktivitas.
- Hitung mundur 60 detik terakhir.

### 5.3 Dokter

**5.3.1 Antrean dokter**

- Hanya booking non-Resep yang sudah Checked-In atau In Room dan datanya lengkap.
- Booking bokong/belum check-in dan booking resep tidak masuk.
- Pasien bisa dipanggil ke ruang konsultasi.

**5.3.2 Konsultasi & rekam medis**

- Data pasien, keluhan, alergi, dan riwayat tampil.
- Form SOAP (Subjektif, Objektif, Assessment, Plan) tersimpan per kunjungan.
- Rekam medis mendukung tiga kategori: Kulit, Kelamin, Estetika.
- Peta lokasi lesi mendukung tampak depan dan belakang dengan zona yang sama:
  kepala, leher/tengkuk, badan, lengan atas, lengan bawah, tangan, paha, tungkai, kaki.
- Diagnosis utama/sekunder, ICD-10, terapi, edukasi, tindak lanjut.
- Foto klinis dapat ditambahkan.

**5.3.3 Resep dokter**

- Obat dipilih dari katalog; jumlah dan aturan pakai diisi.
- Tindakan dapat ditambahkan sebagai item.
- Setelah disimpan, resep masuk daftar Resep Masuk apoteker.
- Draft resep tersimpan per kode booking.

**5.3.4 Data pasien & riwayat**

- Pencarian pasien berdasarkan nama, RM, NIK, HP, alamat.
- Detail pasien menampilkan kunjungan sebelumnya.

### 5.4 Apoteker

**5.4.1 Resep Masuk**

- Berisi resep dari dokter, dikelompokkan per kode resep.
- Detail menampilkan pasien, dokter, item obat, dosis, aturan pakai, jumlah.

**5.4.2 Resep Online**

- Hanya menampilkan booking `Resep` yang **sudah diverifikasi front desk** dan
  tanggalnya hari ini serta belum Completed.
- Foto resep tampil sebagai pratinjau.
- Tombol Panggil mengirim panggilan ke layar apotek.

**5.4.3 Serah obat**

- Checklist item obat; progres 100% menandai siap diserahkan.
- Cetak sticker obat dan surat persetujuan.
- Drawer **Serah obat & pembayaran** mencatat pembayaran di meja apotek.

**5.4.4 Kasir & stok**

- Kasir menampilkan transaksi lunas hari ini, total pendapatan, tagihan belum dibayar.
- Pencarian transaksi berdasarkan ID transaksi, invoice, pasien, kode.
- Stok: daftar obat, harga, jumlah, status menipis, tambah/ubah obat.

### 5.5 Super Admin

- **Staf**: tambah akun (Staff ID otomatis), ubah role, nonaktifkan.
  Role yang bisa dibuat hanya register, dokter, apoteker.
- **Pengaturan**: jam buka/tutup, durasi slot, hari tutup, kode display.
- **Log aktivitas**: daftar aksi API dengan waktu, aktor, peran, detail.
- **API key**: buat dan cabut key untuk integrasi.
- **Akses penuh** ke semua menu workspace.

### 5.6 Lintas Modul & Keamanan

- Semua modul memakai data yang sama (`$bookings`, `$patients`, `$prescriptions`,
  `$invoices`, `$stock`, `$staff`, `$settings`).
- Perubahan register langsung terlihat di dokter/apoteker (dengan API dan polling).
- Masking nama pada verifikasi dan layar publik untuk kunjungan privasi.
- Endpoint API dilindungi sesi login (kecuali endpoint publik booking/lookup/display).
- Foto resep disimpan sebagai data URL di booking; belum object storage.

---

## 6. Aturan Bisnis yang Wajib Diuji

| Kode | Aturan | Dampak jika salah |
| --- | --- | --- |
| BR-01 | Booking hanya untuk hari ini sampai 7 hari ke depan | Pasien bisa memesan terlalu jauh |
| BR-02 | Hari tutup (default Minggu) tidak bisa dipilih | Booking masuk hari libur |
| BR-03 | Tanggal/jam lampau tidak bisa dipilih | Booking tidak valid |
| BR-04 | Kapasitas 4 pasien per slot | Overbooking |
| BR-05 | No. RM otomatis format `RM-DDMMYY-NNN` | RM bentrok/duplikat |
| BR-06 | No. Member otomatis format `MB-<timestamp>-<5 karakter>` | Member tidak konsisten |
| BR-07 | Member baru tidak mendapat No. RM sampai dihubungkan | Data ganda |
| BR-08 | No. HP dan NIK unik antar pasien | Dua pasien bercampur |
| BR-09 | Pasien lama dicocokkan lewat RM, member, atau HP | Duplikasi pasien |
| BR-10 | Satu jam praktik = 4 kursi; slot penuh otomatis `booked` | Slot bisa dipesan melebihi kapasitas |
| BR-11 | Tiket memakai UUID acak, bukan kode antrean | Tiket orang lain bisa dilacak |
| BR-12 | Resep tidak butuh verifikasi data pasien | Alur resep terhambat |
| BR-13 | Resep harus diverifikasi front desk sebelum masuk apoteker | Obat disiapkan tanpa validasi |
| BR-14 | Resep tidak masuk antrean dokter | Antrean dokter tercampur |
| BR-15 | Pembayaran hanya di meja apotek | Tidak ada kasir terpisah |
| BR-16 | Sesi workspace habis setelah 2 jam idle | Akses tidak aman |
| BR-17 | Role hanya membuka menu kewenangannya | Akses tidak sah |
| BR-18 | Staff ID dibuat sistem, bukan input manual | ID bentrok |
| BR-19 | Kunjungan privasi disamarkan di layar publik | Privasi bocor |
| BR-20 | Data booking tidak boleh hilang saat pindah halaman/reload | Tiket hilang |

---

## 7. Data Uji dan Skenario Penyiapan

### 7.1 Data minimum sebelum eksekusi

| Kebutuhan | Contoh | Dibuat di |
| --- | --- | --- |
| Pasien lama | Nama 3+ karakter, HP unik 12 digit, NIK 16 digit | Register, Pasien Baru |
| Pasien kedua | HP dan NIK berbeda | Register |
| Member baru | Nama + HP baru, tanpa RM | Register, Member Baru |
| Booking online hari ini | Tanggal hari ini, jam tersedia | Publik `/booking` |
| Booking online besok | Tanggal besok | Publik `/booking` |
| Resep online | Foto JPG/PNG, nama, HP | Publik `/booking/resep` |
| Resep dokter | 1–3 obat dari katalog | Dokter |
| Tagihan belum dibayar | Dari resep dokter | Apoteker |
| Staf baru | Role apoteker | Super Admin |

### 7.2 Skenario penyiapan berurutan

1. Reset data (`localStorage` + `.data/clinic-state.json`).
2. Login Super Admin → cek pengaturan jam & hari tutup.
3. Register → daftarkan 2 pasien baru (catat HP/NIK).
4. Register → daftarkan 1 member baru (catat No. Member).
5. Publik → booking online pasien baru untuk hari ini.
6. Publik → booking online pasien lama memakai RM.
7. Publik → booking resep dengan foto.
8. Register → verifikasi booking online (check-in).
9. Register → verifikasi resep.
10. Dokter → konsultasi pasien, simpan SOAP + resep.
11. Apoteker → proses resep, checklist, pembayaran.
12. Super Admin → cek log, staf, pengaturan.

### 7.3 Data yang harus dicatat selama pengujian

- Kode booking setiap skenario.
- No. RM pasien dan No. Member.
- UUID tiket.
- Kode resep dan ID transaksi.
- Jam dan tanggal eksekusi (untuk mereproduksi bug).

---

## 8. Struktur Workbook Excel

### 8.1 Daftar sheet

| Sheet | Isi |
| --- | --- |
| `Ringkasan` | Rekap status, progress per sheet, grafik |
| `Publik` | Test case alur publik dan booking |
| `Resep` | Test case tebus resep end-to-end |
| `Register` | Test case front desk |
| `Dokter` | Test case dokter |
| `Apoteker` | Test case apoteker dan kasir |
| `SuperAdmin` | Test case staf, pengaturan, log, API key |
| `Integrasi` | Skenario lintas peran |
| `DataUji` | Daftar akun, pasien, kode booking, catatan data |
| `Bug` | Daftar bug yang ditemukan |
| `Panduan` | Salinan ringkas aturan bisnis dan cara pengisian |

### 8.2 Kolom standar di setiap sheet test case

```
A: ID
B: Modul
C: Fitur
D: Prasyarat
E: Langkah
F: Hasil yang diharapkan
G: Prioritas
H: Status
I: Bukti
J: Catatan
K: Penguji
L: Tanggal Uji
```

Sheet per role tidak perlu kolom `Peran` karena sudah dipisah per sheet. Jika ingin satu
sheet gabungan, tambahkan kolom `Peran` di antara `ID` dan `Modul`.

### 8.3 Data validation

- Kolom `Prioritas`: `P1`, `P2`, `P3`.
- Kolom `Status`: `Belum`, `Lulus`, `Gagal`, `Blocked`.
- Kolom `Modul`: samakan dengan nama fitur di dokumen ini.

### 8.4 Formula sheet Ringkasan

Misal data `Register` berada di baris 2–200, status di kolom H:

| Metrik | Formula |
| --- | --- |
| Total kasus | `=COUNTA(Register!A2:A200)` |
| Lulus | `=COUNTIF(Register!H2:H200,"Lulus")` |
| Gagal | `=COUNTIF(Register!H2:H200,"Gagal")` |
| Blocked | `=COUNTIF(Register!H2:H200,"Blocked")` |
| Belum | `=COUNTIF(Register!H2:H200,"Belum")` |
| Persentase selesai | `=IFERROR((B3+C4)/B2,0)` |
| Persentase lulus | `=IFERROR(B3/B2,0)` |

Ulangi pola yang sama untuk setiap sheet, lalu jumlahkan di baris total.

### 8.5 Format kondisional

- `Status = Lulus` → isi hijau muda.
- `Status = Gagal` → isi merah muda.
- `Status = Blocked` → isi kuning.
- `Status = Belum` → isi abu-abu.
- Baris dengan `Prioritas = P1` dan `Status = Gagal` → teks tebal merah.

### 8.6 Sheet Bug

```
A: ID Bug (BUG-001)
B: Tanggal
C: Test Case ID
D: Modul
E: Judul singkat
F: Severity (S1–S4)
G: Langkah reproduksi
H: Hasil aktual
I: Hasil diharapkan
J: Environment (browser, build, API aktif/tidak)
K: Bukti (nama file)
L: Status (Open, In Progress, Fixed, Retest, Closed)
M: Ditugaskan ke
```

---

## 9. Checklist Test Case per Sheet

Semua tabel di bawah memakai kolom:

`ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status`

Kolom `Status` diisi tester. ID tidak boleh diubah agar mudah dirujuk di sheet Bug.

### 9.1 Sheet Publik

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| PUB-01 | Landing | Data lokal bersih atau API aktif | Buka `/` | Hero, dokter, alur, lokasi, footer tampil; nama klinik sesuai env | P1 | |
| PUB-02 | Navigasi | Halaman utama terbuka | Klik menu Booking, lalu kembali ke Beranda | Perpindahan halaman mulus, tidak ada error konsol | P2 | |
| PUB-03 | Pilih jadwal | Buka `/booking` | Pilih tanggal buka terdekat, pilih jam tersedia | Jam terpilih berwarna brand; tombol Book aktif | P1 | |
| PUB-04 | Tanggal lampau | Buka `/booking` | Lihat tanggal sebelum hari ini | Tanggal disabled dan tidak bisa diklik | P1 | |
| PUB-05 | Hari tutup | Pengaturan default atau Super Admin menutup Minggu | Pilih hari Minggu | Tanggal disabled dengan label tutup | P1 | |
| PUB-06 | Batas 7 hari | Buka `/booking` | Geser kalender ke bulan berikutnya | Tanggal di luar 7 hari disabled; tombol bulan berikutnya nonaktif di batas | P1 | |
| PUB-07 | Jam lewat | Pilih hari ini | Lihat jam yang sudah lewat | Jam lewat disabled | P1 | |
| PUB-08 | Slot penuh | Buat 4 booking pada jam yang sama | Buka kalender dan lihat slot tersebut | Slot bertanda penuh/booked dan tidak bisa dipilih | P2 | |
| PUB-09 | URL di luar jendela | Salin URL data | Buka `/booking/data?date=<hari+30>&time=09:00` | Muncul “Data booking tidak ditemukan” | P2 | |
| PUB-10 | Booking pasien baru | Buka `/booking/data` dari pilih jam | Isi nama, WhatsApp, keluhan; submit | Booking dibuat dan diarahkan ke tiket | P1 | |
| PUB-11 | Validasi nama | Halaman data pasien | Isi nama 2 karakter, submit | Pesan error nama muncul; tidak submit | P2 | |
| PUB-12 | Validasi WhatsApp | Halaman data pasien | Isi HP 8 digit, submit | Pesan error nomor muncul | P2 | |
| PUB-13 | Keluhan wajib | Halaman data pasien | Kosongkan keluhan, submit | Tidak bisa submit, error keluhan | P2 | |
| PUB-14 | Pasien lama RM | Ada pasien terdaftar | Pilih Pasien Lama, masukkan No. RM + No. HP terdaftar | Data pasien tampil tersensor; booking memakai RM tersebut | P1 | |
| PUB-15 | Pasien lama member | Ada member terdaftar | Pilih Pasien Lama, cari No. Member + No. HP terdaftar | Data ditemukan; booking memakai identitas member | P2 | |
| PUB-16 | Pasien tidak ditemukan | Halaman data pasien | Masukkan RM acak | Pesan “tidak ditemukan” muncul | P2 | |
| PUB-17 | Tiket muncul | Booking berhasil | Amati halaman setelah submit | Tiket tampil dengan kode, tanggal, jam, dokter | P1 | |
| PUB-18 | URL UUID | Tiket terbuka | Lihat address bar | Format `/booking/tiket/<uuid>`, bukan `?code=` dan bukan kode antrean | P1 | |
| PUB-19 | UUID salah | Tiket terbuka | Ganti UUID dengan UUID lain, buka | Muncul “Data booking tidak ditemukan” | P2 | |
| PUB-20 | Reload tiket | Tiket terbuka | Muat ulang halaman | Tiket tetap tampil; data tidak hilang | P1 | |
| PUB-21 | QR tiket | Tiket terbuka | Pindai QR dengan kamera | Terbaca kode antrean, RM, nama, jadwal yang benar | P2 | |
| PUB-22 | Unduh PDF | Tiket terbuka | Klik Unduh PDF | PDF terunduh, isi sesuai tiket | P2 | |
| PUB-23 | Cetak tiket | Tiket terbuka | Klik Cetak | Dialog cetak muncul; elemen non-print tersembunyi | P3 | |
| PUB-24 | Ganti bahasa | Halaman publik | Klik ID lalu EN | Seluruh teks publik dan format tanggal berubah | P2 | |
| PUB-25 | Privasi | Booking jenis Kelamin | Buka layar antrean publik | Nama pasien tersamarkan | P2 | |
| PUB-26 | Refresh halaman | Halaman publik mana pun | Reload beberapa halaman | Tidak ada data booking yang hilang | P1 | |

### 9.2 Sheet Resep

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| RX-01 | Form resep | Buka `/booking/resep` | Amati field | Hanya nama, WhatsApp, dan foto resep; tidak ada dokter/nama obat | P1 | |
| RX-02 | Foto wajib | Form resep terbuka | Isi nama & HP, submit tanpa foto | Error “Pilih foto resep” | P1 | |
| RX-03 | Upload foto | Form resep terbuka | Pilih foto dari galeri/kamera | Pratinjau foto tampil dan bisa diganti | P1 | |
| RX-04 | Submit resep | Foto sudah dipilih | Isi nama, HP, submit | Tiket resep dibuat; tidak membuat pasien/RM baru | P1 | |
| RX-05 | Instruksi tiket | Tiket resep terbuka | Lihat isi tiket | Ada instruksi membawa resep asli dan verifikasi front desk | P2 | |
| RX-06 | Foto tersimpan | Resep sudah dikirim | Login register di perangkat lain, buka resep | Foto resep tampil di drawer register | P1 | |
| RX-07 | Tidak masuk dokter | Resep sudah terkirim | Login dokter, buka antrean | Booking resep tidak muncul | P1 | |
| RX-08 | Verifikasi front desk | Resep hari ini ada di register | Klik Lihat Resep lalu Verifikasi & Kirim ke Apotek | Status terverifikasi; toast muncul; tombol nonaktif setelahnya | P1 | |
| RX-09 | Masuk apoteker | Resep sudah diverifikasi | Login apoteker, buka Resep Online | Resep muncul dengan foto dan data pasien | P1 | |
| RX-10 | Belum diverifikasi | Resep baru belum diverifikasi | Login apoteker | Resep tidak muncul di Resep Online | P1 | |
| RX-11 | Banyak resep | Ada 3 resep hari ini | Verifikasi salah satu | Hanya yang diverifikasi muncul di apoteker | P2 | |
| RX-12 | Panggil resep | Resep terverifikasi di apoteker | Klik Panggil | Panggilan masuk ke layar antrean | P3 | |

### 9.3 Sheet Register

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| REG-01 | Login | Akun register aktif | `/staff-portal`, `RG-0021`, `aura2026` | Masuk ke `/workspace/register` | P1 | |
| REG-02 | Login salah | Akun register aktif | Password salah | Pesan error; tetap di halaman login | P1 | |
| REG-03 | Menu terbatas | Login register | Lihat sidebar | Hanya menu register dan panggilan | P1 | |
| REG-04 | URL terlarang | Login register | Buka `/workspace/staf` | Halaman AccessDenied | P1 | |
| REG-05 | KPI | Ada booking hari ini | Buka register | Total booking, waiting, in room, sisa slot sesuai data | P2 | |
| REG-06 | Verifikasi kode | Ada booking hari ini | Masukkan kode booking, klik Verifikasi | Data pasien dan booking tampil | P1 | |
| REG-07 | Verifikasi RM | Ada pasien | Masukkan No. RM | Data pasien dan booking terkait tampil | P1 | |
| REG-08 | Verifikasi HP | Ada pasien | Masukkan No. HP | Data pasien ditemukan | P2 | |
| REG-09 | Kode tidak ada | Halaman register | Masukkan kode acak | Pesan tidak ditemukan | P2 | |
| REG-10 | Scan QR | Kamera tersedia | Klik Scan QR, arahkan ke QR tiket | Drawer tertutup; hasil verifikasi tampil | P2 | |
| REG-11 | Scan manual | Kamera ditolak | Buka Scan QR, isi kode manual, Verifikasi kode | Hasil verifikasi tampil | P3 | |
| REG-12 | Masking | Hasil verifikasi tampil | Klik ikon mata | Nama/HP/NIK berubah masked dan terlihat | P2 | |
| REG-13 | Check-in | Booking valid dan lengkap | Klik Check In | Status Checked-In; panel verifikasi dibersihkan | P1 | |
| REG-14 | Data belum lengkap | Booking online tanpa data lengkap | Klik Verifikasi Data | Drawer pelengkapan data terbuka | P1 | |
| REG-15 | Simpan data | Drawer pelengkapan terbuka | Lengkapi semua field, Simpan | Pasien tersimpan; booking siap check-in | P1 | |
| REG-16 | Verifikasi resep | Ada booking Resep hari ini | Klik Lihat Resep | Drawer menampilkan foto, kode, nama, HP, jam | P1 | |
| REG-17 | Kirim resep | Drawer resep terbuka | Klik Verifikasi & Kirim ke Apotek | Status terverifikasi; toast muncul | P1 | |
| REG-18 | Resep tidak minta data | Ada booking Resep | Klik aksi pada baris resep | Tidak ada permintaan lengkapi data pasien | P1 | |
| REG-19 | Resep dobel | Resep sudah diverifikasi | Buka drawer lagi | Tombol nonaktif atau status sudah terkirim | P2 | |
| REG-20 | Pasien baru | Tab Pasien Baru | Isi semua field, Simpan Pasien | Pasien tersimpan dengan No. RM otomatis | P1 | |
| REG-21 | Format RM | Form Pasien Baru | Lihat field No. RM | Format `RM-DDMMYY-NNN` (mis. `RM-081226-001`), bukan input manual | P1 | |
| REG-22 | HP duplikat | HP pasien sudah ada | Daftarkan dengan HP sama | Error; data tidak tersimpan | P1 | |
| REG-23 | NIK duplikat | NIK pasien sudah ada | Daftarkan dengan NIK sama | Error; data tidak tersimpan | P1 | |
| REG-24 | NIK invalid | Form Pasien Baru | Isi NIK kurang dari 16 digit | Error validasi | P2 | |
| REG-25 | Pasien lama | Ada pasien | Tab Pasien Lama, cari nama/RM/HP | Data terisi otomatis; bisa buat antrean | P1 | |
| REG-26 | Buat antrean | Pasien dipilih | Pilih tujuan & keluhan, Lanjut Ambil Nomor | Nomor antrean muncul sesuai kategori | P1 | |
| REG-27 | Preview member | Tab Member Baru | Amati field | Tidak ada No. RM; No. Member langsung tampil | P1 | |
| REG-28 | Simpan member | Form member terisi | Simpan Member | Member tersimpan dengan No. Member preview | P1 | |
| REG-29 | Hubungkan RM | Member tersimpan | Isi No. RM, klik Hubungkan | RM terhubung; tampil RM + No. Member | P1 | |
| REG-30 | RM terpakai | Ada pasien dengan RM | Hubungkan member ke RM tersebut | Error “No. RM sudah dipakai pasien lain” | P2 | |
| REG-31 | Antrean member | Member tersimpan | Lanjut Ambil Nomor | Antrean dibuat untuk member | P2 | |
| REG-32 | Refresh | Halaman register | Klik Refresh | Data terbaru dimuat ulang | P2 | |
| REG-33 | Batalkan booking | Ada booking aktif | Cancel lalu Ya | Booking hilang; slot kembali tersedia | P2 | |
| REG-34 | Masking tabel | Ada booking Kelamin | Klik ikon mata di baris | Nama tersamarkan/terlihat | P2 | |
| REG-35 | Auto logout | Login register | Diamkan 2 jam | Hitung mundur 60 detik lalu logout | P2 | |

### 9.4 Sheet Dokter

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| DOK-01 | Login | Akun dokter aktif | `NK-0142`, `aura2026` | Masuk ke `/workspace/dokter` | P1 | |
| DOK-02 | Antrean valid | Ada pasien Checked-In | Buka halaman dokter | Pasien muncul di antrean | P1 | |
| DOK-03 | Belum check-in | Ada booking Booked | Buka halaman dokter | Booking Booked tidak masuk antrean | P1 | |
| DOK-04 | Resep dikecualikan | Ada resep terverifikasi | Buka halaman dokter | Booking resep tidak muncul | P1 | |
| DOK-05 | Panggil pasien | Pasien di antrean | Klik Panggil | Panggilan masuk ke layar antrean | P1 | |
| DOK-06 | Buka konsultasi | Pilih pasien | Klik pasien | Data pasien, keluhan, rekam medis tampil | P1 | |
| DOK-07 | Simpan SOAP | Form SOAP terbuka | Isi S/O/A/P, simpan | SOAP tersimpan dan tampil lagi saat dibuka | P1 | |
| DOK-08 | Rekam medis | Form rekam medis | Isi data, simpan | Data tersimpan per kunjungan | P1 | |
| DOK-09 | Validasi diagnosis | Form rekam medis | Kosongkan diagnosis, simpan | Validasi mencegah simpan | P2 | |
| DOK-10 | Peta depan | Peta lesi terbuka | Klik beberapa area tubuh depan | Area terpilih dan chip label muncul | P1 | |
| DOK-11 | Peta belakang | Pindah ke Tampak belakang | Klik area yang sama | Zona tersedia lengkap, sama seperti depan | P1 | |
| DOK-12 | Hapus area | Ada area terpilih | Klik chip area | Area terhapus dari pilihan | P2 | |
| DOK-13 | Buat resep | Konsultasi terbuka | Tambah 2 obat, simpan | Resep masuk daftar apoteker | P1 | |
| DOK-14 | Tambah tindakan | Form resep | Tambah item tindakan | Item tersimpan bersama resep | P2 | |
| DOK-15 | Riwayat | Pasien punya kunjungan lama | Buka detail pasien | Riwayat kunjungan tampil | P2 | |
| DOK-16 | Cari pasien | Ada data pasien | Cari nama/RM/NIK/HP | Hasil sesuai kata kunci | P1 | |
| DOK-17 | Serah ke apotek | Konsultasi selesai | Klik Selesaikan Konsultasi | Pasien keluar dari antrean dokter; resep masuk apoteker; status kunjungan belum selesai | P1 | |
| DOK-18 | Akses menu | Login dokter | Cek sidebar | Tidak ada menu register/apoteker/staf | P1 | |

### 9.5 Sheet Apoteker

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| APT-01 | Login | Akun apoteker aktif | `AP-0033`, `aura2026` | Masuk ke `/workspace/apoteker` | P1 | |
| APT-02 | Resep dokter masuk | Dokter sudah menyimpan resep | Buka apoteker | Resep muncul di Resep Masuk | P1 | |
| APT-03 | Resep online | Ada resep terverifikasi hari ini | Lihat panel Resep Online | Resep muncul | P1 | |
| APT-04 | Resep belum verifikasi | Ada resep baru | Lihat panel Resep Online | Resep tidak muncul | P1 | |
| APT-05 | Foto resep | Resep online tampil | Amati item | Foto resep tampil | P1 | |
| APT-06 | Panggil | Resep online tampil | Klik Panggil | Panggilan masuk ke layar apotek | P2 | |
| APT-07 | Checklist obat | Resep masuk dipilih | Centang semua item | Progres 100%; status siap diserahkan | P1 | |
| APT-08 | Sticker | Resep dipilih | Klik cetak sticker | Pop-up cetak sticker muncul | P2 | |
| APT-09 | Surat persetujuan | Resep dipilih | Klik cetak persetujuan | Dokumen tercetak | P3 | |
| APT-10 | Pembayaran | Resep siap diserahkan | Buka drawer Serah obat & pembayaran, pilih metode, bayar | Invoice lunas; transaksi tercatat | P1 | |
| APT-11 | Kasir | Ada pembayaran | Buka `/workspace/kasir` | Transaksi tampil dengan ID transaksi | P1 | |
| APT-12 | Filter transaksi | Banyak transaksi | Cari ID invoice/pasien | Hasil terfilter | P2 | |
| APT-13 | Refresh kasir | Halaman kasir | Klik Refresh | Data terbaru dimuat | P2 | |
| APT-14 | Daftar stok | Buka `/workspace/stok` | Amati tabel | Stok, harga, status tampil | P1 | |
| APT-15 | Tambah obat | Halaman stok | Tambah obat baru | Obat muncul di katalog dan stok | P1 | |
| APT-16 | Edit stok | Obat ada | Ubah jumlah/harga | Perubahan tersimpan | P2 | |
| APT-17 | Stok menipis | Stok di bawah ambang | Amati status | Label menipis tampil | P2 | |
| APT-18 | Akses menu | Login apoteker | Cek sidebar | Tidak ada menu register/dokter/staf | P1 | |
| APT-19 | Selesaikan kunjungan | Obat diserahkan dan invoice lunas | Klik Selesaikan Pasien di drawer struk | Status selesai; rekam medis terarsip; hanya apoteker/Super Admin yang melihat tombol | P1 | |

### 9.6 Sheet Super Admin

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| SA-01 | Login | Akun super admin | `SA-0001`, `aura2026` | Masuk workspace; semua menu tampil | P1 | |
| SA-02 | Tambah staf | Login super admin | Isi nama, role, password, Simpan | Staf baru dengan Staff ID otomatis | P1 | |
| SA-03 | Pilihan role | Drawer tambah staf | Lihat pilihan role | register, dokter, apoteker, dan superadmin | P1 | |
| SA-04 | Nonaktifkan | Ada staf aktif | Toggle aktif | Staf tidak bisa login | P1 | |
| SA-05 | Staff ID acak | Drawer tambah staf | Klik Acak | ID berubah format prefix + 5 karakter tanpa 0/O/1/I | P2 | |
| SA-06 | Jam praktik | Pengaturan terbuka | Ubah jam buka/tutup, simpan | Slot booking publik berubah | P1 | |
| SA-07 | Hari tutup | Pengaturan terbuka | Ubah hari tutup, simpan | Kalender publik menonaktifkan hari itu | P1 | |
| SA-08 | Kode display | Pengaturan terbuka | Ubah kode display | Layar antrean meminta kode baru | P2 | |
| SA-09 | Log | Ada aktivitas | Buka `/workspace/log` | Aktivitas tercatat dengan waktu, aktor, aksi | P1 | |
| SA-10 | Filter log | Log berisi data | Cari/filter peran | Hasil terfilter | P2 | |
| SA-11 | Muat ulang log | Halaman log | Klik Muat ulang | Data log terbaru tampil | P2 | |
| SA-12 | Buat API key | Halaman API key | Buat key baru | Key tampil sekali; metadata tercatat | P2 | |
| SA-13 | Cabut API key | Ada key aktif | Cabut key | Key tidak bisa dipakai | P3 | |
| SA-14 | Akses penuh | Login super admin | Buka semua menu | Semua menu bisa dibuka | P1 | |

### 9.7 Sheet Integrasi

| ID | Fitur | Prasyarat | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- |
| INT-01 | Booking ke register | Booking publik hari ini | Buka register | Booking tampil di Live queue | P1 | |
| INT-02 | Check-in ke dokter | Booking sudah check-in | Buka dokter | Pasien muncul di antrean dokter | P1 | |
| INT-03 | Dokter ke apoteker | Resep dokter tersimpan | Buka apoteker | Resep muncul di Resep Masuk | P1 | |
| INT-04 | Resep publik ke apoteker | Resep publik sudah diverifikasi | Buka apoteker | Resep muncul di Resep Online dengan foto | P1 | |
| INT-05 | Bayar ke kasir | Pembayaran selesai | Buka kasir | Transaksi tercatat | P1 | |
| INT-06 | Sinkronisasi | API aktif, dua browser login | Ubah data di browser A | Browser B ikut berubah dalam ±2 detik | P2 | |
| INT-07 | Reload | Setelah transaksi | Reload halaman | Data tetap ada | P1 | |
| INT-08 | Logout | Login aktif | Klik keluar | Kembali ke login; sesi berakhir | P1 | |
| INT-09 | Fokus UI | Halaman interaktif | Klik tombol/area tubuh | Tidak ada outline hitam default | P3 | |
| INT-10 | Tombol refresh | Buka tiap tabel | Klik Refresh di register, pasien, kasir, stok, staf, resep | Semua memuat ulang data | P2 | |
| INT-11 | Pengaturan ke publik | Super Admin mengubah jam | Buka booking publik | Slot mengikuti jam baru | P1 | |
| INT-12 | Nonaktif staf | Super Admin menonaktifkan staf | Coba login staf tersebut | Login ditolak | P1 | |
| INT-13 | Data master obat | Apoteker menambah obat | Dokter buka pilihan resep | Obat baru tersedia | P2 | |
| INT-14 | Tiket lama | Ada tiket dari booking lama | Buka UUID lama | Tiket tetap tampil | P2 | |

---

## 10. Urutan Eksekusi dan Dependensi

Eksekusi disarankan berurutan karena banyak test case bergantung pada data yang dibuat
sebelumnya.

| Fase | Sheet | Ketergantungan |
| --- | --- | --- |
| 1 | SuperAdmin (SA-01, SA-06, SA-07) | Tidak ada |
| 2 | Register (REG-01 s/d REG-35) | Data pasien dibuat di fase ini |
| 3 | Publik (PUB-01 s/d PUB-26) | Butuh pasien & slot |
| 4 | Resep (RX-01 s/d RX-12) | Butuh booking resep & register |
| 5 | Integrasi (INT-01 s/d INT-14) | Butuh semua data fase 2–4 |
| 6 | Dokter (DOK-01 s/d DOK-18) | Butuh booking checked-in |
| 7 | Apoteker (APT-01 s/d APT-18) | Butuh resep dokter & resep terverifikasi |
| 8 | Integrasi ulang & regresi | Setelah semua fase |

**Dependensi penting**

- RX-09 dan INT-04 membutuhkan RX-08 (verifikasi front desk).
- DOK-03 membutuhkan booking yang belum check-in.
- APT-02 membutuhkan DOK-13.
- APT-10 dan APT-11 membutuhkan APT-07.
- INT-11 membutuhkan akses Super Admin.

---

## 11. Kriteria Lulus, Severity, dan Format Bug

### 11.1 Definition of Done

- Semua test case **P1** berstatus `Lulus`.
- Tidak ada error di konsol browser pada halaman publik dan workspace.
- Alur booking → tiket → check-in → dokter → apoteker → pembayaran berjalan tanpa
  kehilangan data setelah reload.
- Resep tidak bisa masuk apoteker sebelum diverifikasi front desk.
- Semua menu mengikuti matriks akses.
- Tiket memakai UUID acak dan tidak bisa ditebak.
- Booking di luar 7 hari dan hari tutup tidak bisa dipilih.

### 11.2 Severity

| Severity | Definisi | Contoh |
| --- | --- | --- |
| S1 Blocker | Alur inti berhenti, data hilang | Tiket tidak ditemukan setelah booking |
| S2 Critical | Fitur utama salah, ada risiko data | Resep masuk apoteker tanpa verifikasi |
| S3 Major | Fitur pendukung gagal | Tombol refresh tidak bekerja |
| S4 Minor | Kosmetik/teks | Outline fokus masih terlihat |

### 11.3 Format laporan bug

```
ID Bug      : BUG-001
Test Case   : REG-16
Modul       : Register - Verifikasi Resep
Severity    : S2
Environment : Chrome 13x, npm run dev, API aktif
Langkah     : 1) ... 2) ... 3) ...
Aktual      : ...
Diharapkan  : ...
Bukti       : REG-16_foto-resep.png
Catatan     : ...
```

---

## 12. Batasan, Risiko, dan Catatan Prototype

1. **Foto resep** disimpan sebagai data URL terkompresi di dalam booking, bukan object
   storage. Ukuran besar dapat memperlambat sinkronisasi.
2. **Sinkronisasi** antar perangkat membutuhkan API lokal. Tanpa API, data hanya ada di
   browser masing-masing.
3. **Upload** hanya menyimpan nama file dan data URL; tidak ada endpoint upload terpisah.
4. **Realtime** memakai Server-Sent Events (`/api/events`) dengan polling 1,5 detik sebagai cadangan, bukan WebSocket.
5. **Prisma/D1** belum dipakai runtime; target produksi ada di `docs/BACKEND.md`.
6. **Kamera QR** membutuhkan `localhost` atau `https`; jika ditolak, gunakan input manual.
7. **Zona waktu** dihitung WIB; perangkat dengan zona lain bisa melihat selisih pada
   catatan jadwal.
8. **Nama klinik** mengikuti `PUBLIC_CLINIC_NAME`.
9. **Notifikasi** hanya toast; tidak ada email/WhatsApp.
10. **Data demo** tidak disediakan; semua data dibuat saat pengujian.
11. **Pembayaran** hanya di meja apotek; tidak ada role kasir terpisah.
12. **Member** belum punya halaman khusus; pengelolaan lewat pendaftaran dan pencarian.
13. **Foto klinis** pada rekam medis mengikuti mekanisme yang sama dengan foto resep
    (data URL), sehingga perlu diuji ukurannya.
14. **API key** dan **audit log** membutuhkan API aktif.
15. **Auto logout** dapat mengganggu pengujian panjang; siapkan login ulang.

---

## 13. Lampiran Teknis

### 13.1 Perintah

```bash
npm install
npm run dev      # aplikasi + API lokal
npm run check    # TypeScript
npm run build    # build produksi
npm start        # dist + API state
```

### 13.2 Konfigurasi penting

| Variabel | Fungsi |
| --- | --- |
| `PUBLIC_CLINIC_NAME` | Nama klinik di seluruh UI |
| `CLINIC_STATE_FILE` | Lokasi file state API (default `.data/clinic-state.json`) |
| `PORT` | Port server produksi (default 4321) |
| `TRUST_PROXY` | Aktifkan bila di belakang reverse proxy |

### 13.3 Endpoint API utama

| Method | Path | Fungsi |
| --- | --- | --- |
| POST | `/api/auth/login` | Login staf |
| GET | `/api/public/availability` | Ketersediaan slot |
| POST | `/api/booking/lookup` | Cari pasien via No. HP/NIK/No. RM + verifikasi tanggal lahir |
| POST | `/api/public/bookings` | Buat booking publik/resep |
| GET | `/api/state` | Sinkronisasi state |
| POST | `/api/patients` | Tambah pasien |
| PATCH | `/api/patients/:rm` | Ubah pasien |
| POST | `/api/bookings` | Tambah/ubah booking |
| PATCH | `/api/bookings/:code` | Ubah status booking |
| DELETE | `/api/bookings/:code` | Batalkan booking |
| POST | `/api/prescriptions` | Tambah resep |
| POST | `/api/invoices/:id/pay` | Bayar tagihan |
| GET | `/api/audit` | Log aktivitas |
| POST | `/api/keys` | Buat API key |

### 13.4 Checklist regresi khusus perubahan terbaru

| ID | Perubahan | Yang harus dicek |
| --- | --- | --- |
| REGR-01 | Tiket UUID | URL `/booking/tiket/<uuid>`; reload; UUID salah |
| REGR-02 | Batas 7 hari | Kalender, URL manual, resep pickup |
| REGR-03 | Member baru | Tanpa RM, preview member, hubungkan RM |
| REGR-04 | Verifikasi resep | Register lihat foto, verifikasi, apoteker menerima |
| REGR-05 | Persistensi data | Pindah halaman dan reload tidak menghapus booking |
| REGR-06 | Refresh tabel | Register, pasien, kasir, stok, staf, resep |
| REGR-07 | Peta lesi | Tampak depan dan belakang punya zona sama |
| REGR-08 | Outline fokus | Klik elemen tidak memunculkan kotak hitam |

---

Dokumen ini dapat diperbarui saat ada fitur baru. Jika menambah test case, gunakan
prefix sheet yang sudah ada agar mudah dilacak di Excel dan laporan bug.
