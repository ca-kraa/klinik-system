import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const source = (file: string) => readFile(path.join(process.cwd(), file), 'utf8');

test('Ubah Jadwal tersedia publik di navbar dan tidak lagi di menu workspace', async () => {
  const header = await source('src/components/public/react/SiteHeader.tsx');
  assert.ok(header.includes('/booking/reschedule'));
  assert.ok(header.includes('aria-current'));
  assert.ok(header.includes('rescheduleActive'));
  assert.ok(header.includes('/booking/resep'));
  assert.ok(header.includes('rxActive'));
  assert.ok(!header.includes('RESCHEDULE_ROLES'));
  assert.ok(!header.includes('$sessionId'));

  const sidebar = await source('src/components/workspace/Sidebar.tsx');
  assert.ok(!sidebar.includes("href: '/booking/reschedule'"));
  assert.ok(!sidebar.includes("key: 'reschedule'"));
});
