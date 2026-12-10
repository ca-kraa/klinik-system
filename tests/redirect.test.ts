import test from 'node:test';
import assert from 'node:assert/strict';
import { safeNextPath } from '../src/lib/safeRedirect.ts';

const origin = 'https://klinik.example';

test('redirect internal dipertahankan', () => {
  assert.equal(safeNextPath('/workspace/register?x=1', origin), '/workspace/register?x=1');
  assert.equal(safeNextPath('/staff-portal/ganti-password', origin), '/staff-portal/ganti-password');
});

test('open redirect absolut, protocol-relative, dan backslash ditolak', () => {
  assert.equal(safeNextPath('https://evil.example', origin), null);
  assert.equal(safeNextPath('//evil.example', origin), null);
  assert.equal(safeNextPath('/\\evil.example', origin), null);
  assert.equal(safeNextPath('/%5Cevil.example', origin), null);
  assert.equal(safeNextPath('javascript:alert(1)', origin), null);
  assert.equal(safeNextPath(null, origin), null);
});
