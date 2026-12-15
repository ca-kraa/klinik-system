import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import express from 'express';
import { createApiRouter } from '../server/api.js';
import { createStore } from '../server/store.js';
import { createAuth, DISPLAY_COOKIE, hashPassword } from '../server/auth.js';
import { createSeedState } from '../server/seed.js';
import { isInternalRole, maskName } from '../src/lib/format.ts';

const PASSWORD = 'rahasia-uji-123';
const PATIENT_NAME = 'Nadia Putri Anggraini';
// Layar antrean memfilter booking dengan tanggal WIB (UTC+7), bukan UTC.
const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

let base = '';
let server: any = null;
let dir = '';
let auth: any;

before(async () => {
  dir = path.join(process.cwd(), '.data', `test-privacy-${process.pid}-${Date.now()}`);
  await mkdir(dir, { recursive: true });

  const seed = createSeedState();
  const staff = [
    ...seed.staff,
    { id: 'DK-0001', name: 'Dokter Uji', role: 'dokter', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'AP-0001', name: 'Apoteker Uji', role: 'apoteker', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'RG-0001', name: 'Register Uji', role: 'register', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'SA-0001', name: 'Super Admin Uji', role: 'superadmin', active: true, passwordHash: hashPassword(PASSWORD) },
  ];
  const patient = {
    rm: 'RM-081226-001',
    name: PATIENT_NAME,
    phone: '+6281234567890',
    nik: '3174010101900001',
    birthDate: '1990-01-01',
    birthPlace: 'Jakarta',
    sex: 'P',
    address: 'Jl. Uji',
    occupation: '-',
    maritalStatus: 'Menikah',
    createdAt: '2026-12-08T00:00:00.000Z',
  };
  const booking = {
    code: 'DV-001',
    rm: patient.rm,
    publicId: 'ABC123',
    name: PATIENT_NAME,
    phone: patient.phone,
    category: 'Kulit',
    time: '09:30',
    status: 'In Room',
    day: 'today',
    date: today,
    online: false,
  };

  const store = createStore({
    file: path.join(dir, 'state.json'),
    seed: () => ({
      ...seed,
      staff,
      patients: [patient],
      bookings: [booking],
      medicalRecords: {
        'DV-001': {
          chiefComplaint: 'Gatal berulang',
          primaryDiagnosis: 'Dermatitis atopik',
          diagnosisType: 'Kerja',
        },
      },
    }),
    logger: { warn() {} },
  });
  auth = createAuth();

  const app = express();
  app.use('/api', createApiRouter({ store, auth }));
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? (address as any).port : 0;
  base = `http://127.0.0.1:${port}/api`;
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const login = async (staffId: string): Promise<string> => {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ staffId, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `login ${staffId} gagal`);
  const setCookie = res.headers.getSetCookie?.()[0] ?? res.headers.get('set-cookie') ?? '';
  return setCookie.split(';')[0];
};

const stateOf = async (cookie: string) => {
  const res = await fetch(`${base}/state`, { headers: { cookie } });
  assert.equal(res.status, 200);
  return (await res.json()).state;
};

test('helper maskName tidak menyamarkan peran internal', () => {
  for (const role of [
    'superadmin',
    'admin',
    'dokter',
    'doctor',
    'apoteker',
    'apothecary',
    'kasir',
    'cashier',
    'register',
    'front_desk',
  ]) {
    assert.equal(isInternalRole(role), true, role);
    assert.equal(maskName(PATIENT_NAME, role), PATIENT_NAME, role);
  }
  assert.equal(isInternalRole(undefined), false);
  assert.ok(maskName(PATIENT_NAME).includes('*'));
  assert.ok(maskName(PATIENT_NAME, 'patient').includes('*'));
});

test('dokter menerima nama pasien dan rekam medis tanpa masking', async () => {
  const state = await stateOf(await login('DK-0001'));
  assert.equal(state.bookings[0].name, PATIENT_NAME);
  assert.equal(state.patients[0].name, PATIENT_NAME);
  assert.equal(state.patients[0].nik, '3174010101900001');
  assert.equal(state.medicalRecords['DV-001'].primaryDiagnosis, 'Dermatitis atopik');
});

test('super admin dan apoteker juga menerima nama asli', async () => {
  const adminState = await stateOf(await login('SA-0001'));
  const apotekerState = await stateOf(await login('AP-0001'));
  assert.equal(adminState.bookings[0].name, PATIENT_NAME);
  assert.equal(adminState.patients[0].name, PATIENT_NAME);
  assert.equal(apotekerState.bookings[0].name, PATIENT_NAME);
  assert.equal(apotekerState.patients[0].name, PATIENT_NAME);
});

test('layar antrean publik tetap menerima nama tersamarkan', async () => {
  const token = auth.createDisplay();
  const state = await stateOf(`${DISPLAY_COOKIE}=${token}`);
  assert.ok(state.bookings[0].name.includes('*'));
  assert.equal(state.bookings[0].name.includes(PATIENT_NAME), false);
  assert.equal('medicalRecords' in state, false);
  assert.equal('patients' in state, false);
});
