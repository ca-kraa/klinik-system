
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


export const isWebEmergency = (): boolean => !isDesktopApp();

export const openExternalUrl = async (url: string): Promise<void> => {
  if (isDesktopApp()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
      return;
    } catch {
      // fall through to window.open
    }
  }
  if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
};


export interface DesktopSession {
  token: string;
  device: string;
}

let desktopSession: DesktopSession | null = null;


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


export const buildDeepLink = (route?: string): string => {
  const raw = route ?? (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');
  const safe = raw.startsWith('/') && !raw.startsWith('//') ? raw : '/';
  return `dermave://open?route=${encodeURIComponent(safe)}`;
};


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
    
  }
};
