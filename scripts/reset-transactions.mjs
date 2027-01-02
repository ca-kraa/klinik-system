/**
 * Reset transactional/testing data while preserving master data.
 *
 * Usage:
 *   npm run db:reset-transactions -- --force
 *   npm run db:reset-transactions -- --target=local
 *   npm run db:reset-transactions -- --target=d1 --force
 *
 * Without --force, the remote D1 reset is refused.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const targetArg = [...args].find((arg) => arg.startsWith('--target='))?.split('=')[1] || 'all';
const targets = targetArg === 'all' ? ['d1', 'local'] : [targetArg];

const TRANSACTIONAL_TABLES = [
  // Normalized production tables
  'Patients',
  'Bookings',
  'Prescriptions',
  'Invoices',
  'StockMovements',
  'MedicalRecords',
  'Soap',
  'RxDrafts',
  'PracticeSlots',
  'ClinicAudit',
  // Legacy Prisma-style tables, if present
  'Patient',
  'PastVisit',
  'Booking',
  'PracticeSlot',
  'StockMovement',
  'Prescription',
  'PrescriptionItem',
  'MedicalRecord',
  'TherapyItem',
  'MedicalRecordPhoto',
  'Invoice',
  'InvoiceItem',
  'CallEvent',
  'CallEventPatient',
  'StaffSession',
];

const TRANSACTIONAL_META_KEYS = ['activeCall', 'callHistory', 'calledCodes', 'loginCodes'];

const now = new Date().toISOString();

const sqlQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;

const printPlan = () => {
  console.log('Transactional tables to clear:');
  for (const table of TRANSACTIONAL_TABLES) console.log(`  - ${table}`);
  console.log('Transactional meta keys to reset:');
  for (const key of TRANSACTIONAL_META_KEYS) console.log(`  - ${key}`);
  console.log('Preserved master data: Staff, Services, Settings, ClinicMeta version/displayCode/dataRevision, Stock, Catalog, Drug/StockItem');
};

const buildD1Sql = () => {
  const lines = [
    'PRAGMA foreign_keys = OFF;',
    ...TRANSACTIONAL_TABLES.map((table) => `DELETE FROM "${table}";`),
    'DELETE FROM "ClinicState";',
    "DELETE FROM sqlite_sequence WHERE name IN (" +
      TRANSACTIONAL_TABLES.map((table) => sqlQuote(table)).join(', ') +
      ');',
    ...TRANSACTIONAL_META_KEYS.map(
      (key) => `UPDATE "ClinicMeta" SET "value" = '${key === 'activeCall' ? 'null' : '[]'}', "updated_at" = ${sqlQuote(now)} WHERE "key" = ${sqlQuote(key)};`,
    ),
    "UPDATE \"ClinicMeta\" SET \"value\" = '\"' || (CAST(REPLACE(REPLACE(\"value\", '\"', ''), ' ', '') AS INTEGER) + 1) || '\"', \"updated_at\" = " +
      sqlQuote(now) +
      " WHERE \"key\" = 'version';",
    'PRAGMA foreign_keys = ON;',
  ];
  return `${lines.join('\n')}\n`;
};

const resetLocal = () => {
  const dataDir =
    process.env.DERMAVE_DATA_DIR ||
    (platform() === 'win32'
      ? path.join(process.env.APPDATA || homedir(), 'DermaVe', 'data')
      : path.join(ROOT, 'data'));
  const dbFile = path.join(dataDir, 'dermave.db');
  if (!existsSync(dbFile)) {
    console.log(`[local] database not found, skipped: ${dbFile}`);
    return;
  }
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('BEGIN');
  try {
    for (const table of TRANSACTIONAL_TABLES) {
      const exists = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table);
      if (exists) db.prepare(`DELETE FROM "${table}"`).run();
    }
    const clinicStateExists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ClinicState'")
      .get();
    if (clinicStateExists) db.prepare('DELETE FROM "ClinicState"').run();
    const sqliteSequenceExists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
      .get();
    if (sqliteSequenceExists) {
      db.prepare(
        `DELETE FROM sqlite_sequence WHERE name IN (${TRANSACTIONAL_TABLES.map(() => '?').join(', ')})`,
      ).run(...TRANSACTIONAL_TABLES);
    }
    for (const key of TRANSACTIONAL_META_KEYS) {
      db.prepare('UPDATE "ClinicMeta" SET "value" = ?, "updated_at" = ? WHERE "key" = ?').run(
        key === 'activeCall' ? 'null' : '[]',
        now,
        key,
      );
    }
    const versionRow = db.prepare("SELECT value FROM ClinicMeta WHERE key = 'version'").get();
    if (versionRow?.value) {
      const current = Number(JSON.parse(versionRow.value)) || 0;
      db.prepare('UPDATE "ClinicMeta" SET "value" = ?, "updated_at" = ? WHERE "key" = ?').run(
        JSON.stringify(current + 1),
        now,
        'version',
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Best effort only.
  }
  db.close();
  console.log(`[local] reset complete: ${dbFile}`);
};

const resetD1 = () => {
  if (!force) {
    console.error('[d1] refused: add --force to reset the remote Cloudflare D1 database.');
    process.exit(1);
  }
  const sqlFile = path.join(ROOT, 'scripts', 'reset-transactions.sql');
  mkdirSync(path.dirname(sqlFile), { recursive: true });
  writeFileSync(sqlFile, buildD1Sql(), 'utf8');
  console.log(`[d1] generated SQL: ${sqlFile}`);
  const result = spawnSync('cmd.exe', ['/c', 'npx', 'wrangler', 'd1', 'execute', 'klinik-db', '--remote', '--file', 'scripts/reset-transactions.sql'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`wrangler d1 execute failed with exit code ${result.status}`);
  }
  console.log('[d1] reset complete');
};

printPlan();
if (!force && targets.includes('d1')) {
  console.error('\nRefusing to run: remote D1 reset requires --force.');
  console.error('Re-run with: npm run db:reset-transactions -- --force');
  process.exit(1);
}

for (const target of targets) {
  if (target === 'd1') resetD1();
  else if (target === 'local') resetLocal();
  else {
    console.error(`Unknown target: ${target}`);
    process.exit(1);
  }
}
console.log('Done.');