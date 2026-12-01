import { useStore } from '@nanostores/react';
import { persistentAtom } from '@nanostores/persistent';

export type Lang = 'id' | 'en';

export const $lang = persistentAtom<Lang>('dv_clinic:lang', 'id');

const id = {
  'lang.switch': 'Bahasa',
  'lang.id': 'Indonesia',
  'lang.en': 'English',

  'common.today': 'Hari ini',
  'common.book': 'Pesan',
  'common.next': 'Lanjut',
  'common.back': 'Kembali',
  'common.done': 'Selesai',
  'common.check': 'Cek',
  'common.minutes': 'menit',
  'common.available': 'Tersedia',
  'common.booked': 'Terisi',
  'common.selected': 'Dipilih',
  'common.closed': 'Klinik tutup',
  'common.loading': 'Memuat…',
  'common.live': 'Aktif',

  'header.open': 'Klinik buka · {open} – {close} WIB',
  'header.checkBooking': 'Cek Status Booking',
  'header.staff': 'Portal Staf',

  'hero.eyebrow': 'Klinik Kulit, Kelamin & Estetika · Jakarta',
  'hero.title': 'Dermatologi, venereologi, dan estetika medis — ditangani dengan diskresi.',
  'hero.lead':
    'Perawatan medis dan estetika berbasis bukti dalam satu ruang praktik privat, dengan protokol kerahasiaan klinis untuk setiap kunjungan.',
  'hero.book': 'Booking Jadwal',
  'hero.services': 'Pelajari Layanan',
  'hero.todayTag': 'Hari ini',
  'hero.nextTag': 'Jadwal terdekat',
  'hero.todayCta': 'Booking hari ini',
  'hero.nextEmpty': 'Jadwal penuh minggu ini',
  'hero.nextCta': 'Pilih jadwal',
  'hero.slotsLeft': '{count} slot tersisa',
  'hero.privacyTitle': 'Privasi klinis',
  'hero.privacyBody': 'Kunjungan privasi tidak tampil di layar antrean publik.',
  'hero.privacyAlt': 'Detail pintu ruang konsultasi privat dengan cahaya lembut.',
  'hero.doctorTitle': 'Satu dokter spesialis',
  'hero.doctorBody': 'dr. Nadine Kusuma, Sp.DVE — praktik pribadi dengan janji temu terjadwal.',
  'hero.doctorAlt': 'Alat dermatoskop di atas handuk putih pada alas linen.',
  'hero.evidenceTitle': 'Estetika berbasis bukti',
  'hero.evidenceBody': 'Protokol tindakan terukur dengan evaluasi berkala.',
  'hero.aestheticAlt': 'Botol serum kaca amber dan mangkuk keramik di atas batu.',

  'pulse.wait': 'Perkiraan tunggu 14 menit',
  'pulse.walkin': '2 slot walk-in tersisa',

  'doctor.title': 'Spesialis Dermatologi, Venereologi & Estetika',
  'doctor.bio':
    'Praktik dermatologi medis, venereologi dengan protokol privasi, dan estetika berbasis bukti.',
  'doctor.photoAlt': 'Foto dr. Nadine Kusuma, Sp.DVE di ruang praktik.',

  'clinicCard.privacyTitle': 'Konsultasi privat',
  'clinicCard.privacyBody':
    'Ruang konsultasi tertutup; kunjungan privasi tidak tampil di layar antrean publik.',
  'clinicCard.privacyAlt': 'Ilustrasi dokter dan pasien berdiskusi di meja konsultasi.',
  'clinicCard.careTitle': 'Ruang perawatan',
  'clinicCard.careBody':
    'Area tindakan terpisah dengan instrumen steril dan alur pasien yang tenang.',
  'clinicCard.careAlt': 'Ilustrasi interior klinik dengan area tunggu dan ruang tindakan.',
  'clinicCard.evidenceTitle': 'Perawatan berbasis bukti',
  'clinicCard.evidenceBody':
    'Produk dan tindakan dipilih dari evaluasi klinis berkala, bukan tren.',
  'clinicCard.evidenceAlt': 'Ilustrasi rak produk perawatan kulit.',
  'doctor.hours': 'Jam praktik',
  'doctor.schedule': 'Jadwal praktik',
  'doctor.pickSlot': 'Pilih slot kunjungan',
  'doctor.service.skin': 'Konsultasi Kulit',
  'doctor.service.private': 'Konsultasi Kelamin / Privasi',
  'doctor.service.aesthetic': 'Tindakan Estetika',

  'visit.skin': 'Konsultasi Kulit',
  'visit.private': 'Konsultasi Kelamin / Privasi',
  'visit.aesthetic': 'Tindakan Estetika',

  'cal.prev': 'Bulan sebelumnya',
  'cal.next': 'Bulan berikutnya',
  'cal.today': 'Hari ini',
  'cal.closed': '{date} — klinik tutup',
  'cal.legend': 'Tanggal dengan reservasi',
  'cal.pastNote': 'Tanggal lampau tidak dapat dipilih.',
  'cal.closedNote': 'Tanggal tutup mengikuti pengaturan klinik.',

  'slots.availableCount': '{count} slot tersedia',
  'slots.session': '30 menit / sesi',
  'slots.seeAll': 'Lihat kalender lengkap',
  'time.wib': 'WIB',
  'time.wibNote': 'Semua jam dalam WIB (GMT+7).',
  'time.localNote': 'Waktu perangkat Anda {offset}; jadwal tetap mengikuti WIB.',

  'slots.past': 'Lewat',
  'slots.perSlot': 'pasien/slot',
  'slots.seatsLeft': 'sisa {count}',
  'slots.pickFirst': 'Pilih tanggal pada kalender untuk melihat jam praktik.',
  'slots.dayEmpty': 'Tidak ada slot untuk tanggal ini.',

  'status.eyebrow': 'Status Kunjungan',
  'status.title': 'Cek Status Booking',
  'status.searchLabel': 'Cari dengan Queue Code',
  'status.placeholder': 'DV-003',
  'status.notFound': 'Kode booking tidak ditemukan. Periksa kembali tiket Anda.',
  'status.patient': 'Pasien',
  'status.position': 'Posisi',
  'status.done': 'Selesai',
  'status.schedule': 'Jadwal',
  'status.room': 'Ruang',
  'status.daySchedule': 'Jadwal tanggal',
  'status.empty': 'Belum ada jadwal',
  'status.emptyHint': 'Klinik melayani Senin–Sabtu. Pilih tanggal lain pada kalender.',
  'status.filled': '{filled} dari {total} slot sudah terisi.',
  'status.freeHint': 'Slot kosong masih tersedia. Pilih waktu pada halaman booking.',
  'status.visits': '{count} kunjungan',
  'status.slotsTaken': '{count} slot terisi',
  'status.openBooking': 'Buka halaman booking',

  'booking.eyebrow': 'Reservasi Kunjungan',
  'booking.title': 'Reservasi kunjungan',
  'booking.step1': 'Jadwal',
  'booking.step2': 'Data',
  'booking.step3': 'Tiket',
  'booking.pickLead': 'Pilih tanggal dan jam praktik. Slot terisi ditandai abu-abu.',
  'booking.summary': 'Ringkasan',
  'booking.doctor': 'Dokter',
  'booking.date': 'Tanggal',
  'booking.time': 'Waktu',
  'booking.room': 'Ruang',
  'booking.duration': 'Durasi',
  'booking.noSlot': 'Belum ada jam dipilih',
  'booking.noSlotHint': 'Klik salah satu jam yang tersedia, lalu tekan Book.',
  'booking.privacyTitle': 'Jaminan privasi',
  'booking.privacyBody':
    'Data Anda dilindungi. Kunjungan privasi tidak ditampilkan di layar antrean publik.',
  'booking.formTitle': 'Data pasien',
  'booking.formLead': 'Isi sesuai kartu identitas. Data hanya dipakai untuk kunjungan ini.',
  'booking.name': 'Nama lengkap',
  'booking.namePh': 'Nama sesuai identitas',
  'booking.phone': 'Nomor WhatsApp',
  'booking.dob': 'Tanggal lahir',
  'booking.nik': 'NIK',
  'booking.nikPh': '16 digit',
  'booking.visitType': 'Jenis kunjungan',
  'booking.concern': 'Keluhan (opsional)',
  'booking.concernPh': 'Deskripsi singkat keluhan Anda',
  'booking.note':
    'Data keluhan hanya dibaca oleh dokter yang menangani dan tidak ditampilkan pada antrean publik.',
  'booking.submit': 'Konfirmasi Booking',
  'booking.errName': 'Nama lengkap minimal 3 karakter.',
  'booking.errPhone': 'Nomor WhatsApp tidak valid.',
  'booking.errDob': 'Tanggal lahir wajib diisi.',
  'booking.errNik': 'NIK harus 16 digit angka.',
  'booking.ticketEyebrow': 'Tiket Antrean Digital',
  'booking.ticketTitle': 'Tiket {code}',
  'booking.confirmed': 'Terkonfirmasi',
  'booking.visit': 'Kunjungan',
  'booking.ticketNote':
    'Datang 15 menit sebelum jadwal dan tunjukkan tiket ini di resepsionis. Bawa kartu identitas asli untuk verifikasi.',
  'booking.print': 'Unduh / Cetak Tiket',
  'booking.finish': 'Selesai',
  'booking.toast': 'Booking {code} berhasil dibuat.',
  'booking.missing': 'Data booking tidak ditemukan',
  'booking.missingBody': 'Slot atau kode booking tidak tersedia. Silakan mulai lagi dari halaman booking.',
  'booking.startOver': 'Mulai booking',

  'how.eyebrow': 'Alur kunjungan',
  'how.title': 'Tiga langkah, tanpa antre di depan.',
  'how.step1': 'Pilih jadwal',
  'how.step1Desc': 'Pilih tanggal dan jam pada kalender yang tersedia.',
  'how.step2': 'Isi data pasien',
  'how.step2Desc': 'Nama, WhatsApp, dan NIK untuk verifikasi resepsionis.',
  'how.step3': 'Datang & tunjukkan tiket',
  'how.step3Desc': 'Tiket digital berisi kode antrean dan jam praktik.',
  'how.cta': 'Mulai booking',

  'footer.location': 'Lokasi Klinik',
  'footer.whatsapp': 'Layanan WhatsApp',
  'footer.whatsappNote': 'Respon rata-rata 6 menit pada jam praktik.',
  'footer.hours': 'Jam Operasional',
  'footer.hoursValue': '{days} · {open} – {close} WIB',
  'footer.closedNote': 'Hari tutup mengikuti pengaturan klinik.',
  'footer.rights': '© 2026 {clinic}. Seluruh data pasien bersifat rahasia.',
  'footer.staffAccess': 'Portal staf',

  'map.eyebrow': 'Lokasi & akses',
  'map.title': 'Mudah dijangkau, tenang di dalam.',
  'map.directions': 'Buka di Google Maps',
  'map.frameTitle': 'Peta lokasi klinik',
  'map.note': 'Peta dimuat langsung dari Google Maps. Buka tautan bila peta tidak tampil.',

  'login.eyebrow': 'Workspace staf',
  'login.title': 'Masuk ke workspace',
  'login.lead': 'Gunakan Staff ID dan password yang diberikan Super Admin.',
  'login.staffId': 'Staff ID',
  'login.password': 'Kata sandi',
  'login.submit': 'Masuk',
  'login.hidePassword': 'Sembunyikan kata sandi',
  'login.showPassword': 'Tampilkan kata sandi',
  'login.demoTitle': 'Akun demo',
  'login.demoHint': 'Kata sandi semua akun demo: aura2026',
  'login.noRegister': 'Tidak ada pendaftaran mandiri. Akun dibuat oleh Super Admin.',
  'login.errId': 'Staff ID tidak terdaftar.',
  'login.errInactive': 'Akun staf nonaktif. Hubungi Super Admin.',
  'login.errPassword': 'Password salah.',
} as const;

