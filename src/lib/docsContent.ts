export type DocRole = 'public' | 'register' | 'dokter' | 'apoteker' | 'superadmin';

export interface Localized {
  id: string;
  en: string;
}

export type DocBlock =
  | { type: 'p'; text: Localized }
  | { type: 'list'; items: Localized[] }
  | { type: 'steps'; items: Localized[] }
  | { type: 'callout'; tone: 'info' | 'warn' | 'tip' | 'note'; title: Localized; text: Localized }
  | { type: 'table'; head: Localized[]; rows: Localized[][] };

export interface DocSection {
  id: string;
  title: Localized;
  blocks: DocBlock[];
}

export interface DocPage {
  id: string;
  group: string;
  roles: DocRole[];
  title: Localized;
  desc: Localized;
  sections: DocSection[];
}

const l = (id: string, en: string): Localized => ({ id, en });

const callout = (
  tone: 'info' | 'warn' | 'tip' | 'note',
  title: Localized,
  text: Localized,
): DocBlock => ({ type: 'callout', tone, title, text });

const row = (...cells: Localized[]): Localized[] => cells;

const w = (value: string): Localized => l(`\`${value}\``, `\`${value}\``);

export const DOC_GROUPS: { key: string; label: Localized }[] = [
  { key: 'ringkasan', label: l('Ringkasan', 'Overview') },
  { key: 'publik', label: l('Publik / Pasien', 'Public / Patient') },
  { key: 'frontdesk', label: l('Front Desk', 'Front Desk') },
  { key: 'dokter', label: l('Dokter', 'Doctor') },
  { key: 'farmasi', label: l('Apoteker & Kasir', 'Pharmacist & Cashier') },
  { key: 'admin', label: l('Super Admin / Pengaturan', 'Super Admin / Settings') },
];

