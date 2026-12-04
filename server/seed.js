import { hashPassword } from './auth.js';

export const SEED_ADMIN_ID = 'SA-0001';
export const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'aura2026';

export const DATA_REVISION = 2;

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
  staff: [
    {
      id: SEED_ADMIN_ID,
      name: 'Super Admin',
      role: 'superadmin',
      shift: 'Pagi',
      active: true,
      passwordHash: hashPassword(SEED_ADMIN_PASSWORD),
    },
  ],
  stock: [],
  catalog: [],
  activeCall: null,
  callHistory: [],
  calledCodes: [],
  settings: null,
  displayCode: null,
});

export const migrateDemoState = (state) => {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  if (Number(state.dataRevision ?? 0) >= DATA_REVISION) return state;
  const seed = createSeedState();
  return {
    ...seed,
    staff: Array.isArray(state.staff) && state.staff.length > 0 ? state.staff : seed.staff,
    settings: state.settings ?? null,
    displayCode: state.displayCode ?? null,
  };
};
