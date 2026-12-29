import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthDeepLink,
  buildBrowserLoginUrl,
  readDesktopHandoffParams,
  sanitizeDesktopId,
  sanitizeDesktopToken,
} from '../src/lib/desktopAuth.ts';

const TOKEN = 'eyJraW5kIjoic2Vzc2lvbiJ9.c2lnbmF0dXJlLXZhbGlkLXNlY3JldA';
const STATE = '3f6c1f0d9b8a4e5f8c7d6b5a4c3d2e1f';
const DEVICE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

test('token, nonce, dan Device ID yang sah diterima', () => {
  assert.equal(sanitizeDesktopToken(TOKEN), TOKEN);
  assert.equal(sanitizeDesktopId(STATE), STATE);
  assert.equal(sanitizeDesktopId(DEVICE), DEVICE);
  assert.deepEqual(readDesktopHandoffParams(`?from=desktop&state=${STATE}&device=${DEVICE}`), {
    state: STATE,
    device: DEVICE,
  });
});

test('nilai cacat, kosong, atau berbahaya ditolak', () => {
  assert.equal(sanitizeDesktopToken(''), null);
  assert.equal(sanitizeDesktopToken(null), null);
  assert.equal(sanitizeDesktopToken('pendek'), null);
  assert.equal(sanitizeDesktopToken(`${TOKEN}/../evil`), null);
  assert.equal(sanitizeDesktopToken(`${TOKEN}%3Cscript`), null);
  assert.equal(sanitizeDesktopId('pendek'), null);
  assert.equal(sanitizeDesktopId('../../etc/passwd'), null);
  assert.equal(sanitizeDesktopId(`${STATE}%00`), null);
  assert.deepEqual(readDesktopHandoffParams('?from=desktop'), { state: null, device: null });
});

test('tautan browser dan deep link balik membawa nonce', () => {
  assert.equal(
    buildBrowserLoginUrl('http://127.0.0.1:2314/'),
    'http://127.0.0.1:2314/staff-portal?from=desktop',
  );
  assert.equal(
    buildAuthDeepLink(TOKEN, STATE),
    `dermave://auth?token=${TOKEN}&state=${STATE}`,
  );
  assert.equal(
    buildAuthDeepLink(TOKEN, STATE, DEVICE),
    `dermave://auth?token=${TOKEN}&state=${STATE}&device=${DEVICE}`,
  );
});
