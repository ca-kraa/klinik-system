import { atom } from 'nanostores';
import { persistentAtom } from '@nanostores/persistent';
import {
  SEED_BOOKINGS,
  SEED_INVOICES,
  SEED_PATIENTS,
  SEED_PRESCRIPTIONS,
  SEED_SLOTS,
  SEED_STAFF,
  STOCK_WATCHLIST,
  DOCTOR,
  DRUG_CATALOG,
  ROLE_HOME,
  ROLE_LABEL,
  DATE_BY_DAY,
  dateOfBooking,
  dayKeyOfIso,
  type Booking,
  type BookingStatus,
  type DayKey,
  type Invoice,
  type Patient,
  type Prescription,
  type RxItem,
  type SlotMap,
  type SlotState,
  type StaffMember,
  type StaffRole,
  type StockItem,
  type Drug,
  type DrugRoute,
  type VisitCategory,
} from './seed';
import { formatClock } from '../lib/format';
import { isBookable, isSlotPast, upcomingOpenDates } from '../lib/date';
import { $settings, timeSlotsOf, type ClinicSettings } from './settings';
import { generateQueueCode, nextMemberNo, nextTransactionId } from '../lib/queue';
import { api } from '../lib/api';

const codec = {
  encode: JSON.stringify,
  decode: JSON.parse,
};

export const $bookings = persistentAtom<Booking[]>('dv_clinic:bookings', SEED_BOOKINGS, codec);
export const $slots = persistentAtom<SlotMap>('dv_clinic:slots:v2', SEED_SLOTS, codec);
export const $patients = persistentAtom<Patient[]>('dv_clinic:patients', SEED_PATIENTS, codec);
export const $prescriptions = persistentAtom<Prescription[]>('dv_clinic:prescriptions', SEED_PRESCRIPTIONS, codec);
export const $invoices = persistentAtom<Invoice[]>('dv_clinic:invoices', SEED_INVOICES, codec);
export const $soap = persistentAtom<Record<string, Soap>>('dv_clinic:soap', {}, codec);
export const $medicalRecords = persistentAtom<Record<string, MedicalRecord>>(
  'dv_clinic:medical-records',
  {},
  codec,
);
export const $rxDrafts = persistentAtom<Record<string, RxItem[]>>('dv_clinic:rx-drafts', {}, codec);
export const $staff = persistentAtom<StaffMember[]>('dv_clinic:staff', SEED_STAFF, codec);
export const $stock = persistentAtom<StockItem[]>('dv_clinic:stock', STOCK_WATCHLIST, codec);
/** Katalog obat bisa diedit apoteker (nama & harga); seed hanya nilai awal. */
export const $catalog = persistentAtom<Drug[]>('dv_clinic:drug-catalog', DRUG_CATALOG, codec);
export const $sessionId = persistentAtom<string | null>('dv_clinic:session', null, codec);

// Data staf lama bisa memuat peran yang sudah dihapus (mis. kasir). Bersihkan sekali
// saat modul dimuat agar akun tersebut tidak lagi ditawarkan dan sesi basi ikut keluar.
if (typeof window !== 'undefined') {
  const validRoles = new Set<string>(Object.keys(ROLE_LABEL));
  const staff = $staff.get();
  const cleaned = staff.filter((member) => validRoles.has(member.role));
  if (cleaned.length !== staff.length) $staff.set(cleaned);
  const session = $sessionId.get();
  if (session && !cleaned.some((member) => member.id === session)) $sessionId.set(null);
  // Antrean validasi panggilan sudah dihapus; buang sisa datanya agar tidak menumpuk.
  try {
    window.localStorage.removeItem('dv_clinic:call-requests');
  } catch {
    // Mode privat bisa menolak akses localStorage.
  }
}

