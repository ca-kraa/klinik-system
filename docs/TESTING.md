# Analisis Fitur & Checklist Pengujian — Klinik System

Dokumen ini dipakai sebagai acuan pengujian manual end-to-end. Setiap baris checklist
bisa dipindahkan langsung ke spreadsheet (satu baris = satu test case). Kolom **Status**
sengaja kosong agar diisi tester (`Lulus` / `Gagal` / `Blocked`) beserta catatan.

- Versi aplikasi: prototype Astro static + React islands + API lokal Express.
- Bahasa UI publik: Indonesia (default) dan Inggris; area workspace berbahasa Indonesia.
- Nama klinik mengikuti env `PUBLIC_CLINIC_NAME` (default `Klinik Badag`).

---

## 1. Lingkungan Pengujian

```bash
npm install
npm run dev      # aplikasi + API lokal di http://localhost:4321
npm run check    # TypeScript
npm run build    # build produksi
npm start        # dist + API state (.data/clinic-state.json)
```

| Kebutuhan | Keterangan |
| --- | --- |
| Browser | Chrome/Edge terbaru (kameras untuk scan QR butuh `https` atau `localhost`) |
| Akun demo | Password semua akun: `aura2026` |
| Register / Front Desk | `RG-0021` |
| Dokter Utama | `NK-0142` |
| Apoteker | `AP-0033` |
| Super Admin | `SA-0001` |
| Reset data | Hapus `.data/clinic-state.json` + `localStorage` browser (`dv_clinic:*`), lalu muat ulang |
| Backend opsional | Tanpa API aplikasi tetap jalan dengan `localStorage`; data tidak tersinkron antar perangkat |

Disarankan menguji dengan **dua browser/profil** (front desk dan apoteker) untuk memeriksa
sinkronisasi antrean.

---

## 2. Ringkasan Fitur per Peran

| Area | Fitur utama | Status implementasi |
| --- | --- | --- |
| Publik | Landing, dokter, alur kunjungan, lokasi klinik | Selesai |
| Publik | Booking bertahap: pilih jadwal → data pasien → tiket | Selesai |
| Publik | Kalender 7 hari ke depan, Minggu tutup, jam lewat tidak bisa dipilih | Selesai |
| Publik | Cari pasien lama dengan No. RM / No. Member (data tersensor) | Selesai |
| Publik | Tiket digital, QR, unduh PDF, cetak | Selesai |
| Publik | URL tiket memakai ID acak (`/booking/tiket/<uuid>`) | Selesai |
| Publik | Tebus resep: cukup foto resep + nama + WhatsApp | Selesai |
| Publik | Bahasa ID/EN | Selesai |
| Register | KPI kunjungan hari ini | Selesai |
| Register | Verifikasi kode/QR/No. RM/No. HP | Selesai |
| Register | Daftar pasien baru, pasien lama, member baru | Selesai |
| Register | No. RM otomatis; member memakai No. Member + bisa hubungkan RM | Selesai |
| Register | Validasi No. HP & NIK unik | Selesai |
| Register | Check-in, lengkapi data booking online, batalkan antrean | Selesai |
| Register | Lihat foto resep online dan verifikasi ke apotek | Selesai |
| Register | Tombol refresh tabel | Selesai |
| Dokter | Antrean terverifikasi, panggil pasien | Selesai |
| Dokter | SOAP, rekam medis, diagnosis, resep, riwayat kunjungan | Selesai |
| Dokter | Peta lesi tampak depan/belakang | Selesai |
| Dokter | Data pasien & pencarian | Selesai |
| Apoteker | Resep masuk, checklist obat, serah obat | Selesai |
| Apoteker | Resep online hanya yang sudah diverifikasi front desk | Selesai |
| Apoteker | Stok obat, tambah/ubah obat | Selesai |
| Apoteker | Kasir/pembayaran & log transaksi | Selesai |
| Super Admin | Semua menu + manajemen staf | Selesai |
| Super Admin | Pengaturan jam praktik, hari tutup, kode display | Selesai |
| Super Admin | Log aktivitas & API key | Selesai |
| Keamanan | Sesi login 30 menit, logout otomatis, pembatasan menu per role | Selesai |
| Keamanan | Masking data pasien pada verifikasi & layar publik | Selesai |
| Catatan | Foto resep disimpan sebagai data URL terkompresi di booking (prototype, belum object storage) | Terbatas |
| Catatan | Antrean realtime memakai polling 1,5 detik saat API aktif | Terbatas |

