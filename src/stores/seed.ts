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
  code?: string;
}

export interface Booking {
  code: string;
  publicId?: string;
  rm?: string;
  name: string;
  phone: string;
  category: VisitCategory;
  time: string;
  status: BookingStatus;
  day: DayKey;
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
  profileIncomplete?: boolean;
  prescriptionVerified?: boolean;
  prescription?: {
    doctorName?: string;
    note?: string;
    photoName?: string;
    photo?: string;
  };
}

export interface Patient {
  rm: string;
  name: string;
  birthPlace: string;
  birthDate: string;
  sex: 'L' | 'P' | '';
  phone: string;
  nik?: string;
  address: string;
  occupation: string;
  maritalStatus: string;
  createdAt: string;
  memberNo?: string;
}

export const SEED_PATIENTS: Patient[] = [];

export const SEED_BOOKINGS: Booking[] = [];

export type SlotMap = Record<string, Record<string, SlotState>>;

export const SEED_SLOTS: SlotMap = {};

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
  expiryDate?: string;
  checked?: string[];
  calledAt?: string;
}

export const SEED_PRESCRIPTIONS: Prescription[] = [];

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
  discountPercent?: number;
  paidAt?: string;
  transactionId?: string;
  cashier?: string;
}

export const SEED_INVOICES: Invoice[] = [];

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

export const DEFAULT_HISTORY: PastVisit[] = [];

export type StaffRole = 'register' | 'dokter' | 'apoteker' | 'superadmin';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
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
