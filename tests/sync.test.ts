import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const source = (file: string) => readFile(path.join(process.cwd(), file), 'utf8');

test('sync tidak lagi memakai polling 1,5 detik', async () => {
  const sync = await source('src/lib/sync.ts');
  assert.equal(sync.includes('POLL_INTERVAL_MS'), false);
  assert.equal(sync.includes('setInterval'), false);
  // Aplikasi desktop memakai poll cadangan 25 detik saat jendela aktif.
  // (60_000 hanya dipakai sebagai MAX_BACKOFF_MS.)
  assert.ok(sync.includes('SAFETY_POLL_MS = 25_000'));
  assert.ok(sync.includes('visibilitychange'));
  assert.ok(sync.includes('__syncMetrics'));
  assert.ok(sync.includes('MIN_PUSH_INTERVAL_MS'));
  assert.ok(sync.includes('queuedPush'));
});