---

## 3. Matriks Hak Akses

| Menu | Register | Dokter | Apoteker | Super Admin |
| --- | --- | --- | --- | --- |
| `/workspace/register` | Ya | Tidak | Tidak | Ya |
| `/workspace/dokter` | Tidak | Ya | Tidak | Ya |
| `/workspace/pasien` | Tidak | Ya | Tidak | Ya |
| `/workspace/apoteker` | Tidak | Tidak | Ya | Ya |
| `/workspace/stok` | Tidak | Tidak | Ya | Ya |
| `/workspace/kasir` | Tidak | Tidak | Ya | Ya |
| `/workspace/staf` | Tidak | Tidak | Tidak | Ya |
| `/workspace/pengaturan` | Tidak | Tidak | Tidak | Ya |
| `/workspace/log` | Tidak | Tidak | Tidak | Ya |
| `/workspace/panggilan` | Ya (layar) | Ya | Ya | Ya |

---

## 4. Checklist Pengujian

Kolom **Prioritas**: P1 = wajib sebelum demo, P2 = penting, P3 = tambahan.

### 4.1 Publik — Booking & Tiket

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PUB-01 | Publik | Landing | Halaman utama tampil | Buka `/` | Hero, dokter, alur, lokasi, footer tampil; nama klinik sesuai env | P1 | |
| PUB-02 | Publik | Navigasi | Pindah halaman tanpa reload penuh | Klik menu Booking lalu kembali | Transisi halaman mulus, tidak ada error konsol | P2 | |
| PUB-03 | Publik | Booking | Pilih tanggal & jam | Buka `/booking`, pilih tanggal buka, pilih jam | Jam terpilih berwarna brand, tombol Book aktif | P1 | |
| PUB-04 | Publik | Booking | Tanggal lampau tidak bisa dipilih | Lihat kalender | Tanggal sebelum hari ini disabled | P1 | |
| PUB-05 | Publik | Booking | Hari Minggu tutup | Pilih hari Minggu | Tanggal disabled / tidak bisa lanjut | P1 | |
| PUB-06 | Publik | Booking | Batas 7 hari | Geser kalender ke bulan berikutnya | Tanggal di luar 7 hari ke depan disabled, tombol bulan berikutnya mati bila sudah batas | P1 | |
| PUB-07 | Publik | Booking | Jam yang sudah lewat | Pilih hari ini, lihat jam lampau | Jam lampau disabled | P1 | |
| PUB-08 | Publik | Booking | Slot penuh | Isi 4 booking pada jam yang sama, lihat slot | Slot berubah penuh/booked dan tidak bisa dipilih | P2 | |
| PUB-09 | Publik | Booking | URL manual di luar jendela | Buka `/booking/data?date=<tanggal+30hari>&time=09:00` | Muncul “Data booking tidak ditemukan” | P2 | |
| PUB-10 | Publik | Data pasien | Pasien baru | Isi nama, WhatsApp, keluhan, submit | Booking dibuat dan diarahkan ke tiket | P1 | |
| PUB-11 | Publik | Data pasien | Validasi nama | Isi nama 1–2 karakter | Pesan error nama muncul, tidak submit | P2 | |
| PUB-12 | Publik | Data pasien | Validasi WhatsApp | Isi nomor < 9 digit | Pesan error nomor muncul | P2 | |
| PUB-13 | Publik | Data pasien | Keluhan wajib | Kosongkan keluhan | Tidak bisa submit | P2 | |
| PUB-14 | Publik | Data pasien | Pasien lama via RM | Pilih Pasien Lama, cari No. RM | Data pasien tersensor tampil, booking memakai RM tersebut | P1 | |
| PUB-15 | Publik | Data pasien | Pasien lama via No. Member | Cari memakai No. Member | Data ditemukan dan booking memakai identitas member | P2 | |
| PUB-16 | Publik | Data pasien | Data tidak ditemukan | Masukkan RM sembarang | Pesan “tidak ditemukan” | P2 | |
| PUB-17 | Publik | Tiket | Tiket tampil setelah booking | Selesaikan booking | Halaman tiket tampil dengan kode antrean, tanggal, jam | P1 | |
| PUB-18 | Publik | Tiket | URL memakai ID acak | Perhatikan URL tiket | Format `/booking/tiket/<uuid>`, bukan `?code=` dan bukan kode antrean | P1 | |
| PUB-19 | Publik | Tiket | ID acak tidak bisa ditebak | Ganti UUID dengan UUID lain, buka | Muncul “Data booking tidak ditemukan” | P2 | |
| PUB-20 | Publik | Tiket | Reload tiket | Muat ulang halaman tiket | Tiket tetap tampil (data tidak hilang) | P1 | |
| PUB-21 | Publik | Tiket | QR | Pindai QR tiket memakai kamera | Terbaca kode antrean/RM yang benar | P2 | |
| PUB-22 | Publik | Tiket | Unduh PDF | Klik Unduh PDF | File PDF terunduh, isi sesuai tiket | P2 | |
| PUB-23 | Publik | Tiket | Cetak | Klik Cetak | Dialog cetak muncul, area non-tiket tersembunyi | P3 | |
| PUB-24 | Publik | I18n | Ganti bahasa | Klik ID/EN di header | Seluruh teks publik & format tanggal berubah | P2 | |
| PUB-25 | Publik | Privasi | Kunjungan privasi | Booking jenis Kelamin | Nama disamarkan di layar antrean publik | P2 | |

