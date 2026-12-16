import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile, rm } from 'node:fs/promises';
import express from 'express';
import { createApiRouter } from '../server/api.js';
import { createStore } from '../server/store.js';
import { createAuth } from '../server/auth.js';
import { createSeedState } from '../server/seed.js';

const PATIENT = {
  rm: 'RM-081226-001',
  name: 'Sari Wulandari',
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

let base = '';
let server: any = null;
let dir = '';

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

before(async () => {
  dir = path.join(process.cwd(), '.data', `test-booking-lookup-${process.pid}-${Date.now()}`);
  await mkdir(dir, { recursive: true });

  const state = createSeedState();
  const store = createStore({
    file: path.join(dir, 'state.json'),
    seed: () => ({ ...state, patients: [PATIENT] }),
    logger: { warn() {} },
  });

  const app = express();
  app.use('/api', createApiRouter({ store, auth: createAuth() }));
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? (address as any).port : 0;
  base = `http://127.0.0.1:${port}/api`;
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
  await rm(dir, { recursive: true, force: true });
});

const lookup = (body: Record<string, unknown>) =>
  fetch(`${base}/booking/lookup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

test('lookup No. HP + tanggal lahir benar mengembalikan data tersamarkan dan token', async () => {
  const res = await lookup({
    identifierType: 'phone',
    identifier: '0812-3456-7890',
    dateOfBirth: '1990-01-01',
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.found, true);
  assert.ok(data.token);
  assert.ok(data.patient.name.includes('*'));
  assert.ok(data.patient.rm.includes('*'));
  assert.equal(JSON.stringify(data).includes(PATIENT.phone), false);
  assert.equal(JSON.stringify(data).includes(PATIENT.rm), false);
});

test('lookup No. HP dengan tanggal lahir salah gagal generik', async () => {
  const res = await lookup({
    identifierType: 'phone',
    identifier: '+6281234567890',
    dateOfBirth: '1991-02-02',
  });
  assert.equal(res.status, 404);
  const data = await res.json();
  assert.equal(data.error.message, 'Data tidak ditemukan atau tanggal lahir tidak sesuai.');
});

test('lookup NIK + tanggal lahir benar berhasil', async () => {
  const res = await lookup({
    identifierType: 'nik',
    identifier: PATIENT.nik,
    dateOfBirth: '1990-01-01',
  });
  assert.equal(res.status, 200);
});

test('lookup No. RM wajib tanggal lahir; tanggal salah gagal generik', async () => {
  const withoutDob = await lookup({ identifierType: 'rm', identifier: '081226001' });
  assert.equal(withoutDob.status, 200);
  const withoutDobData = await withoutDob.json();
  assert.equal(withoutDobData.requiresDob, true);
  assert.equal(withoutDobData.found, undefined);

  const ok = await lookup({
    identifierType: 'rm',
    identifier: '081226001',
    dateOfBirth: '1990-01-01',
  });
  assert.equal(ok.status, 200);

  const wrong = await lookup({
    identifierType: 'rm',
    identifier: 'RM-081226-001',
    dateOfBirth: '1991-02-02',
  });
  assert.equal(wrong.status, 404);
});

test('format identitas tidak valid ditolak 400', async () => {
  const res = await lookup({ identifierType: 'nik', identifier: '123', dateOfBirth: '1990-01-01' });
  assert.equal(res.status, 400);
});

test('rate limit 5 percobaan per IP + identifier menghasilkan 429', async () => {
  let last = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await lookup({
      identifierType: 'phone',
      identifier: '+6289999999999',
      dateOfBirth: '1990-01-01',
    });
    last = res.status;
  }
  assert.equal(last, 429);
});

test('form booking memakai lookup No. HP/NIK/No. RM dan tanggal lahir', async () => {
  const form = await readFile(
    path.join(process.cwd(), 'src/components/booking/react/PatientForm.tsx'),
    'utf8',
  );
  assert.ok(form.includes("value: 'phone'"));
  assert.ok(form.includes("value: 'nik'"));
  assert.ok(form.includes("value: 'rm'"));
  assert.ok(form.includes('type="date"'));
  assert.ok(form.includes('patientToken'));

  const api = await readFile(path.join(process.cwd(), 'src/lib/api.ts'), 'utf8');
  assert.ok(api.includes('/booking/lookup'));
  assert.equal(api.includes('/public/patients/lookup'), false);
});

test('booking pasien lama memakai token dan menolak token tanpa verifikasi', async () => {
  const verified = await lookup({
    identifierType: 'rm',
    identifier: 'RM-081226-001',
    dateOfBirth: '1990-01-01',
  });
  assert.equal(verified.status, 200);
  const { token } = await verified.json();

  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  while (tomorrow.getUTCDay() === 0) tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

  const body = {
    name: '',
    phone: '',
    patientToken: token,
    category: 'Kulit',
    concern: 'Kontrol',
    date: isoDate(tomorrow),
    time: '09:30',
  };
  const created = await fetch(`${base}/public/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(created.status, 201);
  const data = await created.json();
  assert.equal(data.booking.rm, PATIENT.rm);

  const withoutToken = await fetch(`${base}/public/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, patientToken: undefined, rm: PATIENT.rm }),
  });
  assert.equal(withoutToken.status, 422);

  const tampered = await fetch(`${base}/public/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, patientToken: `${token}x` }),
  });
  assert.equal(tampered.status, 422);
});
