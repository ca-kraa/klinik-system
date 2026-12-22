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
              'Pasien bisa booking dari website, lalu datang ke praktik. Petugas mendaftarkan pasien, dokter memeriksa dan memberi resep, lalu pasien menyelesaikan pembayaran di front desk dan mengambil obat di apotek.',
              'Patients can book from the website, then come to the practice. Staff register the patient, the doctor examines and gives a prescription, then the patient pays and picks up medicine at the pharmacy.',
            ),
          },
          {
            type: 'steps',
            items: [
              l('Pasien booking jadwal lewat website atau datang langsung.', 'The patient books a schedule on the website or walks in.'),
              l('Register memverifikasi tiket, melengkapi data, lalu membuat nomor antrean.', 'Front desk verifies the ticket, completes the data, and creates a queue number.'),
              l('Dokter memanggil pasien, memulai konsultasi, mengisi catatan pemeriksaan, dan menyelesaikan konsultasi.', 'The doctor calls the patient, starts the consultation, fills the examination notes, and finishes the consultation.'),
              l('Apoteker menyiapkan obat, memproses pembayaran, lalu obat diserahkan.', 'The pharmacist prepares medicine, processes payment, then hands over medicine.'),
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
                l('Mendaftarkan pasien, memverifikasi tiket, mengatur antrean, dan menangani pendaftaran obat tanpa resep.', 'Register patients, verify tickets, manage the queue, and handle walk-in medicine pickup.'),
              ),
              row(
                l('Dokter Utama', 'Lead Doctor'),
                l('Memeriksa pasien, mengisi catatan medis dan resep, serta mencetak dokumen medis.', 'Examine patients, fill medical notes and prescriptions, and print medical documents.'),
              ),
              row(
                l('Apoteker', 'Pharmacist'),
                l('Menyiapkan resep, mengelola stok obat, memproses pembayaran, dan menyerahkan obat.', 'Prepare prescriptions, manage medicine stock, process payments, and hand over medicine.'),
              ),
              row(
                l('Super Admin', 'Super Admin'),
                l('Mengatur jam buka, jadwal dokter, hari libur, layanan, staf, dan melihat log.', 'Set opening hours, doctor schedules, holidays, services, staff, and view logs.'),
              ),
            ],
          },
          callout(
            'info',
            l('Login pertama', 'First login'),
            l(
              'Staf baru masuk memakai Staff ID dan password awal berupa Staff ID itu sendiri. Saat pertama kali masuk, staf wajib membuat password baru.',
              'New staff sign in with their Staff ID and use the Staff ID as the initial password. On first sign-in, staff must create a new password.',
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
                l('Booking online (belum diverifikasi), Terjadwal (belum check-in), Menunggu, Konsultasi, Menunggu obat, Di apoteker, Selesai.', 'Online booking (not verified), Scheduled (not checked in), Waiting, Consultation, Waiting for medicine, At pharmacy, Done.'),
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
              l('Buka halaman Booking, pilih tanggal yang tersedia, lalu pilih jam yang masih punya kursi.', 'Open the Booking page, pick an available date, then pick a time slot that still has seats.'),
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
              l('Gunakan halaman Cek Status Booking untuk melihat status kunjungan Anda.', 'Use the Check Booking Status page to view your visit status.'),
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
      'Mendaftarkan pasien baru dan lama, memverifikasi tiket atau QR, mengatur antrean, dan menangani hari tutup.',
      'Registering new and returning patients, verifying tickets or QR codes, managing the queue, and handling closed days.',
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
              l('Klik Daftarkan Pasien untuk pasien yang datang langsung, atau verifikasi booking online agar pasien masuk antrean hari ini.', 'Click Register Patient for walk-ins, or verify an online booking so the patient joins today\'s queue.'),
              l('Aplikasi membuat nomor antrean dan menandai pasien sudah check-in. Status pasien menjadi Menunggu sampai dipanggil dokter.', 'The app creates a queue number and marks the patient as checked in. The patient status becomes Waiting until called by the doctor.'),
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
            ],
          },
          callout(
            'warn',
            l('Hari tutup atau libur', 'Closed or holiday day'),
            l(
              'Jika hari ini tutup atau libur, muncul peringatan dan tombol Daftarkan Pasien dinonaktifkan. Pendaftaran baru tidak bisa dilakukan.',
              'If today is closed or a holiday, a warning appears and the Register Patient button is disabled. New registrations cannot be made.',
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
      'Memanggil pasien, memulai konsultasi, mengisi catatan pemeriksaan, menambah resep dan foto, lalu mencetak rekam medis.',
      'Calling patients, starting consultation, filling examination notes, adding prescriptions and photos, then printing the medical record.',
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
              l('Klik Mulai Konsultasi. Status pasien berubah menjadi Konsultasi, dan tombol berubah menjadi Sedang Konsultasi.', 'Click Start Consultation. The patient status changes to Consultation, and the button becomes Consulting.'),
            ],
          },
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
              l('Di bagian resep, cari obat berdasarkan kode atau nama obat, lalu tambahkan ke daftar terapi.', 'In the prescription section, search medicine by code or name, then add it to the therapy list.'),
              l('Unggah foto klinis. Foto bisa diperbesar, namanya bisa diubah, dan area tubuh bisa dipilih lewat peta tubuh.', 'Upload clinical photos. Photos can be enlarged, their names edited, and the body area chosen on the body map.'),
              l('Isi tanda tangan di panel tanda tangan. Tanda tangan otomatis dirapikan dan diletakkan di tengah.', 'Sign in the signature panel. The signature is trimmed automatically and centered.'),
              l('Klik Tambah Layanan untuk memilih layanan kunjungan, lalu simpan.', 'Click Add Services to pick visit services, then save.'),
              l('Klik Selesaikan Konsultasi untuk meneruskan pasien ke apoteker.', 'Click Finish Consultation to send the patient to the pharmacist.'),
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
              l('Rekam medis yang sudah disimpan bisa dilihat, dicetak, dan diunduh sebagai PDF. Dokumen PDF hanya bisa dibaca, tidak bisa diedit.', 'Saved medical records can be viewed, printed, and downloaded as PDF. The PDF is read-only and cannot be edited.'),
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
      'Memproses resep, menyimpan foto resep, mengelola stok obat, menerima pembayaran, dan menyerahkan obat.',
      'Processing prescriptions, storing prescription photos, managing medicine stock, taking payments, and handing over medicine.',
    ),
    sections: [
      {
        id: 'resep',
        title: l('Antrean resep', 'Prescription queue'),
        blocks: [
          {
            type: 'steps',
            items: [
              l('Buka menu Apoteker. Resep dari dokter tampil di bagian Resep Masuk, sedangkan resep dari pasien online tampil di bagian Resep Online.', 'Open the Pharmacist menu. Doctor prescriptions appear in Incoming Prescriptions, while online patient prescriptions appear in Online Prescriptions.'),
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
              l('Menu Stok Obat dipakai untuk menambah dan mengubah stok obat. Pencarian bisa memakai kode, nama, atau etiket obat.', 'The Medicine Stock menu is used to add and update medicine stock. Search by code, name, or medicine label.'),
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
              l('Buka menu Farmasi, lalu pilih kunjungan atau resep yang siap dibayar.', 'Open the Pharmacy menu, then pick a visit or prescription ready for payment.'),
              l('Pada panel Serah obat & pembayaran, pilih metode QRIS, kartu debit/kredit, atau tunai; isi No. Referensi EDC untuk pembayaran non-tunai.', 'In the Handover & payment panel, choose QRIS, debit/credit card, or cash; fill in the EDC Reference No. for non-cash payments.'),
              l('Untuk QRIS, kode berlaku 15 menit. Untuk kartu, lanjutkan di halaman checkout kartu. Status lunas diperbarui otomatis.', 'For QRIS, the code is valid for 15 minutes. For card, continue on the card checkout page. Paid status updates automatically.'),
              l('Klik Ganti Metode selama status masih menunggu pembayaran. Pembayaran lama dibatalkan dan metode baru dibuat.', 'Click Change Method while the status is still waiting for payment. The old payment is cancelled and a new method is created.'),
              l('Gunakan tombol WhatsApp untuk mengirim tagihan atau struk. Nomor tujuan bisa nomor pasien atau nomor lain, dan akan diperiksa sebelum WhatsApp dibuka.', 'Use the WhatsApp button to send the bill or receipt. The destination can be the patient number or another number, and is checked before WhatsApp opens.'),
              l('Setelah lunas, cetak struk thermal atau unduh nota PDF, lalu serahkan obat ke pasien.', 'Once paid, print the thermal receipt or download the PDF receipt, then hand the medicine to the patient.'),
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
              row(l('Resep tidak muncul di antrean', 'Prescription does not appear in the queue'), l('Pastikan dokter sudah menyelesaikan konsultasi dan resep sudah diverifikasi bila resep online.', 'Make sure the doctor finished the consultation and online prescriptions were verified.')),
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
              l('Staff ID dibuat otomatis oleh aplikasi. Password awal adalah Staff ID itu sendiri, dan staf wajib menggantinya saat login pertama.', 'The Staff ID is generated automatically by the app. The initial password is the Staff ID itself, and staff must change it on first login.'),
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
