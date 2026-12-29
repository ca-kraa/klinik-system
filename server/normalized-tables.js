/**
 * Lapisan tabel ternormalisasi untuk DERMA VE.
 *
 * Semua koleksi state praktik (staff, layanan, pasien, booking, resep, tagihan,
 * stok, pengaturan, dll.) disimpan sebagai baris di tabel SQLite/D1, bukan lagi
 * satu dokumen JSON di ClinicState. Modul ini murni (tanpa dependensi Node)
 * supaya bisa dipakai oleh Pages Functions (D1) dan server lokal (node:sqlite).
 *
 * Bentuk state di memori tetap sama seperti kontrak API/frontend. Adapter
 * masing-masing backend hanya perlu:
 *   - menjalankan SCHEMA_SQL,
 *   - memilih semua baris dari TABLE_NAMES lalu memanggil assembleState(),
 *   - memanggil buildWriteStatements() lalu mengeksekusi statements.
 */

const f = (column, key, type = 'text', opts = {}) => ({ column, key, type, ...opts });

export const DATA_TABLES = [
  {
    key: 'staff',
    table: 'Staff',
    mode: 'list',
    fields: [
      f('id', 'id'),
      f('username', 'username'),
      f('uuid', 'uuid'),
      f('name', 'name'),
      f('role', 'role'),
      f('passwordHash', 'passwordHash'),
      f('active', 'active', 'bool'),
      f('mustChangePassword', 'mustChangePassword', 'bool'),
      f('avatarUrl', 'avatarUrl'),
      f('createdAt', 'createdAt'),
      f('updatedAt', 'updatedAt'),
    ],
  },
  {
    key: 'services',
    table: 'Services',
    mode: 'list',
    fields: [
      f('id', 'id'),
      f('name', 'name'),
      f('category', 'category'),
      f('price', 'price', 'int'),
      f('note', 'note'),
      f('handled_by', 'handledBy'),
      f('active', 'active', 'bool'),
      f('deleted_at', 'deletedAt'),
      f('deleted_by', 'deletedBy'),
      f('deleted_reason', 'deletedReason'),
      f('created_at', 'createdAt'),
      f('updated_at', 'updatedAt'),
    ],
  },
  {
    key: 'patients',
    table: 'Patients',
    mode: 'list',
    fields: [
      f('rm', 'rm'),
      f('person_id', 'personId'),
      f('name', 'name'),
      f('birth_place', 'birthPlace'),
      f('birth_date', 'birthDate'),
      f('sex', 'sex'),
      f('phone', 'phone'),
      f('nik', 'nik'),
      f('address', 'address'),
      f('occupation', 'occupation'),
      f('marital_status', 'maritalStatus'),
      f('member_no', 'memberNo'),
      f('deleted_at', 'deletedAt'),
      f('deleted_by', 'deletedBy'),
      f('deleted_reason', 'deletedReason'),
      f('created_at', 'createdAt'),
      f('updated_at', 'updatedAt'),
    ],
  },
  {
    key: 'bookings',
    table: 'Bookings',
    mode: 'list',
    fields: [
      f('code', 'code'),
      f('public_id', 'publicId'),
      f('rm', 'rm'),
      f('member_no', 'memberNo'),
      f('therapist_id', 'therapistId'),
      f('therapist_name', 'therapistName'),
      f('therapist_started_at', 'therapistStartedAt'),
      f('therapist_completed_at', 'therapistCompletedAt'),
      f('name', 'name'),
      f('phone', 'phone'),
      f('category', 'category'),
      f('time', 'time'),
      f('status', 'status'),
      f('day', 'day'),
      f('date', 'date'),
      f('online', 'online', 'bool'),
      f('created_at', 'createdAt'),
      f('created_by', 'createdBy'),
      f('verified_at', 'verifiedAt'),
      f('verified_by', 'verifiedBy'),
      f('dob', 'dob'),
      f('nik', 'nik'),
      f('gender', 'gender'),
      f('age', 'age', 'int'),
      f('fitzpatrick', 'fitzpatrick'),
      f('allergies', 'allergies', 'json'),
      f('concern', 'concern'),
      f('history', 'history', 'json'),
      f('profile_incomplete', 'profileIncomplete', 'bool'),
      f('consultation_done', 'consultationDone', 'bool'),
      f('needs_prescription', 'needsPrescription', 'bool'),
      f('prescription_verified', 'prescriptionVerified', 'bool'),
      f('service_id', 'serviceId'),
      f('service_name', 'serviceName'),
      f('handled_by', 'handledBy'),
      f('reschedule_count', 'rescheduleCount', 'int'),
      f('rescheduled_at', 'rescheduledAt'),
      f('prescription', 'prescription', 'json'),
    ],
  },
  {
    key: 'prescriptions',
    table: 'Prescriptions',
    mode: 'list',
    fields: [
      f('id', 'id'),
      f('code', 'code'),
      f('patient', 'patient'),
      f('doctor', 'doctor'),
      f('status', 'status'),
      f('type', 'type'),
      f('arrival', 'arrival'),
      f('notes', 'notes'),
      f('batch_verified', 'batchVerified', 'bool'),
      f('expiry_date', 'expiryDate'),
      f('checked', 'checked', 'json'),
      f('called_at', 'calledAt'),
      f('items', 'items', 'json'),
    ],
  },
  {
    key: 'invoices',
    table: 'Invoices',
    mode: 'list',
    fields: [
      f('id', 'id'),
      f('invoice_no', 'invoiceNo'),
      f('code', 'code'),
      f('patient', 'patient'),
      f('items', 'items', 'json'),
      f('stage', 'stage'),
      f('status', 'status'),
      f('method', 'method'),
      f('tendered', 'tendered', 'int'),
      f('total', 'total', 'int'),
      f('discount_applied', 'discountApplied', 'bool'),
      f('discount_percent', 'discountPercent', 'real'),
      f('discount_type', 'discountType'),
      f('discount_value', 'discountValue', 'int'),
      f('discount_amount', 'discountAmount', 'int'),
      f('paid_at', 'paidAt'),
      f('transaction_id', 'transactionId'),
      f('cashier', 'cashier'),
      f('therapist_id', 'therapistId'),
      f('therapist_name', 'therapistName'),
      f('edc_reference', 'edcReference'),
      f('payment_reference', 'paymentReference'),
    ],
  },
  {
    key: 'stock',
    table: 'Stock',
    mode: 'list',
    fields: [
      f('name', 'name'),
      f('code', 'code'),
      f('count', 'count', 'int', { nullable: true }),
      f('unit', 'unit'),
      f('deleted_at', 'deletedAt'),
      f('deleted_by', 'deletedBy'),
      f('deleted_reason', 'deletedReason'),
    ],
  },
  {
    key: 'stockMovements',
    table: 'StockMovements',
    mode: 'list',
    fields: [
      f('id', 'id'),
      f('medicine_id', 'medicineId'),
      f('medicine_name', 'medicineName'),
      f('date', 'date'),
      f('reference_id', 'referenceId'),
      f('patient_id', 'patientId'),
      f('patient_name', 'patientName'),
      f('in_qty', 'inQty', 'int'),
      f('out_qty', 'outQty', 'int'),
      f('remaining_stock', 'remainingStock', 'int', { nullable: true }),
      f('batch_no', 'batchNo'),
      f('staff_id', 'staffId'),
      f('staff_name', 'staffName'),
      f('note', 'note'),
    ],
  },
  {
    key: 'catalog',
    table: 'Catalog',
    mode: 'list',
    fields: [
      f('name', 'name'),
      f('code', 'code'),
      f('route', 'route'),
      f('dosage', 'dosage'),
      f('application', 'application'),
      f('price', 'price', 'int'),
      f('deleted_at', 'deletedAt'),
      f('deleted_by', 'deletedBy'),
    ],
  },
  {
    key: 'soap',
    table: 'Soap',
    mode: 'map-fields',
    fields: [
      f('booking_code', '__pk'),
      f('s', 's'),
      f('o', 'o'),
      f('a', 'a'),
      f('p', 'p'),
    ],
  },
  {
    key: 'rxDrafts',
    table: 'RxDrafts',
    mode: 'map-json',
    fields: [f('booking_code', '__pk'), f('items', '__value', 'json')],
  },
  {
    key: 'medicalRecords',
    table: 'MedicalRecords',
    mode: 'map-json',
    fields: [f('booking_code', '__pk'), f('data', '__value', 'json')],
  },
];

