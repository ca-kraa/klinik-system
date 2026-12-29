import { atom } from 'nanostores';
import { persistentStore } from '../lib/store';
import { clearDesktopToken, isDesktopApp } from '../lib/platform';
import { clearDesktopStoredSession, clearDesktopWebviewCookies } from '../lib/desktopSession';
import { clearAllDrafts } from '../lib/draft';
import {
  SEED_BOOKINGS,
  SEED_INVOICES,
  SEED_PATIENTS,
  SEED_PRESCRIPTIONS,
  SEED_SERVICES,
  SEED_SLOTS,
  SEED_STAFF,
  SEED_STOCK_MOVEMENTS,
  STOCK_WATCHLIST,
  defaultDosageOptionsFor,
  defaultHandledByOf,
  DOCTOR,
  DRUG_CATALOG,
  isValidMedicineCode,
  nextMedicineCodeFrom,
  normalizeMedicineCode,
  ROLE_HOME,
  ROLE_LABEL,
  DATE_BY_DAY,
  dateOfBooking,
  dayKeyOfIso,
  type CompoundIngredient,
  type Booking,
  type BookingStatus,
  type ClinicService,
  type DayKey,
  type Invoice,
  type InvoiceItem,
  type Patient,
  type Prescription,
  type RxItem,
  type SlotMap,
  type SlotState,
  type StaffMember,
  type StaffRole,
  type StockItem,
  type StockMovement,
  type ServiceHandler,
  type Drug,
  type DrugRoute,
  type VisitCategory,
} from './seed';
import { formatClock } from '../lib/format';

// Nilai dari PhoneInput sudah E.164. Helper ini hanya merapikan data lama
// (08…/62…) saat migrasi atau impor; bukan formatter tampilan.
const asE164 = (value: string | undefined): string | null => {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^\+\d{8,15}$/.test(raw)) return raw;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) return `+62${digits.slice(1)}`;
  if (digits.startsWith('62')) return `+${digits}`;
  return `+${digits}`;
};
import { formatDmy, isBookable, isSlotPast, todayIso, upcomingOpenDates } from '../lib/date';
import {
  $settings,
  DEFAULT_SETTINGS,
  consultationQuotaOn,
  consultationSlotsOn,
  timeSlotsOf,
  type ClinicSettings,
} from './settings';
import { generateQueueCode, newTicketId, newTransactionId, nextMemberNo } from '../lib/queue';
import { api, apiFetch } from '../lib/api';

const codec = {
  encode: JSON.stringify,
  decode: JSON.parse,
};

export const $bookings = persistentStore<Booking[]>('dv_clinic:bookings', SEED_BOOKINGS, codec);
export const $slots = persistentStore<SlotMap>('dv_clinic:slots:v2', SEED_SLOTS, codec);
export const $patients = persistentStore<Patient[]>('dv_clinic:patients', SEED_PATIENTS, codec);
export const $prescriptions = persistentStore<Prescription[]>('dv_clinic:prescriptions', SEED_PRESCRIPTIONS, codec);
export const $invoices = persistentStore<Invoice[]>('dv_clinic:invoices', SEED_INVOICES, codec);
export const $soap = persistentStore<Record<string, Soap>>('dv_clinic:soap', {}, codec);
export const $medicalRecords = persistentStore<Record<string, MedicalRecord>>(
  'dv_clinic:medical-records',
  {},
  codec,
);
export const $rxDrafts = persistentStore<Record<string, RxItem[]>>('dv_clinic:rx-drafts', {}, codec);
export const $staff = persistentStore<StaffMember[]>('dv_clinic:staff', SEED_STAFF, codec);
export const $stock = persistentStore<StockItem[]>('dv_clinic:stock', STOCK_WATCHLIST, codec);
export const $stockMovements = persistentStore<StockMovement[]>(
  'dv_clinic:stock-movements',
  SEED_STOCK_MOVEMENTS,
  codec,
);
export const $catalog = persistentStore<Drug[]>('dv_clinic:drug-catalog', DRUG_CATALOG, codec);
export const $services = persistentStore<ClinicService[]>(
  'dv_clinic:services',
  SEED_SERVICES,
  codec,
);
export const $sessionId = persistentStore<string | null>('dv_clinic:session', null, codec);

const DATA_REVISION = '3';
const DATA_REVISION_KEY = 'dv_clinic:data-revision';

const purgeLegacyDeviceData = (): void => {
  try {
    if (window.localStorage.getItem(DATA_REVISION_KEY) === DATA_REVISION) return;
    $bookings.set([]);
    $slots.set({});
    $patients.set([]);
    $prescriptions.set([]);
    $invoices.set([]);
    $soap.set({});
    $medicalRecords.set({});
    $rxDrafts.set({});
    $staff.set([]);
    $stock.set([]);
    $stockMovements.set([]);
    $catalog.set([]);
    window.localStorage.removeItem('dv_clinic:active-call');
    window.localStorage.removeItem('dv_clinic:call-history');
    window.localStorage.removeItem('dv_clinic:called-codes');
    window.localStorage.removeItem('dv_clinic:call-requests');
    window.localStorage.setItem(DATA_REVISION_KEY, DATA_REVISION);
  } catch {
  }
};

export const newUuid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    const digit = char === 'x' ? value : (value & 0x3) | 0x8;
    return digit.toString(16);
  });
};

const restoreSeedStaff = (staff: StaffMember[]): StaffMember[] => {
  const restored: StaffMember[] = [];
  const usedUuids = new Set<string>();
  const ensureUuid = (member: StaffMember): StaffMember => {
    let uuid = member.uuid && !usedUuids.has(member.uuid) ? member.uuid : '';
    while (!uuid || usedUuids.has(uuid)) uuid = newUuid();
    usedUuids.add(uuid);
    return member.uuid === uuid ? member : { ...member, uuid };
  };
  for (const member of staff) restored.push(ensureUuid(member));
  for (const seed of SEED_STAFF) {
    if (restored.some((member) => member.id.toLowerCase() === seed.id.toLowerCase())) continue;
    restored.push(ensureUuid({ ...seed }));
  }
  return restored;
};

if (typeof window !== 'undefined') {
  purgeLegacyDeviceData();
  const validRoles = new Set<string>(Object.keys(ROLE_LABEL));
  const staff = $staff.get();
  const cleaned = staff.filter((member) => validRoles.has(member.role));
  // Aplikasi desktop tidak memakai staf seed/local: daftar staf harus datang
  // dari backend produksi (D1) lewat sinkronisasi.
  const restored = isDesktopApp() ? cleaned : restoreSeedStaff(cleaned);
  if (JSON.stringify(restored) !== JSON.stringify(staff)) $staff.set(restored);
  const session = $sessionId.get();
  if (session && !restored.some((member) => member.id === session)) $sessionId.set(null);
  try {
    window.localStorage.removeItem('dv_clinic:call-requests');
  } catch {
  }
}

export const $slotDraft = atom<{
  date: string;
  time: string;
  serviceId?: string;
  serviceName?: string;
  handledBy?: 'doctor' | 'therapist';
} | null>(null);
export const $activePatient = atom<string | null>(null);

export interface Soap {
  s: string;
  o: string;
  a: string;
  p: string;
}

export const EMPTY_SOAP: Soap = { s: '', o: '', a: '', p: '' };

export interface CurrentMedication {
  name: string;
  dose: string;
  frequency: string;
  notes?: string;
}

export interface TherapyItem {
  id: string;
  kind: 'Obat' | 'Tindakan';
  name: string;
  qty: number;
  instruction: string;
}

export interface MedicalRecord {
  chiefComplaint: string;
  presentIllness: string;
  pastHistory: string;
  familyHistory: string;
  allergies: string;
  currentMeds: string;
  currentMedications?: CurrentMedication[];
  generalCondition: 'Baik' | 'Sedang' | 'Lemah' | '';
  consciousness: 'Compos mentis' | 'Lainnya' | '';
  consciousnessNote: string;
  bloodPressure: string;
  pulse: string;
  temperature: string;
  respiratoryRate: string;
  weight: string;
  height: string;
  generalNotes: string;
  lesionLocation: string;
  lesionDistribution: string;
  lesionMorphology: string;
  lesionCharacter: string;
  skinDescription: string;
  adnexa: string[];
  dermSupport: string[];
  bodyMap: string[];
  veneralHistory: string;
  veneralSymptoms: string[];
  genitalExam: string;
  veneralSupport: string[];
  veneralResult: string;
  aestheticGoals: string;
  skinType: 'Normal' | 'Berminyak' | 'Kering' | 'Kombinasi' | 'Sensitif' | '';
  aestheticFindings: string[];
  fitzpatrick: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | '';
  aestheticScore: string;
  aestheticHistory: string;
  clinicalPhoto: 'Ada' | 'Tidak' | '';
  aestheticAssessment: string;
  aestheticPlan: string;
  primaryDiagnosis: string;
  secondaryDiagnosis: string;
  icd10: string;
  supportExamResults: string;
  therapy: string;
  therapyItems?: TherapyItem[];
  education: string;
  clinicalPhotos?: string[];
  /** Nama file/caption sejajar dengan clinicalPhotos untuk dokumen. */
  clinicalPhotoNames?: string[];
  followUpDate: string;
  followUpPlan: string;
  prescriptionGiven?: boolean;
  signature?: string;
  /** Staff ID dokter yang mengesahkan rekam medis. */
  signatureBy?: string;
  /** Nama lengkap dokter penandatangan untuk ditampilkan di dokumen. */
  signatureByName?: string;
  /** Waktu pengesahan tanda tangan (ISO). */
  signatureAt?: string;
  updatedAt?: string;
}

export const emptyMedicalRecord = (booking?: Booking): MedicalRecord => ({
  chiefComplaint: booking?.concern ?? '',
  presentIllness: '',
  pastHistory: '',
  familyHistory: '',
  allergies: (booking?.allergies ?? []).join(', '),
  currentMeds: '',
  currentMedications: [],
  generalCondition: '',
  consciousness: '',
  consciousnessNote: '',
  bloodPressure: '',
  pulse: '',
  temperature: '',
  respiratoryRate: '',
  weight: '',
  height: '',
  generalNotes: '',
  lesionLocation: '',
  lesionDistribution: '',
  lesionMorphology: '',
  lesionCharacter: '',
  skinDescription: '',
  adnexa: [],
  dermSupport: [],
  bodyMap: [],
  veneralHistory: '',
  veneralSymptoms: [],
  genitalExam: '',
  veneralSupport: [],
  veneralResult: '',
  aestheticGoals: '',
  skinType: '',
  aestheticFindings: [],
  fitzpatrick: booking?.fitzpatrick?.replace('Fitzpatrick ', '') as MedicalRecord['fitzpatrick'] || '',
  aestheticScore: '',
  aestheticHistory: '',
  clinicalPhoto: '',
  aestheticAssessment: '',
  aestheticPlan: '',
  primaryDiagnosis: '',
  secondaryDiagnosis: '',
  icd10: '',
  supportExamResults: '',
  therapy: '',
  therapyItems: [],
  education: '',
  clinicalPhotos: [],
  clinicalPhotoNames: [],
  followUpDate: '',
  followUpPlan: '',
  signature: '',
});

export type CallDestination = 'dokter' | 'apoteker';

export type CallStatus = 'pending' | 'approved' | 'rejected';

export interface ActiveCall {
  code: string;
  codes?: string[];
  patients?: { code: string; name: string }[];
  name: string;
  point: CallDestination;
  at: string;
  calledAt: number;
  /** pending: menunggu validasi dokter; rejected: ditolak dokter. */
  status?: CallStatus;
  reason?: string;
  requestedBy?: string;
  decidedBy?: string;
  /** Label perangkat pemanggil, dipakai di log aktivitas. */
  device?: string;
}

const deviceLabel = (): string => {
  if (typeof navigator === 'undefined') return 'Server';
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Perangkat tidak dikenal';
  return `${browser} · ${os}`;
};

