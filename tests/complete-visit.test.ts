import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import express from 'express';
import { createApiRouter } from '../server/api.js';
import { createStore } from '../server/store.js';
import { createAuth, hashPassword } from '../server/auth.js';
import { createSeedState } from '../server/seed.js';
import { createAuditLog } from '../server/audit.js';

const PASSWORD = 'rahasia-uji-123';
const today = new Date().toISOString().slice(0, 10);

const bookingOf = (code: string, status = 'In Room') => ({
  code,
  name: `Pasien ${code}`,
  phone: '+628111111111',
  category: 'Kulit',
  time: '09:30',
  status,
  day: 'today',
  date: today,
  online: false,
});

let base = '';
let server: any = null;
let dir = '';
let audit: any;
const cookies = new Map<string, string>();

before(async () => {
  dir = path.join(process.cwd(), '.data', `test-complete-visit-${process.pid}-${Date.now()}`);
  await mkdir(dir, { recursive: true });

  const seed = createSeedState();
  const staff = [
    ...seed.staff,
    { id: 'AP-0001', name: 'Apoteker Uji', role: 'apoteker', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'SA-0001', name: 'Super Admin Uji', role: 'superadmin', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'DK-0001', name: 'Dokter Uji', role: 'dokter', active: true, passwordHash: hashPassword(PASSWORD) },
    { id: 'RG-0001', name: 'Register Uji', role: 'register', active: true, passwordHash: hashPassword(PASSWORD) },
  ];
  const bookings = ['DV-001', 'DV-002', 'DV-003', 'DV-004', 'DV-005', 'DV-006'].map((code) =>
    bookingOf(code),
  );

  const store = createStore({
    file: path.join(dir, 'state.json'),
    seed: () => ({ ...seed, staff, bookings }),
    logger: { warn() {} },
  });
  const auth = createAuth();
  audit = createAuditLog({ file: path.join(dir, 'audit.json'), logger: { warn() {} } });

  const app = express();
  app.use('/api', createApiRouter({ store, auth, audit }));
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
  const cached = cookies.get(staffId);
  if (cached) return cached;
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ staffId, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `login ${staffId} gagal`);
  const setCookie = res.headers.getSetCookie?.()[0] ?? res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  cookies.set(staffId, cookie);
  return cookie;
};

const complete = (code: string, cookie?: string) =>
  fetch(`${base}/bookings/${code}`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ patch: { status: 'Completed' } }),
  });

test('apoteker dapat menyelesaikan kunjungan', async () => {
  const res = await complete('DV-001', await login('AP-0001'));
  assert.equal(res.status, 200);
});

test('Super Admin dapat menyelesaikan kunjungan', async () => {
  const res = await complete('DV-002', await login('SA-0001'));
  assert.equal(res.status, 200);
});

test('dokter ditolak 403 saat menyelesaikan kunjungan', async () => {
  const res = await complete('DV-003', await login('DK-0001'));
  assert.equal(res.status, 403);
});

test('register/front desk ditolak 403 saat menyelesaikan kunjungan', async () => {
  const res = await complete('DV-004', await login('RG-0001'));
  assert.equal(res.status, 403);
});

test('tanpa sesi ditolak 401', async () => {
  const res = await complete('DV-005');
  assert.equal(res.status, 401);
});

test('tiket tidak ditemukan menghasilkan 404', async () => {
  const res = await complete('DV-999', await login('AP-0001'));
  assert.equal(res.status, 404);
});

test('POST /bookings juga menolak dokter yang menandai Completed', async () => {
  const res = await fetch(`${base}/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: await login('DK-0001') },
    body: JSON.stringify({ booking: bookingOf('DV-006', 'Completed') }),
  });
  assert.equal(res.status, 403);
});

test('log aktivitas mencatat penyelesaian kunjungan beserta pelakunya', async () => {
  const apoteker = await (async () => {
    const list = await audit.list({ limit: 50 });
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const found = list.find(
        (entry: any) =>
          entry.action === 'Selesaikan kunjungan' &&
          entry.detail?.includes('DV-001') &&
          entry.actor?.role === 'apoteker',
      );
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 50));
      list.splice(0, list.length, ...(await audit.list({ limit: 50 })));
    }
    return undefined;
  })();

  assert.ok(apoteker, 'entri audit penyelesaian kunjungan tidak ditemukan');
  assert.equal(apoteker.actor?.id, 'AP-0001');
  assert.equal(apoteker.actor?.role, 'apoteker');
  assert.ok(apoteker.at, 'timestamp audit wajib ada');
});
