#!/usr/bin/env node

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { normalizePhone } from '../server/phone.js';

const file = process.argv[2] ?? '.data/clinic-state.json';
if (!existsSync(file)) {
  console.error(`State tidak ditemukan: ${file}`);
  process.exit(1);
}

const parsed = JSON.parse(readFileSync(file, 'utf8'));


const wrapped = Boolean(parsed && typeof parsed.state === 'object' && parsed.state !== null);
const state = wrapped ? parsed.state : parsed;
const skipped = [];
const duplicates = new Map();

const migrate = (rows, labelOf, trackDuplicates = false) => {
  let changed = 0;
  const next = rows.map((row) => {
    if (!row?.phone) return row;
    const normalized = normalizePhone(row.phone);
    if (!normalized) {
      skipped.push(labelOf(row));
      return row;
    }
    if (trackDuplicates) {
      duplicates.set(normalized, (duplicates.get(normalized) ?? 0) + 1);
    }
    if (normalized === row.phone) return row;
    changed += 1;
    return { ...row, phone: normalized };
  });
  return { next, changed };
};

const patients = migrate(state.patients ?? [], (row) => `pasien ${row.rm ?? '-'}`, true);
const bookings = migrate(state.bookings ?? [], (row) => `booking ${row.code ?? '-'}`);
const duplicateKeys = [...duplicates.entries()].filter(([, count]) => count > 1);

const nextState = { ...state, patients: patients.next, bookings: bookings.next };
writeFileSync(
  file,
  JSON.stringify(wrapped ? { ...parsed, state: nextState } : nextState, null, 2),
);

console.log(
  `Selesai: ${patients.changed} pasien dan ${bookings.changed} booking diubah ke E.164.`,
);
if (skipped.length) {
  console.log(`Dilewati (tidak valid): ${skipped.join(', ')}`);
}
if (duplicateKeys.length) {
  console.log(`Perhatian: ${duplicateKeys.length} nomor dipakai lebih dari satu baris.`);
}
