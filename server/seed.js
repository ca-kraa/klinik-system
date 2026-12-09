import { hashPassword, verifyPassword } from './auth.js';
import { normalizePhone } from './phone.js';

export const SEED_ADMIN_ID = 'admin';
export const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'admin';

export const DATA_REVISION = 5;

const seedStaff = () => [
  {
    id: SEED_ADMIN_ID,
    name: 'Super Admin',
    role: 'superadmin',
    active: true,
    passwordHash: hashPassword(SEED_ADMIN_PASSWORD),
    // Password awal "admin" tidak boleh dipakai permanen di server produksi.
    mustChangePassword: true,
  },
];

export const createSeedState = () => ({
  dataRevision: DATA_REVISION,
  bookings: [],
  slots: {},
  patients: [],
  prescriptions: [],
  invoices: [],
  soap: {},
  medicalRecords: {},
  rxDrafts: {},
  staff: seedStaff(),
  stock: [],
  catalog: [],
  activeCall: null,
  callHistory: [],
  calledCodes: [],
  settings: {
    openTime: '09:00',
    closeTime: '21:00',
    slotMinutes: 30,
    closedDays: [0],
    holidays: [],
  },
  displayCode: '123456',
});

// Akun admin bawaan memakai password "admin". Bila hash yang tersimpan masih
// cocok dengan password itu, paksa ganti password saat login berikutnya.
const DEFAULT_ADMIN_PASSWORD = 'admin';

const flagDefaultAdminPassword = (state) => {
  if (!Array.isArray(state.staff)) return state;
  const admin = state.staff.find((member) => member.id === SEED_ADMIN_ID);
  if (!admin || admin.mustChangePassword === true) return state;
  if (!verifyPassword(DEFAULT_ADMIN_PASSWORD, admin).ok) return state;
  return {
    ...state,
    staff: state.staff.map((member) =>
      member.id === SEED_ADMIN_ID ? { ...member, mustChangePassword: true } : member,
    ),
  };
};

/** Migrasi idempoten nomor lokal (08…) ke E.164 untuk data yang sudah ada. */
const normalizePhones = (state) => {
  let changed = false;
  const migrate = (row, label) => {
    if (!row?.phone) return row;
    const normalized = normalizePhone(row.phone);
    if (!normalized || normalized === row.phone) {
      if (!normalized) console.warn(`[migrate] nomor telepon tidak valid pada ${label}; dilewati.`);
      return row;
    }
    changed = true;
    return { ...row, phone: normalized };
  };

  const patients = Array.isArray(state.patients)
    ? state.patients.map((patient) => migrate(patient, `pasien ${patient.rm ?? '-'}`))
    : state.patients;
  const bookings = Array.isArray(state.bookings)
    ? state.bookings.map((booking) =>
        migrate(booking, `booking ${booking.code ?? booking.publicId ?? '-'}`),
      )
    : state.bookings;

  return changed ? { ...state, patients, bookings } : state;
};

export const migrateState = (state) => {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const revision = Number(state.dataRevision ?? 0);
  if (revision < DATA_REVISION) {
    // Revisi 5 membersihkan data lama: mulai dari state bersih berisi satu akun admin.
    return createSeedState();
  }
  return normalizePhones(flagDefaultAdminPassword(state));
};