### 4.2 Publik — Tebus Resep

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| RX-01 | Publik | Resep | Form sederhana | Buka `/booking/resep` | Hanya nama, WhatsApp, foto resep; tidak ada field dokter/nama obat | P1 | |
| RX-02 | Publik | Resep | Foto wajib | Submit tanpa foto | Error “Pilih foto resep” muncul | P1 | |
| RX-03 | Publik | Resep | Upload foto | Pilih foto dari kamera/galeri | Pratinjau foto tampil | P1 | |
| RX-04 | Publik | Resep | Submit resep | Isi nama & WhatsApp, upload foto, submit | Tiket resep dibuat, tanpa membuat data pasien/RM baru | P1 | |
| RX-05 | Publik | Resep | Instruksi tiket | Buka tiket resep | Ada instruksi membawa resep asli dan verifikasi front desk | P2 | |
| RX-06 | Publik | Resep | Foto tersimpan | Selesaikan RX-04, buka tiket di perangkat lain dengan akun front desk | Foto resep terlihat di register | P1 | |
| RX-07 | Publik | Resep | Tidak masuk antrean dokter | Selesaikan RX-04 lalu login dokter | Booking resep tidak muncul di antrean dokter | P1 | |

### 4.3 Register / Front Desk

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REG-01 | Register | Login | Login valid | `/staff-portal`, Staff ID `RG-0021`, password `aura2026` | Masuk ke `/workspace/register` | P1 | |
| REG-02 | Register | Login | Password salah | Login dengan password salah | Pesan error, tetap di halaman login | P1 | |
| REG-03 | Register | Akses | Menu terbatas | Lihat sidebar | Hanya menu yang menjadi kewenangan register | P1 | |
| REG-04 | Register | Akses | Buka URL terlarang | Buka `/workspace/staf` | Halaman `AccessDenied` | P1 | |
| REG-05 | Register | Dashboard | KPI | Buka halaman register | Total booking, waiting, in room, sisa slot tampil | P2 | |
| REG-06 | Register | Verifikasi | Cari kode antrean | Ketik kode booking hari ini, klik Verifikasi | Data pasien & booking tampil | P1 | |
| REG-07 | Register | Verifikasi | Cari No. RM | Ketik RM pasien | Data pasien dan booking terkait tampil | P1 | |
| REG-08 | Register | Verifikasi | Cari No. HP | Ketik nomor HP | Data pasien ditemukan | P2 | |
| REG-09 | Register | Verifikasi | Kode tidak ada | Ketik kode acak | Pesan tidak ditemukan | P2 | |
| REG-10 | Register | Verifikasi | Scan QR | Klik Scan QR, arahkan ke QR tiket | Drawer tertutup, hasil verifikasi tampil | P2 | |
| REG-11 | Register | Verifikasi | Sembunyikan data | Klik ikon mata | Nama/HP/NIK berubah antara masked dan terlihat | P2 | |
| REG-12 | Register | Check-in | Booking online | Verifikasi booking valid, klik Check In | Status menjadi Checked-In; teks hasil verifikasi hilang | P1 | |
| REG-13 | Register | Check-in | Data belum lengkap | Booking online tanpa data lengkap, klik Verifikasi Data | Drawer pelengkapan data terbuka | P1 | |
| REG-14 | Register | Check-in | Simpan data | Lengkapi semua field, simpan | Pasien tersimpan, booking terverifikasi, bisa check-in | P1 | |
| REG-15 | Register | Check-in | Data resep | Klik aksi pada booking Resep | Tidak meminta verifikasi/lengkapi data pasien | P1 | |
| REG-16 | Register | Resep | Lihat foto | Klik Lihat Resep pada booking RX | Drawer menampilkan foto resep, kode, nama, HP, jam | P1 | |
| REG-17 | Register | Resep | Verifikasi resep | Klik Verifikasi & Kirim ke Apotek | Status resep terverifikasi, toast muncul | P1 | |
| REG-18 | Register | Resep | Terkirim ke apotek | Login apoteker, buka `/workspace/apoteker` | Booking resep terverifikasi muncul di Resep Online | P1 | |
| REG-19 | Register | Resep | Tidak dobel verifikasi | Buka resep yang sudah diverifikasi | Tombol verifikasi nonaktif / status sudah terkirim | P2 | |
| REG-20 | Register | Walk-in | Daftar pasien baru | Daftarkan Pasien → Pasien Baru, isi semua field, simpan | Pasien tersimpan dengan No. RM otomatis | P1 | |
| REG-21 | Register | Walk-in | No. RM otomatis | Perhatikan field No. RM | RM berformat `RM-DDMMYY-NNN`, tidak manual | P1 | |
| REG-22 | Register | Walk-in | Nomor HP duplikat | Daftarkan dengan HP yang sudah ada | Error, data tidak tersimpan | P1 | |
| REG-23 | Register | Walk-in | NIK duplikat | Daftarkan dengan NIK yang sudah ada | Error, data tidak tersimpan | P1 | |
| REG-24 | Register | Walk-in | NIK tidak valid | Isi NIK < 16 digit | Error validasi | P2 | |
| REG-25 | Register | Walk-in | Pasien lama | Cari nama/RM/HP, pilih pasien | Data terisi otomatis, bisa buat antrean | P1 | |
| REG-26 | Register | Walk-in | Buat antrean | Pilih tujuan & keluhan, lanjut ambil nomor | Nomor antrean muncul sesuai jenis kunjungan | P1 | |
| REG-27 | Register | Member | Preview No. Member | Pindah ke tab Member Baru | Tidak ada field No. RM; No. Member otomatis langsung tampil | P1 | |
| REG-28 | Register | Member | Simpan member | Isi data member, Simpan Member | Member tersimpan dengan No. Member tersebut | P1 | |
| REG-29 | Register | Member | Hubungkan RM | Pada kartu member, isi No. RM lalu Hubungkan | RM terhubung; tampil RM + No. Member | P1 | |
| REG-30 | Register | Member | RM sudah dipakai | Hubungkan ke RM milik pasien lain | Error “No. RM sudah dipakai pasien lain” | P2 | |
| REG-31 | Register | Member | Member buat antrean | Simpan member lalu Lanjut Ambil Nomor | Antrean dibuat untuk member tersebut | P2 | |
| REG-32 | Register | Antrean | Refresh tabel | Klik tombol Refresh | Halaman memuat ulang data terbaru | P2 | |
| REG-33 | Register | Antrean | Batalkan booking | Klik Cancel → Ya | Booking hilang, slot kembali tersedia | P2 | |
| REG-34 | Register | Antrean | Masking | Klik ikon mata pada baris Kelamin | Nama disamarkan/terlihat | P2 | |
| REG-35 | Register | Sesi | Auto logout | Diamkan 30 menit | Muncul hitung mundur 60 detik lalu logout | P2 | |

