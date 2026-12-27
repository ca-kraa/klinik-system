import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedRoute,
  readIntentFromSearch,
  validateIntent,
} from '../src/lib/deepLink.ts';

test('rute di luar whitelist ditolak', () => {
  assert.equal(isAllowedRoute('/workspace/log-transaksi'), true);
  assert.equal(isAllowedRoute('/workspace/register'), true);
  assert.equal(isAllowedRoute('/admin/secret'), false);
  assert.equal(isAllowedRoute('/api/state'), false);
  assert.equal(isAllowedRoute('http://evil.com'), false);
  assert.equal(validateIntent('/admin/secret', 'download-pdf', {}), null);
});

test('aksi dan parameter valid diteruskan', () => {
  const intent = validateIntent('/workspace/log-transaksi', 'download-pdf', {
    invoice: 'DV-INV-2026-0001',
  });
  assert.deepEqual(intent, {
    route: '/workspace/log-transaksi',
    action: 'download-pdf',
    params: { invoice: 'DV-INV-2026-0001' },
  });
});

test('aksi tak dikenal atau parameter cacat hanya menavigasi', () => {
  assert.deepEqual(validateIntent('/workspace/log-transaksi', 'hack', {}), {
    route: '/workspace/log-transaksi',
    params: {},
  });
  assert.deepEqual(
    validateIntent('/workspace/log-transaksi', 'download-pdf', { invoice: 'a/b?c=d' }),
    { route: '/workspace/log-transaksi', params: {} },
  );
  assert.deepEqual(
    validateIntent('/workspace/log-transaksi', 'download-pdf', { invoice: '' }),
    { route: '/workspace/log-transaksi', params: {} },
  );
});

test('penanda aksi di URL dibaca dan divalidasi', () => {
  const intent = readIntentFromSearch(
    '?dv_action=view-patient&dv_patientId=RM-271226-001',
    '/workspace/pasien',
  );
  assert.equal(intent?.action, 'view-patient');
  assert.deepEqual(intent?.params, { patientId: 'RM-271226-001' });

  const invalid = readIntentFromSearch('?dv_action=hack&dv_invoice=x', '/workspace/log-transaksi');
  assert.equal(invalid?.action, undefined);

  assert.equal(readIntentFromSearch('?q=abc', '/workspace/log-transaksi'), null);
});