const META_KEYS = ['dataRevision', 'displayCode', 'activeCall', 'callHistory', 'calledCodes', '__keys'];

export const TABLE_NAMES = [
  ...DATA_TABLES.map((spec) => spec.table),
  'PracticeSlots',
  'Settings',
  'ClinicMeta',
];

const SQL_TYPE = { text: 'TEXT', int: 'INTEGER', real: 'REAL', bool: 'INTEGER', json: 'TEXT' };

const tableDdl = (spec) => {
  const columns = spec.fields.map((field, index) => {
    const base = `"${field.column}" ${SQL_TYPE[field.type] ?? 'TEXT'}`;
    return index === 0 ? `${base} NOT NULL PRIMARY KEY` : base;
  });
  if (spec.mode === 'list') columns.push('"extra" TEXT');
  return `CREATE TABLE IF NOT EXISTS "${spec.table}" (\n  ${columns.join(',\n  ')}\n);`;
};

const extraDdl = [
  `CREATE TABLE IF NOT EXISTS "PracticeSlots" (
  "date" TEXT NOT NULL,
  "time" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'available',
  PRIMARY KEY ("date", "time")
);`,
  `CREATE TABLE IF NOT EXISTS "Settings" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT NOT NULL,
  "updated_at" TEXT
);`,
  `CREATE TABLE IF NOT EXISTS "ClinicMeta" (
  "key" TEXT NOT NULL PRIMARY KEY,
  "value" TEXT,
  "updated_at" TEXT
);`,
];