### 4.4 Dokter

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DOK-01 | Dokter | Login | Login valid | `NK-0142` / `aura2026` | Masuk ke `/workspace/dokter` | P1 | |
| DOK-02 | Dokter | Antrean | Hanya pasien terverifikasi | Lihat daftar antrean | Booking belum check-in / belum verifikasi tidak masuk antrean dokter | P1 | |
| DOK-03 | Dokter | Antrean | Resep tidak masuk | Setelah register memverifikasi resep | Booking Resep tidak muncul di antrean dokter | P1 | |
| DOK-04 | Dokter | Panggil | Panggil pasien | Klik panggil pada pasien | Panggilan masuk ke layar antrean/panggilan | P1 | |
| DOK-05 | Dokter | Konsultasi | Buka ruang konsultasi | Pilih pasien | Data pasien, keluhan, rekam medis tampil | P1 | |
| DOK-06 | Dokter | SOAP | Simpan SOAP | Isi S/O/A/P, simpan | SOAP tersimpan dan muncul saat dibuka kembali | P1 | |
| DOK-07 | Dokter | Rekam medis | Simpan rekam medis | Isi form, simpan | Data tersimpan per kunjungan | P1 | |
| DOK-08 | Dokter | Rekam medis | Validasi wajib | Kosongkan diagnosis, simpan | Validasi mencegah simpan | P2 | |
| DOK-09 | Dokter | Peta lesi | Tampak depan | Klik area tubuh depan | Area terpilih dan label muncul | P1 | |
| DOK-10 | Dokter | Peta lesi | Tampak belakang | Pindah ke Tampak belakang | Zona sama lengkap dengan depan (lengan atas/bawah, tangan, paha, tungkai, kaki) | P1 | |
| DOK-11 | Dokter | Peta lesi | Hapus tanda | Klik chip lokasi | Tanda area terhapus | P2 | |
| DOK-12 | Dokter | Resep | Buat resep | Tambah obat dari katalog, simpan | Resep masuk daftar resep apoteker | P1 | |
| DOK-13 | Dokter | Resep | Obat + tindakan | Tambah item tindakan | Item tersimpan bersama resep | P2 | |
| DOK-14 | Dokter | Riwayat | Riwayat kunjungan | Buka detail pasien | Daftar kunjungan sebelumnya tampil | P2 | |
| DOK-15 | Dokter | Pasien | Cari pasien | Cari nama/RM/NIK/HP | Hasil sesuai kata kunci | P1 | |
| DOK-16 | Dokter | Selesai | Selesaikan kunjungan | Tandai selesai | Status selesai, rekam medis terarsip | P1 | |
| DOK-17 | Dokter | Akses | Menu terbatas | Cek sidebar | Tidak ada menu register/apoteker/staf | P1 | |

