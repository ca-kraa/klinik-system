import { formatDateLong, formatDateShort, upcomingOpenDates } from '../lib/date';

export type VisitCategory = 'Kulit' | 'Kelamin' | 'Estetika' | 'Resep';
export type BookingStatus = 'Booked' | 'Checked-In' | 'In Room' | 'Completed';
export type DayKey = 'today' | 'tomorrow' | 'week';
export type RxStatus = 'Pending' | 'Compounding' | 'Ready for Pickup';
export type DrugRoute = 'oral' | 'topical' | 'compounded' | 'skincare';
export type SlotState = 'available' | 'booked';

export const DOCTOR = {
  id: 'd1',
  name: 'dr. Nadine Kusuma, Sp.DVE',
  title: 'Spesialis Dermatologi, Venereologi & Estetika',
  initials: 'NK',
  room: 'Ruang konsultasi',
  bio: 'Praktik dermatologi medis, venereologi dengan protokol privasi, dan estetika berbasis bukti.',
  hours: '09:00 – 21:00',
  services: ['Konsultasi Kulit', 'Konsultasi Kelamin', 'Tindakan Estetika'],
};

export const TIME_SLOTS = [
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '13:00',
  '13:30',
  '14:00',
  '15:30',
  '16:00',
  '16:30',
  '18:00',
  '19:00',
];

export interface ClinicDate {
  iso: string;
  label: string;
  short: string;
}

const clinicDate = (iso: string): ClinicDate => ({
  iso,
  label: formatDateLong(iso, 'id'),
  short: formatDateShort(iso, 'id'),
});

/** Hari buka praktik berikutnya, dihitung dari tanggal hari ini. */
export const CLINIC_DATES: string[] = upcomingOpenDates(4);

export const DATE_BY_DAY: Record<DayKey, ClinicDate> = {
  today: clinicDate(CLINIC_DATES[0]),
  tomorrow: clinicDate(CLINIC_DATES[1]),
  week: clinicDate(CLINIC_DATES[3] ?? CLINIC_DATES[2] ?? CLINIC_DATES[1]),
};

export const dayKeyOfIso = (iso: string): DayKey | null => {
  const match = (Object.keys(DATE_BY_DAY) as DayKey[]).find((key) => DATE_BY_DAY[key].iso === iso);
  return match ?? null;
};

export const dateOfBooking = (booking: Booking): string =>
  booking.date ?? DATE_BY_DAY[booking.day].iso;

export interface PastVisit {
  date: string;
  diagnosis: string;
  note: string;
  /** Kode antrean kunjungan; dipakai membuka arsip rekam medisnya. */
  code?: string;
}

export interface Booking {
  code: string;
  /** No. RM pasien di master pasien. */
  rm?: string;
  name: string;
  phone: string;
  category: VisitCategory;
  time: string;
  status: BookingStatus;
  day: DayKey;
  /** Tanggal kunjungan (ISO). Fallback ke DATE_BY_DAY untuk data lama. */
  date?: string;
  online: boolean;
  dob?: string;
  nik?: string;
  gender?: 'Perempuan' | 'Laki-laki';
  age?: number;
  fitzpatrick?: string;
  allergies?: string[];
  concern?: string;
  history?: PastVisit[];
  /** Booking online pasien baru: identitas lengkap dilengkapi di registrasi. */
  profileIncomplete?: boolean;
  /** Permintaan tebus resep online: metadata resep (foto belum disimpan). */
  prescription?: {
    doctorName?: string;
    note?: string;
    /** Nama berkas foto resep; penyimpanan gambar menunggu API upload. */
    photoName?: string;
  };
}

export interface Patient {
  rm: string;
  name: string;
  birthPlace: string;
  birthDate: string;
  sex: 'L' | 'P' | '';
  phone: string;
  /** NIK opsional agar data lama tetap kompatibel. */
  nik?: string;
  address: string;
  occupation: string;
  maritalStatus: string;
  createdAt: string;
  /** No. Member program kecantikan (MB-DDMMYY-NNN), berdampingan dengan No. RM. */
  memberNo?: string;
}

