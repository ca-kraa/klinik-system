import { isDesktopApp } from './platform';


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


const isForbiddenDesktopBase = (base: string): boolean =>
  /(^|\/\/)([^/]+\.)?cakwe\.id(\/|$)/i.test(base) ||
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base);


let cachedSidecarPort: number | null = null;
let sidecarPortLoading = false;
const loadSidecarPort = (): void => {
  if (sidecarPortLoading || cachedSidecarPort !== null) return;
  if (typeof window === 'undefined' || !isDesktopApp()) return;
  sidecarPortLoading = true;
  void (async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const port = await invoke<number>('sidecar_port');
      if (typeof port === 'number' && port > 0) cachedSidecarPort = port;
    } catch {
      cachedSidecarPort = null;
    } finally {
      sidecarPortLoading = false;
    }
  })();
};
loadSidecarPort();

export const sidecarPort = (): number | null => cachedSidecarPort;

export const apiBaseUrl = (): string => {
  if (isDesktopApp()) {
    const configured = configuredBase();
    if (configured && !isForbiddenDesktopBase(configured)) return configured;
    return DEFAULT_API_BASE_URL;
  }
  return configuredBase();
};


export const apiUrl = (path: string): string => {
  if (!path.startsWith('/api/')) return path;
  if (isDesktopApp() && cachedSidecarPort && (path.startsWith('/api/local/') || path.startsWith('/api/chat/'))) {
    return `http://127.0.0.1:${cachedSidecarPort}${path}`;
  }
  if (path.startsWith('/api/local/') || path.startsWith('/api/chat/')) return path;
  const base = apiBaseUrl();
  return base ? `${base}${path}` : path;
};


let apiBaseLogged = false;
if (typeof window !== 'undefined') {
  window.setTimeout(() => {
    if (apiBaseLogged) return;
    apiBaseLogged = true;
    console.log('[DERMA VE] API Base:', apiBaseUrl() || window.location.origin);
  }, 0);
}


export const mediaUrl = (src: string | null | undefined): string => {
  const value = String(src ?? '');
  if (!value.startsWith('/api/')) return value;
  return apiUrl(value);
};

export const mediaKeyFromUrl = (value: string | null | undefined): string => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let pathname = raw;
  try {
    if (/^https?:\/\//i.test(raw)) pathname = new URL(raw).pathname;
  } catch {
    return '';
  }
  pathname = pathname.split('?')[0];
  const legacy = pathname.match(/^\/?api\/media\/(.+)$/);
  if (legacy) return legacy[1];
  const direct = pathname.replace(/^\/+/, '');
  return /^(avatars|resep|clinical|klinis)\//.test(direct) ? direct : '';
};