### 4.5 Apoteker

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| APT-01 | Apoteker | Login | Login valid | `AP-0033` / `aura2026` | Masuk ke `/workspace/apoteker` | P1 | |
| APT-02 | Apoteker | Resep masuk | Resep dari dokter | Setelah dokter menyimpan resep | Resep muncul di daftar Resep Masuk | P1 | |
| APT-03 | Apoteker | Resep online | Hanya resep terverifikasi | Lihat panel Resep Online | Resep yang belum diverifikasi front desk tidak tampil | P1 | |
| APT-04 | Apoteker | Resep online | Foto resep | Buka resep online terverifikasi | Foto resep tampil | P1 | |
| APT-05 | Apoteker | Resep online | Panggil pasien | Klik Panggil | Panggilan masuk ke layar antrean apotek | P2 | |
| APT-06 | Apoteker | Serah obat | Checklist obat | Centang semua item resep | Progres 100%, status siap diserahkan | P1 | |
| APT-07 | Apoteker | Serah obat | Sticker obat | Klik cetak sticker | Pop-up cetak sticker muncul | P2 | |
| APT-08 | Apoteker | Serah obat | Surat persetujuan | Klik cetak persetujuan | Dokumen tercetak | P3 | |
| APT-09 | Apoteker | Pembayaran | Serah obat & bayar | Buka drawer pembayaran, pilih metode, bayar | Invoice lunas, transaksi tercatat | P1 | |
| APT-10 | Apoteker | Kasir | Log transaksi | Buka `/workspace/kasir` | Transaksi lunas tampil dengan ID transaksi | P1 | |
| APT-11 | Apoteker | Kasir | Filter pencarian | Cari ID invoice/pasien | Hasil terfilter | P2 | |
| APT-12 | Apoteker | Kasir | Refresh | Klik Refresh | Data terbaru dimuat | P2 | |
| APT-13 | Apoteker | Stok | Daftar stok | Buka `/workspace/stok` | Stok, harga, status tampil | P1 | |
| APT-14 | Apoteker | Stok | Tambah obat | Tambah obat baru | Obat muncul di katalog & stok | P1 | |
| APT-15 | Apoteker | Stok | Edit stok | Ubah jumlah/harga | Perubahan tersimpan | P2 | |
| APT-16 | Apoteker | Stok | Stok menipis | Kurangi stok di bawah ambang | Status menipis tampil | P2 | |
| APT-17 | Apoteker | Akses | Menu terbatas | Cek sidebar | Tidak ada menu register/dokter/staf | P1 | |

