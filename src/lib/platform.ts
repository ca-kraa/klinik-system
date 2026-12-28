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
 * Token sesi hasil login lewat browser (aplikasi desktop). Disimpan di
 * localStorage perangkat, bukan cookie, lalu dikirim sebagai Bearer.
 */
const DESKTOP_TOKEN_KEY = 'dv_clinic:desktopToken';

export const readDesktopToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem(DESKTOP_TOKEN_KEY);
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
};

export const saveDesktopToken = (token: string): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DESKTOP_TOKEN_KEY, token);
  } catch {
    // Penyimpanan penuh/diblokir: login lewat browser tidak bisa disimpan.
  }
};

export const clearDesktopToken = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DESKTOP_TOKEN_KEY);
  } catch {
    // abaikan
  }
};

/** Header penanda aplikasi desktop untuk endpoint API. */
export const appHeaders = (): Record<string, string> => {
  if (!isDesktopApp()) return {};
  const headers: Record<string, string> = { [APP_HEADER]: APP_HEADER_VALUE };
  const token = readDesktopToken();
  if (token) headers.Authorization = `Bearer ${token}`;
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
