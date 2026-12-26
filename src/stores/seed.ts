import { formatDateLong, formatDateShort, upcomingOpenDates } from '../lib/date';
import serviceSeed from './services.seed.json';

export type VisitCategory = 'Kulit' | 'Kelamin' | 'Estetika' | 'Resep';
export type BookingStatus = 'Booked' | 'Checked-In' | 'In Room' | 'Waiting Medicine' | 'Completed';
export type DayKey = 'today' | 'tomorrow' | 'week';
export type RxStatus = 'Pending' | 'Compounding' | 'Ready for Pickup' | 'Completed';
export type DrugRoute = 'oral' | 'topical' | 'compounded' | 'skincare';
export type SlotState = 'available' | 'booked';

export { CLINIC, DOCTOR } from '../lib/clinicConfig.ts';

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
  /** ID Member untuk layanan terapis (tanpa No. RM). */
  memberNo?: string;
  /** Terapis yang memulai layanan; diisi dari sesi staf aktif. */
  therapistId?: string;
  therapistName?: string;
  therapistStartedAt?: string;
  therapistCompletedAt?: string;
  name: string;
  phone: string;
  category: VisitCategory;
  time: string;
  status: BookingStatus;
  day: DayKey;
  date?: string;
  online: boolean;
  createdAt?: string;
  /** Nama staf yang mendaftarkan (kosong untuk pendaftaran mandiri online). */
  createdBy?: string;
  verifiedAt?: string;
  verifiedBy?: string;
  dob?: string;
  nik?: string;
  gender?: 'Perempuan' | 'Laki-laki';
  age?: number;
  fitzpatrick?: string;
  allergies?: string[];
  concern?: string;
  history?: PastVisit[];
  profileIncomplete?: boolean;
  /** Konsultasi dokter sudah diserahkan ke apotek; kunjungan belum selesai. */
  consultationDone?: boolean;
  needsPrescription?: boolean;
  prescriptionVerified?: boolean;
  /** Layanan yang dipilih saat booking (menentukan dokter vs terapis). */
  serviceId?: string;
  serviceName?: string;
  handledBy?: ServiceHandler;
  /** Jumlah ubah jadwal yang sudah dilakukan. Maksimum satu per tiket. */
  rescheduleCount?: number;
  rescheduledAt?: string;
  prescription?: {
    doctorName?: string;
    note?: string;
    photoName?: string;
    photo?: string;
  };
}

export interface Patient {
  rm: string;
  deletedAt?: string;
  deletedBy?: string;
  deletedReason?: string;
  /** Kunci identitas orang (NIK/No. HP); beberapa No. RM boleh berbagi nilai ini. */
  personId?: string;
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
  /** Kode unik obat, mis. OBT-001. */
  code?: string;
  deletedAt?: string;
  deletedBy?: string;
  name: string;
  route: DrugRoute;
  dosage: string;
  application: string;
  price: number;
}

export const DRUG_CATALOG: Drug[] = [];

export const MEDICINE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,23}$/;

export const normalizeMedicineCode = (value?: string): string =>
  String(value ?? '')
    .trim()
    .toUpperCase();

export const isValidMedicineCode = (value?: string): boolean =>
  MEDICINE_CODE_PATTERN.test(normalizeMedicineCode(value));

export const nextMedicineCodeFrom = (usedCodes: Iterable<string>): string => {
  let highest = 0;
  for (const raw of usedCodes) {
    const match = normalizeMedicineCode(raw).match(/^OBT-(\d+)$/);
    if (!match) continue;
    const value = Number.parseInt(match[1] ?? '', 10);
    if (Number.isFinite(value) && value > highest) highest = value;
  }
  let next = highest + 1;
  const used = new Set(Array.from(usedCodes, (code) => normalizeMedicineCode(code)));
  let code = `OBT-${String(next).padStart(3, '0')}`;
  while (used.has(code)) {
    next += 1;
    code = `OBT-${String(next).padStart(3, '0')}`;
  }
  return code;
};

export const etiketOf = (route: DrugRoute): string =>
  route === 'oral' ? 'Etiket Putih (Obat Dalam)' : 'Etiket Biru (Obat Luar)';