export const SEED_PATIENTS: Patient[] = [
  {
    rm: '26-00-01',
    name: 'Sari Wulandari',
    birthPlace: 'Bandung',
    birthDate: '1994-03-12',
    sex: 'P',
    phone: '081234567821',
    nik: '3273014203940002',
    address: 'Jl. Melati No. 18, Jakarta Selatan',
    occupation: 'Karyawan swasta',
    maritalStatus: 'Menikah',
    createdAt: '2026-01-14T09:12:00.000Z',
  },
  {
    rm: '26-00-02',
    name: 'Budi Santoso',
    birthPlace: 'Surabaya',
    birthDate: '1997-06-05',
    sex: 'L',
    phone: '081345678044',
    nik: '3172020506970003',
    address: 'Jl. Kenanga No. 7, Jakarta Timur',
    occupation: 'Wiraswasta',
    maritalStatus: 'Belum menikah',
    createdAt: '2026-02-02T10:40:00.000Z',
  },
  {
    rm: '26-00-03',
    name: 'Maya Anggraini',
    birthPlace: 'Yogyakarta',
    birthDate: '1999-01-19',
    sex: 'P',
    phone: '081567890190',
    nik: '3404011901990004',
    address: 'Jl. Cempaka No. 3, Depok',
    occupation: 'Desainer grafis',
    maritalStatus: 'Belum menikah',
    createdAt: '2026-03-21T14:05:00.000Z',
  },
  {
    rm: '26-00-04',
    name: 'Dinda Pratiwi',
    birthPlace: 'Jakarta',
    birthDate: '2002-09-08',
    sex: 'P',
    phone: '081987654307',
    nik: '3603010809020005',
    address: 'Jl. Anggrek No. 21, Tangerang',
    occupation: 'Mahasiswi',
    maritalStatus: 'Belum menikah',
    createdAt: '2026-04-09T08:30:00.000Z',
  },
  {
    rm: '26-00-05',
    name: 'Rina Kartika',
    birthPlace: 'Semarang',
    birthDate: '1991-11-02',
    sex: 'P',
    phone: '081765432112',
    nik: '3374010211910006',
    address: 'Jl. Dahlia No. 9, Bekasi',
    occupation: 'Guru',
    maritalStatus: 'Menikah',
    createdAt: '2026-05-18T11:20:00.000Z',
  },
  {
    rm: '26-00-06',
    name: 'Agus Setiawan',
    birthPlace: 'Medan',
    birthDate: '1985-04-23',
    sex: 'L',
    phone: '081298765455',
    nik: '3171012304850007',
    address: 'Jl. Flamboyan No. 12, Jakarta Pusat',
    occupation: 'Pegawai negeri',
    maritalStatus: 'Menikah',
    createdAt: '2026-06-27T16:45:00.000Z',
  },
];

export const SEED_BOOKINGS: Booking[] = [
  {
    code: 'DV-001',
    rm: '26-00-01',
    name: 'Sari Wulandari',
    phone: '0812xxxxx21',
    category: 'Kulit',
    time: '09:30',
    status: 'Checked-In',
    day: 'today',
    online: true,
    dob: '1994-03-12',
    nik: '3273014203940002',
    gender: 'Perempuan',
    age: 32,
    fitzpatrick: 'Fitzpatrick III',
    allergies: ['Hidroquinon', 'Sulfa'],
    concern: 'Bercak gelap di pipi kanan sejak 3 bulan, terasa gatal saat berkeringat.',
    history: [
      { date: '12 Okt 2026', diagnosis: 'L70.0 Acne vulgaris', note: 'Kontrol, terapi topikal dilanjutkan.' },
      { date: '03 Agu 2026', diagnosis: 'L23.9 Allergic contact dermatitis', note: 'Patch test negatif, hindari kosmetik beraroma.' },
    ],
  },
  {
    code: 'DV-002',
    rm: '26-00-02',
    name: 'Budi Santoso',
    phone: '0813xxxxx44',
    category: 'Kelamin',
    time: '10:00',
    status: 'Booked',
    day: 'today',
    online: true,
    gender: 'Laki-laki',
    age: 29,
    fitzpatrick: 'Fitzpatrick IV',
    allergies: [],
  },
  {
    code: 'ES-003',
    rm: '26-00-03',
    name: 'Maya Anggraini',
    phone: '0815xxxxx90',
    category: 'Estetika',
    time: '10:30',
    status: 'In Room',
    day: 'today',
    online: true,
    gender: 'Perempuan',
    age: 27,
    fitzpatrick: 'Fitzpatrick III',
    allergies: ['Hidroquinon'],
  },
  {
    code: 'DV-004',
    rm: '26-00-05',
    name: 'Rina Kartika',
    phone: '0817xxxxx12',
    category: 'Kulit',
    time: '11:00',
    status: 'Booked',
    day: 'today',
    online: false,
    gender: 'Perempuan',
    age: 35,
    fitzpatrick: 'Fitzpatrick IV',
    allergies: [],
  },
  {
    code: 'ES-005',
    rm: '26-00-04',
    name: 'Dinda Pratiwi',
    phone: '0819xxxxx07',
    category: 'Estetika',
    time: '13:00',
    status: 'Checked-In',
    day: 'today',
    online: true,
    gender: 'Perempuan',
    age: 24,
    fitzpatrick: 'Fitzpatrick III',
    allergies: ['Hidroquinon', 'Sulfa'],
    concern: 'Kontrol jerawat hormonal, ingin lanjut laser toning.',
  },
  {
    code: 'DV-006',
    rm: '26-00-06',
    name: 'Agus Setiawan',
    phone: '0812xxxxx55',
    category: 'Kelamin',
    time: '13:30',
    status: 'Booked',
    day: 'today',
    online: true,
    gender: 'Laki-laki',
    age: 41,
    fitzpatrick: 'Fitzpatrick IV',
    allergies: [],
  },
  {
    code: 'DV-007',
    name: 'Fitri Handayani',
    phone: '0813xxxxx88',
    category: 'Kulit',
    time: '15:30',
    status: 'Completed',
    day: 'today',
    online: true,
    gender: 'Perempuan',
    age: 30,
    fitzpatrick: 'Fitzpatrick III',
    allergies: [],
  },
  {
    code: 'ES-008',
    name: 'Nadia Putri',
    phone: '0815xxxxx33',
    category: 'Estetika',
    time: '16:00',
    status: 'Booked',
    day: 'today',
    online: true,
    gender: 'Perempuan',
    age: 26,
    fitzpatrick: 'Fitzpatrick III',
    allergies: [],
  },
];