export const $activeCall = persistentStore<ActiveCall | null>('dv_clinic:active-call', null, codec);
export const $callHistory = persistentStore<ActiveCall[]>('dv_clinic:call-history', [], codec);
export const $calledCodes = persistentStore<string[]>('dv_clinic:called-codes', [], codec);

let lastCallDelivered = true;

export const requestCall = async (call: {
  code: string;
  name: string;
  point: CallDestination;
  status?: CallStatus;
  requestedBy?: string;
}): Promise<boolean> => {
  const current = $activeCall.get();
  // Klik ganda dalam 1,5 detik bukan panggilan baru — kecuali kiriman
  // sebelumnya gagal, agar pengguna bisa mencoba lagi.
  if (
    lastCallDelivered &&
    current &&
    current.code === call.code &&
    current.point === call.point &&
    Date.now() - current.calledAt < 1500
  ) {
    return true;
  }
  const entry = setActiveCall({ ...call, device: deviceLabel() });
  const delivered = await api.postCall(entry);
  lastCallDelivered = delivered;
  return delivered;
};

export const setActiveCall = (call: {
  code: string;
  codes?: string[];
  patients?: { code: string; name: string }[];
  name: string;
  point: CallDestination;
  device?: string;
  status?: CallStatus;
  reason?: string;
  requestedBy?: string;
  decidedBy?: string;
}): ActiveCall => {
  const entry: ActiveCall = {
    ...call,
    at: formatClock(new Date()),
    calledAt: Date.now(),
  };
  $activeCall.set(entry);
  // Permintaan yang belum divalidasi (pending) atau ditolak tidak dianggap
  // panggilan: layar antrean belum memanggil dan riwayat tidak bertambah.
  if (entry.status === undefined || entry.status === 'approved') {
    $callHistory.set([entry, ...$callHistory.get()].slice(0, 20));
    const codes = entry.codes?.length ? entry.codes : [entry.code];
    $calledCodes.set([...new Set([...codes, ...$calledCodes.get()])].slice(0, 200));
  }
  return entry;
};

export const clearActiveCall = (): void => {
  $activeCall.set(null);
  void api.clearCall();
};

const parseAllergyList = (value: string): string[] =>
  value
    .split(/[,;\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);

export const saveMedicalRecord = (code: string, record: MedicalRecord): void => {
  $medicalRecords.set({
    ...$medicalRecords.get(),
    [code]: { ...record, updatedAt: new Date().toISOString() },
  });
  const allergies = parseAllergyList(record.allergies);
  $bookings.set(
    $bookings.get().map((booking) => (booking.code === code ? { ...booking, allergies } : booking)),
  );
  const saved = $medicalRecords.get()[code];
  if (saved) void api.saveMedicalRecord(code, saved);
  void api.setBookingAllergies(code, allergies);
};

export const setBookingAllergies = (code: string, allergies: string[]): void => {
  const unique = Array.from(new Set(allergies.map((item) => item.trim()).filter(Boolean)));
  $bookings.set(
    $bookings.get().map((booking) => (booking.code === code ? { ...booking, allergies: unique } : booking)),
  );
  const records = $medicalRecords.get();
  const record = records[code];
  if (record) {
    $medicalRecords.set({
      ...records,
      [code]: { ...record, allergies: unique.join(', ') },
    });
    const updated = $medicalRecords.get()[code];
    if (updated) void api.saveMedicalRecord(code, updated);
  }
  void api.setBookingAllergies(code, unique);
};

export interface NewBookingInput {
  /** Tandai booking yang dibuat dari formulir Front Desk agar server memvalidasi ketat. */
  frontDesk?: boolean;
  name: string;
  phone: string;
  rm?: string;
  dob?: string;
  sex?: 'L' | 'P';
  nik?: string;
  category: VisitCategory;
  concern?: string;
  serviceId?: string;
  serviceName?: string;
  handledBy?: 'doctor' | 'therapist';
  date?: string;
  day: DayKey;
  time: string;
  online: boolean;
  /** Terapis yang ditugaskan Front Desk (opsional; dikunci ulang dari sesi saat mulai). */
  therapistId?: string;
  therapistName?: string;
  profileIncomplete?: boolean;
  skipPatient?: boolean;
  publicId?: string;
  prescription?: Booking['prescription'];
}

const relabelInvoice = (stage: Invoice['stage']): Invoice['stage'] => stage;

export const slotsOn = (slots: SlotMap, date: string): Record<string, SlotState> => slots[date] ?? {};

export const slotsForDay = (slots: SlotMap, day: DayKey): Record<string, SlotState> =>
  slots[DATE_BY_DAY[day].iso] ?? {};

export const SLOT_CAPACITY = 4;

const bookingsAt = (bookings: Booking[], iso: string, time: string): Booking[] =>
  bookings.filter((booking) => dateOfBooking(booking) === iso && booking.time === time);

export const seatsLeft = (
  slots: SlotMap,
  bookings: Booking[],
  iso: string,
  time: string,
  quota: number = SLOT_CAPACITY,
): number =>
  slotsOn(slots, iso)[time] === 'booked'
    ? 0
    : Math.max(0, quota - bookingsAt(bookings, iso, time).length);

export const seatsTaken = (
  slots: SlotMap,
  bookings: Booking[],
  iso: string,
  time: string,
  quota: number = SLOT_CAPACITY,
): number => quota - seatsLeft(slots, bookings, iso, time, quota);

/** Jam yang boleh dipesan untuk kategori kunjungan; resep memakai jam praktik. */
export const slotTimesFor = (
  settings: ClinicSettings,
  iso: string,
  category?: VisitCategory,
): string[] => (category === 'Resep' ? timeSlotsOf(settings) : consultationSlotsOn(settings, iso));

export const quotaFor = (
  settings: ClinicSettings,
  iso: string,
  category?: VisitCategory,
): number => (category === 'Resep' ? SLOT_CAPACITY : consultationQuotaOn(settings, iso));

export const availableSlotsOn = (
  slots: SlotMap,
  bookings: Booking[],
  iso: string,
  settings: ClinicSettings = $settings.get(),
  category?: VisitCategory,
): string[] => {
  const config = settings ?? DEFAULT_SETTINGS;
  if (!isBookable(iso, config.closedDays, config.holidays, config.timezone)) return [];
  const quota = quotaFor(config, iso, category);
  return slotTimesFor(config, iso, category).filter(
    (time) =>
      !isSlotPast(iso, time, config.timezone) &&
      seatsLeft(slots, bookings, iso, time, quota) > 0,
  );
};

export const nextOpenDate = (
  slots: SlotMap,
  bookings: Booking[],
  days = 14,
  settings: ClinicSettings = $settings.get(),
  category?: VisitCategory,
): string | null =>
  upcomingOpenDates(
    days,
    settings.closedDays,
    todayIso(settings.timezone),
    settings.holidays,
    settings.timezone,
  ).find(
    (iso) => availableSlotsOn(slots, bookings, iso, settings, category).length > 0,
  ) ?? null;

export const setSlotState = (date: string, time: string, state: SlotState): void => {
  const slots = $slots.get();
  $slots.set({
    ...slots,
    [date]: {
      ...(slots[date] ?? {}),
      [time]: state,
    },
  });
  void api.setSlot(date, time, state);
};

export interface NewPatientInput {
  /** Tandai isian pasien dari formulir Front Desk agar server memvalidasi ketat. */
  frontDesk?: boolean;
  name: string;
  phone: string;
  nik?: string;
  /** Identitas orang; diisi saat menambah No. RM baru untuk pasien yang sama. */
  personId?: string;
  birthPlace?: string;
  birthDate?: string;
  sex?: 'L' | 'P';
  address?: string;
  occupation?: string;
  maritalStatus?: string;
  member?: boolean;
  memberNo?: string;
}

const genderOf = (sex?: 'L' | 'P' | ''): Booking['gender'] =>
  sex === 'P' ? 'Perempuan' : sex === 'L' ? 'Laki-laki' : undefined;

// Format No. RM: RM-DDMMYY-NNN (mis. RM-081226-001) dari tanggal registrasi
// dan urutan pasien pada tanggal itu.
const rmDatePrefix = (date = new Date()): string => {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yy = String(date.getFullYear()).slice(-2);
  return `RM-${dd}${mm}${yy}`;
};

const nextRm = (date = new Date()): string => {
  const prefix = rmDatePrefix(date);
  const patients = $patients.get();
  const highest = patients.reduce((max, patient) => {
    if (!patient.rm.startsWith(`${prefix}-`)) return max;
    const value = Number.parseInt(patient.rm.slice(prefix.length + 1), 10);
    return Number.isNaN(value) ? max : Math.max(max, value);
  }, 0);

  let sequence = highest + 1;
  let candidate = `${prefix}-${String(sequence).padStart(3, '0')}`;
  while (patients.some((patient) => patient.rm === candidate)) {
    sequence += 1;
    candidate = `${prefix}-${String(sequence).padStart(3, '0')}`;
  }
  return candidate;
};

export const nextPatientRm = (): string => nextRm();

const memberNosInUse = (bookings: Booking[] = $bookings.get()): string[] =>
  bookings
    .map((booking) => booking?.memberNo)
    .filter((value): value is string => Boolean(value));

export const nextMemberNumber = (): string =>
  nextMemberNo($patients.get(), memberNosInUse());

/**
 * Kunci identitas orang. NIK dipakai lebih dulu; bila kosong, nomor HP menjadi
 * kunci. Beberapa No. RM boleh berbagi kunci yang sama (satu orang, banyak RM).
 */
export const personKeyOf = (identity: { nik?: string; phone?: string }): string => {
  const nik = (identity.nik ?? '').replace(/\D/g, '');
  if (nik.length >= 6) return `nik:${nik}`;
  const digits = (asE164(identity.phone ?? '') ?? identity.phone ?? '').replace(/\D/g, '');
  return digits ? `phone:${digits.slice(-9)}` : '';
};

export const personIdOf = (patient: Patient): string =>
  patient.personId?.trim() || personKeyOf(patient) || `rm:${patient.rm}`;

/** Semua No. RM yang tercatat untuk orang yang sama. */
export const patientRecordsOfPerson = (patient: Patient): Patient[] => {
  const key = personIdOf(patient);
  return $patients.get().filter((row) => personIdOf(row) === key);
};

/** Cari pasien yang sudah terdaftar dengan NIK atau No. HP yang sama. */
export const findPatientConflict = (
  identity: { nik?: string; phone?: string },
  ignoreRm?: string,
): Patient | undefined => {
  const phone = identity.phone ? findPatientByPhone(identity.phone) : undefined;
  if (phone && phone.rm !== ignoreRm && !phone.deletedAt) return phone;
  const nik = (identity.nik ?? '').replace(/\D/g, '');
  if (nik.length >= 6) {
    const byNik = findPatientByNik(nik);
    if (byNik && byNik.rm !== ignoreRm && !byNik.deletedAt) return byNik;
  }
  return undefined;
};

export const addPatient = (input: NewPatientInput): Patient => {
  const patients = $patients.get();
  // Satu orang (NIK atau No. HP) hanya boleh punya satu No. RM. Bila sudah ada,
  // kembalikan data yang ada agar pemanggil mengarahkan ke rekam medis tersebut.
  const existing = findPatientConflict(input);
  if (existing) return existing;
  const inputPhone = (asE164(input.phone ?? '') ?? input.phone ?? '').replace(/\D/g, '');
  const inputNik = (input.nik ?? '').replace(/\D/g, '');
  const priorMember = $bookings
    .get()
    .slice()
    .reverse()
    .find((booking) => {
      if (booking?.handledBy !== 'therapist' || !booking.memberNo) return false;
      if (inputPhone.length >= 6) {
        const stored = (asE164(booking.phone) ?? booking.phone).replace(/\D/g, '');
        if (stored === inputPhone || (inputPhone.length >= 9 && stored.endsWith(inputPhone.slice(-9)))) {
          return true;
        }
      }
      return inputNik.length >= 6 && (booking.nik ?? '').replace(/\D/g, '') === inputNik;
    });
  const priorMemberNo =
    priorMember?.memberNo && !patients.some((row) => row.memberNo === priorMember.memberNo)
      ? priorMember.memberNo
      : undefined;
  const memberNo =
    (input.member
      ? (() => {
          const wanted = input.memberNo?.trim();
          if (wanted && !patients.some((row) => row.memberNo === wanted)) return wanted;
          return nextMemberNo(patients, memberNosInUse());
        })()
      : undefined) ?? priorMemberNo;
  const patient: Patient = {
    rm: nextRm(),
    personId: input.personId?.trim() || personKeyOf(input) || undefined,
    name: input.name.trim(),
    phone: asE164(input.phone) ?? input.phone.trim(),
    nik: input.nik?.trim() ?? '',
    birthPlace: input.birthPlace?.trim() ?? '',
    birthDate: input.birthDate?.trim() ?? '',
    sex: input.sex ?? '',
    address: input.address?.trim() ?? '',
    occupation: input.occupation?.trim() ?? '',
    maritalStatus: input.maritalStatus?.trim() ?? '',
    createdAt: new Date().toISOString(),
    ...(memberNo ? { memberNo } : {}),
  };
  $patients.set([...patients, patient]);
  void api.addPatient(patient, { frontDesk: input.frontDesk === true });
  return patient;
};

export const updatePatient = (
  rm: string,
  patch: Partial<NewPatientInput>,
  options?: { frontDesk?: boolean },
): Patient | null => {
  if (!rm.trim()) return null;
  const patients = $patients.get();
  const target = patients.find((patient) => patient.rm === rm);
  if (!target) return null;
  const next: Patient = {
    ...target,
    name: patch.name?.trim() || target.name,
    phone: patch.phone ? (asE164(patch.phone) ?? patch.phone.trim()) : target.phone,
    nik: patch.nik?.trim() ?? target.nik,
    birthPlace: patch.birthPlace?.trim() ?? target.birthPlace,
    birthDate: patch.birthDate?.trim() ?? target.birthDate,
    sex: patch.sex ?? target.sex,
    address: patch.address?.trim() ?? target.address,
    occupation: patch.occupation?.trim() ?? target.occupation,
    maritalStatus: patch.maritalStatus?.trim() ?? target.maritalStatus,
    memberNo:
      patch.member === true && !target.memberNo
        ? (patch.memberNo?.trim() || nextMemberNo(patients, memberNosInUse()))
        : target.memberNo,
  };
  $patients.set(patients.map((patient) => (patient.rm === rm ? next : patient)));
  void api.updatePatient(rm, next, { frontDesk: options?.frontDesk === true });
  return next;
};

export const findPatientByRm = (rm: string): Patient | undefined => {
  const value = rm.trim().toUpperCase();
  if (!value) return undefined;
  return $patients.get().find((patient) => patient.rm.toUpperCase() === value);
};

export const findPatientByMemberNo = (memberNo: string): Patient | undefined =>
  $patients
    .get()
    .find((patient) => (patient.memberNo ?? '').toUpperCase() === memberNo.trim().toUpperCase());

export const findPatientByPhone = (phone: string): Patient | undefined => {
  const digits = (asE164(phone) ?? phone).replace(/\D/g, '');
  if (digits.length < 6) return undefined;
  return $patients.get().find((patient) => {
    // Bandingkan digit; data lama yang masih 08… tetap cocok.
    const stored = (asE164(patient.phone) ?? patient.phone).replace(/\D/g, '');
    return stored === digits || (digits.length >= 9 && stored.endsWith(digits.slice(-9)));
  });
};

/** Migrasi sekali jalan: ubah nomor lokal (08…) pada data tersimpan ke E.164. */
export const migratePhoneState = (): void => {
  const patients = $patients.get();
  let patientsChanged = false;
  const nextPatients = patients.map((patient) => {
    const normalized = asE164(patient.phone);
    if (!normalized || normalized === patient.phone) return patient;
    patientsChanged = true;
    return { ...patient, phone: normalized };
  });
  if (patientsChanged) $patients.set(nextPatients);

  const bookings = $bookings.get();
  let bookingsChanged = false;
  const nextBookings = bookings.map((booking) => {
    const normalized = asE164(booking.phone);
    if (!normalized || normalized === booking.phone) return booking;
    bookingsChanged = true;
    return { ...booking, phone: normalized };
  });
  if (bookingsChanged) $bookings.set(nextBookings);

  // Data lama mungkin menyimpan ID transaksi huruf kecil; normalkan sekali.
  const invoices = $invoices.get();
  let invoicesChanged = false;
  const nextInvoices = invoices.map((invoice) => {
    const current = typeof invoice.transactionId === 'string' ? invoice.transactionId : '';
    const normalized = current.trim().toUpperCase();
    if (!normalized || normalized === current) return invoice;
    invoicesChanged = true;
    return { ...invoice, transactionId: normalized };
  });
  if (invoicesChanged) $invoices.set(nextInvoices);
};

export const findPatientByNik = (nik: string): Patient | undefined => {
  const digits = nik.replace(/\D/g, '');
  if (digits.length < 6) return undefined;
  return $patients.get().find((patient) => (patient.nik ?? '').replace(/\D/g, '') === digits);
};

/** Pilih catatan RM terbaru dari beberapa catatan orang yang sama. */
export const latestPatientRecord = (records: Patient[]): Patient | undefined =>
  [...records].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];