export const MEDICINE_UNITS = ['tube', 'tablet', 'kapsul', 'botol', 'sachet', 'box', 'strip', 'pcs'] as const;
export type MedicineUnit = (typeof MEDICINE_UNITS)[number];

/** Opsi dosis bawaan mengikuti satuan obat. */
export const defaultDosageOptionsFor = (unit?: string): string[] => {
  const value = String(unit ?? '').trim().toLowerCase();
  if (value === 'tube' || value === 'botol') {
    return ['Oles 2x sehari', 'Oles malam hari', 'Oles tipis'];
  }
  if (value === 'tablet' || value === 'kapsul') {
    return ['1x sehari', '2x sehari', '3x sehari', '1x malam'];
  }
  return ['1x sehari', '2x sehari', '3x sehari'];
};

export interface CompoundIngredient {
  /** Kode atau nama obat bahan. */
  medicineId: string;
  /** Jumlah bahan per 1 unit racikan. */
  qty: number;
}

export interface StockItem {
  /** Kode unik obat, sejajar dengan katalog. */
  code?: string;
  name: string;
  /** null = stok tidak terbatas (tidak dilacak); number = stok terbatas. */
  count: number | null;
  unit: string;
  /** Opsi dosis preset untuk obat ini (bisa dipilih dokter). */
  dosageOptions?: string[];
  /** true = obat racikan yang dibuat dari bahan obat lain. */
  isCompound?: boolean;
  compoundIngredients?: CompoundIngredient[];
  deletedAt?: string;
  deletedBy?: string;
  deletedReason?: string;
}

export interface StockMovement {
  id: string;
  medicineId: string;
  medicineName: string;
  date: string;
  unit?: string;
  referenceId?: string;
  referenceType?: 'prescription' | 'manual' | 'restock' | 'delete' | 'restore';
  patientId?: string;
  patientName?: string;
  inQty: number;
  outQty: number;
  remainingStock: number | null;
  batchNo?: string;
  staffId?: string;
  staffName?: string;
  note?: string;
}

export const SEED_STOCK_MOVEMENTS: StockMovement[] = [];

export const STOCK_WATCHLIST: StockItem[] = [];

export const STOCK_THRESHOLD = 20;

export type StockStatus = 'unlimited' | 'out' | 'low' | 'ok';

/** Status stok: null = tidak dibatasi, 0 = habis, < ambang = rendah, sisanya aman. */
export const stockStatusOf = (count: number | null | undefined): StockStatus => {
  if (count === null || count === undefined) return 'unlimited';
  if (count <= 0) return 'out';
  if (count < STOCK_THRESHOLD) return 'low';
  return 'ok';
};

export const isLowStock = (count: number | null | undefined): boolean =>
  typeof count === 'number' && count > 0 && count < STOCK_THRESHOLD;

export interface RxItem {
  name: string;
  route: DrugRoute;
  dosage: string;
  application: string;
  qty: number;
  notes?: string;
  /** Kode obat katalog (bila dipilih dari katalog) untuk penelusuran racikan/stok. */
  medicineId?: string;
  /** Harga satuan (Rp) bila diisi apoteker; kosong = pakai harga katalog. */
  price?: number;
  /** `therapy` = baris otomatis dari Terapi & Tatalaksana; `manual` = input apoteker/dokter. */
  source?: 'therapy' | 'manual';
  /** id baris Terapi & Tatalaksana yang menjadi sumber baris resep ini. */
  therapyId?: string;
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
  /** Waktu dan petugas yang menyerahkan obat (resep keluar). */
  dispensedAt?: string;
  dispensedBy?: string;
}

export const SEED_PRESCRIPTIONS: Prescription[] = [];