export const $slotDraft = atom<{ date: string; time: string } | null>(null);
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
  /** Durasi pemakaian atau catatan tambahan. */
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
  // B. Anamnesis
  chiefComplaint: string;
  presentIllness: string;
  pastHistory: string;
  familyHistory: string;
  allergies: string;
  /** Teks bebas lama; dipertahankan agar rekam medis tersimpan tetap terbaca. */
  currentMeds: string;
  /** Daftar obat yang sedang digunakan (nama, dosis, frekuensi). */
  currentMedications?: CurrentMedication[];
  // C. Pemeriksaan fisik umum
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
  // D. Dermatologi
  lesionLocation: string;
  lesionDistribution: string;
  lesionMorphology: string;
  lesionCharacter: string;
  skinDescription: string;
  adnexa: string[];
  dermSupport: string[];
  bodyMap: string[];
  // E. Venereologi
  veneralHistory: string;
  veneralSymptoms: string[];
  genitalExam: string;
  veneralSupport: string[];
  veneralResult: string;
  // F. Estetika
  aestheticGoals: string;
  skinType: 'Normal' | 'Berminyak' | 'Kering' | 'Kombinasi' | 'Sensitif' | '';
  aestheticFindings: string[];
  fitzpatrick: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | '';
  aestheticScore: string;
  aestheticHistory: string;
  clinicalPhoto: 'Ada' | 'Tidak' | '';
  aestheticAssessment: string;
  aestheticPlan: string;
  // G. Diagnosis
  primaryDiagnosis: string;
  secondaryDiagnosis: string;
  icd10: string;
  diagnosisType: 'Kerja' | 'Final' | '';
  // H. Pemeriksaan penunjang
  supportExamResults: string;
  // I. Terapi & tatalaksana
  therapy: string;
  /** Tabel terapi dinamis; obat ikut dikirim ke modul farmasi saat disimpan. */
  therapyItems?: TherapyItem[];
  education: string;
  // F. Foto klinis (nama berkas; pratinjau hanya selama sesi berlangsung)
  clinicalPhotos?: string[];
  // J. Rencana kontrol & pengesahan
  followUpDate: string;
  followUpPlan: string;
  /** Tanda tangan dokter (data URL kanvas). */
  signature?: string;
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
  diagnosisType: '',
  supportExamResults: '',
  therapy: '',
  therapyItems: [],
  education: '',
  clinicalPhotos: [],
  followUpDate: '',
  followUpPlan: '',
  signature: '',
});

export type CallDestination = 'dokter' | 'apoteker';

export interface ActiveCall {
  code: string;
  /** Diisi bila beberapa pasien dipanggil sekaligus dari apotek. */
  codes?: string[];
  /** Pasangan kode & nama untuk daftar pasien pada panggilan sekaligus. */
  patients?: { code: string; name: string }[];
  name: string;
  point: CallDestination;
  at: string;
  calledAt: number;
}

/** Panggilan aktif dibagikan ke layar antrean di tab lain. */
export const $activeCall = persistentAtom<ActiveCall | null>('dv_clinic:active-call', null, codec);
/** Riwayat panggilan untuk layar antrean; disimpan agar tetap tampil setelah refresh. */
export const $callHistory = persistentAtom<ActiveCall[]>('dv_clinic:call-history', [], codec);
/** Kode yang sudah dipanggil; hilang dari daftar tunggu agar tidak dipanggil berulang. */
export const $calledCodes = persistentAtom<string[]>('dv_clinic:called-codes', [], codec);

/**
 * Panggil pasien langsung ke layar panggilan. Tidak ada antrean validasi: staf
 * yang memanggil (front desk, dokter, apoteker) menentukan tujuan panggilan.
 */
export const requestCall = (call: {
  code: string;
  name: string;
  point: CallDestination;
}): ActiveCall => setActiveCall({ code: call.code, name: call.name, point: call.point });

