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

/** Basis API yang dipakai runtime saat ini (string kosong = origin halaman). */
export const apiBaseUrl = (): string => {
  if (isDesktopApp()) return configuredBase() || DEFAULT_API_BASE_URL;
  return configuredBase();
};

/**
 * Ubah path `/api/...` menjadi URL lengkap sesuai platform. Endpoint lokal
 * sidecar (`/api/local/*`) tidak pernah dialihkan karena hanya ada di perangkat.
 */
export const apiUrl = (path: string): string => {
  if (!path.startsWith('/api/')) return path;
  if (path.startsWith('/api/local/')) return path;
  const base = apiBaseUrl();
  return base ? `${base}${path}` : path;
};

/** URL media tersimpan (`/api/media/...`) sesuai basis API aktif. */
export const mediaUrl = (src: string | null | undefined): string => {
  const value = String(src ?? '');
  if (!value.startsWith('/api/')) return value;
  return apiUrl(value);
};
