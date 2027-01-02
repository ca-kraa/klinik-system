/**
 * Full reset: wipe ALL data (transactional + master + sessions) then re-seed master data.
 *
 * Usage:
 *   npm run db:reset-all -- --force              # D1 (remote) + local dermave.db
 *   npm run db:reset-all -- --target=local       # local dermave.db only
 *   npm run db:reset-all -- --target=d1 --force  # D1 (remote) only
 *
 * Safety guard: remote D1 reset requires --force. Without it the script refuses.
 *
 * Wipe step clears every data table (preserving schema) including Staff, Services,
 * Settings, ClinicMeta, sessions, audit logs, and legacy tables. Re-seed step
 * repopulates master data (admin staff, 64 services, clinic settings) using the
 * official project seeder, so D1 and the local DB end up in sync.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const targetArg =
  [...args].find((arg) => arg.startsWith('--target='))?.split('=')[1] || 'all';
const targets = targetArg === 'all' ? ['d1', 'local'] : [targetArg];

// Every data table that must be wiped (schema is preserved).
const ALL_TABLES = [
  // Normalized production tables
  'Patients', 'Bookings', 'Prescriptions', 'Invoices', 'StockMovements',
  'MedicalRecords', 'Soap', 'RxDrafts', 'PracticeSlots', 'ClinicAudit',
  'Staff', 'Services', 'Stock', 'Catalog',
  'Settings', 'ClinicMeta', 'ClinicState', 'ClinicSettings',
  // Legacy / Prisma-style tables (if present)
  'Patient', 'PastVisit', 'Booking', 'PracticeSlot', 'StockMovement',
  'Prescription', 'PrescriptionItem', 'MedicalRecord', 'TherapyItem',
  'MedicalRecordPhoto', 'Invoice', 'InvoiceItem', 'CallEvent',
  'CallEventPatient', 'StaffSession', 'Drug', 'StockItem',
];

const buildWipeSql = () => {
  const lines = ['PRAGMA foreign_keys = OFF;'];
  for (const table of ALL_TABLES) lines.push(`DELETE FROM "${table}";`);
  lines.push(
    'DELETE FROM sqlite_sequence WHERE name IN (' +
      ALL_TABLES.map((t) => `'${t}'`).join(', ') +
      ');',
  );
  lines.push('PRAGMA foreign_keys = ON;');
  return `${lines.join('\n')}\n`;
};

const resetD1 = async () => {
  if (!force) {
    console.error('[d1] refused: add --force to reset the remote Cloudflare D1 database.');
    process.exit(1);
  }
  const { createSeedState } = await import(pathToFileURL(path.join(ROOT, 'functions', 'api', '_seed.js')).href);
  const { buildWriteStatements, statementsToSql } = await import(
    pathToFileURL(path.join(ROOT, 'server', 'normalized-tables.js')).href
  );
  const env = { SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD || 'admin' };
  const seedState = createSeedState(env);
  const seedStatements = buildWriteStatements(seedState, 1, {});
  const seedSql = statementsToSql(seedStatements);

  const sqlFile = path.join(ROOT, 'scripts', 'reset-all.sql');
  mkdirSync(path.dirname(sqlFile), { recursive: true });
  writeFileSync(sqlFile, `${buildWipeSql()}\n${seedSql}\n`, 'utf8');
  console.log(`[d1] generated SQL: ${sqlFile}`);

  const result = spawnSync(
    'cmd.exe',
    ['/c', 'npx', 'wrangler', 'd1', 'execute', 'klinik-db', '--remote', '--file', 'scripts/reset-all.sql'],
    { cwd: ROOT, stdio: 'inherit' },
  );
  if (result.status !== 0) {
    throw new Error(`wrangler d1 execute failed with exit code ${result.status}`);
  }
  console.log('[d1] reset + re-seed complete');
};

const resetLocal = async () => {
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
  const { openLocalDatabase } = await import(pathToFileURL(path.join(ROOT, 'server', 'sqlite-store.js')).href);
  const { createSeedState, migrateState } = await import(pathToFileURL(path.join(ROOT, 'server', 'seed.js')).href);

  const { db, store, close } = openLocalDatabase({ file: dbFile });
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('BEGIN');
  try {
    for (const table of ALL_TABLES) {
      const exists = db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(table);
      if (exists) db.prepare(`DELETE FROM "${table}"`).run();
    }
    const seqExists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")
      .get();
    if (seqExists) {
      db.prepare(
        `DELETE FROM sqlite_sequence WHERE name IN (${ALL_TABLES.map(() => '?').join(', ')})`,
      ).run(...ALL_TABLES);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    close();
    throw error;
  }
  // Re-run the official seeder (idempotent: seeds only because tables are now empty).
  store.init(createSeedState, migrateState);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // best effort
  }
  close();
  console.log(`[local] reset + re-seed complete: ${dbFile}`);
};

if (!force && targets.includes('d1')) {
  console.error('\nRefusing to run: remote D1 reset requires --force.');
  console.error('Re-run with: npm run db:reset-all -- --force');
  process.exit(1);
}

for (const target of targets) {
  if (target === 'd1') await resetD1();
  else if (target === 'local') await resetLocal();
  else {
    console.error(`Unknown target: ${target}`);
    process.exit(1);
  }
}
console.log('Done.');