### 4.6 Super Admin

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SA-01 | Super Admin | Login | Login valid | `SA-0001` / `aura2026` | Masuk workspace, semua menu tampil | P1 | |
| SA-02 | Super Admin | Staf | Tambah staf | Isi nama, role, password, simpan | Staff ID otomatis (`RG/DK/AP-xxxxx`) | P1 | |
| SA-03 | Super Admin | Staf | Role terbatas | Lihat pilihan role | Hanya register/dokter/apoteker (tanpa superadmin) | P1 | |
| SA-04 | Super Admin | Staf | Nonaktifkan staf | Toggle aktif staf | Staf tidak bisa login | P1 | |
| SA-05 | Super Admin | Staf | Staff ID acak | Klik tombol Acak | ID berubah format prefix + 5 karakter tanpa 0/O/1/I | P2 | |
| SA-06 | Super Admin | Pengaturan | Ubah jam praktik | Ubah jam buka/tutup, simpan | Slot booking publik mengikuti | P1 | |
| SA-07 | Super Admin | Pengaturan | Hari tutup | Ubah hari tutup, simpan | Kalender publik menonaktifkan hari tersebut | P1 | |
| SA-08 | Super Admin | Pengaturan | Kode display | Ubah kode layar antrean | Layar meminta kode baru | P2 | |
| SA-09 | Super Admin | Log | Log aktivitas | Buka `/workspace/log` | Aktivitas API tercatat (waktu, aktor, aksi) | P1 | |
| SA-10 | Super Admin | Log | Filter log | Cari/filter peran | Hasil terfilter | P2 | |
| SA-11 | Super Admin | Log | Muat ulang | Klik Muat ulang | Data log terbaru tampil | P2 | |
| SA-12 | Super Admin | API key | Buat key | Buat API key baru | Key tampil sekali, metadata tercatat | P2 | |
| SA-13 | Super Admin | API key | Cabut key | Cabut key | Key tidak bisa dipakai lagi | P3 | |
| SA-14 | Super Admin | Semua menu | Akses penuh | Buka tiap menu | Semua menu bisa dibuka | P1 | |

### 4.7 Integrasi Lintas Peran & Regresi

| ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| INT-01 | Publik → Register | Booking online | Booking baru muncul di register | Booking publik untuk hari ini, buka register | Booking tampil di Live queue dengan status Booked | P1 | |
| INT-02 | Register → Dokter | Check-in | Setelah check-in masuk antrean dokter | Check-in booking, buka dokter | Pasien muncul di antrean dokter | P1 | |
| INT-03 | Dokter → Apoteker | Resep | Resep dokter masuk apotek | Simpan resep, buka apoteker | Resep muncul di Resep Masuk | P1 | |
| INT-04 | Publik → Register → Apoteker | Resep online | Verifikasi front desk | Submit resep publik, verifikasi di register, buka apoteker | Resep muncul di Resep Online dengan foto | P1 | |
| INT-05 | Register → Apoteker | Pembayaran | Serah obat & bayar | Selesaikan pembayaran, buka kasir | Transaksi tercatat | P1 | |
| INT-06 | Semua | Sinkronisasi | Perangkat berbeda | Buka register di browser A, apoteker di browser B | Perubahan tampil ≤ 2 detik (API aktif) | P2 | |
| INT-07 | Semua | Reload | Data tidak hilang | Reload halaman setelah transaksi | Data tetap ada (localStorage/API) | P1 | |
| INT-08 | Semua | Logout | Akhiri sesi | Klik keluar | Kembali ke halaman login, sesi berakhir | P1 | |
| INT-09 | Semua | Fokus UI | Klik elemen | Klik tombol/area tubuh | Tidak ada kotak outline hitam default | P3 | |
| INT-10 | Semua | Refresh | Tombol refresh | Cek tabel register, pasien, kasir, stok, staf, resep | Semua punya tombol Refresh yang berfungsi | P2 | |

---

## 5. Data Uji yang Disarankan

| Data | Nilai contoh | Dipakai untuk |
| --- | --- | --- |
| Pasien baru | Nama 3+ karakter, HP `0812xxxxxxx`, NIK 16 digit | REG-20 s/d REG-24 |
| HP duplikat | Pakai HP pasien yang sudah ada | REG-22 |
| NIK duplikat | Pakai NIK pasien yang sudah ada | REG-23 |
| Booking online | Tanggal hari ini, jam tersedia | INT-01 |
| Resep online | Foto JPG/PNG < 2 MB | RX-01 s/d RX-07 |
| Member | Nama + HP baru, tanpa RM | REG-27 s/d REG-31 |
| RM untuk linking | RM pasien lain yang sudah terdaftar | REG-29, REG-30 |

---

## 6. Catatan & Batasan yang Perlu Diketahui Tester

1. **Foto resep** disimpan sebagai data URL terkompresi di dalam booking. Untuk produksi
   sebaiknya diganti object storage (R2/S3) dan hanya URL yang disimpan.
2. **Sinkronisasi** antar perangkat membutuhkan API lokal (`npm run dev` / `npm start`).
   Tanpa API, data hanya tersimpan di `localStorage` masing-masing browser.
3. **Upload file** pada prototype ini hanya menyimpan nama file + data URL; tidak ada
   endpoint upload terpisah.
4. **Antrean realtime** memakai polling 1,5 detik; bukan WebSocket.
5. **Prisma/D1** belum dipakai runtime; target produksi ada di `docs/BACKEND.md`.
6. **Kamera QR** membutuhkan `localhost` atau `https`; jika ditolak, gunakan input manual.
7. **Tanggal** dihitung dengan zona WIB; perangkat dengan zona waktu lain bisa melihat
   selisih jam pada catatan jadwal.
8. **Nama klinik** mengikuti `PUBLIC_CLINIC_NAME`; jangan mengubah nama di kode.
9. **Notifikasi** hanya toast di browser; tidak ada email/WhatsApp.
10. **Data demo** tidak disediakan; semua data dibuat saat pengujian.

---

## 7. Format Spreadsheet yang Disarankan

Buat sheet terpisah per area: `Publik`, `Register`, `Dokter`, `Apoteker`, `SuperAdmin`,
`Integrasi`. Kolom:

```
ID | Peran | Fitur | Skenario | Langkah | Hasil yang diharapkan | Prioritas | Status | Catatan | Tanggal Uji | Penguji
```

Gunakan dropdown `Status`: `Belum`, `Lulus`, `Gagal`, `Blocked`. Untuk kasus gagal,
wajib isi kolom Catatan berisi langkah reproduksi dan screenshot.

---

## 8. Kriteria Selesai (Definition of Done)

- Semua test case prioritas **P1** berstatus `Lulus`.
- Tidak ada error konsol pada halaman publik maupun workspace.
- Booking → tiket → check-in → dokter → apoteker → pembayaran berjalan tanpa kehilangan data
  setelah reload.
- Resep online tidak bisa masuk apoteker sebelum diverifikasi front desk.
- Semua menu mengikuti matriks hak akses.