export type SlotMap = Record<string, Record<string, SlotState>>;

const buildDay = (bookedTimes: string[]): Record<string, SlotState> =>
  TIME_SLOTS.reduce<Record<string, SlotState>>((acc, time) => {
    acc[time] = bookedTimes.includes(time) ? 'booked' : 'available';
    return acc;
  }, {});

export const SEED_SLOTS: SlotMap = {
  [DATE_BY_DAY.today.iso]: buildDay(['09:30', '10:00', '10:30', '11:00', '13:00', '13:30', '15:30', '16:00']),
  [DATE_BY_DAY.tomorrow.iso]: buildDay(['10:00', '14:00', '18:00']),
  [DATE_BY_DAY.week.iso]: buildDay(['09:30', '13:30', '19:00']),
};

export interface Drug {
  name: string;
  route: DrugRoute;
  dosage: string;
  application: string;
  price: number;
}

export const DRUG_CATALOG: Drug[] = [
  {
    name: 'Doxycycline 100mg',
    route: 'oral',
    dosage: '2 × 1 kapsul',
    application: 'Sesudah makan, pagi dan malam.',
    price: 45000,
  },
  {
    name: 'Ketoconazole 2% Cream',
    route: 'topical',
    dosage: '2 × sehari',
    application: 'Oles tipis pada area lesi setelah kulit dibersihkan.',
    price: 95000,
  },
  {
    name: 'Tretinoin 0.05% Cream',
    route: 'topical',
    dosage: '1 × malam',
    application: 'Oles tipis pada lesi, hindari area mata dan lipatan hidung.',
    price: 150000,
  },
  {
    name: 'Krim Malam Racikan',
    route: 'compounded',
    dosage: '1 × malam',
    application: 'Racikan malam, oles merata pada wajah sebelum tidur.',
    price: 180000,
  },
  {
    name: 'Sunscreen SPF 50',
    route: 'skincare',
    dosage: '3 × sehari',
    application: 'Aplikasi ulang setiap 3 jam pemaparan matahari.',
    price: 220000,
  },
  {
    name: 'Hydroquinone 4%',
    route: 'topical',
    dosage: '2 × sehari',
    application: 'Oles tipis pada hiperpigmentasi, maksimal 8 minggu.',
    price: 140000,
  },
  {
    name: 'Cetirizine 10mg',
    route: 'oral',
    dosage: '1 × malam',
    application: 'Diminum sebelum tidur bila gatal mengganggu.',
    price: 35000,
  },
  {
    name: 'Clindamycin 1% Gel',
    route: 'topical',
    dosage: '2 × sehari',
    application: 'Oles pada lesi jerawat pagi dan malam.',
    price: 120000,
  },
];

export const etiketOf = (route: DrugRoute): string =>
  route === 'oral' ? 'Etiket Putih (Obat Dalam)' : 'Etiket Biru (Obat Luar)';

