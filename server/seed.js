import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hashPassword, verifyPassword } from './auth.js';
import { normalizePhone } from './phone.js';
import { uniqueTicketId } from './ticket.js';

const THERAPIST_SERVICE_NAMES = [
  'Totok Aura Express',
  'Totok Aura + Basic Facial',
  'Add-On Totok Aura',
  'Diamond Microdermabrasi',
  'Hydra Touch Glow Facial',
  'Hydra Touch Deluxe + PDT Therapy',
];
const defaultHandledBy = (name) =>
  THERAPIST_SERVICE_NAMES.some((entry) => entry.toLowerCase() === String(name).trim().toLowerCase())
    ? 'therapist'
    : 'doctor';

const loadServiceSeed = () => {
  try {
    const rows = JSON.parse(
      readFileSync(new URL('../src/stores/services.seed.json', import.meta.url), 'utf8'),
    );
    return Array.isArray(rows)
      ? rows.map((row) => ({
          ...row,
          handledBy: row.handledBy === 'therapist' ? 'therapist' : defaultHandledBy(row.name),
          active: row.active !== false,
        }))
      : [];
  } catch {
    return [];
  }
};

export const SEED_SERVICES = loadServiceSeed();

export const SEED_ADMIN_ID = 'admin';
export const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'admin';

export const DATA_REVISION = 5;

const seedStaff = () => [
  {
    id: SEED_ADMIN_ID,
    uuid: randomUUID(),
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
  stockMovements: [],
  catalog: [],
  services: SEED_SERVICES.map((service) => ({ ...service })),
  activeCall: null,
  callHistory: [],
  calledCodes: [],
  settings: {
    openTime: '09:00',
    closeTime: '21:00',
    slotMinutes: 30,
    closedDays: [0],
    holidays: [],
    doctorName: 'dr. Nadine Kusuma, Sp.DVE',
    doctorPhoto: '/images/doctor.jpg',
    whatsapp: '+62 823-7883-1977',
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

/** Pastikan semua booking lama punya publicId acak untuk akses tiket publik. */
const backfillPublicIds = (state) => {
  if (!Array.isArray(state.bookings)) return state;
  let changed = false;
  const bookings = [...state.bookings];
  bookings.forEach((booking, index) => {
    if (!booking || typeof booking !== 'object') return;
    if (String(booking.publicId ?? '').trim()) return;
    changed = true;
    bookings[index] = { ...booking, publicId: uniqueTicketId(bookings) };
  });
  return changed ? { ...state, bookings } : state;
};

/** ID transaksi lama (mis. dari DOKU) dinormalkan ke huruf besar. */
const normalizeTransactionIds = (state) => {
  if (!Array.isArray(state.invoices)) return state;
  let changed = false;
  const invoices = state.invoices.map((invoice) => {
    const current = typeof invoice.transactionId === 'string' ? invoice.transactionId : '';
    const normalized = current.trim().toUpperCase();
    if (!normalized || normalized === current) return invoice;
    changed = true;
    return { ...invoice, transactionId: normalized };
  });
  return changed ? { ...state, invoices } : state;
};

/** Setiap akun staf wajib punya UUID unik; backfill data lama tanpa duplikat. */
const withStaffUuids = (state) => {
  if (!Array.isArray(state.staff)) return state;
  let changed = false;
  const used = new Set();
  const staff = state.staff.map((member) => {
    if (!member || typeof member !== 'object') return member;
    let uuid = typeof member.uuid === 'string' && member.uuid.trim() ? member.uuid.trim() : '';
    if (!uuid || used.has(uuid)) uuid = randomUUID();
    used.add(uuid);
    if (uuid === member.uuid) return member;
    changed = true;
    return { ...member, uuid };
  });
  return changed ? { ...state, staff } : state;
};

export const migrateState = (state) => {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const revision = Number(state.dataRevision ?? 0);
  if (revision < DATA_REVISION) {
    // Revisi 5 membersihkan data lama: mulai dari state bersih berisi satu akun admin.
    return createSeedState();
  }
  // State lama belum punya katalog layanan; isi sekali tanpa menghapus data lain.
  const withServices = Array.isArray(state.services)
    ? {
        ...state,
        // Lengkapi service lama dengan handledBy tanpa menimpa pilihan admin.
        services: state.services.map((service) => ({
          ...service,
          handledBy: service?.handledBy === 'therapist' ? 'therapist' : defaultHandledBy(service?.name),
        })),
      }
    : { ...state, services: SEED_SERVICES.map((service) => ({ ...service })) };
  // Tambahkan 3 layanan baru bila belum ada pada state lama.
  for (const seedItem of SEED_SERVICES) {
    if (['Infus Vitamin C', 'Injeksi Vitamin C', 'Electrocauter'].includes(seedItem.name)) {
      if (!withServices.services.some((row) => row.id === seedItem.id || row.name === seedItem.name)) {
        withServices.services = [...withServices.services, { ...seedItem }];
      }
    }
  }
  const withMovements = Array.isArray(state.stockMovements)
    ? withServices
    : { ...withServices, stockMovements: [] };
  return withStaffUuids(
    backfillPublicIds(
      normalizeTransactionIds(normalizePhones(flagDefaultAdminPassword(withMovements))),
    ),
  );
};
