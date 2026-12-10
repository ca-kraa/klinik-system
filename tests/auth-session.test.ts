import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth } from '../server/auth.js';

const requestWith = (token: string) => ({ headers: { cookie: `dv_session=${token}` } });

test('revokeStaff mematikan sesi lain tetapi mempertahankan sesi saat ini', () => {
  const auth = createAuth();
  const current = auth.create({ id: 'SA-0001', name: 'Admin', role: 'superadmin' });
  const other = auth.create({ id: 'SA-0001', name: 'Admin', role: 'superadmin' });

  assert.ok(auth.get(requestWith(current)));
  assert.ok(auth.get(requestWith(other)));

  auth.revokeStaff('SA-0001', current);

  assert.ok(auth.get(requestWith(current)), 'sesi yang dipakai ganti password harus tetap hidup');
  assert.equal(auth.get(requestWith(other)), null, 'sesi lain harus dicabut');
});