export interface StockItem {
  name: string;
  count: number;
  unit: string;
}

export const STOCK_WATCHLIST: StockItem[] = [
  { name: 'Doxycycline 100mg', count: 12, unit: 'kapsul' },
  { name: 'Ketoconazole 2% Cream', count: 34, unit: 'tube' },
  { name: 'Tretinoin 0.05% Cream', count: 8, unit: 'tube' },
  { name: 'Krim Malam Racikan', count: 46, unit: 'pot' },
  { name: 'Sunscreen SPF 50', count: 17, unit: 'botol' },
  { name: 'Cetirizine 10mg', count: 62, unit: 'tablet' },
];

export const STOCK_THRESHOLD = 20;

export interface RxItem {
  name: string;
  route: DrugRoute;
  dosage: string;
  application: string;
  qty: number;
  notes?: string;
}

export interface Prescription {
  id: string;
  code: string;
  patient: string;
  doctor: string;
  items: RxItem[];
  status: RxStatus;
  type: 'Obat Oral' | 'Topikal / Krim Racikan';
  arrival: string;
  notes?: string;
  batchVerified?: boolean;
  /** Tanggal kedaluwarsa batch (ISO), diisi saat batch diverifikasi. */
  expiryDate?: string;
  checked?: string[];
  /** Jam panggilan terakhir ke apotek (HH:MM), keterangan di queue & detail. */
  calledAt?: string;
}

const rxItem = (name: string, qty: number): RxItem => {
  const drug = DRUG_CATALOG.find((d) => d.name === name);
  if (!drug) {
    return { name, route: 'topical', dosage: '1 × sehari', application: 'Sesuai instruksi dokter.', qty };
  }
  return {
    name: drug.name,
    route: drug.route,
    dosage: drug.dosage,
    application: drug.application,
    qty,
  };
};

export const SEED_PRESCRIPTIONS: Prescription[] = [
  {
    id: 'Rx-01',
    code: 'DV-003',
    patient: 'Maya Anggraini',
    doctor: DOCTOR.name,
    items: [rxItem('Krim Malam Racikan', 1), rxItem('Sunscreen SPF 50', 1)],
    status: 'Pending',
    type: 'Topikal / Krim Racikan',
    arrival: '10:52',
  },
  {
    id: 'Rx-02',
    code: 'DV-001',
    patient: 'Sari Wulandari',
    doctor: DOCTOR.name,
    items: [rxItem('Doxycycline 100mg', 30), rxItem('Ketoconazole 2% Cream', 1)],
    status: 'Compounding',
    type: 'Obat Oral',
    arrival: '09:48',
    batchVerified: true,
  },
  {
    id: 'Rx-03',
    code: 'ES-005',
    patient: 'Dinda Pratiwi',
    doctor: DOCTOR.name,
    items: [rxItem('Tretinoin 0.05% Cream', 1)],
    status: 'Ready for Pickup',
    type: 'Topikal / Krim Racikan',
    arrival: '13:05',
  },
];

export interface InvoiceItem {
  label: string;
  qty: number;
  unit: number;
}

export type CheckoutStage = 'Waiting Pharmacy' | 'Ready';
export type InvoiceStatus = 'Open' | 'Paid';

export interface Invoice {
  id: string;
  invoiceNo: string;
  code: string;
  patient: string;
  items: InvoiceItem[];
  stage: CheckoutStage;
  status: InvoiceStatus;
  method?: string;
  tendered?: number;
  total?: number;
  discountApplied?: boolean;
  /** Diskon dalam persen (0–100); nominal potongan dihitung dari subtotal. */
  discountPercent?: number;
  paidAt?: string;
  /** ID transaksi kasir apotek: DRV-<timestamp>-<random>. */
  transactionId?: string;
  /** Nama kasir/apoteker yang menerima pembayaran. */
  cashier?: string;
}

