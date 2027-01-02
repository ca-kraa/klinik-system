import { randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from '../../server/auth.js';
import { normalizePhone } from '../../server/phone.js';
import { uniqueTicketId } from '../../server/ticket.js';
import servicesSeed from '../../src/stores/services.seed.json' with { type: 'json' };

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

export const SEED_SERVICES = (Array.isArray(servicesSeed) ? servicesSeed : []).map((row) => ({
  ...row,
  handledBy: row.handledBy === 'therapist' ? 'therapist' : defaultHandledBy(row.name),
  active: row.active !== false,
}));

export const SEED_ADMIN_ID = 'admin';
export const DATA_REVISION = 5;

const seedStaff = (env) => [
  {
    id: SEED_ADMIN_ID,
    uuid: randomUUID(),
    name: 'Super Admin',
    role: 'superadmin',
    active: true,
    passwordHash: hashPassword(env?.SEED_ADMIN_PASSWORD || 'admin'),
    mustChangePassword: true,
  },
];

export const createSeedState = (env) => ({
  dataRevision: DATA_REVISION,
  bookings: [],
  slots: {},
  patients: [],
  prescriptions: [],
  invoices: [],
  soap: {},
  medicalRecords: {},
  rxDrafts: {},
  staff: seedStaff(env),
  stock: [],
  stockMovements: [],
  catalog: [],
  services: SEED_SERVICES.map((service) => ({ ...service })),
  activeCall: null,
  callHistory: [],
  calledCodes: [],
  settings: {
    openTime: '09:00',
    closeTime: '17:00',
    slotMinutes: 30,
    closedDays: [0],
    holidays: [],
    doctorName: 'dr. Nadine Kusuma, Sp.DVE',
    doctorPhoto: '/images/doctor.jpg',
    whatsapp: '+62 823-7883-1977',
  },
  displayCode: '123456',
  loginCodes: [],
});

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

const normalizePhones = (state) => {
  let changed = false;
  const migrate = (row) => {
    if (!row?.phone) return row;
    const normalized = normalizePhone(row.phone);
    if (!normalized || normalized === row.phone) return row;
    changed = true;
    return { ...row, phone: normalized };
  };
  const patients = Array.isArray(state.patients) ? state.patients.map(migrate) : state.patients;
  const bookings = Array.isArray(state.bookings) ? state.bookings.map(migrate) : state.bookings;
  return changed ? { ...state, patients, bookings } : state;
};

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

export const migrateState = (state, env) => {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return createSeedState(env);
  const revision = Number(state.dataRevision ?? 0);
  if (revision < DATA_REVISION) return createSeedState(env);
  const withServices = Array.isArray(state.services)
    ? {
        ...state,
        services: state.services.map((service) => ({
          ...service,
          handledBy: service?.handledBy === 'therapist' ? 'therapist' : defaultHandledBy(service?.name),
        })),
      }
    : { ...state, services: SEED_SERVICES.map((service) => ({ ...service })) };
  const withMovements = Array.isArray(state.stockMovements)
    ? withServices
    : { ...withServices, stockMovements: [] };
  return withStaffUuids(backfillPublicIds(normalizePhones(flagDefaultAdminPassword(withMovements))));
};