/** Simpan panggilan aktif sekaligus mencatatnya ke riwayat (maks. 20 entri). */
export const setActiveCall = (call: {
  code: string;
  codes?: string[];
  patients?: { code: string; name: string }[];
  name: string;
  point: CallDestination;
}): ActiveCall => {
  const entry: ActiveCall = {
    ...call,
    at: formatClock(new Date()),
    calledAt: Date.now(),
  };
  $activeCall.set(entry);
  $callHistory.set([entry, ...$callHistory.get()].slice(0, 20));
  const codes = entry.codes?.length ? entry.codes : [entry.code];
  $calledCodes.set([...new Set([...codes, ...$calledCodes.get()])].slice(0, 200));
  void api.postCall(entry);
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
  // Chip alergi di header dokter ikut rekam medis yang baru disimpan.
  const allergies = parseAllergyList(record.allergies);
  $bookings.set(
    $bookings.get().map((booking) => (booking.code === code ? { ...booking, allergies } : booking)),
  );
  const saved = $medicalRecords.get()[code];
  if (saved) void api.saveMedicalRecord(code, saved);
  void api.setBookingAllergies(code, allergies);
};

/** Tambah/hapus alergi dari header dokter; rekam medis yang sudah ada ikut diselaraskan. */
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
  name: string;
  phone: string;
  /** No. RM pasien lama; jika kosong dicari lewat No. HP. */
  rm?: string;
  dob?: string;
  sex?: 'L' | 'P';
  nik?: string;
  category: VisitCategory;
  concern?: string;
  /** Tanggal kunjungan (ISO). Jika kosong, memakai jadwal `day`. */
  date?: string;
  day: DayKey;
  time: string;
  online: boolean;
  /** True untuk booking online pasien baru yang datanya dilengkapi di registrasi. */
  profileIncomplete?: boolean;
  /** Metadata resep dokter untuk booking tebus resep online. */
  prescription?: Booking['prescription'];
}

const relabelInvoice = (stage: Invoice['stage']): Invoice['stage'] => stage;

export const slotsOn = (slots: SlotMap, date: string): Record<string, SlotState> => slots[date] ?? {};

export const slotsForDay = (slots: SlotMap, day: DayKey): Record<string, SlotState> =>
  slots[DATE_BY_DAY[day].iso] ?? {};

/** Kapasitas pasien untuk satu jam praktik. */
export const SLOT_CAPACITY = 4;

const bookingsAt = (bookings: Booking[], iso: string, time: string): Booking[] =>
  bookings.filter((booking) => dateOfBooking(booking) === iso && booking.time === time);

/** Sisa kursi pada satu jam. Slot yang ditandai penuh dihitung 0. */
export const seatsLeft = (slots: SlotMap, bookings: Booking[], iso: string, time: string): number =>
  slotsOn(slots, iso)[time] === 'booked'
    ? 0
    : Math.max(0, SLOT_CAPACITY - bookingsAt(bookings, iso, time).length);

/** Kursi terisi pada satu jam, untuk label `2/4`. */
export const seatsTaken = (slots: SlotMap, bookings: Booking[], iso: string, time: string): number =>
  SLOT_CAPACITY - seatsLeft(slots, bookings, iso, time);

/** Jam yang masih bisa dipesan: klinik buka, jam belum lewat, dan kursi tersisa. */
export const availableSlotsOn = (
  slots: SlotMap,
  bookings: Booking[],
  iso: string,
  settings: ClinicSettings = $settings.get(),
): string[] => {
  if (!isBookable(iso, settings.closedDays)) return [];
  return timeSlotsOf(settings).filter(
    (time) => !isSlotPast(iso, time) && seatsLeft(slots, bookings, iso, time) > 0,
  );
};

/** Tanggal buka terdekat yang masih punya jam kosong. */
export const nextOpenDate = (
  slots: SlotMap,
  bookings: Booking[],
  days = 14,
  settings: ClinicSettings = $settings.get(),
): string | null =>
  upcomingOpenDates(days, settings.closedDays).find(
    (iso) => availableSlotsOn(slots, bookings, iso, settings).length > 0,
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
  name: string;
  phone: string;
  nik?: string;
  birthPlace?: string;
  birthDate?: string;
  sex?: 'L' | 'P';
  address?: string;
  occupation?: string;
  maritalStatus?: string;
}

const genderOf = (sex?: 'L' | 'P' | ''): Booking['gender'] =>
  sex === 'P' ? 'Perempuan' : sex === 'L' ? 'Laki-laki' : undefined;