export const SEED_INVOICES: Invoice[] = [
  {
    id: 'in-1',
    invoiceNo: 'INV-2026-0114',
    code: 'DV-003',
    patient: 'Maya Anggraini',
    items: [
      { label: 'Konsultasi Spesialis', qty: 1, unit: 250000 },
      { label: 'Laser Toning', qty: 1, unit: 1200000 },
      { label: 'Krim Malam Racikan', qty: 1, unit: 180000 },
      { label: 'Sunscreen SPF 50', qty: 1, unit: 220000 },
      { label: 'Biaya Admin', qty: 1, unit: 25000 },
    ],
    stage: 'Ready',
    status: 'Open',
  },
  {
    id: 'in-2',
    invoiceNo: 'INV-2026-0115',
    code: 'DV-001',
    patient: 'Sari Wulandari',
    items: [
      { label: 'Konsultasi Spesialis', qty: 1, unit: 250000 },
      { label: 'Chemical Peeling', qty: 1, unit: 650000 },
      { label: 'Doxycycline 100mg', qty: 1, unit: 45000 },
      { label: 'Ketoconazole 2% Cream', qty: 1, unit: 95000 },
      { label: 'Biaya Admin', qty: 1, unit: 25000 },
    ],
    stage: 'Waiting Pharmacy',
    status: 'Open',
  },
  {
    id: 'in-3',
    invoiceNo: 'INV-2026-0116',
    code: 'ES-005',
    patient: 'Dinda Pratiwi',
    items: [
      { label: 'Konsultasi Spesialis', qty: 1, unit: 250000 },
      { label: 'Laser Toning', qty: 1, unit: 1200000 },
      { label: 'Tretinoin 0.05% Cream', qty: 1, unit: 150000 },
      { label: 'Sunscreen SPF 50', qty: 1, unit: 220000 },
      { label: 'Biaya Admin', qty: 1, unit: 25000 },
    ],
    stage: 'Ready',
    status: 'Open',
  },
];

export const PAYMENT_METHODS = ['Cash (Tunai)', 'QRIS', 'Debit / Credit Card', 'Bank Transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DISCOUNT_RATE = 0.1;

const envClinicName = (import.meta.env?.PUBLIC_CLINIC_NAME as string | undefined)?.trim();

export const CLINIC = {
  name: envClinicName || 'Klinik Badag',
  address: 'Jl. Cendana Raya No. 24, Kebayoran Baru, Jakarta Selatan',
  whatsapp: '+62 811 9000 214',
  hours: '09:00 – 21:00',
};

export interface UiState {
  day: DayKey;
}

export const SEED_UI: UiState = { day: 'today' };

export const DEFAULT_HISTORY: PastVisit[] = [
  { date: '18 Sep 2026', diagnosis: 'L30.9 Dermatitis, unspecified', note: 'Terapi topikal 2 minggu, perbaikan.' },
  { date: '02 Jun 2026', diagnosis: 'L70.0 Acne vulgaris', note: 'Skrining awal, edukasi skin care.' },
];

export type StaffRole = 'register' | 'dokter' | 'apoteker' | 'superadmin';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  /** Hanya ada di sesi demo lokal; server menyimpan hash dan tidak mengirimnya. */
  password?: string;
  shift: string;
  active: boolean;
}

export const ROLE_LABEL: Record<StaffRole, string> = {
  register: 'Register / Front Desk',
  dokter: 'Dokter Utama',
  apoteker: 'Apoteker & Kasir',
  superadmin: 'Super Admin',
};

export const ROLE_HOME: Record<StaffRole, string> = {
  register: '/workspace/register',
  dokter: '/workspace/dokter',
  apoteker: '/workspace/apoteker',
  superadmin: '/workspace/staf',
};

export const ROLE_ACCESS: Record<StaffRole, string[]> = {
  register: ['/workspace/register'],
  dokter: ['/workspace/register', '/workspace/dokter', '/workspace/apoteker'],
  apoteker: ['/workspace/apoteker'],
  superadmin: [
    '/workspace/register',
    '/workspace/dokter',
    '/workspace/apoteker',
    '/workspace/staf',
  ],
};

export const DEMO_PASSWORD = 'aura2026';

export const SEED_STAFF: StaffMember[] = [
  {
    id: 'NK-0142',
    name: 'dr. Nadine Kusuma, Sp.DVE',
    role: 'dokter',
    password: DEMO_PASSWORD,
    shift: 'Pagi · 08:00–16:00',
    active: true,
  },
  {
    id: 'RG-0021',
    name: 'Rani Puspita',
    role: 'register',
    password: DEMO_PASSWORD,
    shift: 'Pagi · 08:00–16:00',
    active: true,
  },
  {
    id: 'AP-0033',
    name: 'Dewi Larasati',
    role: 'apoteker',
    password: DEMO_PASSWORD,
    shift: 'Pagi · 08:00–16:00',
    active: true,
  },
  {
    id: 'SA-0001',
    name: 'Super Admin Aura',
    role: 'superadmin',
    password: DEMO_PASSWORD,
    shift: 'Administratif · 08:00–17:00',
    active: true,
  },
];
