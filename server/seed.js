// State awal backend lokal.
//
// Seeder ini membuat satu akun Super Admin saat store masih kosong, sehingga
// tidak perlu lagi jalur bootstrap tanpa autentikasi di `PUT /api/state`
// (siapa pun bisa membuat admin sendiri bila state belum berisi staf).
//
// Password dibaca dari env SEED_ADMIN_PASSWORD (default: password demo) dan
// langsung disimpan sebagai hash scrypt. Staf lain dibuat Super Admin lewat UI.
import { hashPassword } from './auth.js';

export const SEED_ADMIN_ID = 'SA-0001';
export const SEED_ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'aura2026';

export const createSeedState = () => ({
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