/** JSON stabil (urutan kunci diabaikan) untuk membandingkan state sebelum/sesudah migrasi. */
export function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export const SCHEMA_SQL = [
  ...DATA_TABLES.map(tableDdl),
  ...extraDdl,
  'CREATE INDEX IF NOT EXISTS "Services_active_idx" ON "Services" ("active");',
  'CREATE INDEX IF NOT EXISTS "Patients_phone_idx" ON "Patients" ("phone");',
  'CREATE INDEX IF NOT EXISTS "Patients_nik_idx" ON "Patients" ("nik");',
  'CREATE INDEX IF NOT EXISTS "Bookings_date_time_idx" ON "Bookings" ("date", "time");',
  'CREATE INDEX IF NOT EXISTS "Invoices_status_idx" ON "Invoices" ("status");',
].join('\n');

const encode = (field, value) => {
  if (value === undefined || value === null) return null;
  switch (field.type) {
    case 'bool':
      return value ? 1 : 0;
    case 'int': {
      const number = Number(value);
      return Number.isFinite(number) ? Math.trunc(number) : null;
    }
    case 'real': {
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }
    case 'json':
      return JSON.stringify(value);
    default:
      return typeof value === 'string' ? value : String(value);
  }
};

const decode = (field, raw) => {
  switch (field.type) {
    case 'bool':
      return raw === 1 || raw === true || raw === '1' || raw === 'true';
    case 'int':
      return Number(raw);
    case 'real':
      return Number(raw);
    case 'json':
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    default:
      return String(raw);
  }
};

const objectToRow = (spec, object) => {
  const source = object && typeof object === 'object' ? object : {};
  const row = {};
  for (const field of spec.fields) row[field.column] = encode(field, source[field.key]);
  const known = new Set(spec.fields.map((field) => field.key));
  const extra = {};
  for (const [key, value] of Object.entries(source)) {
    if (!known.has(key) && value !== undefined) extra[key] = value;
  }
  row.extra = Object.keys(extra).length ? JSON.stringify(extra) : null;
  return row;
};