export const DOC_PAGES: DocPage[] = [
  {
    id: 'ringkasan',
    group: 'ringkasan',
    roles: ['public', 'register', 'dokter', 'apoteker', 'superadmin'],
    title: l('Ikhtisar DERMA VE & peta rute', 'DERMA VE overview & route map'),
    desc: l(
      'Ringkasan modul, peran, status, dan rute aktif di aplikasi praktik DERMA VE. Semua isi diambil langsung dari kode.',
      'Summary of modules, roles, statuses, and active routes in the DERMA VE practice app. All content comes from the code.',
    ),
    sections: [
      {
        id: 'peran',
        title: l('Peran staf & akses menu', 'Staff roles & menu access'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Login memakai Staff ID di `/staff-portal`. Sesi workspace memakai cookie HttpOnly dan habis otomatis setelah 2 jam tanpa aktivitas. Setiap halaman workspace memeriksa peran lewat `useWorkspaceAccess()` di `WorkspaceGate.tsx`; pengguna yang belum login dialihkan ke `/staff-portal`.',
              'Login uses a Staff ID at `/staff-portal`. Workspace sessions use an HttpOnly cookie and expire after 2 hours without activity. Every workspace page checks the role through `useWorkspaceAccess()` in `WorkspaceGate.tsx`; unauthenticated users are sent to `/staff-portal`.',
            ),
          },
          {
            type: 'table',
            head: [l('Peran', 'Role'), l('Kode peran', 'Role code'), l('Halaman utama', 'Home page'), l('Menu', 'Menu')],
            rows: [
              row(
                l('Register / Front Desk', 'Register / Front Desk'),
                w('register'),
                w('/workspace/register'),
                l('Register, Data Pasien, Panggilan, Pengaturan, Log Sesi Login, Panduan', 'Register, Patients, Queue Display, Settings, Login Sessions, Guide'),
              ),
              row(
                l('Dokter Utama', 'Lead Doctor'),
                w('dokter'),
                w('/workspace/dokter'),
                l('Dokter Utama, Data Pasien, Layanan & Tarif, Pengaturan, Log Sesi Login, Panduan', 'Doctor, Patients, Services & Rates, Settings, Login Sessions, Guide'),
              ),
              row(
                l('Apoteker & Kasir', 'Pharmacist & Cashier'),
                w('apoteker'),
                w('/workspace/apoteker'),
                l('Apoteker, Arsip Foto Resep, Kasir Apotek, Stok Obat, Panggilan, Log Sesi Login, Panduan', 'Pharmacist, Recipe Archive, Pharmacy Cashier, Medicine Stock, Queue Display, Login Sessions, Guide'),
              ),
              row(
                l('Super Admin', 'Super Admin'),
                w('superadmin'),
                w('/workspace/staf'),
                l('Semua menu termasuk Manajemen Staf, Log Aktivitas, dan Panduan', 'All menus including Staff Management, Activity Log, and Guide'),
              ),
            ],
          },
          callout(
            'warn',
            l('Login pertama', 'First login'),
            l(
              'Akun bawaan `admin` / `admin` dan staf baru wajib mengganti password. Password awal staf baru adalah Staff ID itu sendiri. Pengguna diarahkan ke `/staff-portal/ganti-password` sebelum boleh masuk workspace.',
              'The default `admin` / `admin` account and new staff must change their password. A new staff member\'s initial password is their own Staff ID. Users are sent to `/staff-portal/ganti-password` before entering the workspace.',
            ),
          ),
        ],
      },
      {
        id: 'rute',
        title: l('Daftar rute aktif', 'Active routes'),
        blocks: [
          {
            type: 'table',
            head: [l('Rute', 'Route'), l('Halaman / komponen', 'Page / component'), l('Akses', 'Access')],
            rows: [
              row(w('/'), l('Landing (`index.astro`, `Hero`, `ServicesSection`, `DoctorCard`, `ClinicLocation`)', 'Landing (`index.astro`, `Hero`, `ServicesSection`, `DoctorCard`, `ClinicLocation`)'), l('Publik', 'Public')),
              row(w('/booking'), l('Pilih tanggal & jam (`SchedulePicker`)', 'Pick date & time (`SchedulePicker`)'), l('Publik', 'Public')),
              row(w('/booking/data'), l('Form data pasien (`PatientForm`)', 'Patient form (`PatientForm`)'), l('Publik', 'Public')),
              row(w('/booking/tiket'), l('Tiket booking + QR (`TicketCard`)', 'Booking ticket + QR (`TicketCard`)'), l('Publik (token)', 'Public (token)')),
              row(w('/booking/reschedule'), l('Ubah jadwal (`RescheduleBooking`)', 'Reschedule (`RescheduleBooking`)'), l('Publik (token)', 'Public (token)')),
              row(w('/booking/resep'), l('Tebus resep (`PrescriptionBooking`)', 'Prescription pickup (`PrescriptionBooking`)'), l('Publik', 'Public')),
              row(w('/cek-status'), l('Cek status booking', 'Check booking status'), l('Publik', 'Public')),
              row(w('/bayar/[code]'), l('Pembayaran publik (`PublicPayment`)', 'Public payment (`PublicPayment`)'), l('Publik (kode bayar)', 'Public (payment code)')),
              row(w('/bayar/selesai'), l('Halaman kembali pembayaran (`PaymentReturn`)', 'Payment return page (`PaymentReturn`)'), l('Publik', 'Public')),
              row(w('/privasi'), l('Kebijakan privasi', 'Privacy policy'), l('Publik', 'Public')),
              row(w('/staff-portal'), l('Login staf (`LoginCard`)', 'Staff login (`LoginCard`)'), l('Publik', 'Public')),
              row(w('/workspace/register'), l('Registrasi & antrean (`RegisterView`)', 'Registration & queue (`RegisterView`)'), l('Register, Dokter, Super Admin', 'Register, Doctor, Super Admin')),
              row(w('/workspace/dokter'), l('Dokter Utama (`DokterView`)', 'Lead Doctor (`DokterView`)'), l('Dokter, Super Admin', 'Doctor, Super Admin')),
              row(w('/workspace/pasien'), l('Data Pasien (`PatientDataView`)', 'Patient Data (`PatientDataView`)'), l('Register, Dokter, Super Admin', 'Register, Doctor, Super Admin')),
              row(w('/workspace/apoteker'), l('Apoteker (`ApotekerView`)', 'Pharmacist (`ApotekerView`)'), l('Apoteker, Dokter, Super Admin', 'Pharmacist, Doctor, Super Admin')),
              row(w('/workspace/arsip-resep'), l('Arsip Foto Resep (`RecipeArchiveView`)', 'Recipe Photo Archive (`RecipeArchiveView`)'), l('Apoteker, Super Admin', 'Pharmacist, Super Admin')),
              row(w('/workspace/kasir'), l('Kasir Apotek (`KasirView`)', 'Pharmacy Cashier (`KasirView`)'), l('Apoteker, Super Admin', 'Pharmacist, Super Admin')),
              row(w('/workspace/pembayaran'), l('Pembayaran (`PaymentView`)', 'Payment (`PaymentView`)'), l('Apoteker, Super Admin', 'Pharmacist, Super Admin')),
              row(w('/workspace/stok'), l('Stok Obat (`StockView`)', 'Medicine Stock (`StockView`)'), l('Apoteker, Super Admin', 'Pharmacist, Super Admin')),
              row(w('/workspace/layanan'), l('Layanan & Tarif (`ServicesView`)', 'Services & Rates (`ServicesView`)'), l('Dokter, Super Admin', 'Doctor, Super Admin')),
              row(w('/workspace/pengaturan'), l('Pengaturan jam & libur (`SettingsView`)', 'Hours & holidays settings (`SettingsView`)'), l('Register, Dokter, Super Admin', 'Register, Doctor, Super Admin')),
              row(w('/workspace/staf'), l('Manajemen Staf (`StafView`)', 'Staff Management (`StafView`)'), l('Super Admin', 'Super Admin')),
              row(w('/workspace/log'), l('Log Aktivitas (`LogView`)', 'Activity Log (`LogView`)'), l('Super Admin', 'Super Admin')),
              row(w('/workspace/sesi'), l('Log Sesi Login (`SessionLogView`)', 'Login Session Log (`SessionLogView`)'), l('Semua staf', 'All staff')),
              row(w('/workspace/profil'), l('Profil staf (`ProfileView`)', 'Staff profile (`ProfileView`)'), l('Semua staf', 'All staff')),
              row(w('/workspace/panggilan'), l('Layar antrean publik (`PanggilanView`, `DisplayLayout`)', 'Public queue display (`PanggilanView`, `DisplayLayout`)'), l('Tautan publik dari sidebar staf', 'Public link from staff sidebar')),
              row(w('/workspace/dokumentasi'), l('Panduan internal (`DocumentationView`)', 'Internal guide (`DocumentationView`)'), l('Semua staf yang login', 'All logged-in staff')),
            ],
          },
        ],
      },
      {
        id: 'status',
        title: l('Arti status', 'Status meanings'),
        blocks: [
          {
            type: 'table',
            head: [l('Modul', 'Module'), l('Status', 'Status'), l('Dipajang di', 'Shown in')],
            rows: [
              row(
                l('Antrean / kunjungan', 'Queue / visit'),
                l('Booking Online — Menunggu verifikasi front desk, Terjadwal / Belum check-in, Menunggu, Konsultasi, Menunggu obat, Di apoteker, Selesai', 'Online Booking — Awaiting front desk verification, Scheduled / Not checked in, Waiting, Consultation, Waiting for medicine, At pharmacy, Done'),
                l('`RegisterView` KPI & daftar antrean, `DokterView`, `ApotekerView`, layar `PanggilanView`', '`RegisterView` KPI & queue list, `DokterView`, `ApotekerView`, `PanggilanView` display'),
              ),
              row(
                l('Resep', 'Prescription'),
                l('Menunggu (`Pending`), Dirakit (`Compounding`), Siap diambil (`Ready for Pickup`), Selesai (`Completed`)', 'Waiting (`Pending`), Compounding, Ready for Pickup, Done (`Completed`)'),
                l('`ApotekerView`, `RecipeArchiveView`, `PrescriptionBooking`', '`ApotekerView`, `RecipeArchiveView`, `PrescriptionBooking`'),
              ),
              row(
                l('Pembayaran', 'Payment'),
                l('Menunggu pembayaran (`pending`), Lunas (`paid`), Kedaluwarsa (`expired`), Dibatalkan (`cancelled`), Gagal (`failed`)', 'Waiting for payment (`pending`), Paid (`paid`), Expired (`expired`), Cancelled (`cancelled`), Failed (`failed`)'),
                l('`PaymentView`, `PharmacyPayment`, `PublicPayment`, `/bayar/[code]`', '`PaymentView`, `PharmacyPayment`, `PublicPayment`, `/bayar/[code]`'),
              ),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'publik',
    group: 'publik',
    roles: ['public'],
    title: l('Publik / Pasien: booking, resep, dan pembayaran', 'Public / Patient: booking, prescriptions, and payment'),
    desc: l(
      'Alur pasien tanpa login: lihat layanan, pilih jadwal, isi data, terima tiket, ubah jadwal, tebus resep, dan bayar online.',
      'Patient flows without login: view services, pick a schedule, fill data, get a ticket, reschedule, request prescription pickup, and pay online.',
    ),
    sections: [
      {
        id: 'landing',
        title: l('Landing page', 'Landing page'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Halaman `/` menampilkan hero dengan ringkasan jadwal terdekat, `PulseStrip` (estimasi tunggu dan sisa kursi), kartu dokter dengan tombol `Lihat Jadwal` dan jam konsultasi aktif, grid `Layanan praktik` (6 kategori pertama, tombol `Tampilkan semua layanan`), peta Google Maps di bagian `Lokasi & akses`, dan alur `Cara Booking`.',
              'The `/` page shows a hero with the next schedule, `PulseStrip` (wait estimate and seats left), a doctor card with `Lihat Jadwal` and active consultation hours, the `Layanan praktik` grid (first 6 categories, `Show all services` toggle), a Google Maps embed in `Location & access`, and the `How to Book` steps.',
            ),
          },
          {
            type: 'list',
            items: [
              l('Tombol bahasa `ID` / `EN` mengubah seluruh teks tanpa reload (`src/lib/i18n.ts`, `id.json`, `en.json`).', 'The `ID` / `EN` language switch changes all text without reload (`src/lib/i18n.ts`, `id.json`, `en.json`).'),
              l('Peta memakai embed Google Maps tanpa API key. Bila gagal dimuat dalam 8 detik, tampil pesan `Peta tidak dapat dimuat.`, tombol `Buka di Google Maps`, dan `Coba lagi`.', 'The map uses a keyless Google Maps embed. If it fails to load within 8 seconds, it shows `The map could not be loaded.`, an `Open in Google Maps` button, and `Try again`.'),
              l('Widget aksesibilitas tersedia di halaman publik.', 'An accessibility widget is available on public pages.'),
            ],
          },
        ],
      },
      {
        id: 'booking',
        title: l('Booking jadwal (3 langkah)', 'Booking a visit (3 steps)'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/booking`, pilih tanggal di kalender (hari Minggu, hari tutup, dan tanggal lampau dinonaktifkan), lalu pilih jam yang masih punya kursi.', 'Open `/booking`, pick a date in the calendar (Sundays, closed days, and past dates are disabled), then pick a slot with seats left.'),
              l('Klik slot untuk lanjut ke `/booking/data`, isi identitas pasien (nama, NIK 16 digit, tanggal lahir, No. HP Indonesia yang valid, jenis kelamin, keluhan). Pasien lama bisa dicari lewat No. HP atau NIK.', 'Click a slot to continue to `/booking/data`, fill patient identity (name, 16-digit NIK, date of birth, valid Indonesian phone, sex, concern). Returning patients can be looked up by phone or NIK.'),
              l('Setelah tersimpan, `/booking/tiket` menampilkan tiket dengan QR. Simpan atau cetak tiket untuk ditunjukkan di resepsionis.', 'Once saved, `/booking/tiket` shows the ticket with a QR code. Save or print the ticket to show at reception.'),
            ],
          },
          {
            type: 'table',
            head: [l('Aturan', 'Rule'), l('Perilaku', 'Behavior')],
            rows: [
              row(l('Kursi per jam', 'Seats per slot'), l('Maksimal 4 pasien per slot (`SLOT_CAPACITY` di `src/stores/clinic.ts`). Slot ditandai penuh saat kursi habis.', 'Up to 4 patients per slot (`SLOT_CAPACITY` in `src/stores/clinic.ts`). A slot is marked full when seats run out.')),
              row(l('Jam lewat', 'Past slots'), l('Jam yang sudah lewat tidak bisa dipesan hari ini (`isSlotPast()`).', 'Slots already passed cannot be booked today (`isSlotPast()`).')),
              row(l('Hari tutup / libur', 'Closed / holiday days'), l('Tanggal dengan `closedDays` atau `holidays` di Pengaturan tidak menampilkan slot.', 'Dates in `closedDays` or `holidays` from Settings show no slots.')),
              row(l('No. RM', 'Medical record no.'), l('Dibuat otomatis oleh `nextRm()` dengan format `RM-DDMMYY-NNN`. Satu orang bisa punya beberapa No. RM.', 'Created automatically by `nextRm()` in `RM-DDMMYY-NNN` format. One person can have several record numbers.')),
            ],
          },
        ],
      },
      {
        id: 'reschedule',
        title: l('Ubah jadwal & cek status', 'Reschedule & check status'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/booking/reschedule`, masukkan kode booking / token atau data pencarian yang diminta.', 'Open `/booking/reschedule`, enter the booking code / token or the requested lookup data.'),
              l('Pilih tanggal dan jam baru yang tersedia, lalu simpan. Perubahan jadwal hanya bisa dilakukan satu kali per tiket.', 'Pick a new available date and time, then save. Rescheduling is allowed once per ticket.'),
              l('Gunakan `/cek-status` untuk memeriksa status booking dengan kode atau data pasien.', 'Use `/cek-status` to check booking status with the code or patient details.'),
            ],
          },
          callout(
            'note',
            l('Privasi', 'Privacy'),
            l(
              'Pencarian booking di `/booking/reschedule` memakai token bertanda tangan yang berlaku 10 menit dan hanya mengembalikan data tersamarkan.',
              'Booking lookup on `/booking/reschedule` uses a signed token valid for 10 minutes and returns masked data only.',
            ),
          ),
        ],
      },
      {
        id: 'resep',
        title: l('Tebus resep', 'Prescription pickup'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/booking/resep`, isi nama lengkap, No. WhatsApp, nama dokter peresep, catatan obat, dan unggah foto resep.', 'Open `/booking/resep`, fill full name, WhatsApp number, prescribing doctor, medicine note, and upload a photo of the prescription.'),
              l('Pilih slot pengambilan yang tersedia, lalu kirim. Sistem membuat kode dan tiket permintaan resep.', 'Pick an available pickup slot, then submit. The system creates a request code and ticket.'),
              l('Front desk memverifikasi resep, lalu apoteker menyiapkan obat. Status resep: `Menunggu`, `Dirakit`, `Siap diambil`, `Selesai`.', 'Front desk verifies the prescription, then the pharmacist prepares the medicine. Prescription status: `Waiting`, `Compounding`, `Ready for Pickup`, `Done`.'),
            ],
          },
          {
            type: 'list',
            items: [
              l('Validasi: nama minimal 3 karakter, No. WhatsApp valid, catatan obat wajib, foto resep wajib, dan ukuran foto dibatasi.', 'Validation: name at least 3 characters, valid WhatsApp number, medicine note required, prescription photo required, and photo size limited.'),
            ],
          },
        ],
      },
      {
        id: 'bayar',
        title: l('Pembayaran publik & nota PDF', 'Public payment & PDF receipt'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka tautan `/bayar/[code]` yang dikirim apoteker (atau lewat WhatsApp). Halaman menampilkan ringkasan tagihan, nomor invoice, metode, dan status.', 'Open the `/bayar/[code]` link sent by the pharmacist (or via WhatsApp). The page shows the bill, invoice number, method, and status.'),
              l('Untuk QRIS, pindai kode QR. Untuk kartu, lanjutkan di halaman checkout. Status diperbarui otomatis.', 'For QRIS, scan the QR code. For card, continue on the checkout page. Status updates automatically.'),
              l('Setelah selesai, halaman `/bayar/selesai` menampilkan hasil pembayaran.', 'When done, `/bayar/selesai` shows the payment result.'),
              l('Unduh struk/nota dalam format PDF dari halaman pembayaran atau kasir. PDF dibuat vector dan hanya boleh dicetak/di salin.', 'Download the receipt/nota as PDF from the payment page or cashier. The PDF is vector and print/copy only.'),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'frontdesk',
    group: 'frontdesk',
    roles: ['register', 'superadmin'],
    title: l('Front Desk: registrasi & antrean', 'Front Desk: registration & queue'),
    desc: l(
      'Pendaftaran pasien baru dan lama, verifikasi booking online/resep, check-in antrean, dan penanganan hari tutup.',
      'Registering new and returning patients, verifying online bookings/prescriptions, check-in, and closed-day handling.',
    ),
    sections: [
      {
        id: 'pendaftaran',
        title: l('Mendaftarkan pasien', 'Registering a patient'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/register`. Cari pasien lewat nama, No. RM, No. HP, atau No. antrean, atau klik `Scan QR` untuk memindai tiket pasien.', 'Open `/workspace/register`. Search by name, medical record no., phone, or queue no., or click `Scan QR` to scan the patient ticket.'),
              l('Jika pasien sudah terdaftar, sistem mengisi data lama. Cocokkan identitas, lalu lengkapi kolom wajib yang masih kosong.', 'If the patient exists, the system fills old data. Match the identity, then complete required fields that are still empty.'),
              l('Klik `Daftarkan Pasien` untuk walk-in, atau verifikasi booking online agar pasien masuk antrean hari ini.', 'Click `Daftarkan Patient` for walk-ins, or verify an online booking so the patient enters today\'s queue.'),
              l('Sistem membuat nomor antrean. Pasien otomatis tercatat check-in dan statusnya `Menunggu` sampai dipanggil dokter.', 'The system creates a queue number. The patient is auto check-in and stays `Waiting` until called by the doctor.'),
            ],
          },
          {
            type: 'table',
            head: [l('Field / aturan', 'Field / rule'), l('Keterangan', 'Description')],
            rows: [
              row(l('NIK', 'NIK'), l('16 digit angka; NIK ganda mengarah ke pasien yang sudah ada.', '16 digits; a duplicate NIK points to the existing patient.')),
              row(l('Tanggal lahir', 'Date of birth'), l('Tanggal valid, tidak di masa depan.', 'Valid date, not in the future.')),
              row(l('No. HP', 'Phone'), l('Nomor Indonesia yang valid; No. HP ganda mengarah ke pasien yang sudah ada.', 'Valid Indonesian number; a duplicate phone points to the existing patient.')),
              row(l('Jenis kelamin', 'Sex'), l('Wajib dipilih (`L` / `P`).', 'Required (`L` / `P`).')),
              row(l('Kolom wajib', 'Required fields'), l('Semua field wajib ditandai; pendaftaran ditolak bila ada yang kosong atau tidak valid.', 'All required fields are marked; registration is rejected if any is empty or invalid.')),
            ],
          },
        ],
      },
      {
        id: 'antrean',
        title: l('Antrean, panggilan, dan hari tutup', 'Queue, calling, and closed days'),
        blocks: [
          {
            type: 'list',
            items: [
              l('Daftar antrean menampilkan KPI `Menunggu`, `Konsultasi`, `Selesai`, dan `Total Hari Ini`.', 'The queue list shows KPIs for `Waiting`, `Consultation`, `Done`, and `Today\'s Total`.'),
              l('Verifikasi tiket/QR membuka kartu data pasien; cocokkan identitas lalu check-in atau lengkapi data.', 'Ticket/QR verification opens the patient card; match identity then check-in or complete data.'),
              l('Pemanggilan antrean dilakukan dari `/workspace/panggilan` (layar antrean) atau menu `Panggilan` yang terbuka di tab baru. Semua peran staf bisa membuka menu ini.', 'Queue calling is done from `/workspace/panggilan` (queue display) or the `Panggilan` menu that opens in a new tab. All staff roles can open it.'),
              l('Sistem mencegah antrean aktif ganda: pasien dengan antrean belum selesai tidak bisa dibuatkan antrean baru (`register.activeQueueBlocked`).', 'The system prevents duplicate active queues: a patient with an unfinished queue cannot get a new one (`register.activeQueueBlocked`).'),
            ],
          },
          callout(
            'warn',
            l('Hari tutup / libur', 'Closed / holiday day'),
            l(
              'Bila hari ini ada di `closedDays` atau `holidays` di Pengaturan, banner peringatan tampil dan tombol `Daftarkan Pasien` dinonaktifkan. Pendaftaran baru ditolak dengan pesan `register.closedError`.',
              'If today is in `closedDays` or `holidays` from Settings, a warning banner shows and the `Register Patient` button is disabled. New registrations are rejected with `register.closedError`.',
            ),
          ),
          {
            type: 'p',
            text: l(
              '`Tebus Obat Mandiri` (tanpa resep dokter) hanya membuat nomor antrean apotek tanpa No. RM dan tanpa rekam medis. Tombol ini juga mengikuti aturan hari tutup.',
              '`Tebus Obat Mandiri` (walk-in medicine pickup without a doctor prescription) only creates a pharmacy queue number without a medical record number or medical record. It also follows closed-day rules.',
            ),
          },
        ],
      },
    ],
  },
  {
    id: 'dokter',
    group: 'dokter',
    roles: ['dokter', 'superadmin'],
    title: l('Dokter: konsultasi & rekam medis', 'Doctor: consultation & medical records'),
    desc: l(
      'Memanggil pasien, memulai konsultasi, mengisi SOAP dan ICD-10, menambah terapi, foto klinis, tanda tangan, hingga rekam medis PDF.',
      'Calling patients, starting consultation, filling SOAP and ICD-10, adding therapy, clinical photos, signature, and PDF medical records.',
    ),
    sections: [
      {
        id: 'konsultasi',
        title: l('Memanggil & memulai konsultasi', 'Calling & starting consultation'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/dokter`. Daftar kunjungan hari ini menampilkan pasien `Menunggu` dan `Konsultasi`.', 'Open `/workspace/dokter`. Today\'s visit list shows `Waiting` and `Consultation` patients.'),
              l('Panggil pasien untuk masuk ruang konsultasi.', 'Call the patient into the consultation room.'),
              l('Klik `Mulai Konsultasi`. Status antrean berubah menjadi `Konsultasi` dan tombol berubah menjadi `Sedang Konsultasi`.', 'Click `Mulai Konsultasi`. Queue status changes to `Consultation` and the button becomes `Consulting`.'),
            ],
          },
        ],
      },
      {
        id: 'soap',
        title: l('Catatan SOAP & ICD-10', 'SOAP notes & ICD-10'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Panel `Catatan SOAP` memiliki empat bagian: S (subjective), O (objective), A (assessment), dan P (plan). Data tersimpan per kode kunjungan di store `$soap`.',
              'The `SOAP Notes` panel has four parts: S (subjective), O (objective), A (assessment), and P (plan). Data is saved per visit code in `$soap`.',
            ),
          },
          {
            type: 'list',
            items: [
              l('Kolom diagnosis memakai combobox ICD-10 yang bisa dicari berdasarkan kode atau deskripsi. Pilihan ditampilkan sebagai daftar; pilih untuk mengisi kode.', 'The diagnosis field uses a searchable ICD-10 combobox by code or description. Options appear in a list; pick one to set the code.'),
              l('Field tekanan darah, nadi, suhu, dan laju napas tersedia di bagian objektif.', 'Blood pressure, pulse, temperature, and respiratory rate fields are in the objective section.'),
            ],
          },
        ],
      },
      {
        id: 'resep-foto-ttd',
        title: l('Terapi, foto klinis, dan tanda tangan', 'Therapy, clinical photos, and signature'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Pada bagian resep/terapi, cari obat berdasarkan `Kode Obat` atau nama, lalu tambahkan ke daftar terapi.', 'In the prescription/therapy section, search medicine by `Kode Obat` or name, then add it to the therapy list.'),
              l('Unggah foto klinis. Foto tampil sebagai galeri dengan pratinjau lightbox; nama file bisa diubah. Nama & lokasi area tubuh bisa dipilih lewat peta tubuh (`BodyMap`).', 'Upload clinical photos. Photos show in a gallery with a lightbox preview; file names can be edited. Anatomy area and name can be picked through the body map (`BodyMap`).'),
              l('Isi tanda tangan dokter di modal tanda tangan. Kanvas dipangkas otomatis dan tanda tangan diletakkan di tengah.', 'Sign in the doctor signature modal. The canvas is trimmed automatically and the signature is centered.'),
              l('Klik `Tambah Layanan` untuk memilih layanan kunjungan lewat drawer multi-pilih, lalu simpan.', 'Click `Tambah Layanan` to pick visit services in a multi-select drawer, then save.'),
              l('Klik `Selesaikan Konsultasi` untuk meneruskan pasien ke apoteker (status `Menunggu obat` / `Di apoteker`).', 'Click `Selesaikan Konsultasi` to send the patient to the pharmacist (status `Waiting for medicine` / `At pharmacy`).'),
            ],
          },
          callout(
            'tip',
            l('Draft otomatis', 'Auto draft'),
            l(
              'Rekam medis menyimpan draft otomatis. Jika draft tertunda ada, dialog pemulihan menampilkan waktu simpan terakhir sebelum Anda melanjutkan.',
              'Medical records keep an auto draft. If a pending draft exists, a recovery dialog shows the last save time before you continue.',
            ),
          ),
        ],
      },
      {
        id: 'dokumen',
        title: l('Rekam medis PDF & data pasien', 'PDF medical record & patient data'),
        blocks: [
          {
            type: 'list',
            items: [
              l('Rekam medis yang sudah disimpan bisa dipratinjau, dicetak, dan diunduh sebagai PDF vector lewat `/api/pdf/medical-record/...`. Dokumen bersifat read-only (tidak bisa diedit).', 'Saved medical records can be previewed, printed, and downloaded as vector PDF through `/api/pdf/medical-record/...`. The document is read-only.'),
              l('Tombol `Lihat Jadwal` di landing mengarah ke alur booking pasien.', 'The `Lihat Jadwal` button on the landing page leads to the patient booking flow.'),
              l('Riwayat kunjungan pasien tersedia di `/workspace/pasien` (`PatientDataView`) dan drawer riwayat memakai data rekam medis yang sama.', 'Patient visit history is available at `/workspace/pasien` (`PatientDataView`) and the history drawer uses the same medical record data.'),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'apoteker',
    group: 'farmasi',
    roles: ['apoteker', 'superadmin'],
    title: l('Apoteker & Kasir: resep, stok, dan pembayaran', 'Pharmacist & Cashier: prescriptions, stock, and payment'),
    desc: l(
      'Memproses resep masuk, arsip foto resep, stok obat dengan Kode Obat, pembayaran QRIS/kartu, ganti metode, tagihan WhatsApp, dan nota PDF.',
      'Processing incoming prescriptions, recipe photo archive, medicine stock with Kode Obat, QRIS/card payment, method change, WhatsApp billing, and PDF receipts.',
    ),
    sections: [
      {
        id: 'resep',
        title: l('Antrean resep', 'Prescription queue'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/apoteker`. Panel `Resep Masuk` menampilkan resep dari dokter; panel `Resep Online` menampilkan resep yang sudah diverifikasi front desk.', 'Open `/workspace/apoteker`. The `Incoming Prescriptions` panel shows doctor prescriptions; `Online Prescriptions` shows prescriptions verified by front desk.'),
              l('Buka detail resep, periksa item dan foto resep, lalu siapkan obat. Status resep berubah dari `Menunggu`, `Dirakit`, `Siap diambil`, hingga `Selesai`.', 'Open the prescription detail, check items and the prescription photo, then prepare medicine. Status moves from `Waiting`, `Compounding`, `Ready for Pickup`, to `Done`.'),
              l('Resep online yang belum lengkap diverifikasi lewat tombol `Verifikasi resep` / `Verifikasi booking` di front desk.', 'Incomplete online prescriptions are verified with `Verify prescription` / `Verify booking` buttons at front desk.'),
            ],
          },
        ],
      },
      {
        id: 'arsip-stok',
        title: l('Arsip foto resep & stok obat', 'Recipe photo archive & medicine stock'),
        blocks: [
          {
            type: 'list',
            items: [
              l('`/workspace/arsip-resep` menampilkan galeri foto resep yang tersimpan di penyimpanan objek (R2) dengan pratinjau dan pencarian.', '`/workspace/arsip-resep` shows a gallery of prescription photos stored in object storage (R2) with preview and search.'),
              l('`/workspace/stok` mengelola stok obat. Cari obat berdasarkan kode, nama, atau etiket.', '`/workspace/stok` manages medicine stock. Search by code, name, or label.'),
              l('Setiap obat punya `Kode Obat`. Tombol `Acak` membuat kode otomatis (`OBT-001` dan seterusnya); kode bisa diganti sendiri dengan huruf/angka, titik, garis bawah, atau tanda hubung, panjang 2–24 karakter.', 'Each medicine has a `Kode Obat`. The `Acak` button generates a code automatically (`OBT-001` onward); you can replace it with letters/numbers, dot, underscore, or hyphen, 2–24 characters.'),
            ],
          },
          callout(
            'warn',
            l('Kode ganda', 'Duplicate code'),
            l(
              'Kode obat harus unik. Sistem menolak kode yang sudah dipakai obat lain (`stock.codeDuplicate`) atau format yang tidak valid (`stock.codeInvalid`).',
              'Medicine codes must be unique. The system rejects codes already used by another medicine (`stock.codeDuplicate`) or invalid formats (`stock.codeInvalid`).',
            ),
          ),
        ],
      },
      {
        id: 'pembayaran',
        title: l('Pembayaran & ganti metode', 'Payment & method change'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/kasir` atau `/workspace/pembayaran`. Pilih kunjungan yang siap dibayar.', 'Open `/workspace/kasir` or `/workspace/pembayaran`. Pick a visit ready for payment.'),
              l('Pada drawer `Serah obat & pembayaran` (`PharmacyPayment`), pilih metode QRIS, kartu debit/kredit, atau tunai. Untuk QRIS, kode dinamis berlaku 15 menit. Untuk kartu, halaman checkout dibuka dan status lunas diperbarui otomatis.', 'In the `Handover & payment` drawer (`PharmacyPayment`), pick QRIS, debit/credit card, or cash. For QRIS, the dynamic code is valid for 15 minutes. For card, the checkout page opens and paid status updates automatically.'),
              l('Klik `Ganti Metode` selama status masih `pending`. Pembayaran lama dibatalkan dan metode baru dibuat; URL halaman tetap stabil.', 'Click `Ganti Metode` while status is still `pending`. The old payment is cancelled and a new method is created; the page URL stays stable.'),
              l('Kirim tagihan atau struk via WhatsApp dengan `intl-tel-input` (nomor pasien terdaftar atau nomor lain). Nomor divalidasi sebelum membuka WhatsApp.', 'Send the bill or receipt via WhatsApp with `intl-tel-input` (registered patient number or another number). The number is validated before opening WhatsApp.'),
            ],
          },
          {
            type: 'list',
            items: [
              l('`Cetak Struk Thermal` mencetak struk untuk printer thermal.', '`Print Thermal Receipt` prints a receipt for a thermal printer.'),
              l('`Unduh Nota PDF` memanggil `/api/pdf/nota/...`; dokumen vector, read-only (cetak/salin boleh, ubah ditolak).', '`Download PDF Receipt` calls `/api/pdf/nota/...`; vector document, read-only (print/copy allowed, edit denied).'),
              l('Halaman publik `/bayar/[code]` menampilkan tagihan yang sama untuk pasien.', 'The public `/bayar/[code]` page shows the same bill for the patient.'),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'pengaturan',
    group: 'admin',
    roles: ['register', 'dokter', 'superadmin'],
    title: l('Pengaturan: jam operasional, konsultasi, libur, dan layanan', 'Settings: operating hours, consultation, holidays, and services'),
    desc: l(
      'Mengatur jam buka praktik, jam praktik dokter per hari, hari libur khusus, dan katalog layanan & tarif.',
      'Configure practice opening hours, daily doctor practice hours, special holidays, and the service & rate catalog.',
    ),
    sections: [
      {
        id: 'jam',
        title: l('Jam operasional & jam konsultasi dokter', 'Operating hours & doctor consultation hours'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/pengaturan` (tersedia untuk Register, Dokter, dan Super Admin).', 'Open `/workspace/pengaturan` (available to Register, Doctor, and Super Admin).'),
              l('Tab `Jam Operasional`: atur jam buka/tutup dan hari tutup rutin dengan menekan tombol hari.', 'The `Operating Hours` tab: set opening/closing times and regular closed days by toggling day buttons.'),
              l('Tab `Jam Konsultasi`: atur per hari status `Aktif`/`Libur`, jam mulai, jam selesai, durasi slot, dan kuota pasien per slot. Nilai kosong mengikuti pengaturan praktik.', 'The `Consultation Hours` tab: set per-day `Active`/`Off`, start time, end time, slot duration, and patient quota per slot. Empty values follow practice settings.'),
              l('Klik simpan. Perubahan langsung dipakai kalender booking dan jam konsultasi di landing page.', 'Click save. Changes apply immediately to the booking calendar and consultation hours on the landing page.'),
            ],
          },
          callout(
            'info',
            l('Validasi', 'Validation'),
            l(
              'Jam selesai harus lebih lambat dari jam mulai. Durasi slot dan kuota harus bilangan bulat positif. Hari libur khusus tidak boleh tanggal lampau dan tidak boleh duplikat.',
              'End time must be later than start time. Slot duration and quota must be positive integers. Special holidays cannot be in the past or duplicated.',
            ),
          ),
        ],
      },
      {
        id: 'layanan',
        title: l('Layanan & tarif', 'Services & rates'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/layanan` (Dokter dan Super Admin).', 'Open `/workspace/layanan` (Doctor and Super Admin).'),
              l('Kelola katalog layanan beserta tarif. Tarif ditampilkan dalam format Rupiah.', 'Manage the service catalog and rates. Rates are shown in Rupiah format.'),
              l('Layanan yang dipilih dokter saat kunjungan diambil dari katalog ini.', 'Services picked by the doctor during a visit come from this catalog.'),
            ],
          },
        ],
      },
      {
        id: 'panggilan',
        title: l('Layar antrean & suara panggilan', 'Queue display & call voice'),
        blocks: [
          {
            type: 'list',
            items: [
              l('`/workspace/panggilan` menampilkan layar antrean publik dengan indikator koneksi sinkronisasi.', '`/workspace/panggilan` shows the public queue display with a sync connection indicator.'),
              l('Pengaturan bahasa dan kecepatan suara panggilan tersedia di `SettingsView` (nilai suara memakai Web Speech API perangkat).', 'Call language and speed settings are in `SettingsView` (voice uses the device Web Speech API).'),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'staf',
    group: 'admin',
    roles: ['superadmin'],
    title: l('Manajemen staf, log, dan keamanan', 'Staff management, logs, and security'),
    desc: l(
      'Membuat akun staf, mengatur peran, reset password, menonaktifkan akun, dan memantau log aktivitas serta sesi login.',
      'Creating staff accounts, assigning roles, resetting passwords, deactivating accounts, and monitoring activity and login sessions.',
    ),
    sections: [
      {
        id: 'kelola-staf',
        title: l('Membuat & mengelola staf', 'Creating & managing staff'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka `/workspace/staf` sebagai Super Admin.', 'Open `/workspace/staf` as Super Admin.'),
              l('Klik `Tambah Staf`, pilih peran (Register, Dokter, Apoteker, Super Admin). Staff ID dibuat otomatis oleh `generateStaffId(role)` dengan prefix peran (`RG`, `DK`, `AP`, `SA`) dan 5 karakter acak.', 'Click `Tambah Staf`, pick a role (Register, Doctor, Pharmacist, Super Admin). The Staff ID is generated by `generateStaffId(role)` with a role prefix (`RG`, `DK`, `AP`, `SA`) and 5 random characters.'),
              l('Password awal staf baru adalah Staff ID itu sendiri. Staf wajib mengganti password saat login pertama.', 'A new staff member\'s initial password is their own Staff ID. Staff must change it on first login.'),
              l('Gunakan `Reset Password`, `Nonaktifkan`, atau `Aktifkan` dari daftar staf. Akun nonaktif tidak bisa login.', 'Use `Reset Password`, `Deactivate`, or `Activate` from the staff list. Inactive accounts cannot log in.'),
            ],
          },
          callout(
            'warn',
            l('Sesi', 'Session'),
            l(
              'Sesi workspace habis setelah 2 jam tanpa aktivitas. Hitung mundur tampil pada 60 detik terakhir (`SessionTimeout.tsx`).',
              'Workspace sessions expire after 2 hours without activity. A countdown shows in the last 60 seconds (`SessionTimeout.tsx`).',
            ),
          ),
        ],
      },
      {
        id: 'log',
        title: l('Log aktivitas, sesi login, dan profil', 'Activity log, login sessions, and profile'),
        blocks: [
          {
            type: 'list',
            items: [
              l('`/workspace/log` (Super Admin) menampilkan log aktivitas staf.', '`/workspace/log` (Super Admin) shows staff activity logs.'),
              l('`/workspace/sesi` menampilkan log sesi login. Semua peran bisa membuka halaman ini.', '`/workspace/sesi` shows login session logs. All roles can open this page.'),
              l('`/workspace/profil` mengatur foto profil, nama lengkap, dan password. Password baru minimal 6 karakter dan harus diketik dua kali dengan cocok.', '`/workspace/profil` manages profile photo, full name, and password. A new password is at least 6 characters and must be typed twice identically.'),
              l('`Panduan / Dokumentasi` (`/workspace/dokumentasi`) bisa dibuka semua staf yang sudah login.', '`Panduan / Dokumentasi` (`/workspace/dokumentasi`) is available to all logged-in staff.'),
            ],
          },
        ],
      },
    ],
  },
];

export const docText = (value: Localized, lang: 'id' | 'en'): string =>
  lang === 'en' ? value.en : value.id;

export const docPageText = (page: DocPage, lang: 'id' | 'en'): string => {
  const parts: string[] = [docText(page.title, lang), docText(page.desc, lang)];
  page.sections.forEach((section) => {
    parts.push(docText(section.title, lang));
    section.blocks.forEach((block) => {
      if (block.type === 'p') parts.push(docText(block.text, lang));
      if (block.type === 'list' || block.type === 'steps') {
        block.items.forEach((item) => parts.push(docText(item, lang)));
      }
      if (block.type === 'callout') {
        parts.push(docText(block.title, lang), docText(block.text, lang));
      }
      if (block.type === 'table') {
        block.head.forEach((cell) => parts.push(docText(cell, lang)));
        block.rows.forEach((cells) => cells.forEach((cell) => parts.push(docText(cell, lang))));
      }
    });
  });
  return parts.join(' ').toLowerCase();
};

export const DOC_PAGE_IDS = DOC_PAGES.map((page) => page.id);
