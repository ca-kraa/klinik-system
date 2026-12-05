import { hashPassword } from './auth.js';

export const SEED_ADMIN_ID = 'admin';
export const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'admin';

export const DATA_REVISION = 5;

const seedStaff = () => [
  {
    id: SEED_ADMIN_ID,
    name: 'Super Admin',
    role: 'superadmin',
    shift: 'Administratif · 08:00–17:00',
    active: true,
    passwordHash: hashPassword(SEED_ADMIN_PASSWORD),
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
  settings: null,
  displayCode: null,
});

export const migrateState = (state) => {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const revision = Number(state.dataRevision ?? 0);
  if (revision >= DATA_REVISION) return state;

  // Revisi 5 membersihkan data lama: mulai dari state bersih berisi satu akun admin.
  return createSeedState();
};