export type TranslationKey = keyof typeof id;
type Dictionary = Record<TranslationKey, string>;

const en: Dictionary = {
  'lang.switch': 'Language',
  'lang.id': 'Indonesia',
  'lang.en': 'English',

  'common.today': 'Today',
  'common.book': 'Book',
  'common.next': 'Continue',
  'common.back': 'Back',
  'common.done': 'Done',
  'common.check': 'Check',
  'common.minutes': 'minutes',
  'common.available': 'Available',
  'common.booked': 'Booked',
  'common.selected': 'Selected',
  'common.closed': 'Clinic closed',
  'common.loading': 'Loading…',
  'common.live': 'Live',

  'header.open': 'Clinic open · {open} – {close} WIB',
  'header.checkBooking': 'Check Booking Status',
  'header.staff': 'Staff portal',

  'hero.eyebrow': 'Skin, sexual health & aesthetics clinic · Jakarta',
  'hero.title': 'Dermatology, venereology, and aesthetic medicine — delivered with discretion.',
  'hero.lead':
    'Evidence-based medical and aesthetic care in a single private practice, with a clinical confidentiality protocol for every visit.',
  'hero.book': 'Book Appointment',
  'hero.services': 'Explore services',
  'hero.todayTag': 'Today',
  'hero.nextTag': 'Next schedule',
  'hero.todayCta': 'Book today',
  'hero.nextEmpty': 'Fully booked this week',
  'hero.nextCta': 'Pick a slot',
  'hero.slotsLeft': '{count} slots left',
  'hero.privacyTitle': 'Clinical privacy',
  'hero.privacyBody': 'Private visits never appear on the public queue screen.',
  'hero.privacyAlt': 'Detail of a private consultation room in soft daylight.',
  'hero.doctorTitle': 'One specialist',
  'hero.doctorBody': 'dr. Nadine Kusuma, Sp.DVE — a private practice with scheduled appointments.',
  'hero.doctorAlt': 'A dermatoscope on a white towel over linen.',
  'hero.evidenceTitle': 'Evidence-based aesthetics',
  'hero.evidenceBody': 'Measured treatment protocols with periodic evaluation.',
  'hero.aestheticAlt': 'An amber glass serum bottle and a ceramic dish on stone.',

  'pulse.wait': 'Est. wait 14 min',
  'pulse.walkin': '2 walk-in slots left',

  'doctor.title': 'Dermatology, Venereology & Aesthetic Specialist',
  'doctor.bio': 'Medical dermatology, venereology with a privacy protocol, and evidence-based aesthetics.',
  'doctor.photoAlt': 'Portrait of dr. Nadine Kusuma, Sp.DVE in her practice.',

  'clinicCard.privacyTitle': 'Private consultation',
  'clinicCard.privacyBody':
    'A closed consultation room; private visits never appear on the public queue screen.',
  'clinicCard.privacyAlt': 'Illustration of a doctor and patient talking at a consultation desk.',
  'clinicCard.careTitle': 'Treatment room',
  'clinicCard.careBody':
    'A separate treatment area with sterile instruments and a calm patient flow.',
  'clinicCard.careAlt': 'Illustration of the clinic interior with a waiting area and treatment room.',
  'clinicCard.evidenceTitle': 'Evidence-based care',
  'clinicCard.evidenceBody': 'Products and treatments follow regular clinical review, not trends.',
  'clinicCard.evidenceAlt': 'Illustration of a shelf of skincare products.',
  'doctor.hours': 'Practice hours',
  'doctor.schedule': 'Practice schedule',
  'doctor.pickSlot': 'Pick a visit slot',
  'doctor.service.skin': 'Skin consultation',
  'doctor.service.private': 'Sexual health / private consultation',
  'doctor.service.aesthetic': 'Aesthetic treatment',

  'visit.skin': 'Skin consultation',
  'visit.private': 'Sexual health / private consultation',
  'visit.aesthetic': 'Aesthetic treatment',

  'cal.prev': 'Previous month',
  'cal.next': 'Next month',
  'cal.today': 'Today',
  'cal.closed': '{date} — clinic closed',
  'cal.legend': 'Date with reservations',
  'cal.pastNote': 'Past dates cannot be selected.',
  'cal.closedNote': 'Closed dates follow the clinic settings.',

  'slots.availableCount': '{count} slots available',
  'slots.session': '30 minutes / session',
  'slots.seeAll': 'See full calendar',
  'time.wib': 'WIB',
  'time.wibNote': 'All times are in WIB (GMT+7).',
  'time.localNote': 'Your device is set to {offset}; the schedule stays in WIB.',

  'slots.past': 'Passed',
  'slots.perSlot': 'patients/slot',
  'slots.seatsLeft': '{count} left',
  'slots.pickFirst': 'Pick a date on the calendar to see practice hours.',
  'slots.dayEmpty': 'No slots for this date.',

  'status.eyebrow': 'Visit status',
  'status.title': 'Check Booking Status',
  'status.searchLabel': 'Search by queue code',
  'status.placeholder': 'DV-003',
  'status.notFound': 'Booking code not found. Please check your ticket.',
  'status.patient': 'Patient',
  'status.position': 'Position',
  'status.done': 'Completed',
  'status.schedule': 'Schedule',
  'status.room': 'Room',
  'status.daySchedule': 'Date schedule',
  'status.empty': 'No schedule yet',
  'status.emptyHint': 'The clinic opens Monday–Saturday. Pick another date on the calendar.',
  'status.filled': '{filled} of {total} slots are filled.',
  'status.freeHint': 'Empty slots are still available. Pick a time on the booking page.',
  'status.visits': '{count} visits',
  'status.slotsTaken': '{count} slots filled',
  'status.openBooking': 'Open booking page',

  'booking.eyebrow': 'Visit reservation',
  'booking.title': 'Visit reservation',
  'booking.step1': 'Schedule',
  'booking.step2': 'Details',
  'booking.step3': 'Ticket',
  'booking.pickLead': 'Pick a date and practice hour. Filled slots are shown in grey.',
  'booking.summary': 'Summary',
  'booking.doctor': 'Doctor',
  'booking.date': 'Date',
  'booking.time': 'Time',
  'booking.room': 'Room',
  'booking.duration': 'Duration',
  'booking.noSlot': 'No time selected yet',
  'booking.noSlotHint': 'Click an available time, then press Book.',
  'booking.privacyTitle': 'Privacy guarantee',
  'booking.privacyBody': 'Your data is protected. Private visits never appear on the public queue screen.',
  'booking.formTitle': 'Patient details',
  'booking.formLead': 'Fill in exactly as on your ID. Data is used for this visit only.',
  'booking.name': 'Full name',
  'booking.namePh': 'Name as on your ID',
  'booking.phone': 'WhatsApp number',
  'booking.dob': 'Date of birth',
  'booking.nik': 'National ID (NIK)',
  'booking.nikPh': '16 digits',
  'booking.visitType': 'Visit type',
  'booking.concern': 'Concern (optional)',
  'booking.concernPh': 'Briefly describe your concern',
  'booking.note': 'Concern notes are read only by the treating doctor and are hidden from the public queue.',
  'booking.submit': 'Confirm booking',
  'booking.errName': 'Full name must be at least 3 characters.',
  'booking.errPhone': 'WhatsApp number is not valid.',
  'booking.errDob': 'Date of birth is required.',
  'booking.errNik': 'NIK must be 16 digits.',
  'booking.ticketEyebrow': 'Digital queue ticket',
  'booking.ticketTitle': 'Ticket {code}',
  'booking.confirmed': 'Confirmed',
  'booking.visit': 'Visit',
  'booking.ticketNote':
    'Arrive 15 minutes before your schedule and show this ticket at reception. Bring your original ID for verification.',
  'booking.print': 'Download / Print ticket',
  'booking.finish': 'Done',
  'booking.toast': 'Booking {code} created.',
  'booking.missing': 'Booking data not found',
  'booking.missingBody': 'That slot or booking code is unavailable. Please start again from the booking page.',
  'booking.startOver': 'Start booking',

  'how.eyebrow': 'Visit flow',
  'how.title': 'Three steps, no queue at the door.',
  'how.step1': 'Pick a schedule',
  'how.step1Desc': 'Choose an available date and practice hour.',
  'how.step2': 'Fill in details',
  'how.step2Desc': 'Name, WhatsApp, and national ID for reception verification.',
  'how.step3': 'Arrive with your ticket',
  'how.step3Desc': 'Your digital ticket carries the queue code and practice hour.',
  'how.cta': 'Start booking',

  'footer.location': 'Clinic location',
  'footer.whatsapp': 'WhatsApp concierge',
  'footer.whatsappNote': 'Average reply in 6 minutes during practice hours.',
  'footer.hours': 'Operating hours',
  'footer.hoursValue': '{days} · {open} – {close} WIB',
  'footer.closedNote': 'Closed days follow the clinic settings.',
  'footer.rights': '© 2026 {clinic}. All patient data is confidential.',
  'footer.staffAccess': 'Staff portal',

  'map.eyebrow': 'Location & access',
  'map.title': 'Easy to reach, calm inside.',
  'map.directions': 'Open in Google Maps',
  'map.frameTitle': 'Clinic location map',
  'map.note': 'The map loads directly from Google Maps. Open the link if it does not appear.',

  'login.eyebrow': 'Staff workspace',
  'login.title': 'Sign in to workspace',
  'login.lead': 'Use the Staff ID and password issued by your Super Admin.',
  'login.staffId': 'Staff ID',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.hidePassword': 'Hide password',
  'login.showPassword': 'Show password',
  'login.demoTitle': 'Demo accounts',
  'login.demoHint': 'Password for every demo account: aura2026',
  'login.noRegister': 'No self-registration. Accounts are created by a Super Admin.',
  'login.errId': 'Staff ID is not registered.',
  'login.errInactive': 'This staff account is inactive. Contact your Super Admin.',
  'login.errPassword': 'Incorrect password.',
};

export const dictionaries: Record<Lang, Dictionary> = { id, en };

export const LANGS: { value: Lang; label: string }[] = [
  { value: 'id', label: 'ID' },
  { value: 'en', label: 'EN' },
];

export const translate = (
  lang: Lang,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string => {
  let text: string = dictionaries[lang][key] ?? id[key];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
};

export const setLang = (lang: Lang): void => {
  $lang.set(lang);
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
};

export const useI18n = () => {
  const lang = useStore($lang);
  return {
    lang,
    setLang,
    t: (key: TranslationKey, vars?: Record<string, string | number>) => translate(lang, key, vars),
  };
};

export const localeOf = (lang: Lang): string => (lang === 'id' ? 'id-ID' : 'en-GB');

export const categoryKey = (category: 'Kulit' | 'Kelamin' | 'Estetika'): TranslationKey =>
  category === 'Kulit' ? 'visit.skin' : category === 'Kelamin' ? 'visit.private' : 'visit.aesthetic';