export const searchPatients = (query: string): Patient[] => {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, '');
  return $patients.get().filter(
    (patient) =>
      !patient.deletedAt &&
      (patient.name.toLowerCase().includes(q) ||
      patient.rm.toLowerCase().includes(q) ||
      (patient.memberNo ?? '').toLowerCase().includes(q) ||
      (patient.nik ?? '').includes(q) ||
      patient.birthDate.includes(q) ||
      patient.birthPlace.toLowerCase().includes(q) ||
      patient.address.toLowerCase().includes(q) ||
      (digits.length >= 3 && patient.phone.replace(/\D/g, '').includes(digits))),
  );
};

/** Status yang berarti pasien masih berada di alur layanan hari ini. */
const ACTIVE_QUEUE_STATUSES: BookingStatus[] = ['Checked-In', 'In Room'];

const digitsOf = (value: string | undefined): string => (value ?? '').replace(/\D/g, '');

/**
 * Antrean aktif milik satu pasien, dicocokkan lewat No. RM, No. HP, atau NIK.
 * Dipakai front desk untuk menolak nomor antrean ganda selama pasien belum
 * menyelesaikan kunjungannya.
 */
export const findActiveQueue = (identity: {
  rm?: string;
  phone?: string;
  nik?: string;
}): Booking | undefined => {
  const rm = identity.rm?.trim().toUpperCase() ?? '';
  const phone = digitsOf(identity.phone);
  const nik = digitsOf(identity.nik);
  if (!rm && phone.length < 6 && nik.length < 6) return undefined;
  return $bookings.get().find((booking) => {
    if (!ACTIVE_QUEUE_STATUSES.includes(booking.status)) return false;
    if (rm && (booking.rm ?? '').toUpperCase() === rm) return true;
    if (nik.length >= 6 && digitsOf(booking.nik) === nik) return true;
    if (phone.length >= 6) {
      const stored = digitsOf(booking.phone);
      if (stored === phone) return true;
      if (phone.length >= 9 && stored.endsWith(phone.slice(-9))) return true;
    }
    return false;
  });
};

// ID tiket harus unik; UUID lama tetap dianggap terpakai agar tidak bentrok.
const uniqueTicketId = (bookings: Booking[]): string => {
  const used = new Set(bookings.map((booking) => (booking.publicId ?? '').toUpperCase()));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = newTicketId();
    if (!used.has(candidate)) return candidate;
  }
  return newTicketId();
};

export const createBooking = (input: NewBookingInput): Booking => {
  const bookings = $bookings.get();
  const date = input.date ?? DATE_BY_DAY[input.day].iso;
  const isTherapist = input.handledBy === 'therapist';
  const matchedPatients = input.skipPatient
    ? []
    : [
        findPatientByPhone(input.phone),
        input.nik ? findPatientByNik(input.nik) : undefined,
      ].filter((row): row is Patient => Boolean(row));
  // Layanan terapis tidak membuat No. RM / data pasien baru. Member yang
  // sudah ada dipakai untuk membaca atau melengkapi ID Member.
  const existingPatient = input.skipPatient
    ? undefined
    : ((input.rm ? findPatientByRm(input.rm) : undefined) ??
      latestPatientRecord(matchedPatients));
  const patient = isTherapist
    ? existingPatient
    : (existingPatient ??
      addPatient({
        name: input.name,
        phone: input.phone,
        nik: input.nik,
        birthDate: input.dob,
        sex: input.sex,
      }));
  const memberNosTaken = memberNosInUse(bookings);
  if (!isTherapist && patient && input.category === 'Estetika' && !patient.memberNo) {
    const memberNo = nextMemberNo($patients.get(), memberNosTaken);
    $patients.set(
      $patients.get().map((row) => (row.rm === patient.rm ? { ...row, memberNo } : row)),
    );
    patient.memberNo = memberNo;
    void api.updatePatient(patient.rm, { memberNo });
  }
  if (isTherapist && patient && !patient.memberNo) {
    const memberNo = nextMemberNo($patients.get(), memberNosTaken);
    $patients.set(
      $patients.get().map((row) => (row.rm === patient.rm ? { ...row, memberNo } : row)),
    );
    patient.memberNo = memberNo;
    void api.updatePatient(patient.rm, { memberNo });
  }
  const phoneKey = asE164(patient?.phone ?? input.phone) ?? input.phone;
  const nikKey = (input.nik ?? patient?.nik ?? '').replace(/\D/g, '');
  const priorTherapistMember = isTherapist
    ? [...bookings].reverse().find((row) => {
        if (row.handledBy !== 'therapist' || !row.memberNo) return false;
        const stored = (asE164(row.phone) ?? row.phone).replace(/\D/g, '');
        const phoneDigits = phoneKey.replace(/\D/g, '');
        if (
          phoneDigits.length >= 6 &&
          (stored === phoneDigits ||
            (phoneDigits.length >= 9 && stored.endsWith(phoneDigits.slice(-9))))
        ) {
          return true;
        }
        return nikKey.length >= 6 && (row.nik ?? '').replace(/\D/g, '') === nikKey;
      })
    : undefined;
  const memberNoForTherapist = isTherapist
    ? patient?.memberNo ??
      priorTherapistMember?.memberNo ??
      nextMemberNo($patients.get(), memberNosTaken)
    : undefined;
  const actorName = $staff.get().find((row) => row.id === $sessionId.get())?.name;
  const booking: Booking = {
    code: generateQueueCode(bookings, input.category, date),
    createdAt: new Date().toISOString(),
    createdBy: input.online ? undefined : actorName,
    publicId: input.publicId ?? uniqueTicketId(bookings),
    rm: isTherapist ? undefined : patient?.rm,
    ...(memberNoForTherapist ? { memberNo: memberNoForTherapist } : {}),
    name: patient?.name ?? input.name,
    phone: phoneKey,
    category: input.category,
    time: input.time,
    status: 'Booked',
    day: dayKeyOfIso(date) ?? input.day,
    date,
    online: input.online,
    dob: input.dob?.trim() || patient?.birthDate || undefined,
    nik: input.nik?.trim() || patient?.nik || undefined,
    gender: genderOf(input.sex) ?? genderOf(patient?.sex),
    concern: input.concern?.trim() || undefined,
    serviceId: input.serviceId,
    serviceName: input.serviceName,
    handledBy: input.handledBy,
    ...(isTherapist && input.therapistId
      ? {
          therapistId: input.therapistId,
          therapistName:
            input.therapistName ??
            $staff.get().find((row) => row.id === input.therapistId)?.name,
        }
      : {}),
    allergies: [],
    profileIncomplete: input.skipPatient ? false : (input.profileIncomplete ?? false) && !patient?.birthDate,
    prescription: input.prescription,
  };
  $bookings.set([...bookings, booking]);
  void api.addBooking(booking, { frontDesk: input.frontDesk === true });
  const settings = $settings.get();
  const quota = quotaFor(settings, date, input.category);
  if (bookingsAt([...bookings, booking], date, input.time).length >= quota) {
    setSlotState(date, input.time, 'booked');
  }
  return booking;
};

