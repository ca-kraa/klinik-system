import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESKTOP_TOKEN_PARAM,
  buildAuthDeepLink,
  buildBrowserLoginUrl,
  readDesktopTokenFromSearch,
  sanitizeDesktopToken,
} from '../src/lib/desktopAuth.ts';

const TOKEN = 'eyJraW5kIjoic2Vzc2lvbiJ9.c2lnbmF0dXJlLXZhbGlkLXNlY3JldA';

test('token deep link yang sah diterima', () => {
  assert.equal(sanitizeDesktopToken(TOKEN), TOKEN);
  assert.equal(readDesktopTokenFromSearch(`?${DESKTOP_TOKEN_PARAM}=${TOKEN}`), TOKEN);
  // Browser kadang meng-encode token satu kali lagi.
  assert.equal(
    readDesktopTokenFromSearch(`?${DESKTOP_TOKEN_PARAM}=${encodeURIComponent(TOKEN)}`),
    TOKEN,
  );
});

test('token cacat, kosong, atau berbahaya ditolak', () => {
  assert.equal(sanitizeDesktopToken(''), null);
  assert.equal(sanitizeDesktopToken(null), null);
  assert.equal(sanitizeDesktopToken('pendek'), null);
  assert.equal(sanitizeDesktopToken(`${TOKEN}/../evil`), null);
  assert.equal(sanitizeDesktopToken(`${TOKEN}%3Cscript`), null);
  assert.equal(sanitizeDesktopToken(`${TOKEN}%2F`), null);
  assert.equal(readDesktopTokenFromSearch('?from=desktop'), null);
  assert.equal(readDesktopTokenFromSearch(`?${DESKTOP_TOKEN_PARAM}=%E0%A4%A`), null);
});

test('tautan browser dan deep link balik dibentuk dengan benar', () => {
  assert.equal(
    buildBrowserLoginUrl('http://127.0.0.1:2314/'),
    'http://127.0.0.1:2314/staff-portal?from=desktop',
  );
  assert.equal(buildAuthDeepLink(TOKEN), `dermave://auth?token=${TOKEN}`);
});