const rowToObject = (spec, row, skipFirst = false) => {
  const object = {};
  if (row.extra) {
    try {
      Object.assign(object, JSON.parse(row.extra));
    } catch {
      // Abaikan kolom extra yang rusak.
    }
  }
  spec.fields.forEach((field, index) => {
    if (skipFirst && index === 0) return;
    const raw = row[field.column];
    if (raw === null || raw === undefined) {
      if (field.type === 'json' || field.nullable) object[field.key] = null;
      return;
    }
    object[field.key] = decode(field, raw);
  });
  return object;
};

const insertStatement = (table, columns, params) => ({
  sql: `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(', ')}) VALUES (${columns
    .map(() => '?')
    .join(', ')})`,
  params,
});

const upsertMetaStatement = (params) => ({
  sql: `INSERT INTO "ClinicMeta" ("key", "value", "updated_at") VALUES (?, ?, ?) ON CONFLICT("key") DO UPDATE SET "value" = excluded."value", "updated_at" = excluded."updated_at"`,
  params,
});

/** Susun state dari baris tabel (rowsByTable: nama tabel -> array baris). */
export function assembleState(rowsByTable) {
  const state = {};
  for (const spec of DATA_TABLES) {
    const rows = rowsByTable[spec.table] ?? [];
    if (spec.mode === 'list') {
      state[spec.key] = rows.map((row) => rowToObject(spec, row));
    } else if (spec.mode === 'map-fields') {
      const map = {};
      for (const row of rows) {
        const key = row[spec.fields[0].column];
        if (key === null || key === undefined) continue;
        map[String(key)] = rowToObject(spec, row, true);
      }
      state[spec.key] = map;
    } else if (spec.mode === 'map-json') {
      const map = {};
      const valueField = spec.fields[1];
      for (const row of rows) {
        const key = row[spec.fields[0].column];
        if (key === null || key === undefined) continue;
        const raw = row[valueField.column];
        map[String(key)] = raw === null || raw === undefined ? null : decode(valueField, raw);
      }
      state[spec.key] = map;
    }
  }

  const defaultDosages = (unit) => {
    const value = String(unit ?? '').trim().toLowerCase();
    if (value === 'tube' || value === 'botol') return ['Oles 2x sehari', 'Oles malam hari', 'Oles tipis'];
    if (value === 'tablet' || value === 'kapsul') return ['1x sehari', '2x sehari', '3x sehari', '1x malam'];
    return ['1x sehari', '2x sehari', '3x sehari'];
  };
  state.stock = (state.stock ?? []).map((item) => {
    const unit = String(item.unit ?? '').trim() || 'pcs';
    return {
      ...item,
      unit,
      dosageOptions:
        Array.isArray(item.dosageOptions) && item.dosageOptions.length
          ? item.dosageOptions
          : defaultDosages(unit),
      isCompound: item.isCompound === true,
      compoundIngredients: Array.isArray(item.compoundIngredients) ? item.compoundIngredients : [],
    };
  });

  const slots = {};
  for (const row of rowsByTable.PracticeSlots ?? []) {
    const date = String(row.date ?? '');
    if (!date) continue;
    if (!slots[date]) slots[date] = {};
    slots[date][String(row.time ?? '')] = String(row.state ?? 'available');
  }
  state.slots = slots;

  const settings = {};
  let hasSettings = false;
  for (const row of rowsByTable.Settings ?? []) {
    hasSettings = true;
    try {
      settings[row.key] = JSON.parse(row.value);
    } catch {
      settings[row.key] = row.value;
    }
  }
  if (hasSettings) state.settings = settings;

  let version = 0;
  const meta = {};
  for (const row of rowsByTable.ClinicMeta ?? []) {
    if (row.key === 'version') {
      try {
        version = Number(JSON.parse(row.value)) || 0;
      } catch {
        version = Number(row.value) || 0;
      }
      continue;
    }
    if (row.key === 'legacyVersion') {
      try {
        meta.legacyVersion = Number(JSON.parse(row.value)) || 0;
      } catch {
        meta.legacyVersion = Number(row.value) || 0;
      }
      continue;
    }
    try {
      state[row.key] = JSON.parse(row.value);
    } catch {
      state[row.key] = row.value;
    }
  }
  return { state, version, meta };
}