export interface InvoiceItem {
  /** ID baris untuk layanan kunjungan yang masih bisa diedit. */
  id?: string;
  label: string;
  qty: number;
  unit: number;
  serviceId?: string;
  custom?: boolean;
  /** Baris dari panel Tambah Layanan dokter/apoteker (bukan item obat). */
  visitService?: boolean;
  note?: string;
  createdBy?: string;
  /** Terapis yang menambahkan baris layanan (dari sesi aktif). */
  therapistId?: string;
  therapistName?: string;
  createdAt?: string;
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
  discountType?: 'percent' | 'nominal';
  discountValue?: number;
  discountAmount?: number;
  paidAt?: string;
  transactionId?: string;
  cashier?: string;
  /** Terapis yang menangani kunjungan (layanan terapis). */
  therapistId?: string;
  therapistName?: string;
  /** Kode transaksi / approval code EDC untuk QRIS atau kartu. */
  edcReference?: string;
  /** Nomor rujukan untuk respon gateway lama (dipertahankan untuk data historis). */
  paymentReference?: string;
}

export const SEED_INVOICES: Invoice[] = [];

export type ServiceHandler = 'doctor' | 'therapist';

export const THERAPIST_SERVICE_NAMES = [
  'Totok Aura Express',
  'Totok Aura + Basic Facial',
  'Add-On Totok Aura',
  'Diamond Microdermabrasi',
  'Hydra Touch Glow Facial',
  'Hydra Touch Deluxe + PDT Therapy',
];

export const defaultHandledByOf = (name: string): ServiceHandler =>
  THERAPIST_SERVICE_NAMES.some((entry) => entry.toLowerCase() === name.trim().toLowerCase())
    ? 'therapist'
    : 'doctor';

export interface ClinicService {
  id: string;
  name: string;
  category: string;
  price: number;
  note?: string;
  active: boolean;
  handledBy?: ServiceHandler;
  deletedAt?: string;
  deletedBy?: string;
  deletedReason?: string;
}

export const SEED_SERVICES: ClinicService[] = serviceSeed.map((service) => ({
  ...service,
  handledBy: defaultHandledByOf(service.name),
  active: true,
}));

export const PAYMENT_METHODS = ['Cash (Tunai)', 'QRIS', 'Debit / Credit Card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DISCOUNT_RATE = 0.1;


export interface UiState {
  day: DayKey;
}

export const SEED_UI: UiState = { day: 'today' };

export const DEFAULT_HISTORY: PastVisit[] = [];

export type StaffRole = 'register' | 'dokter' | 'apoteker' | 'terapis' | 'superadmin';

export interface StaffMember {
  id: string;
  /** Username login (opsional); Staff ID tetap bisa dipakai masuk. */
  username?: string;
  /** UUID stabil untuk route profil publik internal (/workspace/staf/<uuid>). */
  uuid?: string;
  name: string;
  role: StaffRole;
  password?: string;
  active: boolean;
  mustChangePassword?: boolean;
  avatarUrl?: string;
}

export const ROLE_LABEL: Record<StaffRole, string> = {
  register: 'Register / Front Desk',
  dokter: 'Dokter Utama',
  apoteker: 'Apoteker & Kasir',
  terapis: 'Terapis',
  superadmin: 'Super Admin',
};

export const ROLE_HOME: Record<StaffRole, string> = {
  register: '/workspace/register',
  dokter: '/workspace/dokter',
  apoteker: '/workspace/apoteker',
  terapis: '/workspace/terapis',
  superadmin: '/workspace/staf',
};

export const ROLE_ACCESS: Record<StaffRole, string[]> = {
  register: ['/workspace/register', '/workspace/siap-bayar', '/workspace/log-transaksi', '/workspace/pengaturan'],
  dokter: ['/workspace/register', '/workspace/siap-bayar', '/workspace/dokter', '/workspace/apoteker'],
  apoteker: ['/workspace/apoteker'],
  terapis: ['/workspace/terapis'],
  superadmin: [
    '/workspace/register',
    '/workspace/siap-bayar',
    '/workspace/log-transaksi',
    '/workspace/dokter',
    '/workspace/apoteker',
    '/workspace/terapis',
    '/workspace/staf',
  ],
};

export const SEED_ADMIN_ID = 'admin';

export const SEED_STAFF: StaffMember[] = [
  {
    id: SEED_ADMIN_ID,
    uuid: '00000000-0000-4000-8000-000000000001',
    name: 'Super Admin',
    role: 'superadmin',
    active: true,
  },
];