/**
 * Nomor rekam medis otomatis: `RM-DDMMYY-NNN` (mis. `RM-031226-007`).
 * - `DDMMYY`: tanggal registrasi (hari, bulan, dua digit tahun).
 * - `NNN`   : urutan registrasi pada tanggal tersebut, 3 digit.
 * Urutan dihitung dari nomor dengan prefix tanggal yang sama, jadi nomor tidak
 * pernah bentrok. Nomor tidak pernah diketik manual oleh petugas.
 */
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

/** No. RM berikutnya yang akan dipakai, untuk ditampilkan di form registrasi. */
export const nextPatientRm = (): string => nextRm();

/** Simpan pasien baru ke master dan kembalikan No. RM yang dibuat otomatis. */
export const addPatient = (input: NewPatientInput): Patient => {
  const patient: Patient = {
    rm: nextRm(),
    name: input.name.trim(),
    phone: input.phone.trim(),
    nik: input.nik?.trim() ?? '',
    birthPlace: input.birthPlace?.trim() ?? '',
    birthDate: input.birthDate?.trim() ?? '',
    sex: input.sex ?? '',
    address: input.address?.trim() ?? '',
    occupation: input.occupation?.trim() ?? '',
    maritalStatus: input.maritalStatus?.trim() ?? '',
    createdAt: new Date().toISOString(),
  };
  $patients.set([...$patients.get(), patient]);
  void api.addPatient(patient);
  return patient;
};

export const updatePatient = (rm: string, patch: Partial<NewPatientInput>): Patient | null => {
  const patients = $patients.get();
  const target = patients.find((patient) => patient.rm === rm);
  if (!target) return null;
  const next: Patient = {
    ...target,
    name: patch.name?.trim() || target.name,
    phone: patch.phone?.trim() || target.phone,
    nik: patch.nik?.trim() ?? target.nik,
    birthPlace: patch.birthPlace?.trim() ?? target.birthPlace,
    birthDate: patch.birthDate?.trim() ?? target.birthDate,
    sex: patch.sex ?? target.sex,
    address: patch.address?.trim() ?? target.address,
    occupation: patch.occupation?.trim() ?? target.occupation,
    maritalStatus: patch.maritalStatus?.trim() ?? target.maritalStatus,
  };
  $patients.set(patients.map((patient) => (patient.rm === rm ? next : patient)));
  void api.updatePatient(rm, next);
  return next;
};

export const findPatientByRm = (rm: string): Patient | undefined =>
  $patients.get().find((patient) => patient.rm.toUpperCase() === rm.trim().toUpperCase());

export const findPatientByPhone = (phone: string): Patient | undefined => {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return undefined;
  return $patients.get().find((patient) => patient.phone.replace(/\D/g, '') === digits);
};

/** NIK unik: satu identitas hanya boleh punya satu nomor rekam medis. */
export const findPatientByNik = (nik: string): Patient | undefined => {
  const digits = nik.replace(/\D/g, '');
  if (digits.length < 6) return undefined;
  return $patients.get().find((patient) => (patient.nik ?? '').replace(/\D/g, '') === digits);
};

/** Cari pasien lama berdasarkan nama, No. RM, No. HP, tanggal lahir, atau alamat. */
export const searchPatients = (query: string): Patient[] => {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, '');
  return $patients.get().filter(
    (patient) =>
      patient.name.toLowerCase().includes(q) ||
      patient.rm.toLowerCase().includes(q) ||
      (patient.nik ?? '').includes(q) ||
      patient.birthDate.includes(q) ||
      patient.birthPlace.toLowerCase().includes(q) ||
      patient.address.toLowerCase().includes(q) ||
      (digits.length >= 3 && patient.phone.replace(/\D/g, '').includes(digits)),
  );
};