/** Buat semua statement DELETE + INSERT untuk menulis state ke tabel. */
export function buildWriteStatements(state, version, meta = {}) {
  const statements = [];
  const source = state && typeof state === 'object' ? state : {};
  const now = new Date().toISOString();

  for (const spec of DATA_TABLES) {
    statements.push({ sql: `DELETE FROM "${spec.table}"`, params: [] });
    if (spec.mode === 'list') {
      const items = Array.isArray(source[spec.key]) ? source[spec.key] : [];
      for (const item of items) {
        const row = objectToRow(spec, item);
        statements.push(insertStatement(spec.table, Object.keys(row), Object.values(row)));
      }
    } else {
      const entries =
        source[spec.key] && typeof source[spec.key] === 'object' && !Array.isArray(source[spec.key])
          ? Object.entries(source[spec.key])
          : [];
      for (const [key, value] of entries) {
        const row = {};
        if (spec.mode === 'map-fields') {
          row[spec.fields[0].column] = encode(spec.fields[0], key);
          for (const field of spec.fields.slice(1)) row[field.column] = encode(field, value?.[field.key]);
        } else {
          row[spec.fields[0].column] = encode(spec.fields[0], key);
          row[spec.fields[1].column] = encode(spec.fields[1], value);
        }
        statements.push(insertStatement(spec.table, Object.keys(row), Object.values(row)));
      }
    }
  }

  statements.push({ sql: 'DELETE FROM "PracticeSlots"', params: [] });
  const slots = source.slots && typeof source.slots === 'object' ? source.slots : {};
  for (const [date, times] of Object.entries(slots)) {
    if (!times || typeof times !== 'object') continue;
    for (const [time, value] of Object.entries(times)) {
      const stateValue =
        typeof value === 'string'
          ? value
          : value && typeof value === 'object' && typeof value.state === 'string'
            ? value.state
            : 'available';
      statements.push(insertStatement('PracticeSlots', ['date', 'time', 'state'], [String(date), String(time), stateValue]));
    }
  }

  statements.push({ sql: 'DELETE FROM "Settings"', params: [] });
  const settings =
    source.settings && typeof source.settings === 'object' && !Array.isArray(source.settings)
      ? source.settings
      : {};
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) continue;
    statements.push(insertStatement('Settings', ['key', 'value', 'updated_at'], [key, JSON.stringify(value), now]));
  }

  statements.push({ sql: "DELETE FROM \"ClinicMeta\" WHERE \"key\" <> 'legacyVersion'", params: [] });
  statements.push(upsertMetaStatement(['version', JSON.stringify(Number(version) || 0), now]));
  for (const key of META_KEYS) {
    if (source[key] === undefined) continue;
    statements.push(upsertMetaStatement([key, JSON.stringify(source[key]), now]));
  }
  if (meta && meta.legacyVersion !== undefined) {
    statements.push(
      upsertMetaStatement([
        'legacyVersion',
        JSON.stringify(Number(meta.legacyVersion) || 0),
        now,
      ]),
    );
  }

  return statements;
}

const sqlLiteral = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${String(value).replace(/'/g, "''")}'`;
};

/** Render statements menjadi skrip SQL (dipakai skrip migrasi D1). */
export function statementsToSql(statements) {
  return statements
    .map(({ sql, params }) => {
      let index = 0;
      return `${sql.replace(/\?/g, () => sqlLiteral(params[index++]))};`;
    })
    .join('\n');
}