export interface BookingProfilePatch {
  rm?: string;
  name?: string;
  phone?: string;
  dob?: string;
  nik?: string;
  gender?: Booking['gender'];
  status?: BookingStatus;
}

export const completeBookingProfile = (code: string, patch: BookingProfilePatch = {}): void => {
  const actorName = $staff.get().find((row) => row.id === $sessionId.get())?.name;
  $bookings.set(
    $bookings.get().map((booking) => {
      if (booking.code !== code) return booking;
      const next: Booking = { ...booking, profileIncomplete: false };
      if (patch.rm) next.rm = patch.rm;
      if (patch.name) next.name = patch.name;
      if (patch.phone) next.phone = patch.phone;
      if (patch.dob) next.dob = patch.dob;
      if (patch.nik) next.nik = patch.nik;
      if (patch.gender) next.gender = patch.gender;
      if (patch.status) next.status = patch.status;
      if (patch.status === 'Checked-In' && !booking.verifiedAt) {
        next.verifiedAt = new Date().toISOString();
        next.verifiedBy = actorName;
      }
      return next;
    }),
  );
  const updated = $bookings.get().find((booking) => booking.code === code);
  if (updated) void api.addBooking(updated);
};

const archiveVisit = (code: string): void => {
  const bookings = $bookings.get();
  const booking = bookings.find((item) => item.code === code);
  if (!booking) return;

  const records = $medicalRecords.get();
  if (!records[code]) {
    const soap = $soap.get()[code];
    const draft = emptyMedicalRecord(booking);
    draft.chiefComplaint = soap?.s || booking.concern || '';
    draft.primaryDiagnosis = soap?.a || '';
    draft.therapy = soap?.p || '';
    draft.prescriptionGiven = booking.needsPrescription !== false;
    $medicalRecords.set({
      ...$medicalRecords.get(),
      [code]: { ...draft, updatedAt: new Date().toISOString() },
    });
  }

  const record = $medicalRecords.get()[code];
  const soap = $soap.get()[code];
  const date = formatDmy(todayIso());
  const diagnosis =
    record?.primaryDiagnosis?.trim() ||
    record?.icd10?.trim() ||
    soap?.a.split('\n')[0]?.trim() ||
    booking.concern ||
    'Konsultasi umum';
  const note =
    record?.therapy?.trim() ||
    record?.followUpPlan?.trim() ||
    soap?.p.split('\n')[0]?.trim() ||
    'Tidak ada catatan tindakan.';

  $bookings.set(
    $bookings.get().map((item) => {
      if (item.code !== code) return item;
      const history = item.history ?? [];
      if (history.some((visit) => visit.code === code)) return item;
      return { ...item, history: [{ date, diagnosis, note, code }, ...history] };
    }),
  );
};

export const updateBookingStatus = (code: string, status: BookingStatus): void => {
  const actorName = $staff.get().find((row) => row.id === $sessionId.get())?.name;
  $bookings.set(
    $bookings.get().map((booking) => {
      if (booking.code !== code) return booking;
      const next: Booking = { ...booking, status };
      if (status === 'Checked-In' && !booking.verifiedAt) {
        next.verifiedAt = new Date().toISOString();
        next.verifiedBy = actorName;
      }
      return next;
    }),
  );
  if (status === 'Completed') archiveVisit(code);
  const updated = $bookings.get().find((booking) => booking.code === code);
  if (updated) void api.addBooking(updated);
};

export const verifyPrescription = (code: string): void => {
  const bookings = $bookings.get();
  const target = bookings.find((booking) => booking.code === code);
  if (!target) return;
  const actorName = $staff.get().find((row) => row.id === $sessionId.get())?.name;
  const next: Booking = {
    ...target,
    prescriptionVerified: true,
    profileIncomplete: false,
    status: target.status === 'Completed' ? target.status : 'Checked-In',
    verifiedAt: target.verifiedAt ?? new Date().toISOString(),
    verifiedBy: target.verifiedBy ?? actorName,
  };
  $bookings.set(bookings.map((booking) => (booking.code === code ? next : booking)));
  void api.addBooking(next);
};

export interface RescheduleResult {
  ok: boolean;
  message?: string;
}

/** Pindahkan booking ke tanggal/jam lain, melepas kursi lama bila perlu. */
export const rescheduleBooking = (
  code: string,
  date: string,
  time: string,
  settings: ClinicSettings = $settings.get(),
): RescheduleResult => {
  const config = settings ?? DEFAULT_SETTINGS;
  const bookings = $bookings.get();
  const target = bookings.find((booking) => booking.code === code);
  if (!target) return { ok: false, message: 'Booking tidak ditemukan.' };
  if ((target.rescheduleCount ?? 0) >= 1) {
    return {
      ok: false,
      message: 'Tiket ini sudah pernah dijadwalkan ulang. Silakan buat booking baru.',
    };
  }
  if (target.status !== 'Booked') {
    return { ok: false, message: 'Jadwal hanya bisa diubah selama status masih Booked.' };
  }
  if (!isBookable(date, config.closedDays, config.holidays, config.timezone)) {
    return { ok: false, message: 'Tanggal yang dipilih tutup atau sudah lewat.' };
  }
  const category = target.category;
  const allowedTimes = slotTimesFor(config, date, category);
  if (!allowedTimes.includes(time)) {
    return {
      ok: false,
      message:
        category === 'Resep'
          ? 'Jam yang dipilih tidak tersedia.'
          : 'Jam yang dipilih di luar jam konsultasi dokter atau dokter libur pada hari tersebut.',
    };
  }
  if (isSlotPast(date, time, config.timezone)) {
    return { ok: false, message: 'Jam tersebut sudah lewat.' };
  }
  const quota = quotaFor(config, date, category);
  if (seatsLeft($slots.get(), bookings, date, time, quota) === 0) {
    return { ok: false, message: 'Slot tersebut sudah penuh.' };
  }
  const oldDate = dateOfBooking(target);
  const oldTime = target.time;
  if (oldDate === date && oldTime === time) {
    return { ok: false, message: 'Pilih jadwal yang berbeda dari jadwal sebelumnya.' };
  }

  const next: Booking = {
    ...target,
    date,
    day: dayKeyOfIso(date) ?? target.day,
    time,
    rescheduleCount: (target.rescheduleCount ?? 0) + 1,
    rescheduledAt: new Date().toISOString(),
  };
  const nextBookings = bookings.map((booking) => (booking.code === code ? next : booking));
  $bookings.set(nextBookings);
  void api.addBooking(next);

  if (bookingsAt(nextBookings, oldDate, oldTime).length === 0) {
    setSlotState(oldDate, oldTime, 'available');
  }
  if (bookingsAt(nextBookings, date, time).length >= quota) {
    setSlotState(date, time, 'booked');
  }
  return { ok: true };
};

export const cancelBooking = (code: string): void => {
  const booking = $bookings.get().find((item) => item.code === code);
  if (!booking) return;
  $bookings.set($bookings.get().filter((item) => item.code !== code));
  setSlotState(dateOfBooking(booking), booking.time, 'available');
  void api.deleteBooking(code);
};

export const findBooking = (code: string): Booking | undefined =>
  $bookings.get().find((booking) => booking.code.toUpperCase() === code.trim().toUpperCase());

export const saveSoap = (code: string, soap: Soap): void => {
  $soap.set({ ...$soap.get(), [code]: soap });
  void api.saveSoap(code, soap);
};

export const ensureSoap = (code: string): Soap => {
  const existing = $soap.get()[code];
  if (existing) return existing;
  const booking = $bookings.get().find((item) => item.code === code);
  const draft: Soap = {
    s: booking?.concern ?? '',
    o: '',
    a: '',
    p: '',
  };
  saveSoap(code, draft);
  return draft;
};

export const getRxDraft = (code: string): RxItem[] => $rxDrafts.get()[code] ?? [];

export const setRxDraft = (code: string, items: RxItem[]): void => {
  $rxDrafts.set({ ...$rxDrafts.get(), [code]: items });
};

export const setNeedsPrescription = (code: string, needed: boolean): void => {
  $bookings.set(
    $bookings.get().map((booking) =>
      booking.code === code ? { ...booking, needsPrescription: needed } : booking,
    ),
  );
  const updated = $bookings.get().find((booking) => booking.code === code);
  if (updated) {
    void api.addBooking(updated);
    const record = $medicalRecords.get()[code];
    if (record) saveMedicalRecord(code, { ...record, prescriptionGiven: needed });
  }
};

export const completeConsultation = (code: string, items: RxItem[]): Prescription | null => {
  const booking = $bookings.get().find((item) => item.code === code);
  const rxItems = booking?.needsPrescription === false ? [] : items;
  // Dokter hanya menyerahkan pasien ke apotek. Kunjungan baru ditandai selesai
  // oleh apoteker/Super Admin setelah obat diserahkan dan dibayar.
  $bookings.set(
    $bookings.get().map((row) =>
      row.code === code ? { ...row, consultationDone: true } : row,
    ),
  );
  const consulted = $bookings.get().find((row) => row.code === code);
  if (consulted) void api.addBooking(consulted);
  setRxDraft(code, []);

  // Tanpa resep pun kunjungan harus masuk kasir bila ada biaya layanan.
  // Obat dari resep digabung ke invoice terbuka agar kasir front desk bisa
  // menagih layanan + obat sebelum resep muncul di antrean apoteker.
  const existingBefore = $invoices
    .get()
    .find((row) => row.code === code && row.status === 'Open');
  if (booking && rxItems.length > 0) {
    const catalog = $catalog.get();
    ensureInvoiceForCode(
      code,
      booking.name,
      rxItems.map((item) => ({
        label: item.name.trim(),
        qty: Math.max(1, item.qty || 1),
        unit:
          item.price ??
          catalog.find((drug) => drug.name === item.name)?.price ??
          0,
      })),
    );
  }
  const openInvoice = $invoices
    .get()
    .find((row) => row.code === code && row.status === 'Open');
  const invoiceTotal =
    openInvoice?.items.reduce((sum, item) => sum + item.qty * item.unit, 0) ?? 0;
  if (openInvoice && (invoiceTotal > 0 || rxItems.length > 0)) {
    const needsPatch = existingBefore !== undefined || openInvoice.stage !== 'Ready';
    if (openInvoice.stage !== 'Ready') {
      $invoices.set(
        $invoices
          .get()
          .map((row) => (row.id === openInvoice.id ? { ...row, stage: 'Ready' } : row)),
      );
    }
    if (needsPatch) void api.updateInvoice(openInvoice.id, { stage: 'Ready' });
  }

  if (!booking || rxItems.length === 0) return null;

  const prescription: Prescription = {
    id: `Rx-${String($prescriptions.get().length + 1).padStart(2, '0')}`,
    code: booking.code,
    patient: booking.name,
    doctor: DOCTOR.name,
    items: rxItems,
    status: 'Pending',
    type: rxItems.some((item) => item.route === 'oral') ? 'Obat Oral' : 'Topikal / Krim Racikan',
    arrival: formatClock(new Date()),
  };
  $prescriptions.set([prescription, ...$prescriptions.get()]);
  void api.addPrescription(prescription);
  return prescription;
};

const nextPrescriptionId = (): string => {
  const highest = $prescriptions
    .get()
    .map((rx) => Number(rx.id.replace(/\D/g, '')) || 0)
    .reduce((max, value) => Math.max(max, value), 0);
  return `Rx-${String(highest + 1).padStart(2, '0')}`;
};

/**
 * Ubah resep online (foto dari pasien yang sudah diverifikasi front desk)
 * menjadi antrean resep yang bisa diproses apoteker. Idempoten per booking.
 */
