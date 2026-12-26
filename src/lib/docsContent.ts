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

export const DOC_GROUPS: { key: string; label: Localized }[] = [
  { key: 'ringkasan', label: l('Tentang DERMA VE', 'About DERMA VE') },
  { key: 'publik', label: l('Untuk Pasien', 'For Patients') },
  { key: 'frontdesk', label: l('Register / Front Desk', 'Front Desk') },
  { key: 'dokter', label: l('Dokter', 'Doctor') },
  { key: 'farmasi', label: l('Apoteker', 'Pharmacist') },
  { key: 'admin', label: l('Pengaturan & Admin', 'Settings & Admin') },
];

export const DOC_PAGES: DocPage[] = [
  {
    id: 'ringkasan',
    group: 'ringkasan',
    roles: ['public', 'register', 'dokter', 'apoteker', 'superadmin'],
    title: l('Tentang DERMA VE', 'About DERMA VE'),
    desc: l(
      'DERMA VE adalah praktik privat dokter spesialis kulit, kelamin, dan estetika. Panduan ini menjelaskan cara memakai aplikasi sehari-hari untuk setiap peran.',
      'DERMA VE is a private practice of a dermatology, venereology, and aesthetics specialist. This guide explains daily use of the app for each role.',
    ),
    sections: [
      {
        id: 'alur',
        title: l('Alur kunjungan pasien', 'Patient visit flow'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Pasien bisa booking dari website, lalu datang ke praktik. Petugas mendaftarkan pasien, dokter memeriksa dan memberi resep, front desk memastikan tagihan lunas lewat tab Siap Bayar, lalu apoteker menyerahkan obat.',
              'Patients can book from the website, then come to the practice. Staff register the patient, the doctor examines and gives a prescription, front desk confirms payment through the Ready to Pay tab, then the pharmacist hands over the medicine.',
            ),
          },
          {
            type: 'steps',
            items: [
              l('Pasien booking jadwal lewat website atau datang langsung.', 'The patient books a schedule on the website or walks in.'),
              l('Register memverifikasi tiket, melengkapi data, lalu membuat nomor antrean.', 'Front desk verifies the ticket, completes the data, and creates a queue number.'),
              l('Dokter memanggil pasien, memulai konsultasi, mengisi catatan pemeriksaan, dan menyelesaikan konsultasi.', 'The doctor calls the patient, starts the consultation, fills the examination notes, and finishes the consultation.'),
              l('Front desk membuka tab Siap Bayar, memeriksa tagihan, memberi diskon bila perlu, lalu mengonfirmasi pembayaran LUNAS.', 'Front desk opens the Ready to Pay tab, checks the bill, applies a discount if needed, then confirms payment as PAID.'),
              l('Setelah lunas, resep otomatis masuk antrean apoteker. Apoteker menyiapkan obat, lalu obat diserahkan.', 'After payment, the prescription enters the pharmacist queue automatically. The pharmacist prepares and hands over the medicine.'),
            ],
          },
        ],
      },
      {
        id: 'peran',
        title: l('Peran pengguna', 'User roles'),
        blocks: [
          {
            type: 'table',
            head: [l('Peran', 'Role'), l('Tugas utama', 'Main tasks')],
            rows: [
              row(
                l('Register / Front Desk', 'Front Desk'),
                l('Mendaftarkan pasien, memverifikasi tiket, mengambil nomor antrean dokter, booking terapis per jam, mengatur antrean, dan memproses pembayaran di tab Siap Bayar.', 'Register patients, verify tickets, issue doctor queue numbers, book hourly therapist slots, manage the queue, and process payments in the Ready to Pay tab.'),
              ),
              row(
                l('Dokter Utama', 'Lead Doctor'),
                l('Memeriksa pasien, mengisi catatan medis dan resep, serta mencetak dokumen medis.', 'Examine patients, fill medical notes and prescriptions, and print medical documents.'),
              ),
              row(
                l('Apoteker', 'Pharmacist'),
                l('Menyiapkan resep yang sudah lunas, mengelola stok obat, melihat rekam medis read-only, dan menyerahkan obat.', 'Prepare prescriptions after payment, manage medicine stock, view medical records read-only, and hand over medicine.'),
              ),
              row(
                l('Super Admin', 'Super Admin'),
                l('Mengatur jam buka, jadwal dokter, hari libur, layanan, staf, melihat log, dan memulihkan data terhapus lewat Data Terhapus / Restore.', 'Set opening hours, doctor schedules, holidays, services, staff, view logs, and restore deleted data through Deleted Data / Restore.'),
              ),
            ],
          },
          callout(
            'info',
            l('Login pertama', 'First login'),
            l(
              'Staf baru masuk memakai Staff ID atau Username dan password awal berupa Staff ID itu sendiri. Saat pertama kali masuk, staf wajib mengisi nama, membuat Username, dan membuat password baru.',
              'New staff sign in with their Staff ID or Username and use the Staff ID as the initial password. On first sign-in, staff must fill their name, create a Username, and create a new password.',
            ),
          ),
        ],
      },
      {
        id: 'status',
        title: l('Arti status di aplikasi', 'Status meanings in the app'),
        blocks: [
          {
            type: 'table',
            head: [l('Bagian', 'Part'), l('Status yang mungkin muncul', 'Possible statuses')],
            rows: [
              row(
                l('Antrean pasien', 'Patient queue'),
                l('Booking online (belum diverifikasi), Terjadwal (belum check-in), Menunggu, Konsultasi, Menunggu obat, Selesai.', 'Online booking (not verified), Scheduled (not checked in), Waiting, Consultation, Waiting for medicine, Done.'),
              ),
              row(
                l('Siap Bayar', 'Ready to Pay'),
                l('Tagihan terbuka dengan tahap Siap Bayar. Pasien belum masuk antrean apoteker sampai pembayaran LUNAS.', 'Open invoice with stage Ready. The patient is not in the pharmacist queue until payment is PAID.'),
              ),
              row(
                l('Resep', 'Prescription'),
                l('Menunggu, Dirakit, Siap diambil, Selesai.', 'Waiting, Compounding, Ready for pickup, Done.'),
              ),
              row(
                l('Pembayaran', 'Payment'),
                l('Menunggu pembayaran, Lunas, Kedaluwarsa, Dibatalkan, Gagal.', 'Waiting for payment, Paid, Expired, Cancelled, Failed.'),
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
    title: l('Panduan untuk pasien', 'Patient guide'),
    desc: l(
      'Cara booking jadwal, mengubah jadwal, menebus resep, dan membayar tagihan dari website DERMA VE.',
      'How to book a schedule, reschedule, request prescription pickup, and pay a bill on the DERMA VE website.',
    ),
    sections: [
      {
        id: 'booking',
        title: l('Booking jadwal', 'Booking a schedule'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka halaman Booking. Stepper menunjukkan empat langkah: Pilih Layanan → Pilih Jadwal / Waktu → Data Pasien → Tiket.', 'Open the Booking page. The stepper shows four steps: Choose Service → Choose Date & Time → Patient Details → Ticket.'),
              l('Cari layanan lewat kolom pencarian, saring Semua / Dokter / Terapis, lalu pilih layanan. Harga ditampilkan mulai dari Rp ... per kartu.', 'Search services in the search field, filter All / Doctor / Therapist, then choose a service. Price is shown as starting from Rp ... per card.'),
              l('Layanan terapis memakai pemilih tanggal dan jam per jam. Layanan dokter langsung diarahkan ke WhatsApp admin untuk konfirmasi kedatangan; nomor antrean dokter dibuat oleh admin / front desk.', 'Therapist services use the hourly date and time picker. Doctor services go directly to the admin WhatsApp for arrival confirmation; doctor queue numbers are created by the admin / front desk.'),
              l('Isi data pasien: nama, NIK 16 digit, tanggal lahir, nomor HP, jenis kelamin, dan keluhan. Pasien lama bisa dicari lewat nomor HP atau NIK.', 'Fill the patient data: name, 16-digit ID number, date of birth, phone number, sex, and concern. Returning patients can be found by phone or ID number.'),
              l('Setelah selesai, tiket dengan kode QR tampil. Simpan atau cetak tiket untuk ditunjukkan di resepsionis.', 'When done, a ticket with a QR code appears. Save or print the ticket to show at reception.'),
            ],
          },
          {
            type: 'list',
            items: [
              l('Hari Minggu, hari libur, dan tanggal yang sudah lewat tidak bisa dipilih.', 'Sundays, holidays, and past dates cannot be selected.'),
              l('Satu jam praktik menampung maksimal 4 pasien. Slot ditutup bila kursi sudah penuh.', 'One practice slot holds up to 4 patients. The slot closes when seats are full.'),
              l('Jam yang sudah lewat tidak bisa dipesan untuk hari ini.', 'Times that have already passed cannot be booked today.'),
            ],
          },
        ],
      },
      {
        id: 'ubah',
        title: l('Mengubah jadwal & cek status', 'Rescheduling & checking status'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka halaman Ubah Jadwal, lalu masukkan data yang diminta untuk menemukan booking Anda.', 'Open the Reschedule page, then enter the requested data to find your booking.'),
              l('Pilih tanggal dan jam baru yang tersedia, lalu simpan.', 'Pick a new available date and time, then save.'),
              l('Perubahan jadwal hanya bisa dilakukan satu kali untuk setiap tiket.', 'A booking can only be rescheduled once per ticket.'),
              l('Gunakan halaman Cek Status Booking untuk melihat status kunjungan Anda, termasuk antrean yang dibuat admin / front desk.', 'Use the Check Booking Status page to view your visit status, including queues created by the admin / front desk.'),
              l('Setelah antrean dokter dibuat, admin bisa mengirim detail tiket lewat WhatsApp dari halaman Register.', 'After the doctor queue is created, the admin can send ticket details via WhatsApp from the Register page.'),
            ],
          },
        ],
      },
      {
        id: 'resep',
        title: l('Tebus resep', 'Prescription pickup'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka halaman Tebus Resep, isi nama, nomor WhatsApp, nama dokter, catatan obat, dan unggah foto resep.', 'Open the Prescription Pickup page, fill your name, WhatsApp number, doctor name, medicine note, and upload a photo of the prescription.'),
              l('Pilih jam pengambilan, lalu kirim permintaan.', 'Pick a pickup time, then submit the request.'),
              l('Petugas memeriksa resep, lalu apoteker menyiapkan obat. Anda akan menerima kabar saat obat siap diambil.', 'Staff check the prescription, then the pharmacist prepares the medicine. You will be notified when it is ready.'),
            ],
          },
          {
            type: 'list',
            items: [
              l('Nama minimal 3 karakter, nomor WhatsApp harus valid, catatan obat dan foto resep wajib diisi.', 'The name must be at least 3 characters, the WhatsApp number must be valid, and the medicine note and prescription photo are required.'),
            ],
          },
        ],
      },
      {
        id: 'bayar',
        title: l('Membayar tagihan & mengunduh nota', 'Paying a bill & downloading the receipt'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka tautan pembayaran yang dikirim petugas. Halaman ini menampilkan tagihan, nomor invoice, metode, dan status pembayaran.', 'Open the payment link sent by staff. This page shows the bill, invoice number, method, and payment status.'),
              l('Pilih QRIS lalu pindai kode QR, atau pilih kartu lalu lanjutkan di halaman pembayaran kartu.', 'Choose QRIS and scan the QR code, or choose card and continue on the card payment page.'),
              l('Status pembayaran berubah otomatis setelah pembayaran berhasil.', 'Payment status updates automatically after payment succeeds.'),
              l('Nota atau struk bisa diunduh dalam bentuk PDF dari halaman pembayaran.', 'The receipt can be downloaded as a PDF from the payment page.'),
            ],
          },
          callout(
            'warn',
            l('Keamanan', 'Security'),
            l(
              'DERMA VE tidak pernah meminta kode OTP, PIN, atau CVV kartu di luar halaman pembayaran resmi.',
              'DERMA VE never asks for your card OTP, PIN, or CVV outside the official payment page.',
            ),
          ),
        ],
      },
    ],
  },
  {
    id: 'frontdesk',
    group: 'frontdesk',
    roles: ['register', 'superadmin'],
    title: l('Register / Front Desk', 'Front Desk'),
    desc: l(
      'Mendaftarkan pasien baru dan lama, memverifikasi tiket atau QR, mengambil nomor antrean dokter, booking terapis, mengatur antrean, memproses pembayaran di tab Siap Bayar, dan menangani hari tutup.',
      'Registering new and returning patients, verifying tickets or QR codes, issuing doctor queue numbers, booking therapists, managing the queue, processing payments in the Ready to Pay tab, and handling closed days.',
    ),
    sections: [
      {
        id: 'pendaftaran',
        title: l('Mendaftarkan pasien', 'Registering a patient'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka menu Register. Cari pasien lewat nama, nomor rekam medis, nomor HP, atau nomor antrean. Bisa juga dengan tombol Scan QR untuk memindai tiket pasien.', 'Open the Register menu. Search the patient by name, medical record number, phone number, or queue number. You can also use Scan QR to scan the patient ticket.'),
              l('Jika data pasien sudah ada, aplikasi mengisi data lama. Cocokkan identitas, lalu lengkapi kolom wajib yang masih kosong.', 'If the patient already exists, the app fills the old data. Match the identity, then complete required fields that are still empty.'),
              l('Klik Ambil Nomor Antrean untuk membuat antrean layanan dokter, atau Booking Terapis untuk memilih layanan terapis, tanggal, dan slot per jam yang tersedia.', 'Click Take Queue Number to create a doctor service queue, or Book Therapist to pick a therapist service, date, and an available hourly slot.'),
              l('Klik Daftarkan Pasien untuk pasien yang datang langsung, atau verifikasi booking online agar pasien masuk antrean hari ini.', 'Click Register Patient for walk-ins, or verify an online booking so the patient joins today\'s queue.'),
              l('Aplikasi membuat nomor antrean dan menandai pasien sudah check-in. Status pasien menjadi Menunggu sampai dipanggil dokter.', 'The app creates a queue number and marks the patient as checked in. The patient status becomes Waiting until called by the doctor.'),
              l('Setiap baris antrean menampilkan audit trail: Didaftarkan oleh nama staf atau Daftar Mandiri Online, beserta waktu, dan Diverifikasi oleh nama staf beserta waktu.', 'Each queue row shows an audit trail: Registered by staff name or Self-registered Online, with time, and Verified by staff name with time.'),
            ],
          },
          {
            type: 'table',
            head: [l('Data', 'Field'), l('Aturan', 'Rule')],
            rows: [
              row(l('NIK', 'ID number'), l('Wajib 16 digit angka. Jika NIK sudah terdaftar, data pasien lama akan muncul.', 'Must be 16 digits. If the ID number is already registered, the old patient data appears.')),
              row(l('Tanggal lahir', 'Date of birth'), l('Harus tanggal yang valid dan bukan tanggal di masa depan.', 'Must be a valid date and not in the future.')),
              row(l('Nomor HP', 'Phone number'), l('Harus nomor Indonesia yang valid. Jika sudah terdaftar, data pasien lama akan muncul.', 'Must be a valid Indonesian number. If already registered, the old patient data appears.')),
              row(l('Jenis kelamin', 'Sex'), l('Wajib dipilih.', 'Required.')),
              row(l('Kolom wajib', 'Required fields'), l('Semua kolom bertanda wajib harus diisi dengan benar sebelum pasien bisa didaftarkan.', 'All required fields must be filled correctly before the patient can be registered.')),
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
              l('Ringkasan antrean menampilkan jumlah pasien Menunggu, Konsultasi, Selesai, dan Total Hari Ini.', 'The queue summary shows counts for Waiting, Consultation, Done, and Today\'s Total.'),
              l('Verifikasi tiket atau QR membuka kartu data pasien. Cocokkan identitas, lalu check-in atau lengkapi data.', 'Verifying a ticket or QR opens the patient data card. Match the identity, then check in or complete the data.'),
              l('Panggilan antrean dibuka lewat menu Panggilan. Menu ini terbuka di tab baru sebagai layar antrean.', 'Queue calling is opened from the Panggilan menu. It opens in a new tab as the queue display.'),
              l('Pasien yang masih punya antrean aktif tidak bisa dibuatkan antrean baru. Selesaikan kunjungan lama terlebih dahulu.', 'A patient with an active queue cannot get a new queue. Finish the old visit first.'),
              l('Pesan Tidak ada slot tersisa mengikuti jam buka, hari tutup, dan hari libur di Pengaturan. Hari tutup menampilkan pesan praktik tutup, sedangkan hari buka yang penuh menampilkan semua slot sudah penuh.', 'The No slots left message follows opening hours, closed days, and holidays in Settings. A closed day shows the clinic closed message, while a full open day shows that all slots are booked.'),
              l('Aplikasi mengirim notifikasi browser dan suara MP3 untuk booking online baru, tagihan siap bayar, dan resep yang siap diproses apoteker. Saat modal izin notifikasi muncul, tombol Keluar mengakhiri sesi dan kembali ke halaman login.', 'The app sends browser notifications and an MP3 sound for new online bookings, invoices ready to pay, and prescriptions ready for the pharmacist. On the notification permission modal, Sign out ends the session and returns to the login page.'),
            ],
          },
          callout(
            'warn',
            l('Hari tutup atau libur', 'Closed or holiday day'),
            l(
              'Jika hari ini tutup atau libur, muncul peringatan dan tombol pendaftaran (Ambil Nomor Antrean, Booking Terapis, Daftarkan Pasien) dinonaktifkan. Pendaftaran baru tidak bisa dilakukan.',
              'If today is closed or a holiday, a warning appears and the registration buttons (Take Queue Number, Book Therapist, Register Patient) are disabled. New registrations cannot be made.',
            ),
          ),
          {
            type: 'p',
            text: l(
              'Tebus Obat Mandiri dipakai untuk pasien yang membeli obat tanpa resep dokter. Fitur ini hanya membuat nomor antrean apotek, tanpa membuat nomor rekam medis. Aturan hari tutup juga berlaku.',
              'Tebus Obat Mandiri is used for patients buying medicine without a doctor prescription. This feature only creates a pharmacy queue number, without a medical record number. Closed-day rules also apply.',
            ),
          },
        ],
      },
      {
        id: 'siap-bayar',
        title: l('Siap Bayar & diskon', 'Ready to Pay & discounts'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Alur pembayaran: Dokter Selesai → Front Desk (Siap Bayar, LUNAS) → Apoteker. Resep tidak muncul di antrean apoteker sebelum front desk mengonfirmasi pembayaran.',
              'Payment flow: Doctor finishes → Front Desk (Ready to Pay, PAID) → Pharmacist. A prescription does not appear in the pharmacist queue until front desk confirms payment.',
            ),
          },
          {
            type: 'steps',
            items: [
              l('Setelah dokter menyelesaikan konsultasi, tagihan tampil di bagian Siap Bayar pada halaman Register.', 'After the doctor finishes the consultation, the bill appears in the Ready to Pay section of the Register page.'),
              l('Klik Bayar, lalu pilih metode: Cash (Tunai), QRIS, atau Debit / Credit Card. Untuk non-tunai, isi No. Referensi EDC.', 'Click Pay, then choose a method: Cash, QRIS, or Debit / Credit Card. For non-cash payments, fill the EDC Reference No.'),
              l('Diskon bisa dimasukkan sebagai Persen (%) antara 0–100 atau Nominal (Rp) antara 0–subtotal. Saat mode diganti, nilai diskon otomatis dikonversi.', 'The discount can be entered as Percent (%) between 0–100 or Nominal (Rp) between 0–subtotal. When the mode changes, the discount value converts automatically.'),
              l('Semua input nominal Rupiah memakai pemisah ribuan, misalnya 1.000.000, tetapi data yang dikirim ke server tetap angka polos 1000000.', 'All Rupiah amount inputs use thousand separators, for example 1,000,000 in the display, while the value sent to the server stays a plain number.'),
              l('Ringkasan pembayaran menampilkan Subtotal, Diskon beserta mode dan nominalnya, lalu Total Akhir. Server menghitung ulang diskon dan total untuk mencegah manipulasi.', 'The payment summary shows Subtotal, the Discount with its mode and amount, then Final Total. The server recalculates the discount and total to prevent manipulation.'),
              l('Setelah LUNAS, nota menampilkan baris diskon dengan mode (misalnya Diskon (10%) atau Diskon (Rp)), lalu resep otomatis pindah ke antrean apoteker.', 'After payment is PAID, the receipt shows the discount line with its mode (for example Discount (10%) or Discount (Rp)), then the prescription moves to the pharmacist queue automatically.'),
            ],
          },
        ],
      },
      {
        id: 'trouble',
        title: l('Kendala yang sering terjadi', 'Common issues'),
        blocks: [
          {
            type: 'table',
            head: [l('Kendala', 'Issue'), l('Cara menangani', 'How to handle')],
            rows: [
              row(l('Tombol daftar tidak bisa ditekan', 'Register button is disabled'), l('Periksa apakah hari ini termasuk hari tutup atau hari libur di menu Pengaturan.', 'Check whether today is a closed day or holiday in the Settings menu.')),
              row(l('Pasien tidak bisa dibuat antrean baru', 'Patient cannot get a new queue'), l('Pasien masih punya antrean aktif. Buka antrean lama dan selesaikan kunjungannya.', 'The patient still has an active queue. Open the old queue and finish the visit.')),
              row(l('Tiket QR tidak terbaca', 'QR ticket cannot be read'), l('Cari pasien manual lewat nama, nomor HP, atau nomor antrean.', 'Find the patient manually by name, phone number, or queue number.')),
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'dokter',
    group: 'dokter',
    roles: ['dokter', 'superadmin'],
    title: l('Panduan dokter', 'Doctor guide'),
    desc: l(
      'Memanggil pasien, memulai konsultasi, mengisi catatan pemeriksaan, menambah resep dan foto, lalu mengirim tagihan ke Siap Bayar front desk dan mencetak rekam medis.',
      'Calling patients, starting consultation, filling examination notes, adding prescriptions and photos, then sending the bill to front desk Ready to Pay and printing the medical record.',
    ),
    sections: [
      {
        id: 'konsultasi',
        title: l('Memanggil dan memulai konsultasi', 'Calling and starting consultation'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka menu Dokter Utama. Daftar kunjungan hari ini menampilkan pasien yang Menunggu dan sedang Konsultasi.', 'Open the Lead Doctor menu. Today\'s visit list shows patients who are Waiting or in Consultation.'),
              l('Panggil pasien untuk masuk ke ruang konsultasi.', 'Call the patient into the consultation room.'),
              l('Klik Mulai Konsultasi. Hanya ada satu tombol ini. Status pasien berubah menjadi Konsultasi, dan tombol berubah menjadi Sedang Konsultasi.', 'Click Start Consultation. There is only one such button. The patient status changes to Consultation, and the button becomes Consulting.'),
              l('Sebelum Mulai Konsultasi, hanya identitas pasien (nama, NIK, umur) serta tombol Panggil dan Mulai Konsultasi yang aktif. Tombol Rekam Medis, Riwayat Kunjungan, dan seluruh formulir SOAP, tindakan, serta resep terkunci di balik overlay.', 'Before Start Consultation, only patient identity (name, ID number, age) plus the Call and Start Consultation buttons are active. Medical Record, Visit History, and the whole SOAP, treatment, and prescription form are locked behind an overlay.'),
              l('Setelah Mulai Konsultasi ditekan, overlay hilang, formulir terbuka, dan rekam medis baru bisa disimpan.', 'After Start Consultation is pressed, the overlay disappears, the form unlocks, and the medical record can be saved.'),
            ],
          },
          callout(
            'info',
            l('Format umur lengkap', 'Full age format'),
            l(
              'Di header dokter, Data Pasien, dan dokumen rekam medis, umur selalu ditampilkan lengkap: X tahun Y bulan Z hari, dihitung dari tanggal lahir memakai zona waktu praktik.',
              'In the doctor header, Patient Data, and medical record documents, age is always shown in full: X years Y months Z days, calculated from the date of birth using the practice timezone.',
            ),
          ),
        ],
      },
      {
        id: 'catatan',
        title: l('Catatan pemeriksaan & diagnosis', 'Examination notes & diagnosis'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Panel Catatan SOAP dipakai untuk menulis pemeriksaan dalam empat bagian: keluhan pasien, hasil pemeriksaan, diagnosis, dan rencana terapi.',
              'The SOAP Notes panel is used to write the examination in four parts: patient complaint, examination results, diagnosis, and treatment plan.',
            ),
          },
          {
            type: 'list',
            items: [
              l('Kolom diagnosis bisa dicari berdasarkan kode atau nama diagnosis, lalu pilih dari daftar.', 'The diagnosis field can be searched by code or diagnosis name, then pick from the list.'),
              l('Tekanan darah, nadi, suhu, dan laju napas bisa diisi di bagian hasil pemeriksaan.', 'Blood pressure, pulse, temperature, and breathing rate can be filled in the examination results section.'),
            ],
          },
        ],
      },
      {
        id: 'resep',
        title: l('Resep, foto klinis, layanan, dan tanda tangan', 'Prescription, clinical photos, services, and signature'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Di bagian I. Terapi dan Tatalaksana, dokter bisa langsung menambah obat memakai combobox pencarian kode atau nama obat. Kolom diberi label Jenis, Nama Obat, Jumlah, dan Keterangan / Aksi.', 'In section I. Therapy and Treatment, the doctor can add medicine directly using the searchable code or name combobox. Columns are labeled Type, Medicine Name, Quantity, and Notes / Action.'),
              l('Unggah foto klinis. Di lightbox, tombol Next / Prev, tombol panah kiri / kanan, dan Esc berfungsi; nama foto bisa diubah dan tetap tersimpan setelah dibuka ulang.', 'Upload clinical photos. In the lightbox, Next / Prev buttons, left / right arrow keys, and Esc work; photo labels can be renamed and stay saved after reopening.'),
              l('Status buka / tutup bagian pemeriksaan (misalnya Venereology atau Estetika) disimpan per rekam medis, sehingga tetap sama setelah halaman dimuat ulang.', 'The open / closed state of examination sections (for example Venereology or Aesthetics) is saved per medical record, so it stays the same after reloading the page.'),
              l('Isi tanda tangan di panel tanda tangan. Tanda tangan otomatis dirapikan dan diletakkan di tengah.', 'Sign in the signature panel. The signature is trimmed automatically and centered.'),
              l('Klik Tambah Layanan untuk memilih layanan kunjungan, lalu simpan.', 'Click Add Services to pick visit services, then save.'),
              l('Klik Selesaikan Konsultasi. Tagihan layanan dan obat masuk ke Siap Bayar front desk; apoteker baru bisa memproses resep setelah front desk mengonfirmasi pembayaran LUNAS.', 'Click Finish Consultation. Service and medicine bills go to front desk Ready to Pay; the pharmacist can process the prescription only after front desk confirms payment is PAID.'),
            ],
          },
          callout(
            'tip',
            l('Draft otomatis', 'Auto draft'),
            l(
              'Catatan pemeriksaan disimpan otomatis sebagai draft. Jika ada draft yang belum selesai, aplikasi menawarkan untuk melanjutkannya.',
              'Examination notes are saved automatically as a draft. If an unfinished draft exists, the app offers to continue it.',
            ),
          ),
        ],
      },
      {
        id: 'dokumen',
        title: l('Rekam medis & data pasien', 'Medical records & patient data'),
        blocks: [
          {
            type: 'list',
            items: [
              l('Rekam medis yang sudah disimpan bisa dilihat, dicetak, dan diunduh sebagai PDF oleh Dokter dan Super Admin. Apoteker hanya bisa melihat rekam medis (read-only); tombol Cetak dan Unduh PDF disembunyikan dan endpoint PDF menolak apoteker.', 'Saved medical records can be viewed, printed, and downloaded as PDF by Doctor and Super Admin. The pharmacist can only view the medical record (read-only); Print and Download PDF buttons are hidden and the PDF endpoint rejects pharmacists.'),
              l('Riwayat kunjungan pasien bisa dilihat di menu Data Pasien.', 'Patient visit history can be viewed in the Patient Data menu.'),
              l('Tombol Lihat Jadwal di halaman utama mengarah ke halaman booking pasien.', 'The View Schedule button on the main page leads to the patient booking page.'),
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
    title: l('Panduan apoteker', 'Pharmacist guide'),
    desc: l(
      'Memproses resep yang sudah lunas di front desk, menyimpan foto resep, mengelola stok obat, melihat rekam medis read-only, dan menyerahkan obat.',
      'Processing prescriptions paid at front desk, storing prescription photos, managing medicine stock, viewing read-only medical records, and handing over medicine.',
    ),
    sections: [
      {
        id: 'resep',
        title: l('Antrean resep', 'Prescription queue'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka menu Apoteker. Resep dari dokter baru tampil di Resep Masuk setelah front desk mengonfirmasi pembayaran LUNAS di tab Siap Bayar. Sebelum lunas, resep tetap di Siap Bayar front desk.', 'Open the Pharmacist menu. Doctor prescriptions appear in Incoming Prescriptions only after front desk confirms payment as PAID in the Ready to Pay tab. Before payment, the prescription stays at front desk Ready to Pay.'),
              l('Resep dari pasien online tampil di bagian Resep Online.', 'Online patient prescriptions appear in Online Prescriptions.'),
              l('Apoteker bisa membuka rekam medis pasien dalam mode read-only. Tombol Cetak dan Unduh PDF tidak tersedia untuk apoteker.', 'The pharmacist can open the patient medical record in read-only mode. Print and Download PDF buttons are not available to the pharmacist.'),
              l('Buka detail resep, periksa daftar obat dan foto resep, lalu siapkan obat.', 'Open the prescription detail, check the medicine list and prescription photo, then prepare the medicine.'),
              l('Ubah status resep sesuai proses: Menunggu, Dirakit, Siap diambil, lalu Selesai.', 'Update the prescription status: Waiting, Compounding, Ready for pickup, then Done.'),
              l('Resep online yang belum lengkap diverifikasi oleh petugas Register lewat tombol verifikasi.', 'Incomplete online prescriptions are verified by front desk using the verify button.'),
            ],
          },
        ],
      },
      {
        id: 'arsip-stok',
        title: l('Arsip foto resep & stok obat', 'Prescription photo archive & medicine stock'),
        blocks: [
          {
            type: 'list',
            items: [
              l('Menu Arsip Foto Resep menyimpan foto resep pasien. Foto bisa dicari dan dilihat lebih besar.', 'The Prescription Photo Archive menu stores patient prescription photos. Photos can be searched and enlarged.'),
              l('Menu Stok Obat dipakai untuk menambah dan mengubah stok obat. Pencarian bisa memakai kode, nama, atau etiket obat. Harga per unit memakai input Rupiah dengan pemisah ribuan.', 'The Medicine Stock menu is used to add and update medicine stock. Search by code, name, or medicine label. Unit price uses a Rupiah input with thousand separators.'),
              l('Apoteker bisa menghapus lunak obat (soft delete). Obat yang dihapus disembunyikan dari daftar aktif dan bisa dipulihkan oleh Super Admin lewat menu Data Terhapus / Restore.', 'The pharmacist can soft delete a medicine. Deleted medicine is hidden from active lists and can be restored by Super Admin through the Deleted Data / Restore menu.'),
              l('Setiap obat punya Kode Obat. Tombol Acak membuat kode otomatis, seperti OBT-001. Kode bisa diganti sendiri dengan huruf, angka, titik, garis bawah, atau tanda hubung, panjang 2 sampai 24 karakter.', 'Every medicine has a Medicine Code. The Random button creates an automatic code, such as OBT-001. You can change it using letters, numbers, dots, underscores, or hyphens, 2 to 24 characters long.'),
            ],
          },
          callout(
            'warn',
            l('Kode harus unik', 'Code must be unique'),
            l(
              'Satu kode obat hanya boleh dipakai satu obat. Kode yang sudah dipakai obat lain akan ditolak.',
              'One medicine code can only be used by one medicine. A code already used by another medicine is rejected.',
            ),
          ),
        ],
      },
      {
        id: 'pembayaran',
        title: l('Pembayaran & serah obat', 'Payment & medicine handover'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Pembayaran utama dilakukan front desk lewat tab Siap Bayar sebelum resep masuk ke apoteker. Di menu Farmasi, apoteker memilih resep yang sudah lunas untuk diserahkan.', 'The main payment is handled by front desk through the Ready to Pay tab before the prescription reaches the pharmacist. In the Pharmacy menu, the pharmacist picks a paid prescription for handover.'),
              l('Pada panel Serah obat & pembayaran, pilih metode QRIS, kartu debit/kredit, atau tunai; isi No. Referensi EDC untuk pembayaran non-tunai.', 'In the Handover & payment panel, choose QRIS, debit/credit card, or cash; fill in the EDC Reference No. for non-cash payments.'),
              l('Diskon bisa dimasukkan sebagai Persen (%) atau Nominal (Rp). Saat mode diganti, nilai dikonversi otomatis. Ringkasan menampilkan Subtotal, Diskon dengan mode dan nominalnya, lalu Total Akhir.', 'The discount can be entered as Percent (%) or Nominal (Rp). When the mode changes, the value converts automatically. The summary shows Subtotal, the Discount with its mode and amount, then Final Total.'),
              l('Semua input nominal Rupiah memakai pemisah ribuan, misalnya 1.000.000, tetapi data yang dikirim ke server tetap angka polos 1000000.', 'All Rupiah amount inputs use thousand separators, for example 1,000,000 in the display, while the value sent to the server stays a plain number.'),
              l('Gunakan tombol WhatsApp untuk mengirim tagihan atau struk. Nomor tujuan bisa nomor pasien atau nomor lain, dan akan diperiksa sebelum WhatsApp dibuka.', 'Use the WhatsApp button to send the bill or receipt. The destination can be the patient number or another number, and is checked before WhatsApp opens.'),
              l('Setelah lunas, cetak struk thermal atau unduh nota PDF, lalu serahkan obat ke pasien. Nota menampilkan baris diskon dengan mode, misalnya Diskon (10%) atau Diskon (Rp).', 'Once paid, print the thermal receipt or download the PDF receipt, then hand the medicine to the patient. The receipt shows the discount line with its mode, for example Discount (10%) or Discount (Rp).'),
            ],
          },
          {
            type: 'list',
            items: [
              l('Nota PDF hanya bisa dibaca, dicetak, dan disalin. Isi nota tidak bisa diedit.', 'The PDF receipt is read-only: it can be printed and copied, but not edited.'),
              l('Pasien bisa membuka tautan pembayaran yang sama untuk melihat tagihan dan mengunduh nota.', 'The patient can open the same payment link to view the bill and download the receipt.'),
            ],
          },
        ],
      },
      {
        id: 'trouble',
        title: l('Kendala yang sering terjadi', 'Common issues'),
        blocks: [
          {
            type: 'table',
            head: [l('Kendala', 'Issue'), l('Cara menangani', 'How to handle')],
            rows: [
              row(l('Resep tidak muncul di antrean', 'Prescription does not appear in the queue'), l('Pastikan dokter sudah menyelesaikan konsultasi, tagihan sudah LUNAS di Siap Bayar front desk, dan resep sudah diverifikasi bila resep online.', 'Make sure the doctor finished the consultation, the bill is PAID in front desk Ready to Pay, and online prescriptions were verified.')),
              row(l('Tombol ganti metode tidak ada', 'Change Method button is missing'), l('Ganti metode hanya tersedia selama status masih menunggu pembayaran.', 'Change Method is only available while payment is still pending.')),
              row(l('Kode obat ditolak', 'Medicine code is rejected'), l('Periksa panjang dan karakter kode, lalu pastikan kode belum dipakai obat lain.', 'Check the code length and characters, and make sure no other medicine uses it.')),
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
    title: l('Pengaturan praktik', 'Practice settings'),
    desc: l(
      'Mengatur jam buka praktik, jam konsultasi dokter, hari libur, layanan, dan layar antrean.',
      'Configure practice opening hours, doctor consultation hours, holidays, services, and the queue display.',
    ),
    sections: [
      {
        id: 'jam',
        title: l('Jam buka & jam konsultasi', 'Opening hours & consultation hours'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka menu Pengaturan. Menu ini bisa dibuka oleh Register, Dokter, dan Super Admin.', 'Open the Settings menu. It is available to Front Desk, Doctor, and Super Admin.'),
              l('Tab Jam Operasional dipakai untuk mengatur jam buka, jam tutup, dan hari tutup rutin.', 'The Operating Hours tab is used to set opening time, closing time, and regular closed days.'),
              l('Tab Jam Konsultasi dipakai untuk mengatur setiap hari: aktif atau libur, jam mulai, jam selesai, durasi slot, dan kuota pasien per slot.', 'The Consultation Hours tab is used to set each day: active or off, start time, end time, slot duration, and patient quota per slot.'),
              l('Kosongkan durasi atau kuota bila ingin mengikuti pengaturan praktik. Klik simpan agar perubahan langsung dipakai di halaman booking.', 'Leave duration or quota empty to follow the practice settings. Click save so changes apply to the booking page.'),
            ],
          },
          callout(
            'info',
            l('Aturan pengisian', 'Input rules'),
            l(
              'Jam selesai harus lebih lambat dari jam mulai. Durasi slot dan kuota pasien harus angka bulat positif. Hari libur tidak boleh tanggal yang sudah lewat dan tidak boleh dipilih dua kali.',
              'End time must be later than start time. Slot duration and patient quota must be positive whole numbers. Holidays cannot be past dates or duplicated.',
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
              l('Buka menu Layanan & Tarif. Menu ini tersedia untuk Dokter dan Super Admin.', 'Open the Services & Rates menu. It is available to Doctor and Super Admin.'),
              l('Tambah atau ubah layanan beserta tarifnya. Tarif ditampilkan dalam Rupiah.', 'Add or edit services and their rates. Rates are shown in Rupiah.'),
              l('Layanan yang dipilih dokter saat konsultasi diambil dari daftar ini.', 'Services picked by the doctor during consultation come from this list.'),
            ],
          },
        ],
      },
      {
        id: 'layar',
        title: l('Layar antrean & suara panggilan', 'Queue display & call voice'),
        blocks: [
          {
            type: 'list',
            items: [
              l('Menu Panggilan membuka layar antrean di tab baru. Layar ini menampilkan nomor antrean yang sedang dipanggil.', 'The Panggilan menu opens the queue display in a new tab. It shows the queue number being called.'),
              l('Bahasa dan kecepatan suara panggilan bisa diatur di menu Pengaturan.', 'Call language and voice speed can be set in the Settings menu.'),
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
    title: l('Manajemen staf & keamanan', 'Staff management & security'),
    desc: l(
      'Membuat akun staf, mengatur peran, reset password, menonaktifkan akun, dan memantau log.',
      'Create staff accounts, assign roles, reset passwords, deactivate accounts, and monitor logs.',
    ),
    sections: [
      {
        id: 'kelola',
        title: l('Membuat & mengelola staf', 'Creating & managing staff'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka menu Manajemen Staf. Hanya Super Admin yang bisa membuka menu ini.', 'Open the Staff Management menu. Only Super Admin can open this menu.'),
              l('Klik Tambah Staf, lalu pilih peran: Register, Dokter, Apoteker, atau Super Admin.', 'Click Add Staff, then pick a role: Front Desk, Doctor, Pharmacist, or Super Admin.'),
              l('Staff ID dibuat otomatis oleh aplikasi. Password awal adalah Staff ID itu sendiri. Saat login pertama, staf wajib mengisi nama, membuat Username, dan mengganti password. Username bisa langsung dipakai untuk login.', 'The Staff ID is generated automatically by the app. The initial password is the Staff ID itself. On first login, staff must fill their name, create a Username, and change the password. The Username can be used for login right away.'),
              l('Gunakan tombol Reset Password, Nonaktifkan, atau Aktifkan dari daftar staf. Akun nonaktif tidak bisa login.', 'Use Reset Password, Deactivate, or Activate from the staff list. Inactive accounts cannot log in.'),
            ],
          },
          callout(
            'warn',
            l('Sesi otomatis berakhir', 'Automatic session timeout'),
            l(
              'Sesi workspace berakhir setelah 2 jam tanpa aktivitas. Hitung mundur muncul di 60 detik terakhir.',
              'Workspace sessions end after 2 hours without activity. A countdown appears in the last 60 seconds.',
            ),
          ),
        ],
      },
      {
        id: 'restore',
        title: l('Data Terhapus / Restore', 'Deleted Data / Restore'),
        blocks: [
          {
            type: 'p',
            text: l(
              'Menu Data Terhapus / Restore hanya bisa dibuka oleh Super Admin. Halaman ini mendata semua data yang dihapus lunak (soft delete) pada Pasien, Obat / Stok, dan Layanan.',
              'The Deleted Data / Restore menu can only be opened by Super Admin. This page lists all soft-deleted records for Patients, Medicine / Stock, and Services.',
            ),
          },
          {
            type: 'steps',
            items: [
              l('Buka menu Data Terhapus / Restore dari sidebar Super Admin.', 'Open the Deleted Data / Restore menu from the Super Admin sidebar.'),
              l('Pilih tab Pasien, Obat / Stok, atau Layanan untuk melihat data terhapus beserta waktu dan staf yang menghapus.', 'Pick the Patients, Medicine / Stock, or Services tab to see deleted data with the deletion time and staff member.'),
              l('Klik Pulihkan pada data yang ingin dikembalikan. Data aktif kembali dan penghapusan dibatalkan.', 'Click Restore on the data you want to return. The data becomes active again and the deletion is undone.'),
              l('Setiap pemulihan tercatat di Log Aktivitas.', 'Every restore is recorded in the Activity Log.'),
            ],
          },
          callout(
            'warn',
            l('Hanya Super Admin', 'Super Admin only'),
            l(
              'Peran lain tidak melihat menu ini dan tidak bisa memanggil API pemulihan; permintaan dari peran lain ditolak dengan kode 403.',
              'Other roles do not see this menu and cannot call the restore API; requests from other roles are rejected with code 403.',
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
              l('Menu Log Aktivitas, khusus Super Admin, menampilkan catatan aktivitas staf.', 'The Activity Log menu, for Super Admin only, shows staff activity records.'),
              l('Menu Log Sesi Login menampilkan catatan sesi login. Semua peran bisa membukanya.', 'The Login Session Log menu shows login session records. All roles can open it.'),
              l('Menu Pengaturan Profil dipakai untuk mengubah foto profil, nama lengkap, dan password. Password baru minimal 6 karakter dan harus diketik dua kali dengan cocok.', 'The Profile Settings menu is used to change profile photo, full name, and password. A new password is at least 6 characters and must be typed twice identically.'),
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

/** Susun seluruh panduan menjadi teks prompt siap tempel ke asisten AI. */
export const buildDocsPrompt = (lang: 'id' | 'en'): string => {
  const lines: string[] = [];
  lines.push(
    lang === 'en'
      ? 'You are an assistant helping staff use the DERMA VE practice app. Use the guide below as the source of truth. Answer in simple language and do not invent features.'
      : 'Anda adalah asisten yang membantu staf memakai aplikasi praktik DERMA VE. Gunakan panduan di bawah ini sebagai acuan. Jawab dengan bahasa sederhana dan jangan mengarang fitur.',
  );
  lines.push('', `# ${lang === 'en' ? 'DERMA VE internal guide' : 'Panduan internal DERMA VE'}`);
  DOC_PAGES.forEach((page) => {
    lines.push('', `## ${docText(page.title, lang)}`, docText(page.desc, lang));
    page.sections.forEach((section) => {
      lines.push('', `### ${docText(section.title, lang)}`);
      section.blocks.forEach((block) => {
        if (block.type === 'p') lines.push(docText(block.text, lang));
        if (block.type === 'list') {
          block.items.forEach((item) => lines.push(`- ${docText(item, lang)}`));
        }
        if (block.type === 'steps') {
          block.items.forEach((item, index) => lines.push(`${index + 1}. ${docText(item, lang)}`));
        }
        if (block.type === 'callout') {
          lines.push(
            `> ${docText(block.title, lang)}: ${docText(block.text, lang)}`,
          );
        }
        if (block.type === 'table') {
          lines.push(`| ${block.head.map((cell) => docText(cell, lang)).join(' | ')} |`);
          lines.push(`| ${block.head.map(() => '---').join(' | ')} |`);
          block.rows.forEach((cells) => {
            lines.push(`| ${cells.map((cell) => docText(cell, lang)).join(' | ')} |`);
          });
        }
      });
    });
  });
  return lines.join('\n');
};
