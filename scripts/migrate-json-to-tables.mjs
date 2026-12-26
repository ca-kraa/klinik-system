#!/usr/bin/env node
/**
 * Migrasi data DERMA VE dari ClinicState.json ke tabel ternormalisasi (D1).
 *
 * - Default: dry-run (hanya membaca dan mencetak ringkasan, tanpa menulis).
 * - Apply: MIGRATION_MODE=apply node scripts/migrate-json-to-tables.mjs
 *          atau node scripts/migrate-json-to-tables.mjs --apply
 *
 * Aman diulang (idempoten): setiap tabel di-DELETE lalu di-INSERT ulang dari
 * state. Backup ClinicState.json disimpan di folder temp sistem sebelum menulis.
 * ClinicState tetap disimpan sebagai cadangan/rollback dan tidak dihapus.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SCHEMA_SQL,
  TABLE_NAMES,
  buildWriteStatements,
  statementsToSql,
} from '../server/normalized-tables.js';

const DB = process.env.D1_DB || 'klinik-db';
const MODE = process.argv.includes('--apply')
  ? 'apply'
  : process.env.MIGRATION_MODE || 'dry-run';

const wranglerJson = (args) => {
  const fullArgs = ['wrangler', ...args, '--json'];
  let out;
  if (process.platform === 'win32') {
    // Windows: jalankan lewat bash agar argumen SQL (spasi/tanda kutip) aman.
    const quote = (value) => `"${String(value).replace(/"/g, '\\"')}"`;
    out = execFileSync('bash', ['-lc', `npx ${fullArgs.map(quote).join(' ')}`], {
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
    });
  } else {
    out = execFileSync('npx', fullArgs, {
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
    });
  }
  const start = out.indexOf('[');
  if (start < 0) throw new Error(`Output wrangler tidak valid: ${out.slice(0, 200)}`);
  return JSON.parse(out.slice(start));
};

const d1Query = (command) => {
  const result = wranglerJson(['d1', 'execute', DB, '--remote', '--command', command]);
  return result?.[0]?.results ?? [];
};

const main = () => {
  const rows = d1Query('SELECT version, json FROM ClinicState WHERE id = 1');
  if (!rows.length) throw new Error('ClinicState tidak ditemukan.');
  const version = Number(rows[0].version) || 0;
  const raw = rows[0].json;
  const state = JSON.parse(raw);
  if (state.dataRevision === undefined) state.dataRevision = 5;

  console.log('=== Ringkasan sumber (ClinicState.json) ===');
  console.log('dataRevision:', state.dataRevision, '| versi dokumen:', version);
  const collections = [
    ['staff', 'Staff'],
    ['services', 'Services'],
    ['patients', 'Patients'],
    ['bookings', 'Bookings'],
    ['invoices', 'Invoices'],
    ['prescriptions', 'Prescriptions'],
    ['stock', 'Stock'],
    ['stockMovements', 'StockMovements'],
    ['catalog', 'Catalog'],
  ];
  for (const [key, table] of collections) {
    console.log(`  ${table}: ${Array.isArray(state[key]) ? state[key].length : 0} baris`);
  }
  console.log('  Settings:', Object.keys(state.settings ?? {}).length, 'kunci');
  console.log(
    '  Soap:',
    Object.keys(state.soap ?? {}).length,
    '| RxDrafts:',
    Object.keys(state.rxDrafts ?? {}).length,
    '| MedicalRecords:',
    Object.keys(state.medicalRecords ?? {}).length,
  );

  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const backupPath = path.join(os.tmpdir(), `state_backup_${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({ version, state }, null, 2));
  console.log('\nBackup ClinicState:', backupPath);

  if (MODE !== 'apply') {
    console.log('\nDRY RUN — tidak ada perubahan ditulis. Jalankan dengan --apply / MIGRATION_MODE=apply.');
    return;
  }

  // Tabel Staff lama (skema Prisma) kosong dan berbeda kolom: hapus sekali.
  const staffInfo = d1Query('PRAGMA table_info("Staff")').map((row) => row.name);
  const staffCount = d1Query('SELECT COUNT(*) AS c FROM "Staff"')[0]?.c ?? 0;
  const legacyStaff = staffInfo.length > 0 && !staffInfo.includes('mustChangePassword');
  let dropLegacy = '';
  if (legacyStaff) {
    if (Number(staffCount) > 0) {
      throw new Error('Tabel Staff lama berisi data; migrasi dibatalkan agar tidak kehilangan data.');
    }
    console.log('Tabel Staff lama (kosong) akan diganti dengan skema baru.');
    dropLegacy = 'DROP TABLE IF EXISTS "Staff";\n';
  }

  const statements = buildWriteStatements(state, version || 1, { legacyVersion: version });
  const sql = `${dropLegacy}${SCHEMA_SQL}\n${statementsToSql(statements)}\n`;
  const sqlPath = path.join(os.tmpdir(), `migrate-json-to-tables-${stamp}.sql`);
  fs.writeFileSync(sqlPath, sql);
  console.log('Skrip SQL:', sqlPath);

  wranglerJson(['d1', 'execute', DB, '--remote', '--file', sqlPath]);
  console.log('\nMigrasi diterapkan.');

  const counts = TABLE_NAMES.map((table) => {
    const row = d1Query(`SELECT COUNT(*) AS c FROM "${table}"`)[0] ?? {};
    return { table, count: Number(row.c) || 0 };
  });
  console.log('\n=== Jumlah baris setelah migrasi ===');
  for (const { table, count } of counts) console.log(`  ${table}: ${count}`);

  const admin = d1Query(
    "SELECT id, username, role, active, mustChangePassword FROM Staff WHERE id = 'admin'",
  )[0];
  console.log('\nAdmin:', JSON.stringify(admin ?? null));
  const activeServices = d1Query('SELECT COUNT(*) AS c FROM Services WHERE active = 1')[0];
  console.log('Layanan aktif:', Number(activeServices?.c) || 0);
};

try {
  main();
} catch (error) {
  console.error('Migrasi gagal:', error.message);
  process.exit(1);
}
