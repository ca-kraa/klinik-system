/** Deteksi apakah kode berjalan di aplikasi desktop Tauri atau di browser web. */
export const APP_HEADER = 'X-Derma-App';
export const APP_HEADER_VALUE = 'tauri-desktop';
export const APP_ONLY_MESSAGE = 'Gunakan aplikasi desktop DERMA VE untuk fitur ini.';

export const isDesktopApp = (): boolean => {
  if (typeof window === 'undefined') return false;
  const candidate = window as unknown as Record<string, unknown>;
  if (candidate.__TAURI__ || candidate.__TAURI_INTERNALS__) return true;
  try {
    return /tauri/i.test(navigator.userAgent ?? '');
  } catch {
    return false;
  }
};

/** Mode web darurat: browser biasa tanpa aplikasi desktop. */
export const isWebEmergency = (): boolean => !isDesktopApp();

/** Header penanda aplikasi desktop untuk endpoint API. */
export const appHeaders = (): Record<string, string> =>
  isDesktopApp() ? { [APP_HEADER]: APP_HEADER_VALUE } : {};

export const withAppHeaders = (headers?: HeadersInit): Headers => {
  const merged = new Headers(headers);
  for (const [key, value] of Object.entries(appHeaders())) merged.set(key, value);
  return merged;
};
