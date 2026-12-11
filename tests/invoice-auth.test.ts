import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import express from 'express';
import { createApiRouter } from '../server/api.js';
import { createStore } from '../server/store.js';
import { createAuth, hashPassword } from '../server/auth.js';
import { createSeedState } from '../server/seed.js';

const PASSWORD = 'rahasia-uji-123';

const invoice = {
  id: 'INV-001',
  invoiceNo: 'INV-001',
  code: 'DV-001',
  patient: 'Pasien Uji',
  items: [{ label: 'Konsultasi', qty: 1, unit: 150000 }],
  stage: 'Ready',
  status: 'Open',
};

const invoiceB = {
  id: 'INV-003',
  invoiceNo: 'INV-003',
  code: 'DV-003',
  patient: 'Pasien Uji',
  items: [{ label: 'Tindakan', qty: 1, unit: 200000 }],
  stage: 'Ready',
  status: 'Open',
};

const patient = {
  rm: 'RM-111226-001',
  name: 'Pasien Data',
  birthPlace: 'Jakarta',
  birthDate: '1990-01-01',
  sex: 'P',
  phone: '+6281234567890',
  nik: '',
  address: 'Alamat lama',
  occupation: '',
  maritalStatus: '',
  createdAt: '2026-12-11T00:00:00.000Z',
};

let base = '';
let server: any = null;
let dir = '';
const cookies = new Map<string, string>();

before(async () => {
  dir = path.join(process.cwd(), '.data', `test-invoice-auth-${process.pid}-${Date.now()}`);
  await mkdir(dir, { recursive: true });

  const seed = createSeedState();
  const staff = [
    { id: 'RG-0001', name: 'Register Uji', role: 'register', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'DK-0001', name: 'Dokter Uji', role: 'dokter', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'AP-0001', name: 'Apoteker Uji', role: 'apoteker', active: true, passwordHash: hashPassword(PASSWORD) },
  ];
  const store = createStore({
    file: path.join(dir, 'state.json'),
    seed: () => ({ ...seed, staff, invoices: [invoice, invoiceB], patients: [patient] }),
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

const login = async (staffId: string): Promise<string> => {
  const cached = cookies.get(staffId);
  if (cached) return cached;
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ staffId, password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.getSetCookie?.()[0] ?? res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  cookies.set(staffId, cookie);
  return cookie;
};

test('dokter hanya dapat membuat tagihan terbuka dan menambah item layanan', async () => {
  const cookie = await login('DK-0001');

  const created = await fetch(`${base}/invoices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ invoice: { ...invoice, id: 'INV-002', status: 'Paid' } }),
  });
  assert.equal(created.status, 201);
  const createdData = await created.json();
  assert.equal(createdData.invoice.status, 'Open');
  assert.equal(createdData.invoice.stage, 'Waiting Pharmacy');

  const patched = await fetch(`${base}/invoices/INV-001`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ patch: { status: 'Paid', total: 0 } }),
  });
  assert.equal(patched.status, 400);

  const added = await fetch(`${base}/invoices/INV-001`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      patch: { items: [...invoice.items, { label: 'Facial Glow', qty: 1, unit: 125000 }] },
    }),
  });
  assert.equal(added.status, 200);
  const addedData = await added.json();
  assert.equal(addedData.invoice.items.length, 2);
  assert.equal(addedData.invoice.status, 'Open');

  const list = await fetch(`${base}/invoices`, { headers: { cookie } });
  assert.equal(list.status, 200);
  const data = await list.json();
  assert.equal(data.items.find((row: { id: string }) => row.id === 'INV-001').status, 'Open');
});

test('dokter dapat menambah layanan katalog, apoteker hanya membaca', async () => {
  const doctor = await login('DK-0001');
  const created = await fetch(`${base}/services`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: doctor },
    body: JSON.stringify({
      service: {
        id: 'svc-uji',
        name: 'Facial Uji',
        category: 'Perawatan Uji',
        price: 125000,
      },
    }),
  });
  assert.equal(created.status, 201);

  const pharmacist = await login('AP-0001');
  const forbidden = await fetch(`${base}/services`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: pharmacist },
    body: JSON.stringify({
      service: { id: 'svc-tolak', name: 'Tidak Boleh', category: 'Uji', price: 1000 },
    }),
  });
  assert.equal(forbidden.status, 403);

  const list = await fetch(`${base}/services`, { headers: { cookie: pharmacist } });
  assert.equal(list.status, 200);
  const data = await list.json();
  assert.equal(data.items.some((row: { id: string }) => row.id === 'svc-uji'), true);
});

test('front desk dan dokter dapat mengedit identitas pasien', async () => {
  const register = await login('RG-0001');
  const editedByRegister = await fetch(`${base}/patients/${patient.rm}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: register },
    body: JSON.stringify({ patch: { address: 'Alamat baru' } }),
  });
  assert.equal(editedByRegister.status, 200);

  const doctor = await login('DK-0001');
  const editedByDoctor = await fetch(`${base}/patients/${patient.rm}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie: doctor },
    body: JSON.stringify({ patch: { occupation: 'Karyawan' } }),
  });
  assert.equal(editedByDoctor.status, 200);
  const data = await editedByDoctor.json();
  assert.equal(data.patient.address, 'Alamat baru');
  assert.equal(data.patient.occupation, 'Karyawan');
});

test('apoteker tetap dapat memproses pembayaran', async () => {
  const cookie = await login('AP-0001');
  const paid = await fetch(`${base}/invoices/INV-001/pay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      payment: { status: 'Paid', total: 150000, method: 'Cash (Tunai)', tendered: 150000 },
    }),
  });
  assert.equal(paid.status, 200);
  const data = await paid.json();
  assert.equal(data.invoice.status, 'Paid');
});

test('pembayaran menolak nominal berlebih dan tidak bisa menimpa identitas tagihan', async () => {
  const cookie = await login('AP-0001');
  const overpaid = await fetch(`${base}/invoices/INV-003/pay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      payment: { status: 'Paid', total: 999999, method: 'Cash (Tunai)', tendered: 999999 },
    }),
  });
  assert.equal(overpaid.status, 400);

  const unknownMethod = await fetch(`${base}/invoices/INV-003/pay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ payment: { status: 'Paid', total: 200000, method: 'Bank Transfer' } }),
  });
  assert.equal(unknownMethod.status, 400);

  const tampered = await fetch(`${base}/invoices/INV-003/pay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      payment: {
        status: 'Paid',
        total: 200000,
        tendered: 200000,
        method: 'Cash (Tunai)',
        patient: 'Nama Palsu',
        items: [],
      },
    }),
  });
  assert.equal(tampered.status, 200);
  const data = await tampered.json();
  assert.equal(data.invoice.patient, 'Pasien Uji');
  assert.equal(data.invoice.items.length, 1);
  assert.equal(data.invoice.status, 'Paid');
});