export const createBooking = (input: NewBookingInput): Booking => {
  const bookings = $bookings.get();
  const date = input.date ?? DATE_BY_DAY[input.day].iso;
  // Pasien lama dikenali lewat No. RM atau No. HP; pasien baru otomatis masuk master.
  const patient =
    (input.rm ? findPatientByRm(input.rm) : undefined) ??
    findPatientByPhone(input.phone) ??
    (input.nik ? findPatientByNik(input.nik) : undefined) ??
    addPatient({
      name: input.name,
      phone: input.phone,
      nik: input.nik,
      birthDate: input.dob,
      sex: input.sex,
    });
  // Pasien estetika otomatis punya No. Member kecantikan di samping No. RM.
  if (input.category === 'Estetika' && !patient.memberNo) {
    const memberNo = nextMemberNo($patients.get());
    $patients.set(
      $patients.get().map((row) => (row.rm === patient.rm ? { ...row, memberNo } : row)),
    );
    patient.memberNo = memberNo;
    void api.updatePatient(patient.rm, { memberNo });
  }
  const booking: Booking = {
    code: generateQueueCode(bookings, input.category),
    rm: patient.rm,
    name: patient.name,
    phone: patient.phone,
    category: input.category,
    time: input.time,
    status: 'Booked',
    day: dayKeyOfIso(date) ?? input.day,
    date,
    online: input.online,
    dob: input.dob?.trim() || patient.birthDate || undefined,
    nik: input.nik?.trim() || patient.nik || undefined,
    gender: genderOf(input.sex) ?? genderOf(patient.sex),
    concern: input.concern?.trim() || undefined,
    allergies: [],
    profileIncomplete: (input.profileIncomplete ?? false) && !patient.birthDate,
    prescription: input.prescription,
  };
  $bookings.set([...bookings, booking]);
  void api.addBooking(booking);
  // Slot baru ditandai penuh setelah kursinya habis (kapasitas SLOT_CAPACITY).
  if (bookingsAt([...bookings, booking], date, input.time).length >= SLOT_CAPACITY) {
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
}

/** Lengkapi identitas booking online pasien baru tanpa membuat antrean baru. */
export const completeBookingProfile = (code: string, patch: BookingProfilePatch = {}): void => {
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
      return next;
    }),
  );
  const updated = $bookings.get().find((booking) => booking.code === code);
  if (updated) void api.addBooking(updated);
};

