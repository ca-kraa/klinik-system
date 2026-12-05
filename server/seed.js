import { hashPassword } from './auth.js';

export const SEED_ADMIN_ID = 'SA-0001';
export const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'aura2026';
export const SEED_DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || SEED_ADMIN_PASSWORD;

export const DEMO_STAFF = [
  {
    id: SEED_ADMIN_ID,
    name: 'Super Admin Aura',
    role: 'superadmin',
    shift: 'Administratif · 08:00–17:00',
  },
  {
    id: 'RG-0021',
    name: 'Rani Puspita',
    role: 'register',
    shift: 'Pagi · 08:00–16:00',
  },
  {
    id: 'NK-0142',
    name: 'dr. Nadine Kusuma, Sp.DVE',
    role: 'dokter',
    shift: 'Pagi · 08:00–16:00',
  },
  {
    id: 'AP-0033',
    name: 'Dewi Larasati',
    role: 'apoteker',
    shift: 'Pagi · 08:00–16:00',
  },
];

export const DATA_REVISION = 3;

const demoStaff = () =>
  DEMO_STAFF.map((member) => ({
    ...member,
    active: true,
    passwordHash: hashPassword(SEED_DEMO_PASSWORD),
  }));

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
  staff: demoStaff(),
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
  const revision = Number(state.dataRevision ?? 0);
  if (revision >= DATA_REVISION) return state;

  const base =
    revision < 2
      ? {
          ...createSeedState(),
          staff:
            Array.isArray(state.staff) && state.staff.length > 0 ? state.staff : demoStaff(),
          settings: state.settings ?? null,
          displayCode: state.displayCode ?? null,
        }
      : state;

  const staff = Array.isArray(base.staff) ? [...base.staff] : [];
  for (const member of demoStaff()) {
    const exists = staff.some((row) => String(row?.id ?? '').toUpperCase() === member.id);
    if (!exists) staff.push(member);
  }

  return { ...base, dataRevision: DATA_REVISION, staff };
};
