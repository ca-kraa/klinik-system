/**
 * Login lewat browser untuk aplikasi desktop.
 *
 * Aplikasi membuka halaman login di browser sistem (`?from=desktop`). Setelah
 * staf masuk, halaman itu meminta token sesi ke `/api/auth/desktop-token` lalu
 * mengalihkan ke `dermave://auth?token=...`. Aplikasi desktop menerima tautan
 * itu, menyimpan token, dan memverifikasinya lewat `/api/auth/me` dengan header
 * `Authorization: Bearer`. Cookie WebView2 tidak dipakai, jadi masalah cookie
 * di WebView2 tidak lagi menghalangi login.
 */

/** Parameter query yang membawa token dari aplikasi desktop ke halaman login. */
export const DESKTOP_TOKEN_PARAM = 'dv_token';
/** Penanda halaman login yang dibuka dari aplikasi desktop. */
export const DESKTOP_FROM_PARAM = 'desktop';

/** Token sesi: base64url + titik pemisah tanda tangan, panjang wajar. */
const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{20,4096}$/;

/** Bersihkan token mentah; null bila bentuknya tidak dikenal. */
export const sanitizeDesktopToken = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  let value = String(raw).trim();
  if (!value) return null;
  if (value.includes('%')) {
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
  }
  return TOKEN_PATTERN.test(value) ? value : null;
};

/** Baca token deep link dari query halaman login. */
export const readDesktopTokenFromSearch = (search: string): string | null => {
  const params = new URLSearchParams(search);
  return sanitizeDesktopToken(params.get(DESKTOP_TOKEN_PARAM));
};

/** URL halaman login yang dibuka di browser sistem (origin server aktif). */
export const buildBrowserLoginUrl = (origin: string): string => {
  const base = String(origin ?? '').replace(/\/+$/, '');
  return `${base}/staff-portal?from=${DESKTOP_FROM_PARAM}`;
};

/** Deep link balik ke aplikasi desktop yang membawa token sesi. */
export const buildAuthDeepLink = (token: string): string =>
  `dermave://auth?token=${encodeURIComponent(token)}`;