export const createPrescriptionFromBooking = (code: string): Prescription | null => {
  const booking = $bookings.get().find((row) => row.code === code);
  if (!booking) return null;
  const existing = $prescriptions
    .get()
    .find((rx) => rx.code === code && rx.status !== 'Completed');
  if (existing) return existing;
  const prescription: Prescription = {
    id: nextPrescriptionId(),
    code: booking.code,
    patient: booking.name,
    doctor: booking.prescription?.doctorName ?? DOCTOR.name,
    items: [],
    status: 'Pending',
    type: 'Obat Oral',
    arrival: formatClock(new Date()),
    notes: booking.prescription?.note,
  };
  $prescriptions.set([prescription, ...$prescriptions.get()]);
  void api.addPrescription(prescription);
  return prescription;
};

export const advancePrescription = (id: string, status: Prescription['status']): void => {
  const prescriptions = $prescriptions.get();
  const target = prescriptions.find((item) => item.id === id);
  if (!target) return;

  $prescriptions.set(prescriptions.map((item) => (item.id === id ? { ...item, status } : item)));

  void api.updatePrescription(id, { status });

  if (status === 'Ready for Pickup') {
    $invoices.set(
      $invoices
        .get()
        .map((invoice) =>
          invoice.code === target.code && invoice.status === 'Open'
            ? { ...invoice, stage: relabelInvoice('Ready') }
            : invoice,
        ),
    );
    const invoice = $invoices.get().find((row) => row.code === target.code && row.status === 'Open');
    if (invoice) void api.updateInvoice(invoice.id, { stage: 'Ready' });
  }
};

export const toggleRxCheck = (
  id: string,
  itemName: string,
): { ok: boolean; error?: string } => {
  const target = $prescriptions.get().find((rx) => rx.id === id);
  if (!target) return { ok: false, error: 'Resep tidak ditemukan.' };
  const checked = target.checked ?? [];
  const wasChecked = checked.includes(itemName);
  const rxItem = target.items.find((item) => item.name === itemName);
  const qty = Math.max(1, Math.round(Number(rxItem?.qty) || 1));
  const currentStock = $stock.get();
  const stockItem = currentStock.find((item) => item.name === itemName);
  const booking = $bookings.get().find((row) => row.code === target.code);

  // Rencana perubahan stok: racikan mengurangi stok racikan sendiri dan stok
  // tiap bahan sesuai komposisi per unit. Stok tidak terbatas (null) tidak
  // pernah memblokir, tetapi pemakaiannya tetap dicatat di riwayat.
  type Change = { stock: StockItem; delta: number };
  const changes: Change[] = [];
  const movements: { stock: StockItem; qty: number; note: string }[] = [];
  const seen = new Set<string>();

  if (stockItem) {
    if (stockItem.count !== null && !wasChecked && stockItem.count < qty) {
      return {
        ok: false,
        error: `Stok ${itemName} tidak mencukupi (tersisa ${stockItem.count} ${stockItem.unit}).`,
      };
    }
    changes.push({ stock: stockItem, delta: wasChecked ? qty : -qty });
    movements.push({
      stock: stockItem,
      qty,
      note: wasChecked ? 'Batal serah obat' : 'Penyerahan obat',
    });
    seen.add(stockItem.name);

    const ingredients =
      stockItem.isCompound && Array.isArray(stockItem.compoundIngredients)
        ? stockItem.compoundIngredients
        : [];
    for (const ingredient of ingredients) {
      const need = Math.max(0, Math.round(Number(ingredient.qty) || 0)) * qty;
      if (need <= 0) continue;
      const ingredientStock =
        currentStock.find((item) => item.code === ingredient.medicineId) ||
        currentStock.find((item) => item.name === ingredient.medicineId);
      if (!ingredientStock || seen.has(ingredientStock.name)) continue;
      if (ingredientStock.count !== null && !wasChecked && ingredientStock.count < need) {
        return {
          ok: false,
          error: `Stok bahan ${ingredientStock.name} tidak mencukupi (butuh ${need} ${ingredientStock.unit}, tersisa ${ingredientStock.count}).`,
        };
      }
      changes.push({ stock: ingredientStock, delta: wasChecked ? need : -need });
      movements.push({
        stock: ingredientStock,
        qty: need,
        note: `${wasChecked ? 'Batal serah obat' : 'Penyerahan obat'} · bahan racikan ${itemName}`,
      });
      seen.add(ingredientStock.name);
    }
  }

  if (changes.length > 0) {
    const nextByName = new Map(currentStock.map((item) => [item.name, item]));
    for (const change of changes) {
      const base = nextByName.get(change.stock.name) ?? change.stock;
      const nextCount = base.count === null ? null : Math.max(0, (base.count ?? 0) + change.delta);
      nextByName.set(base.name, { ...base, count: nextCount });
    }
    $stock.set(currentStock.map((item) => nextByName.get(item.name) ?? item));
    for (const movement of movements) {
      const updated = nextByName.get(movement.stock.name);
      recordStockMovement({
        medicineName: movement.stock.name,
        code: movement.stock.code,
        unit: movement.stock.unit,
        inQty: wasChecked ? movement.qty : 0,
        outQty: wasChecked ? 0 : movement.qty,
        remainingStock: updated?.count ?? null,
        referenceId: target.id,
        referenceType: 'prescription',
        patientId: booking?.rm,
        patientName: target.patient,
        note: movement.note,
      });
    }
  }

  const nextChecked = wasChecked
    ? checked.filter((name) => name !== itemName)
    : [...checked, itemName];
  const complete = nextChecked.length >= target.items.length;
  const nextStatus: Prescription['status'] = complete
    ? 'Ready for Pickup'
    : wasChecked && target.status === 'Ready for Pickup'
      ? target.batchVerified
        ? 'Compounding'
        : 'Pending'
      : target.status;

  $prescriptions.set(
    $prescriptions.get().map((rx) =>
      rx.id === id ? { ...rx, checked: nextChecked, status: nextStatus } : rx,
    ),
  );
  void api.updatePrescription(id, { checked: nextChecked, status: nextStatus });
  if (complete && target.status !== 'Ready for Pickup') {
    advancePrescription(id, 'Ready for Pickup');
    return { ok: true };
  }
  if (nextStatus !== target.status) {
    $invoices.set(
      $invoices
        .get()
        .map((invoice) =>
          invoice.code === target.code && invoice.status === 'Open'
            ? { ...invoice, stage: 'Waiting Pharmacy' }
            : invoice,
        ),
    );
    const invoice = $invoices.get().find((row) => row.code === target.code && row.status === 'Open');
    if (invoice) void api.updateInvoice(invoice.id, { stage: 'Waiting Pharmacy' });
  }
  return { ok: true };
};

export const updatePrescription = (id: string, patch: Partial<Prescription>): void => {
  $prescriptions.set($prescriptions.get().map((rx) => (rx.id === id ? { ...rx, ...patch } : rx)));
  void api.updatePrescription(id, patch);
};

export const payInvoice = (
  id: string,
  method: string,
  tendered: number,
  discount: { type: 'percent' | 'nominal'; value: number },
  edcReference?: string,
): Invoice | null => {
  const invoice = $invoices.get().find((item) => item.id === id);
  if (!invoice) return null;
  const subtotal = invoiceSubtotal(invoice);
  const rawValue = Math.max(0, Number(discount.value) || 0);
  const discountType = discount.type === 'nominal' ? 'nominal' : 'percent';
  const amount =
    discountType === 'percent'
      ? Math.round((subtotal * Math.min(100, rawValue)) / 100)
      : Math.min(subtotal, Math.round(rawValue));
  const percent =
    subtotal > 0 ? Math.round((amount / subtotal) * 10000) / 100 : 0;
  const total = Math.max(0, subtotal - amount);
  const booking = $bookings.get().find((row) => row.code === invoice.code);
  const therapist = booking?.handledBy === 'therapist' ? booking : undefined;
  const paid: Invoice = {
    ...invoice,
    ...(therapist
      ? {
          therapistId: invoice.therapistId ?? therapist.therapistId,
          therapistName: invoice.therapistName ?? therapist.therapistName,
        }
      : {}),
    status: 'Paid',
    method,
    tendered,
    total,
    discountPercent: percent,
    discountType,
    discountValue: rawValue,
    discountAmount: amount,
    discountApplied: amount > 0,
    paidAt: new Date().toISOString(),
    // ID transaksi selalu disimpan dalam huruf besar.
    transactionId: (invoice.transactionId ?? newTransactionId()).trim().toUpperCase(),
    edcReference: edcReference?.trim() || undefined,
    cashier:
      invoice.cashier ??
      $staff.get().find((row) => row.id === $sessionId.get())?.name ??
      undefined,
  };
  $invoices.set($invoices.get().map((item) => (item.id === id ? paid : item)));
  void api.payInvoice(paid);
  return paid;
};

/** Pastikan resep punya tagihan terbuka (nominal boleh 0) sebelum dibayar. */
export const ensureInvoiceForCode = (
  code: string,
  patient: string,
  items: InvoiceItem[],
): Invoice => {
  const existing = $invoices.get().find((invoice) => invoice.code === code && invoice.status === 'Open');
  if (existing) {
    // Layanan yang sudah ditambahkan dokter dipertahankan; obat dari resep
    // digabung agar pembayaran memuat layanan + obat dalam satu transaksi.
    const additions = items.filter(
      (item) => !existing.items.some((row) => row.label === item.label),
    );
    if (additions.length === 0) return existing;
    const nextItems = [...existing.items, ...additions];
    const updated = { ...existing, items: nextItems };
    $invoices.set($invoices.get().map((row) => (row.id === existing.id ? updated : row)));
    void api.updateInvoice(existing.id, { items: nextItems });
    return updated;
  }
  const invoices = $invoices.get();
  const year = new Date().getFullYear();
  const created: Invoice = {
    id: `in-${Date.now()}`,
    invoiceNo: `DV-INV-${year}-${String(invoices.length + 1).padStart(4, '0')}`,
    code,
    patient,
    items,
    stage: 'Ready',
    status: 'Open',
  };
  $invoices.set([created, ...invoices]);
  // Server memaksa invoice baru dari dokter berstatus Waiting Pharmacy;
  // setelah tersimpan, tandai Ready agar tampil di Siap Bayar front desk.
  void api.addInvoice(created).then(async () => {
    if (created.stage !== 'Ready') return;
    await api.updateInvoice(created.id, { stage: 'Ready' });
    $invoices.set(
      $invoices
        .get()
        .map((row) => (row.id === created.id ? { ...row, stage: 'Ready' } : row)),
    );
  });
  return created;
};