/** Arsipkan kunjungan selesai ke riwayat pasien, lengkap dengan rekam medisnya. */
const archiveVisit = (code: string): void => {
  const bookings = $bookings.get();
  const booking = bookings.find((item) => item.code === code);
  if (!booking) return;

  // Pastikan setiap kunjungan punya rekam medis; bila dokter hanya mengisi SOAP,
  // isi formulir disusun otomatis dari SOAP agar arsipnya tetap bisa dibuka & dicetak.
  const records = $medicalRecords.get();
  if (!records[code]) {
    const soap = $soap.get()[code];
    const draft = emptyMedicalRecord(booking);
    draft.chiefComplaint = soap?.s || booking.concern || '';
    draft.primaryDiagnosis = soap?.a || '';
    draft.therapy = soap?.p || '';
    $medicalRecords.set({
      ...$medicalRecords.get(),
      [code]: { ...draft, updatedAt: new Date().toISOString() },
    });
  }

  const record = $medicalRecords.get()[code];
  const soap = $soap.get()[code];
  const date = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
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
  $bookings.set($bookings.get().map((booking) => (booking.code === code ? { ...booking, status } : booking)));
  if (status === 'Completed') archiveVisit(code);
  const updated = $bookings.get().find((booking) => booking.code === code);
  if (updated) void api.addBooking(updated);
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

export const completeConsultation = (code: string, items: RxItem[]): Prescription | null => {
  updateBookingStatus(code, 'Completed');
  const booking = $bookings.get().find((item) => item.code === code);
  setRxDraft(code, []);
  if (!booking || items.length === 0) return null;

  const prescription: Prescription = {
    id: `Rx-${String($prescriptions.get().length + 1).padStart(2, '0')}`,
    code: booking.code,
    patient: booking.name,
    doctor: DOCTOR.name,
    items,
    status: 'Pending',
    type: items.some((item) => item.route === 'oral') ? 'Obat Oral' : 'Topikal / Krim Racikan',
    arrival: formatClock(new Date()),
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

/**
 * Centang sediaan; saat semua obat dicek resep otomatis siap diambil.
 * Membatalkan satu centang mengembalikan resep ke status penyiapan semula
 * (tombol checklist tampil lagi) dan tagihannya kembali menunggu farmasi.
 */
export const toggleRxCheck = (id: string, itemName: string): void => {
  const target = $prescriptions.get().find((rx) => rx.id === id);
  if (!target) return;
  const checked = target.checked ?? [];
  const wasChecked = checked.includes(itemName);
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
  // Semua sediaan sudah dicek: resep siap diambil, kasir dinotifikasi, pasien bisa dipanggil.
  if (complete && target.status !== 'Ready for Pickup') {
    advancePrescription(id, 'Ready for Pickup');
    return;
  }
  // Ada centang yang dibatalkan: tagihan belum siap dibayar lagi.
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
};

export const updatePrescription = (id: string, patch: Partial<Prescription>): void => {
  $prescriptions.set($prescriptions.get().map((rx) => (rx.id === id ? { ...rx, ...patch } : rx)));
  void api.updatePrescription(id, patch);
};

export const payInvoice = (
  id: string,
  method: string,
  tendered: number,
  total: number,
  /** Diskon dalam persen 0–100; nilai di luar rentang diabaikan. */
  discountPercent: number,
): Invoice | null => {
  const invoice = $invoices.get().find((item) => item.id === id);
  if (!invoice) return null;
  const percent = Math.min(100, Math.max(0, Math.round(discountPercent || 0)));
  const paid: Invoice = {
    ...invoice,
    status: 'Paid',
    method,
    tendered,
    total,
    discountPercent: percent,
    discountApplied: percent > 0,
    paidAt: new Date().toISOString(),
    // ID transaksi tampil di struk & dashboard kasir; server memastikan unik.
    transactionId: invoice.transactionId ?? nextTransactionId($invoices.get()),
  };
  $invoices.set($invoices.get().map((item) => (item.id === id ? paid : item)));
  void api.payInvoice(paid);
  return paid;
};

export const invoiceTotal = (invoice: Invoice, discount: boolean): number => {
  const base = invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);
  return discount ? Math.round(base * 0.9) : base;
};

export const invoiceSubtotal = (invoice: Invoice): number =>
  invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);

/** Harga tindakan untuk tagihan kasir saat terapi diisi di rekam medis. */
export const THERAPY_SERVICE_PRICES: Record<string, number> = {
  'Chemical Peeling': 650000,
  'Laser Nd:YAG': 1500000,
  'Laser Toning': 1200000,
  Kauterisasi: 350000,
  'Injeksi Intralesi': 450000,
  'Ekstraksi Komedo': 150000,
  Krioterapi: 250000,
};

/**
 * Teruskan tindakan pada tabel terapi ke tagihan kasir. Bila belum ada invoice
 * terbuka untuk kunjungan ini, buat satu berisi konsultasi + tindakan + admin.
 * Item yang sudah tercatat tidak ditambahkan dua kali saat rekam medis disimpan ulang.
 */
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
      unit: THERAPY_SERVICE_PRICES[item.name.trim()] ?? 0,
    }));
  if (tindakan.length === 0) return;

  const invoices = $invoices.get();
  const existing = invoices.find((invoice) => invoice.code === code && invoice.status === 'Open');

  if (!existing) {
    const year = new Date().getFullYear();
    const invoiceNo = `INV-${year}-${String(invoices.length + 1).padStart(4, '0')}`;
    const created: Invoice = {
      id: `in-${Date.now()}`,
      invoiceNo,
      code,
      patient,
      items: [
        { label: 'Konsultasi Spesialis', qty: 1, unit: 250000 },
        ...tindakan,
        { label: 'Biaya Admin', qty: 1, unit: 25000 },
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
}

export const login = (staffId: string, password: string): LoginResult => {
  const staff = $staff.get().find((member) => member.id.toLowerCase() === staffId.trim().toLowerCase());
  if (!staff) return { ok: false, code: 'invalid-id', message: 'Staff ID tidak terdaftar.' };
  if (!staff.active) return { ok: false, code: 'inactive', message: 'Akun staf nonaktif. Hubungi Super Admin.' };
  if ((staff.password ?? '') !== password) return { ok: false, code: 'password', message: 'Password salah.' };
  $sessionId.set(staff.id);
  return { ok: true, home: ROLE_HOME[staff.role] };
};

/**
 * Pakai sesi yang sudah divalidasi server (cookie httpOnly). Profil staf lokal
 * hanya dipakai untuk tampilan; password tidak pernah dikirim server ke sini.
 */
export const adoptSession = (remote: {
  id: string;
  name: string;
  role: StaffRole;
}): void => {
  const staff = $staff.get();
  const existing = staff.find((member) => member.id === remote.id);
  if (!existing) {
    $staff.set([
      ...staff,
      { id: remote.id, name: remote.name, role: remote.role, shift: '—', active: true },
    ]);
  } else if (existing.name !== remote.name || existing.role !== remote.role) {
    $staff.set(
      staff.map((member) =>
        member.id === remote.id ? { ...member, name: remote.name, role: remote.role } : member,
      ),
    );
  }
  $sessionId.set(remote.id);
};

export const logout = (): void => {
  $sessionId.set(null);
  void api.logout();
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
  name: string;
  role: StaffRole;
  shift?: string;
  password: string;
}

// Prefix Staff ID per peran, mengikuti kode yang sudah dipakai akun demo.
const STAFF_PREFIX: Record<StaffRole, string> = {
  register: 'RG',
  dokter: 'DK',
  apoteker: 'AP',
  superadmin: 'SA',
};

// Tanpa 0/O dan 1/I supaya tidak salah baca saat dibagikan ke staf.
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

/** Staff ID otomatis: kode peran + 5 karakter acak, contoh `RG-K7M2Q`. */
export const generateStaffId = (role: StaffRole): string => {
  const taken = new Set($staff.get().map((member) => member.id.toUpperCase()));
  const prefix = STAFF_PREFIX[role];
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const id = `${prefix}-${randomBlock(5)}`;
    if (!taken.has(id)) return id;
  }
  return `${prefix}-${randomBlock(8)}`;
};

export const addStaff = (input: NewStaffInput): LoginResult => {
  const staff = $staff.get();
  const id = input.id?.trim().toUpperCase() || generateStaffId(input.role);
  if (!/^[A-Z]{2,4}-[A-Z0-9]{3,8}$/.test(id)) {
    return { ok: false, message: 'Format Staff ID tidak valid.' };
  }
  if (staff.some((member) => member.id.toUpperCase() === id)) {
    return { ok: false, message: 'Staff ID sudah dipakai.' };
  }
  if (input.name.trim().length < 3) {
    return { ok: false, message: 'Nama staf minimal 3 karakter.' };
  }
  if (input.password.length < 6) {
    return { ok: false, message: 'Password minimal 6 karakter.' };
  }
  const member: StaffMember = {
    id,
    name: input.name.trim(),
    role: input.role,
    password: input.password,
    shift: input.shift?.trim() || '—',
    active: true,
  };
  // Server menyimpan hash password; salinan lokal tidak menyimpan password staf baru.
  const localMember = { ...member };
  delete localMember.password;
  $staff.set([...staff, localMember]);
  void api.addStaff(member);
  return { ok: true, id };
};

export const toggleStaffActive = (id: string): void => {
  if ($sessionId.get() === id) return;
  $staff.set(
    $staff.get().map((member) => (member.id === id ? { ...member, active: !member.active } : member)),
  );
  const updated = $staff.get().find((member) => member.id === id);
  if (updated) void api.updateStaff(id, { active: updated.active });
};

/** Tambah stok obat; obat baru otomatis masuk watchlist apoteker. */
export const addStock = (name: string, amount: number, unit?: string): void => {
  const stock = $stock.get();
  const target = stock.find((item) => item.name === name);
  if (target) {
    $stock.set(
      stock.map((item) =>
        item.name === name ? { ...item, count: Math.max(0, item.count + amount) } : item,
      ),
    );
    const updated = $stock.get().find((item) => item.name === name);
    if (updated) void api.addStock(updated);
    return;
  }
  const nextStock = { name, count: Math.max(0, amount), unit: unit ?? 'unit' };
  $stock.set([...stock, nextStock]);
  void api.addStock(nextStock);
};

export interface StockEntryInput {
  name: string;
  count: number;
  unit: string;
  price: number;
}

/** Simpan perubahan data obat: nama, harga, stok, dan satuan sekaligus. */
export const saveStockEntry = (originalName: string, input: StockEntryInput): void => {
  const name = input.name.trim();
  if (!name) return;
  const count = Math.max(0, Math.round(input.count));
  const price = Math.max(0, Math.round(input.price));
  const unit = input.unit.trim() || 'unit';

  $catalog.set(
    $catalog.get().map((drug) => (drug.name === originalName ? { ...drug, name, price } : drug)),
  );
  $stock.set(
    $stock.get().map((item) =>
      item.name === originalName ? { ...item, name, count, unit } : item,
    ),
  );
  if (name !== originalName) {
    // Resep yang sudah masuk ikut memakai nama baru agar harga & stok tetap ketemu.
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
  route: DrugRoute;
  dosage: string;
  application: string;
  price: number;
  count: number;
  unit: string;
}

/** Tambah obat baru: masuk ke katalog dokter sekaligus daftar stok apotek. */
export const addDrugEntry = (input: DrugEntryInput): { ok: boolean; error?: string } => {
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'Nama obat wajib diisi.' };
  const lower = name.toLowerCase();
  const exists =
    $catalog.get().some((drug) => drug.name.toLowerCase() === lower) ||
    $stock.get().some((item) => item.name.toLowerCase() === lower);
  if (exists) return { ok: false, error: 'Nama obat tersebut sudah ada di daftar.' };
  if (!Number.isFinite(input.price) || input.price < 0) {
    return { ok: false, error: 'Harga obat harus berupa angka 0 atau lebih.' };
  }
  if (!Number.isFinite(input.count) || input.count < 0) {
    return { ok: false, error: 'Jumlah stok harus berupa angka 0 atau lebih.' };
  }

  const price = Math.round(input.price);
  const count = Math.round(input.count);
  const unit = input.unit.trim() || 'unit';

  $catalog.set([
    ...$catalog.get(),
    {
      name,
      route: input.route,
      dosage: input.dosage.trim() || 'Sesuai instruksi dokter.',
      application: input.application.trim() || 'Sesuai instruksi dokter.',
      price,
    },
  ]);
  $stock.set([...$stock.get(), { name, count, unit }]);
  const drug = $catalog.get().find((entry) => entry.name === name);
  const item = $stock.get().find((entry) => entry.name === name);
  if (drug && item) void api.addDrug(drug, item);
  return { ok: true };
};

export const resetDemoData = (): void => {
  $bookings.set(SEED_BOOKINGS);
  $patients.set(SEED_PATIENTS);
  $slots.set(SEED_SLOTS);
  $prescriptions.set(SEED_PRESCRIPTIONS);
  $invoices.set(SEED_INVOICES);
  $soap.set({});
  $medicalRecords.set({});
  $activeCall.set(null);
  $callHistory.set([]);
  $calledCodes.set([]);
  $rxDrafts.set({});
  $staff.set(SEED_STAFF);
  $stock.set(STOCK_WATCHLIST);
  $catalog.set(DRUG_CATALOG);
  const activeId = $sessionId.get();
  if (activeId && !SEED_STAFF.some((member) => member.id === activeId)) {
    $sessionId.set(null);
  }
  $slotDraft.set(null);
  $activePatient.set(null);
};
