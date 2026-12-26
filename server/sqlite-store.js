import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  SCHEMA_SQL,
  TABLE_NAMES,
  assembleState,
  buildWriteStatements,
  stableStringify,
} from './normalized-tables.js';

/**
 * Penyimpanan lokal SQLite untuk mode local-first (EXE).
 * - Tabel ClinicState: satu dokumen JSON (sama dengan D1) + versi.
 * - Tabel ClinicAudit: log audit.
 * - WAL + synchronous=NORMAL agar data tahan mati listrik.
 */
export function openLocalDatabase({ file, logger = console } = {}) {
  if (!file) throw new Error('openLocalDatabase: file wajib diisi');
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA wal_autocheckpoint = 1000;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS ClinicState (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      version INTEGER NOT NULL,
      json TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ClinicAudit (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      actor TEXT,
      action TEXT,
      detail TEXT,
      method TEXT,
      status INTEGER
    );
    CREATE INDEX IF NOT EXISTS ClinicAudit_at_idx ON ClinicAudit (at DESC);
    CREATE TABLE IF NOT EXISTS ClinicSettings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );
  `);

  const selectSetting = db.prepare('SELECT value FROM ClinicSettings WHERE key = ?');
  const upsertSetting = db.prepare(
    `INSERT INTO ClinicSettings (key, value, updatedAt)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updatedAt = excluded.updatedAt`,
  );

  // Tabel ternormalisasi (pengganti dokumen tunggal ClinicState.json).
  db.exec(SCHEMA_SQL);

  const selectState = db.prepare('SELECT version, json FROM ClinicState WHERE id = 1');

  let loaded = false;
  let state = null;
  let version = 0;
  let meta = {};

  const readTablesState = () => {
    const rowsByTable = {};
    for (const table of TABLE_NAMES) {
      rowsByTable[table] = db.prepare(`SELECT * FROM "${table}"`).all();
    }
    return assembleState(rowsByTable);
  };

  const persist = () => {
    if (state === null) return;
    const statements = buildWriteStatements(state, version, meta);
    db.exec('BEGIN');
    try {
      for (const { sql, params } of statements) db.prepare(sql).run(...params);
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Transaksi mungkin sudah dibatalkan.
      }
      throw error;
    }
  };

  const load = (seed, migrate) => {
    if (loaded) return;
    loaded = true;
    let assembled = { state: {}, version: 0 };
    try {
      assembled = readTablesState();
    } catch (error) {
      logger.warn(`[sqlite] gagal membaca tabel state: ${error.message}`);
    }
    const hasRows =
      assembled.version > 0 ||
      (assembled.state.staff?.length ?? 0) > 0 ||
      (assembled.state.services?.length ?? 0) > 0 ||
      Object.keys(assembled.state.settings ?? {}).length > 0;

    if (hasRows) {
      state = assembled.state;
      version = assembled.version || 1;
      meta = assembled.meta ?? {};
      if (typeof migrate === 'function') {
        const before = stableStringify(state);
        const next = migrate(state);
        if (stableStringify(next) !== before) {
          state = next;
          version += 1;
          persist();
        } else {
          state = next;
        }
      }
      return;
    }

    // Tabel kosong: migrasikan ClinicState.json lama, atau buat seed baru.
    let row = null;
    try {
      row = selectState.get();
    } catch (error) {
      logger.warn(`[sqlite] gagal membaca ClinicState: ${error.message}`);
    }
    if (row?.json) {
      try {
        state = JSON.parse(row.json);
        version = Number(row.version) || 0;
        meta = { legacyVersion: version };
      } catch {
        state = null;
      }
    }
    if (state === null && typeof seed === 'function') {
      state = seed();
      version = 0;
    }
    if (state !== null && typeof migrate === 'function') {
      const next = migrate(state);
      if (next !== state) state = next;
    }
    if (state !== null) {
      version = version || 1;
      persist();
    }
  };

  const store = {
    async get() {
      return { version, state };
    },
    async put(next) {
      if (!next || typeof next !== 'object' || Array.isArray(next)) {
        throw new TypeError('state harus berupa objek');
      }
      state = next;
      version += 1;
      persist();
      return { version, state };
    },
    init(seed, migrate) {
      load(seed, migrate);
    },
    getSetting(key) {
      const row = selectSetting.get(String(key));
      return row ? row.value : null;
    },
    setSetting(key, value) {
      upsertSetting.run(String(key), String(value), new Date().toISOString());
    },
    close() {
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Checkpoint gagal tidak boleh menghalangi shutdown.
      }
      try {
        db.close();
      } catch {
        // Sudah tertutup.
      }
    },
  };

  return {
    db,
    store,
    init: store.init,
    close: store.close,
    getSetting: store.getSetting,
    setSetting: store.setSetting,
  };
}

/** Audit log di tabel ClinicAudit dengan antarmuka sama seperti createAuditLog. */
export function createSqliteAudit({ db, limit = 500 } = {}) {
  if (!db) throw new Error('createSqliteAudit: db wajib diisi');
  const insert = db.prepare(
    'INSERT INTO ClinicAudit (id, at, actor, action, detail, method, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const select = db.prepare('SELECT * FROM ClinicAudit ORDER BY at DESC, rowid DESC LIMIT ?');
  const clear = db.prepare('DELETE FROM ClinicAudit');
  const prune = db.prepare(
    `DELETE FROM ClinicAudit WHERE id NOT IN (
       SELECT id FROM ClinicAudit ORDER BY at DESC, rowid DESC LIMIT ?
     )`,
  );

  const encode = (value) =>
    value != null && typeof value === 'object' ? JSON.stringify(value) : (value ?? null);
  const decode = (value) => {
    if (typeof value !== 'string' || !/^[\[{]/.test(value)) return value;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  };

  return {
    async add(entry = {}) {
      insert.run(
        entry.id ?? crypto.randomUUID(),
        entry.at ?? new Date().toISOString(),
        encode(entry.actor),
        encode(entry.action),
        encode(entry.detail),
        encode(entry.method),
        Number.isFinite(entry.status) ? entry.status : null,
      );
      prune.run(limit);
    },
    async list({ limit: count = 200 } = {}) {
      const size = Math.max(1, Math.min(limit, Number(count) || 200));
      return select.all(size).map((row) => ({
        id: row.id,
        at: row.at,
        actor: decode(row.actor),
        action: decode(row.action),
        detail: decode(row.detail),
        method: row.method,
        status: row.status,
      }));
    },
    async clear() {
      clear.run();
    },
  };
}
