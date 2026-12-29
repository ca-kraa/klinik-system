/**
 * Login lewat browser untuk aplikasi desktop.
 *
 * Aplikasi membuka halaman login di browser sistem
 * (`?from=desktop&state=<NONCE>&device=<ID>`). Setelah staf masuk, halaman itu
 * meminta token sesi ke `/api/auth/desktop-token` (dengan header
 * `X-Derma-Device`) lalu mengalihkan ke
 * `dermave://auth?token=<TOKEN>&state=<NONCE>`. Rust memeriksa nonce, menyimpan
 * token di Windows Credential Manager, dan membuka halaman login. Cookie
 * WebView2 tidak dipakai, jadi masalah cookie di WebView2 tidak menghalangi.
 */

/** Penanda halaman login yang dibuka dari aplikasi desktop. */
export const DESKTOP_FROM_PARAM = 'desktop';
/** Nonce sekali pakai dari aplikasi (berlaku 5 menit). */
export const DESKTOP_STATE_PARAM = 'state';
/** Device ID pemasangan aplikasi; token terikat pada nilai ini. */
export const DESKTOP_DEVICE_PARAM = 'device';

/** Token sesi: base64url + titik pemisah tanda tangan, panjang wajar. */
const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{20,4096}$/;
/** Nonce dan Device ID: huruf, angka, dan tanda hubung saja. */
const ID_PATTERN = /^[A-Za-z0-9-]{16,80}$/;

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

/** Bersihkan nonce/ID perangkat dari query; null bila bentuknya tidak dikenal. */
export const sanitizeDesktopId = (raw: string | null | undefined): string | null => {
  const value = String(raw ?? '').trim();
  return ID_PATTERN.test(value) ? value : null;
};

export interface DesktopHandoffParams {
  state: string | null;
  device: string | null;
}

/** Baca parameter handoff dari query halaman login. */
export const readDesktopHandoffParams = (search: string): DesktopHandoffParams => {
  const params = new URLSearchParams(search);
  return {
    state: sanitizeDesktopId(params.get(DESKTOP_STATE_PARAM)),
    device: sanitizeDesktopId(params.get(DESKTOP_DEVICE_PARAM)),
  };
};

/** Halaman login yang dibuka di browser sistem (dipakai juga oleh Rust). */
export const buildBrowserLoginUrl = (origin: string): string => {
  const base = String(origin ?? '').replace(/\/+$/, '');
  return `${base}/staff-portal?from=${DESKTOP_FROM_PARAM}`;
};

/** Deep link balik ke aplikasi desktop: token + nonce yang sama (+ Device ID). */
export const buildAuthDeepLink = (token: string, state: string, device?: string | null): string => {
  const base = `dermave://auth?token=${encodeURIComponent(token)}&state=${encodeURIComponent(state)}`;
  return device ? `${base}&device=${encodeURIComponent(device)}` : base;
};

/** Halaman login yang dibuka aplikasi setelah deep link diterima. */
export const DESKTOP_AUTH_HREF = '/staff-portal?desktop_auth=1';