const visitServiceId = (): string => `vs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Baris layanan kunjungan (dari dokter/apoteker) pada tagihan terakhir kunjungan. */
export const visitServicesOf = (code: string): InvoiceItem[] => {
  const invoices = $invoices.get().filter((invoice) => invoice.code === code);
  const target = invoices.find((invoice) => invoice.status === 'Open') ?? invoices[0];
  return (target?.items ?? []).filter((item) => item.visitService);
};

export interface VisitServiceInput {
  code: string;
  patient: string;
  name: string;
  qty: number;
  unit: number;
  note?: string;
  serviceId?: string;
  createdBy?: string;
}

/** Tambah layanan ke kunjungan; layanan yang sama menambah kuantitas baris. */
/**
 * Tambah beberapa layanan kunjungan sekaligus dalam satu kali tulis. Dipakai
 * drawer checklist agar layanan dokter tersimpan utuh (tanpa balapan PATCH)
 * dan langsung tersinkron ke halaman apoteker/kasir.
 */
export const addVisitServices = (inputs: VisitServiceInput[]): Invoice | null => {
  const valid = inputs
    .map((input) => ({
      ...input,
      name: input.name.trim(),
      qty: Math.max(1, Math.round(Number(input.qty) || 1)),
      unit: Math.max(0, Math.round(Number(input.unit) || 0)),
    }))
    .filter((input) => input.name.length > 0);
  if (valid.length === 0) return null;
  const { code, patient } = valid[0];
  const key = (value: string) => value.trim().toLowerCase();
  const invoices = $invoices.get();
  const existingInvoice = invoices.find((row) => row.code === code && row.status === 'Open');
  const nextItems = existingInvoice ? [...existingInvoice.items] : [];
  const actor = currentStaff();
  const therapistFields =
    actor?.role === 'terapis' ? { therapistId: actor.id, therapistName: actor.name } : {};
  for (const input of valid) {
    const id = visitServiceId();
    const index = nextItems.findIndex(
      (item) =>
        item.visitService &&
        ((input.serviceId && item.serviceId === input.serviceId) || key(item.label) === key(input.name)),
    );
    if (index >= 0) {
      nextItems[index] = {
        ...nextItems[index],
        qty: nextItems[index].qty + input.qty,
        unit: input.unit,
        note: input.note?.trim() || nextItems[index].note,
      };
    } else {
      nextItems.push({
        id,
        label: input.name,
        qty: input.qty,
        unit: input.unit,
        visitService: true,
        ...therapistFields,
        ...(input.createdBy ? { createdBy: input.createdBy } : {}),
        ...(input.serviceId ? { serviceId: input.serviceId } : {}),
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
        ...(input.createdBy ? { createdBy: input.createdBy } : {}),
        createdAt: new Date().toISOString(),
      } satisfies InvoiceItem);
    }
  }
  if (existingInvoice) {
    const updated = { ...existingInvoice, items: nextItems };
    $invoices.set(invoices.map((row) => (row.id === existingInvoice.id ? updated : row)));
    void api.updateInvoice(existingInvoice.id, { items: nextItems });
    return updated;
  }
  const year = new Date().getFullYear();
  const created: Invoice = {
    id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    invoiceNo: `DV-INV-${year}-${String(invoices.length + 1).padStart(4, '0')}`,
    code,
    patient,
    items: nextItems,
    stage: 'Waiting Pharmacy',
    status: 'Open',
  };
  $invoices.set([created, ...invoices]);
  void api.addInvoice(created);
  return created;
};

export const addVisitService = (input: VisitServiceInput): Invoice | null =>
  addVisitServices([input]);

/** Ubah kuantitas/harga/catatan satu baris layanan kunjungan. */
export const updateVisitService = (
  code: string,
  itemId: string,
  patch: { qty?: number; unit?: number; note?: string },
): Invoice | null => {
  const invoices = $invoices.get();
  const invoice = invoices.find((row) => row.code === code && row.status === 'Open');
  if (!invoice) return null;
  const nextItems = invoice.items.map((item) => {
    if (item.id !== itemId) return item;
    return {
      ...item,
      ...(patch.qty !== undefined ? { qty: Math.max(1, Math.round(patch.qty) || 1) } : {}),
      ...(patch.unit !== undefined ? { unit: Math.max(0, Math.round(patch.unit) || 0) } : {}),
      ...(patch.note !== undefined ? { note: patch.note.trim() || undefined } : {}),
    };
  });
  const updated = { ...invoice, items: nextItems };
  $invoices.set(invoices.map((row) => (row.id === invoice.id ? updated : row)));
  void api.updateInvoice(invoice.id, { items: nextItems });
  return updated;
};

/** Hapus satu baris layanan kunjungan dari tagihan. */
export const removeVisitService = (code: string, itemId: string): Invoice | null => {
  const invoices = $invoices.get();
  const invoice = invoices.find((row) => row.code === code && row.status === 'Open');
  if (!invoice) return null;
  const nextItems = invoice.items.filter((item) => item.id !== itemId);
  const updated = { ...invoice, items: nextItems };
  $invoices.set(invoices.map((row) => (row.id === invoice.id ? updated : row)));
  void api.updateInvoice(invoice.id, { items: nextItems });
  return updated;
};

/** Pastikan kunjungan terapis punya tagihan terbuka (layanan utama + add-on). */
const ensureTherapistInvoice = (
  booking: Booking,
  actor: StaffMember,
  stage: Invoice['stage'],
): Invoice => {
  const invoices = $invoices.get();
  const existing = invoices.find((row) => row.code === booking.code && row.status === 'Open');
  if (existing) {
    const needsTherapist = !existing.therapistId || !existing.therapistName;
    if (needsTherapist || existing.stage !== stage) {
      const updated: Invoice = {
        ...existing,
        stage,
        ...(needsTherapist
          ? { therapistId: booking.therapistId ?? actor.id, therapistName: booking.therapistName ?? actor.name }
          : {}),
      };
      $invoices.set(invoices.map((row) => (row.id === existing.id ? updated : row)));
      return updated;
    }
    return existing;
  }
  const serviceName = booking.serviceName?.trim() || 'Layanan Terapis';
  const service = $services.get().find((row) => row.id === booking.serviceId || row.name === serviceName);
  const unit = service?.price ?? servicePriceOf(serviceName);
  const year = new Date().getFullYear();
  const created: Invoice = {
    id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    invoiceNo: `DV-INV-${year}-${String(invoices.length + 1).padStart(4, '0')}`,
    code: booking.code,
    patient: booking.name,
    items: [
      {
        label: serviceName,
        qty: 1,
        unit,
        createdBy: actor.name,
        therapistId: booking.therapistId ?? actor.id,
        therapistName: booking.therapistName ?? actor.name,
      },
    ],
    stage,
    status: 'Open',
    therapistId: booking.therapistId ?? actor.id,
    therapistName: booking.therapistName ?? actor.name,
  };
  $invoices.set([created, ...invoices]);
  return created;
};

/** Terapis memulai layanan; identitas diambil dari sesi staf aktif. */
export const startTherapistService = (code: string): Booking | null => {
  const actor = currentStaff();
  if (!actor) return null;
  const bookings = $bookings.get();
  const target = bookings.find((row) => row.code === code);
  if (!target || target.handledBy !== 'therapist') return null;
  const next: Booking = {
    ...target,
    therapistId: actor.id,
    therapistName: actor.name,
    therapistStartedAt: target.therapistStartedAt ?? new Date().toISOString(),
    status: target.status === 'Completed' ? target.status : 'In Room',
  };
  $bookings.set(bookings.map((row) => (row.code === code ? next : row)));
  const invoice = ensureTherapistInvoice(next, actor, 'Waiting Pharmacy');
  if (invoice) void api.updateInvoice(invoice.id, { stage: 'Waiting Pharmacy', therapistId: invoice.therapistId, therapistName: invoice.therapistName });
  void apiFetch(`/api/bookings/${encodeURIComponent(code)}/therapist/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ booking: next }),
  }).catch(() => undefined);
  return next;
};

/** Terapis menyelesaikan layanan dan mengirim tagihan ke kasir (Siap Bayar). */
export const finishTherapistService = (code: string): Booking | null => {
  const actor = currentStaff();
  if (!actor) return null;
  const bookings = $bookings.get();
  const target = bookings.find((row) => row.code === code);
  if (!target || target.handledBy !== 'therapist' || !target.therapistStartedAt) return null;
  const next: Booking = {
    ...target,
    therapistId: target.therapistId ?? actor.id,
    therapistName: target.therapistName ?? actor.name,
    therapistCompletedAt: new Date().toISOString(),
  };
  $bookings.set(bookings.map((row) => (row.code === code ? next : row)));
  const invoice = ensureTherapistInvoice(next, actor, 'Ready');
  if (invoice) void api.updateInvoice(invoice.id, { stage: 'Ready', therapistId: invoice.therapistId, therapistName: invoice.therapistName });
  void apiFetch(`/api/bookings/${encodeURIComponent(code)}/therapist/finish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ booking: next }),
  }).catch(() => undefined);
  return next;
};

export const invoiceTotal = (invoice: Invoice, discount: boolean): number => {
  const base = invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);
  return discount ? Math.round(base * 0.9) : base;
};

export const invoiceSubtotal = (invoice: Invoice): number =>
  invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);

export const THERAPY_SERVICE_PRICES: Record<string, number> = {
  'Chemical Peeling': 650000,
  'Laser Nd:YAG': 1500000,
  'Laser Toning': 1200000,
  Kauterisasi: 350000,
  'Injeksi Intralesi': 450000,
  'Ekstraksi Komedo': 150000,
  Krioterapi: 250000,
};

const normalizeServiceName = (name: string): string => name.trim().toLowerCase();

export const servicePriceOf = (name: string): number => {
  const key = normalizeServiceName(name);
  return (
    $services.get().find((service) => service.active && normalizeServiceName(service.name) === key)
      ?.price ??
    THERAPY_SERVICE_PRICES[name.trim()] ??
    0
  );
};

export const addClinicService = (input: {
  name: string;
  category: string;
  price: number;
  note?: string;
  handledBy?: ServiceHandler;
}): ClinicService => {
  const service: ClinicService = {
    id: `svc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: input.name.trim(),
    category: input.category.trim(),
    price: Math.max(0, Math.round(input.price)),
    note: input.note?.trim() || undefined,
    handledBy: input.handledBy ?? defaultHandledByOf(input.name),
    active: true,
  };
  $services.set([...$services.get(), service]);
  void api.addService(service);
  return service;
};

export const updateClinicService = (
  id: string,
  patch: Partial<Pick<ClinicService, 'name' | 'category' | 'price' | 'note' | 'active' | 'handledBy'>>,
): void => {
  $services.set(
    $services.get().map((service) => (service.id === id ? { ...service, ...patch, id } : service)),
  );
  void api.updateService(id, patch);
};

export const setClinicServiceActive = (id: string, active: boolean): void => {
  updateClinicService(id, { active });
};

/** Aktor saat ini untuk log & field deletedBy. */
export const actorNow = (): { id: string; name: string } => {
  const staffId = $sessionId.get() ?? '';
  const member = $staff.get().find((row) => row.id === staffId);
  return { id: staffId, name: member?.name || staffId || 'Staf' };
};

/** Hapus lunak layanan; hanya Super Admin yang bisa memulihkan. */
export const softDeleteService = (id: string, reason?: string): void => {
  const actor = actorNow();
  $services.set(
    $services.get().map((service) =>
      service.id === id
        ? { ...service, deletedAt: new Date().toISOString(), deletedBy: actor.id, deletedReason: reason?.trim() || undefined }
        : service,
    ),
  );
  void api.deleteService(id, reason);
};

export const restoreService = (id: string): void => {
  $services.set(
    $services.get().map((service) => {
      if (service.id !== id) return service;
      const { deletedAt: _at, deletedBy: _by, deletedReason: _reason, ...rest } = service;
      return rest;
    }),
  );
  void api.restoreService(id);
};

/** Hapus lunak pasien (riwayat & tagihan lama tetap dirender). */
export const softDeletePatient = (rm: string, reason?: string): void => {
  const actor = actorNow();
  $patients.set(
    $patients.get().map((patient) =>
      patient.rm === rm
        ? { ...patient, deletedAt: new Date().toISOString(), deletedBy: actor.id, deletedReason: reason?.trim() || undefined }
        : patient,
    ),
  );
  void api.deletePatient(rm, reason);
};

export const restorePatient = (rm: string): void => {
  $patients.set(
    $patients.get().map((patient) => {
      if (patient.rm !== rm) return patient;
      const { deletedAt: _at, deletedBy: _by, deletedReason: _reason, ...rest } = patient;
      return rest;
    }),
  );
  void api.restorePatient(rm);
};

/** Hapus lunak obat/stok beserta katalognya. */
export const softDeleteMedicine = (name: string, reason?: string): void => {
  const actor = actorNow();
  const stamp = new Date().toISOString();
  const target = $stock.get().find((item) => item.name === name);
  $stock.set(
    $stock.get().map((item) =>
      item.name === name
        ? { ...item, deletedAt: stamp, deletedBy: actor.id, deletedReason: reason?.trim() || undefined }
        : item,
    ),
  );
  $catalog.set(
    $catalog.get().map((drug) =>
      drug.name === name ? { ...drug, deletedAt: stamp, deletedBy: actor.id } : drug,
    ),
  );
  if (target) {
    recordStockMovement({
      medicineName: name,
      code: target.code,
      unit: target.unit,
      inQty: 0,
      outQty: 0,
      remainingStock: target.count,
      referenceType: 'delete',
      note: reason?.trim() ? `Obat diarsipkan: ${reason.trim()}` : 'Obat diarsipkan',
    });
  }
  void api.deleteMedicine(name, reason);
};

