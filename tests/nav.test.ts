import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const source = (file: string) => readFile(path.join(process.cwd(), file), 'utf8');

test('navbar menampilkan Ubah Jadwal hanya untuk peran staf berwenang', async () => {
  const header = await source('src/components/public/react/SiteHeader.tsx');
  assert.ok(header.includes("['register', 'dokter', 'superadmin']"));
  assert.ok(header.includes('/booking/reschedule'));
  assert.ok(header.includes('aria-current'));
  assert.ok(header.includes('rescheduleActive'));

  const sidebar = await source('src/components/workspace/Sidebar.tsx');
  assert.ok(sidebar.includes("href: '/booking/reschedule'"));
  assert.ok(sidebar.includes("roles: ['register', 'dokter', 'superadmin']"));
});
