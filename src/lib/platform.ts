/** Deteksi apakah kode berjalan di aplikasi desktop Tauri atau di browser web. */
export const APP_HEADER = 'X-Derma-App';
export const APP_HEADER_VALUE = 'tauri-desktop';
export const APP_ONLY_MESSAGE = 'Gunakan aplikasi desktop DERMA VE untuk fitur ini.';

export const isDesktopApp = (): boolean => {
  if (typeof window === 'undefined') return false;
  const candidate = window as unknown as Record<string, unknown>;
  if (candidate.__DERMAVE_DESKTOP__ === true) return true;
  if (candidate.__TAURI__ || candidate.__TAURI_INTERNALS__) return true;
  try {
    return /tauri/i.test(navigator.userAgent ?? '');
  } catch {
    return false;
  }
};

/** Mode web darurat: browser biasa tanpa aplikasi desktop. */
export const isWebEmergency = (): boolean => !isDesktopApp();

/**
 * Sesi hasil login lewat browser (aplikasi desktop).
 *
 * Token TIDAK disimpan di localStorage: sumbernya Windows Credential Manager
 * (lihat `desktopSession.ts`), dan di sini hanya disimpan di memori. Jadi token
 * tidak tersalin ke disk, tidak ikut ke halaman lain, dan hilang saat muat ulang
 * bila Rust tidak memberikannya lagi.
 */
export interface DesktopSession {
  token: string;
  device: string;
}

let desktopSession: DesktopSession | null = null;
/// Device ID pemasangan aplikasi; tetap tersedia sebelum login agar backend
/// produksi dapat menerbitkan token desktop yang terikat perangkat.
let desktopDeviceId: string | null = null;

export const setDesktopSession = (value: DesktopSession | null): void => {
  desktopSession = value;
};
export const setDesktopDeviceId = (value: string | null): void => {
  desktopDeviceId = value;
};
export const readDesktopToken = (): string | null => desktopSession?.token ?? null;
export const readDesktopDevice = (): string | null =>
  desktopSession?.device ?? desktopDeviceId ?? null;
export const clearDesktopToken = (): void => {
  desktopSession = null;
};

/**
 * Pastikan token sesi desktop (dari Windows Credential Manager) sudah dimuat ke
 * memori sebelum memakai header auth. Aman dipanggil berulang: bila token sudah
 * ada, langsung mengembalikan true; bila belum, satu permintaan IPC dibagi
 * bersama pemanggil yang bersamaan.
 */
let desktopSessionLoadPromise: Promise<boolean> | null = null;
export const ensureDesktopSessionLoaded = async (): Promise<boolean> => {
  if (!isDesktopApp()) return false;
  if (readDesktopToken()) return true;
  if (desktopSessionLoadPromise) return desktopSessionLoadPromise;
  desktopSessionLoadPromise = (async () => {
    try {
      const mod = await import('./desktopSession');
      return await mod.loadDesktopSession();
    } catch {
      return false;
    } finally {
      desktopSessionLoadPromise = null;
    }
  })();
  return desktopSessionLoadPromise;
};

/** Header penanda aplikasi desktop untuk endpoint API. */
export const appHeaders = (): Record<string, string> => {
  if (!isDesktopApp()) return {};
  const headers: Record<string, string> = { [APP_HEADER]: APP_HEADER_VALUE };
  if (desktopSession) {
    headers.Authorization = `Bearer ${desktopSession.token}`;
  }
  const device = desktopSession?.device ?? desktopDeviceId;
  if (device) headers['X-Derma-Device'] = device;
  return headers;
};

export const withAppHeaders = (headers?: HeadersInit): Headers => {
  const merged = new Headers(headers);
  for (const [key, value] of Object.entries(appHeaders())) merged.set(key, value);
  return merged;
};

/** Bangun tautan deep link dermave:// untuk membuka rute tertentu di aplikasi. */
export const buildDeepLink = (route?: string): string => {
  const raw = route ?? (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
  const safe = raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
  return `dermave://open?route=${encodeURIComponent(safe)}`;
};

/** Picu protokol dermave:// dari browser; tidak melempar error bila belum terpasang. */
export const openDeepLink = (route?: string): void => {
  if (typeof document === 'undefined') return;
  try {
    const link = document.createElement('a');
    link.href = buildDeepLink(route);
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch {
    // Browser menolak protokol kustom; pemanggil menampilkan pesan fallback.
  }
};