export const restoreMedicine = (name: string): void => {
  const target = $stock.get().find((item) => item.name === name);
  $stock.set(
    $stock.get().map((item) => {
      if (item.name !== name) return item;
      const { deletedAt: _at, deletedBy: _by, deletedReason: _reason, ...rest } = item;
      return rest;
    }),
  );
  $catalog.set(
    $catalog.get().map((drug) => {
      if (drug.name !== name) return drug;
      const { deletedAt: _at, deletedBy: _by, ...rest } = drug;
      return rest;
    }),
  );
  if (target) {
    recordStockMovement({
      medicineName: name,
      code: target.code,
      unit: target.unit,
      inQty: 0,
      outQty: 0,
      remainingStock: target.count,
      referenceType: 'restore',
      note: 'Obat dipulihkan dari arsip',
    });
  }
  void api.restoreMedicine(name);
};

/** Catat mutasi stok (masuk/keluar) untuk riwayat pemakaian & Kartu Stok. */
export const recordStockMovement = (input: {
  medicineName: string;
  code?: string;
  unit?: string;
  inQty?: number;
  outQty?: number;
  remainingStock: number | null;
  referenceId?: string;
  referenceType?: StockMovement['referenceType'];
  patientId?: string;
  patientName?: string;
  batchNo?: string;
  note?: string;
}): StockMovement => {
  const actor = actorNow();
  const movement: StockMovement = {
    id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    medicineId: input.code || input.medicineName,
    medicineName: input.medicineName,
    date: new Date().toISOString(),
    unit: input.unit,
    referenceId: input.referenceId,
    referenceType: input.referenceType,
    patientId: input.patientId,
    patientName: input.patientName,
    inQty: Math.max(0, Math.round(input.inQty ?? 0)),
    outQty: Math.max(0, Math.round(input.outQty ?? 0)),
    remainingStock: input.remainingStock,
    batchNo: input.batchNo,
    staffId: actor.id,
    staffName: actor.name,
    note: input.note,
  };
  $stockMovements.set([...$stockMovements.get(), movement]);
  return movement;
};

export const syncTherapyToInvoice = (
  code: string,
  patient: string,
  items: TherapyItem[],
): void => {
  const tindakan = items
    .filter((item) => item.kind === 'Tindakan' && item.name.trim())
    .map((item) => ({
      label: item.name.trim(),
      qty: Math.max(1, item.qty),
      unit: servicePriceOf(item.name),
    }));
  if (tindakan.length === 0) return;

  const invoices = $invoices.get();
  const existing = invoices.find((invoice) => invoice.code === code && invoice.status === 'Open');

  if (!existing) {
    const year = new Date().getFullYear();
    const invoiceNo = `DV-INV-${year}-${String(invoices.length + 1).padStart(4, '0')}`;
    const created: Invoice = {
      id: `in-${Date.now()}`,
      invoiceNo,
      code,
      patient,
      items: [
        {
          label: 'Konsultasi Dokter Spesialis (Baru / Kontrol)',
          qty: 1,
          unit: servicePriceOf('Konsultasi Dokter Spesialis (Baru / Kontrol)') || 100000,
        },
        ...tindakan,
        {
          label: 'Biaya Administrasi & Rekam Medis',
          qty: 1,
          unit: servicePriceOf('Biaya Administrasi & Rekam Medis') || 20000,
        },
      ],
      stage: 'Waiting Pharmacy',
      status: 'Open',
    };
    $invoices.set([created, ...invoices]);
    void api.addInvoice(created);
    return;
  }

  const additions = tindakan.filter(
    (item) => !existing.items.some((row) => row.label === item.label),
  );
  if (additions.length === 0) return;
  const nextItems = [...existing.items, ...additions];
  $invoices.set(
    invoices.map((invoice) =>
      invoice.id === existing.id ? { ...invoice, items: nextItems } : invoice,
    ),
  );
  void api.updateInvoice(existing.id, { items: nextItems });
};

export type LoginErrorCode = 'invalid-id' | 'inactive' | 'password';

export interface LoginResult {
  ok: boolean;
  message?: string;
  code?: LoginErrorCode;
  home?: string;
  id?: string;
  mustChangePassword?: boolean;
  requireLogin?: boolean;
  desktopToken?: string;
}

/**
 * Hapus cache data pasien/rekam medis di perangkat. Dipakai saat logout,
 * sesi kedaluwarsa, atau login dengan akun berbeda agar sisa data sensitif
 * dari sesi sebelumnya tidak terbaca oleh pengguna berikutnya.
 */
export const clearSensitiveCache = (): void => {
  $patients.set([]);
  $medicalRecords.set({});
  $soap.set({});
  $rxDrafts.set({});
  clearAllDrafts();
};

export const adoptSession = (remote: {
  id: string;
  uuid?: string;
  name: string;
  role: StaffRole;
  mustChangePassword?: boolean;
  avatarUrl?: string;
}): void => {
  if ($sessionId.get() && $sessionId.get() !== remote.id) clearSensitiveCache();
  const staff = $staff.get();
  const existing = staff.find((member) => member.id === remote.id);
  const uuid = remote.uuid || existing?.uuid || newUuid();
  const avatarUrl = remote.avatarUrl || undefined;
  const mustChangePassword =
    remote.mustChangePassword === true || !String(remote.name ?? '').trim();
  if (!existing) {
    $staff.set([
      ...staff,
      {
        id: remote.id,
        uuid,
        name: remote.name,
        role: remote.role,
        active: true,
        mustChangePassword,
        ...(avatarUrl ? { avatarUrl } : {}),
      },
    ]);
  } else if (
    existing.name !== remote.name ||
    existing.uuid !== uuid ||
    existing.role !== remote.role ||
    existing.mustChangePassword !== mustChangePassword ||
    (existing.avatarUrl ?? undefined) !== avatarUrl
  ) {
    $staff.set(
      staff.map((member) =>
        member.id === remote.id
          ? {
              ...member,
              uuid,
              name: remote.name,
              role: remote.role,
              mustChangePassword,
              ...(avatarUrl ? { avatarUrl } : { avatarUrl: undefined }),
            }
          : member,
      ),
    );
  }
  $sessionId.set(remote.id);
};

export const changePassword = async (
  password: string,
  profile?: { name: string; username?: string; avatarUrl?: string },
): Promise<LoginResult> => {
  const id = $sessionId.get();
  if (!id) return { ok: false, message: 'Sesi berakhir. Silakan login kembali.' };
  if (password.length < 6) return { ok: false, message: 'Password minimal 6 karakter.' };
  const staff = $staff.get();
  const member = staff.find((row) => row.id === id);
  if (!member) return { ok: false, message: 'Akun staf tidak ditemukan.' };
  const name = profile?.name?.trim() ?? '';
  if (!profile) return { ok: false, message: 'Nama lengkap wajib diisi minimal 3 karakter.' };
  if (name.length < 3) return { ok: false, message: 'Nama lengkap wajib diisi minimal 3 karakter.' };

  const saved = await api.changePassword({
    password,
    name,
    ...(profile.username !== undefined ? { username: profile.username } : {}),
    ...(profile.avatarUrl !== undefined ? { avatarUrl: profile.avatarUrl } : {}),
  });
  if (!saved.ok) {
    return { ok: false, message: saved.message ?? 'Password gagal disimpan. Coba lagi.' };
  }

  $staff.set(
    $staff.get().map((row) =>
      row.id === id
        ? {
            ...row,
            name,
            ...(profile.username !== undefined ? { username: profile.username || undefined } : {}),
            mustChangePassword: false,
            ...(profile.avatarUrl !== undefined ? { avatarUrl: profile.avatarUrl || undefined } : {}),
          }
        : row,
    ),
  );
  return {
    ok: true,
    home: ROLE_HOME[member.role],
    requireLogin: saved.requireLogin === true,
    ...(saved.desktopToken ? { desktopToken: saved.desktopToken } : {}),
  };
};

export const updateOwnProfile = async (patch: {
  avatarUrl?: string;
}): Promise<LoginResult> => {
  const id = $sessionId.get();
  if (!id) return { ok: false, message: 'Sesi berakhir. Silakan login kembali.' };
  const saved = await api.updateProfile(patch);
  if (!saved.ok) return { ok: false, message: saved.message ?? 'Profil gagal disimpan.' };
  $staff.set(
    $staff.get().map((row) =>
      row.id === id
        ? { ...row, avatarUrl: patch.avatarUrl ? patch.avatarUrl : undefined }
        : row,
    ),
  );
  return { ok: true };
};

/**
 * Bersihkan seluruh cache state lokal (localStorage `dv_clinic:*`) serta sesi.
 * Dipakai saat Keluar dan saat backend menolak sesi (401/403), agar data lama
 * dari server lokal tidak pernah tampil lagi setelah login ke backend produksi.
 */
export const clearLocalStateCache = (): void => {
  $sessionId.set(null);
  $bookings.set([]);
  $slots.set({});
  $prescriptions.set([]);
  $invoices.set([]);
  $staff.set([]);
  $stock.set([]);
  $stockMovements.set([]);
  $catalog.set([]);
  $services.set([]);
  $activeCall.set(null);
  $callHistory.set([]);
  $calledCodes.set([]);
  clearSensitiveCache();
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key && key.startsWith('dv_clinic:')) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // localStorage tidak tersedia: cache di memori sudah dibersihkan.
  }
};

export const logout = async (): Promise<void> => {
  $sessionId.set(null);
  // Sesi desktop memakai Bearer; hapus dari memori dan Credential Manager.
  clearDesktopToken();
  clearSensitiveCache();
  try {
    await api.logout();
  } catch {
    // Server tidak terjangkau: sesi lokal tetap dibersihkan di bawah.
  }
  clearLocalStateCache();
  await clearDesktopStoredSession().catch(() => undefined);
  // Hapus cookie + data browsing WebView2 agar tidak ada sisa sesi.
  await clearDesktopWebviewCookies().catch(() => undefined);
};

export const currentStaff = (): StaffMember | null => {
  const id = $sessionId.get();
  if (!id) return null;
  return $staff.get().find((member) => member.id === id) ?? null;
};

export const canAccess = (role: StaffRole | undefined, allowed: StaffRole[]): boolean =>
  role !== undefined && allowed.includes(role);

export interface NewStaffInput {
  id?: string;
  name?: string;
  username?: string;
  role: StaffRole;
}

const STAFF_PREFIX: Record<StaffRole, string> = {
  register: 'RG',
  dokter: 'DK',
  apoteker: 'AP',
  terapis: 'TR',
  superadmin: 'SA',
};

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomBlock = (length: number): string => {
  const chars = (values: number[]) => values.map((value) => ID_ALPHABET[value % ID_ALPHABET.length]).join('');
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const values = new Uint32Array(length);
    crypto.getRandomValues(values);
    return chars(Array.from(values));
  }
  return chars(Array.from({ length }, () => Math.floor(Math.random() * ID_ALPHABET.length)));
};

export const generateStaffId = (role: StaffRole): string => {
  const taken = new Set($staff.get().map((member) => member.id.toUpperCase()));
  const prefix = STAFF_PREFIX[role];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const id = `${prefix}-${randomBlock(5)}`;
    if (!taken.has(id)) return id;
  }
  return `${prefix}-${randomBlock(8)}`;
};

