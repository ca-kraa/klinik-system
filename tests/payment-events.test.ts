import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPaymentStore } from '../server/payments.js';

test('payment store menyimpan log transisi status', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dv-payments-'));
  try {
    const store = createPaymentStore({
      file: path.join(dir, 'payments.json'),
      logger: { warn() {} },
    });
    const createdAt = new Date().toISOString();
    await store.create({
      id: 'dv-trx-uji',
      invoiceId: 'INV-001',
      amount: 150000,
      status: 'pending',
      createdAt,
      events: [{ status: 'pending', at: createdAt, source: 'create' }],
    });

    const paid = await store.update('dv-trx-uji', {
      status: 'paid',
      paidAt: new Date().toISOString(),
      source: 'webhook',
    });
    assert.equal(paid?.status, 'paid');
    assert.equal(paid?.events?.length, 2);
    assert.equal(paid?.events?.[1].source, 'webhook');

    const reloaded = await createPaymentStore({
      file: path.join(dir, 'payments.json'),
      logger: { warn() {} },
    }).get('dv-trx-uji');
    assert.equal(reloaded?.events?.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
