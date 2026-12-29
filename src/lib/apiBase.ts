import { isDesktopApp } from './platform';

/**
 * Satu-satunya tempat basis URL backend untuk aplikasi desktop.
 *
 * Build web memakai URL relatif (origin yang sama dengan halaman). Build
 * desktop (Tauri) diarahkan ke backend Cloudflare Pages yang terhubung ke D1
 * `klinik-db`. Nilai dapat diubah lewat `PUBLIC_API_BASE_URL` saat build tanpa
 * menyentuh kode lain.
 */
export const DEFAULT_API_BASE_URL = 'https://dermave.id';

const configuredBase = (): string => {
  try {
    const raw = (import.meta.env as Record<string, string | undefined>).PUBLIC_API_BASE_URL;
    return String(raw ?? '')
      .trim()
      .replace(/\/+$/, '');
  } catch {
    return '';
  }
};

/**
 * Domain yang tidak boleh dipakai aplikasi desktop untuk API: situs publisher
 * (`cakwe.id`) dan alamat lokal (`127.0.0.1`/`localhost`). Backend produksi
 * selalu `https://dermave.id` (Cloudflare Pages + D1 `klinik-db`).
 */
const isForbiddenDesktopBase = (base: string): boolean =>
  /(^|\/\/)([^/]+\.)?cakwe\.id(\/|$)/i.test(base) ||
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base);

/** Basis API yang dipakai runtime saat ini (string kosong = origin halaman). */
export const apiBaseUrl = (): string => {
  if (isDesktopApp()) {
    const configured = configuredBase();
    if (configured && !isForbiddenDesktopBase(configured)) return configured;
    return DEFAULT_API_BASE_URL;
  }
  return configuredBase();
};

/**
 * Ubah path `/api/...` menjadi URL lengkap sesuai platform. Endpoint lokal
 * sidecar (`/api/local/*`) tidak pernah dialihkan karena hanya ada di perangkat.
 */
export const apiUrl = (path: string): string => {
  if (!path.startsWith('/api/')) return path;
  if (path.startsWith('/api/local/')) return path;
  // Chat staf adalah chat LAN yang berjalan di sidecar lokal (bukan D1).
  if (isDesktopApp() && path.startsWith('/api/chat/')) return path;
  const base = apiBaseUrl();
  return base ? `${base}${path}` : path;
};

// Tampilkan basis API aktif sekali di console untuk verifikasi DevTools.
let apiBaseLogged = false;
if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    if (apiBaseLogged) return;
    apiBaseLogged = true;
    console.log('[DERMA VE] API Base:', apiBaseUrl() || window.location.origin);
  }, 0);
}

/** URL media tersimpan (`/api/media/...`) sesuai basis API aktif. */
export const mediaUrl = (src: string | null | undefined): string => {
  const value = String(src ?? '');
  if (!value.startsWith('/api/')) return value;
  return apiUrl(value);
};