export const addStaff = async (input: NewStaffInput): Promise<LoginResult> => {
  const staff = $staff.get();
  const id = input.id?.trim().toUpperCase() || generateStaffId(input.role);
  if (!/^[A-Z]{2,4}-[A-Z0-9]{3,8}$/.test(id)) {
    return { ok: false, message: 'Format Staff ID tidak valid.' };
  }
  if (staff.some((member) => member.id.toUpperCase() === id)) {
    return { ok: false, message: 'Staff ID sudah dipakai.' };
  }
  const username = String(input.username ?? '').trim().toLowerCase();
  if (username && !/^[a-z0-9._-]{3,32}$/.test(username)) {
    return { ok: false, message: 'Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.' };
  }
  if (username && staff.some((member) => String(member.username ?? '').toLowerCase() === username)) {
    return { ok: false, message: 'Username sudah dipakai staf lain.' };
  }
  const member: StaffMember = {
    id,
    uuid: newUuid(),
    name: input.name?.trim() ?? '',
    username: username || undefined,
    role: input.role,
    mustChangePassword: true,
    active: true,
  };
  // Pastikan akun benar-benar tersimpan di server sebelum ditampilkan. Bila API
  // tidak tersedia (mode localStorage murni), staf tetap bisa login dengan
  // password awal = Staff ID lewat fallback lokal.
  const remote = await api.createStaff({ ...member, password: id });
  if (remote === 'unauthorized') {
    return { ok: false, message: 'Sesi Super Admin berakhir. Login ulang lalu coba lagi.' };
  }
  if (remote === 'error') {
    return { ok: false, message: 'Staf gagal disimpan di server. Coba lagi.' };
  }
  $staff.set([...$staff.get(), member]);
  return { ok: true, id };
};

const PASSWORD_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomPassword = (length = 12): string => {
  const values = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(values);
  } else {
    values.forEach((_, index) => {
      values[index] = Math.floor(Math.random() * PASSWORD_ALPHABET.length);
    });
  }
  return Array.from(values)
    .map((value) => PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length])
    .join('');
};

export interface ResetPasswordResult {
  ok: boolean;
  password?: string;
  message?: string;
}

/** Super Admin mereset password staf: password dibuat otomatis dan wajib diganti saat login. */
export const resetStaffPassword = async (id: string): Promise<ResetPasswordResult> => {
  const member = $staff.get().find((row) => row.id === id);
  if (!member) return { ok: false, message: 'Akun staf tidak ditemukan.' };
  const password = randomPassword();
  const remote = await api.resetStaffPassword(id, password);
  if (remote === 'unauthorized') {
    return { ok: false, message: 'Sesi Super Admin berakhir. Login ulang lalu coba lagi.' };
  }
  if (remote === 'error') {
    return { ok: false, message: 'Password gagal direset di server. Coba lagi.' };
  }
  $staff.set(
    $staff.get().map((row) =>
      row.id === id ? { ...row, mustChangePassword: true } : row,
    ),
  );
  return { ok: true, password };
};

export const setStaffUsername = (id: string, username: string): void => {
  const clean = username.trim().toLowerCase();
  $staff.set(
    $staff
      .get()
      .map((member) => (member.id === id ? { ...member, username: clean || undefined } : member)),
  );
  void api.updateStaff(id, { username: clean });
};

export interface DeleteStaffResult {
  ok: boolean;
  message?: string;
}

/**
 * Super Admin menghapus akun staf. Akun sendiri ditolak di klien dan server,
 * dan sesi staf yang dihapus langsung diputus oleh backend.
 */
export const deleteStaff = async (id: string): Promise<DeleteStaffResult> => {
  if ($sessionId.get() === id) return { ok: false, message: 'Tidak dapat menghapus akun sendiri.' };
  if (!$staff.get().some((member) => member.id === id)) {
    return { ok: false, message: 'Akun staf tidak ditemukan.' };
  }
  const remote = await api.deleteStaff(id);
  if (remote === 'unauthorized') {
    return { ok: false, message: 'Sesi Super Admin berakhir. Login ulang lalu coba lagi.' };
  }
  if (remote === 'forbidden') {
    return { ok: false, message: 'Hanya Super Admin yang bisa menghapus akun.' };
  }
  if (remote === 'error' || remote === 'network') {
    return { ok: false, message: 'Akun gagal dihapus di server. Coba lagi.' };
  }
  $staff.set($staff.get().filter((member) => member.id !== id));
  return { ok: true };
};

export const toggleStaffActive = (id: string): void => {
  if ($sessionId.get() === id) return;
  $staff.set(
    $staff.get().map((member) => (member.id === id ? { ...member, active: !member.active } : member)),
  );
  const updated = $staff.get().find((member) => member.id === id);
  if (updated) void api.updateStaff(id, { active: updated.active });
};

export const nextMedicineCode = (): string =>
  nextMedicineCodeFrom([
    ...$catalog.get().map((drug) => drug.code ?? ''),
    ...$stock.get().map((item) => item.code ?? ''),
  ]);

export const medicineCodeExists = (
  code: string,
  ignoreName?: string | string[],
): boolean => {
  const wanted = normalizeMedicineCode(code);
  if (!wanted) return false;
  const ignored = new Set(
    (Array.isArray(ignoreName) ? ignoreName : [ignoreName ?? '']).map((name) =>
      name.trim().toLowerCase(),
    ),
  );
  return (
    $catalog.get().some(
      (drug) =>
        !ignored.has(drug.name.trim().toLowerCase()) &&
        normalizeMedicineCode(drug.code) === wanted,
    ) ||
    $stock.get().some(
      (item) =>
        !ignored.has(item.name.trim().toLowerCase()) &&
        normalizeMedicineCode(item.code) === wanted,
    )
  );
};

export const addStock = (name: string, amount: number, unit?: string): boolean => {
  const stock = $stock.get();
  const target = stock.find((item) => item.name === name);
  if (target) {
    // Stok tidak terbatas (null) tidak boleh diubah menjadi terbatas lewat
    // penambahan stok; admin harus mengubahnya lewat form edit terlebih dulu.
    if (target.count === null) return false;
    const currentCount = target.count;
    $stock.set(
      stock.map((item) =>
        item.name === name ? { ...item, count: Math.max(0, currentCount + amount) } : item,
      ),
    );
    const updated = $stock.get().find((item) => item.name === name);
    if (updated) {
      void api.addStock(updated);
      recordStockMovement({
        medicineName: name,
        code: updated.code,
        unit: updated.unit,
        inQty: amount,
        remainingStock: updated.count,
        referenceType: 'restock',
        note: 'Penambahan stok',
      });
    }
    return true;
  }
  const catalogCode = $catalog.get().find((drug) => drug.name === name)?.code;
  const nextStock = {
    ...(catalogCode ? { code: catalogCode } : {}),
    name,
    count: Math.max(0, amount),
    unit: unit ?? 'pcs',
  };
  $stock.set([...stock, nextStock]);
  void api.addStock(nextStock);
  recordStockMovement({
    medicineName: name,
    code: nextStock.code,
    unit: nextStock.unit,
    inQty: amount,
    remainingStock: nextStock.count,
    referenceType: 'restock',
    note: 'Stok awal',
  });
  return true;
};

export interface StockEntryInput {
  name: string;
  code?: string;
  /** null = stok tidak terbatas. */
  count: number | null;
  unit: string;
  price: number;
  dosageOptions?: string[];
  isCompound?: boolean;
  compoundIngredients?: CompoundIngredient[];
}

export const saveStockEntry = (originalName: string, input: StockEntryInput): void => {
  const name = input.name.trim();
  if (!name) return;
  const code = normalizeMedicineCode(input.code) || undefined;
  const count = input.count === null ? null : Math.max(0, Math.round(input.count));
  const price = Math.max(0, Math.round(input.price));
  const unit = input.unit.trim() || 'pcs';

  $catalog.set(
    $catalog.get().map((drug) =>
      drug.name === originalName ? { ...drug, code, name, price } : drug,
    ),
  );
  const previousStock = $stock.get().find((item) => item.name === originalName);
  const dosageOptions =
    input.dosageOptions && input.dosageOptions.length
      ? input.dosageOptions
      : defaultDosageOptionsFor(unit);
  const isCompound = input.isCompound === true;
  const compoundIngredients = isCompound ? (input.compoundIngredients ?? []) : [];
  $stock.set(
    $stock.get().map((item) =>
      item.name === originalName
        ? { ...item, code, name, count, unit, dosageOptions, isCompound, compoundIngredients }
        : item,
    ),
  );
  if (previousStock && (previousStock.count !== count || previousStock.unit !== unit)) {
    const delta = count === null ? 0 : count - (previousStock.count ?? 0);
    recordStockMovement({
      medicineName: name,
      code,
      unit,
      inQty: delta > 0 ? delta : 0,
      outQty: delta < 0 ? -delta : 0,
      remainingStock: count,
      referenceType: 'manual',
      note: 'Penyesuaian stok',
    });
  }
  if (name !== originalName) {
    $prescriptions.set(
      $prescriptions.get().map((rx) => ({
        ...rx,
        items: rx.items.map((item) => (item.name === originalName ? { ...item, name } : item)),
      })),
    );
  }
  void api.saveStockEntry(
    originalName,
    $catalog.get().find((drug) => drug.name === name),
    $stock.get().find((item) => item.name === name),
  );
};

export interface DrugEntryInput {
  name: string;
  code?: string;
  route: DrugRoute;
  dosage: string;
  application: string;
  price: number;
  /** null = stok tidak terbatas. */
  count: number | null;
  unit: string;
  dosageOptions?: string[];
  isCompound?: boolean;
  compoundIngredients?: CompoundIngredient[];
}

export const addDrugEntry = (input: DrugEntryInput): { ok: boolean; error?: string; field?: string } => {
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'Nama obat wajib diisi.', field: 'name' };
  const lower = name.toLowerCase();
  const exists =
    $catalog.get().some((drug) => drug.name.toLowerCase() === lower) ||
    $stock.get().some((item) => item.name.toLowerCase() === lower);
  if (exists) return { ok: false, error: 'Nama obat tersebut sudah ada di daftar.', field: 'name' };
  const code = normalizeMedicineCode(input.code) || nextMedicineCode();
  if (!isValidMedicineCode(code)) {
    return { ok: false, error: 'Kode obat tidak valid. Gunakan huruf/angka, titik, garis bawah, atau tanda hubung (2–24 karakter).', field: 'code' };
  }
  if (medicineCodeExists(code)) {
    return { ok: false, error: 'Kode obat sudah dipakai obat lain.', field: 'code' };
  }
  if (!Number.isFinite(input.price) || input.price < 0) {
    return { ok: false, error: 'Harga obat harus berupa angka 0 atau lebih.' };
  }
  if (
    input.count !== null &&
    (!Number.isFinite(input.count) || input.count < 0 || !Number.isInteger(input.count))
  ) {
    return { ok: false, error: 'Jumlah stok harus berupa bilangan bulat 0 atau lebih.' };
  }

  const price = Math.round(input.price);
  const count = input.count === null ? null : Math.round(input.count);
  const unit = input.unit.trim() || 'pcs';
  const dosageOptions =
    input.dosageOptions && input.dosageOptions.length
      ? input.dosageOptions
      : defaultDosageOptionsFor(unit);
  const isCompound = input.isCompound === true;
  const compoundIngredients = isCompound ? (input.compoundIngredients ?? []) : [];

  $catalog.set([
    ...$catalog.get(),
    {
      code,
      name,
      route: input.route,
      dosage: input.dosage.trim() || dosageOptions[0] || 'Sesuai instruksi dokter.',
      application: input.application.trim() || 'Sesuai instruksi dokter.',
      price,
    },
  ]);
  $stock.set([
    ...$stock.get(),
    { code, name, count, unit, dosageOptions, isCompound, compoundIngredients },
  ]);
  const drug = $catalog.get().find((entry) => entry.name === name);
  const item = $stock.get().find((entry) => entry.name === name);
  if (drug && item) void api.addDrug(drug, item);
  recordStockMovement({
    medicineName: name,
    code,
    unit,
    inQty: count ?? 0,
    remainingStock: count,
    referenceType: 'manual',
    note: count === null ? 'Obat baru (stok tidak terbatas)' : 'Stok awal',
  });
  return { ok: true };
};

