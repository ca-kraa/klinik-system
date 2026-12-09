import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, phoneTaken } from '../server/phone.js';

test('normalizePhone menerima format Indonesia umum', () => {
  assert.equal(normalizePhone('081234567890'), '+6281234567890');
  assert.equal(normalizePhone('+6281234567890'), '+6281234567890');
  assert.equal(normalizePhone('6281234567890'), '+6281234567890');
  assert.equal(normalizePhone('(0812) 3456-7890'), '+6281234567890');
});

test('normalizePhone menolak nomor tidak valid', () => {
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone('abcdefghij'), null);
});

test('phoneTaken membandingkan nilai E.164, bukan string mentah', () => {
  const patients = [{ rm: 'RM-1', phone: '+6281234567890' }];
  assert.equal(phoneTaken(patients, '081234567890'), true);
  assert.equal(phoneTaken(patients, '+6281234567890', 'RM-1'), false);
  assert.equal(phoneTaken(patients, '+6281299999999'), false);
});
