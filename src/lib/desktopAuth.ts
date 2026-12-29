


export const DESKTOP_FROM_PARAM = 'desktop';

export const DESKTOP_STATE_PARAM = 'state';

export const DESKTOP_DEVICE_PARAM = 'device';


const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{20,4096}$/;

const ID_PATTERN = /^[A-Za-z0-9-]{16,80}$/;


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


export const sanitizeDesktopId = (raw: string | null | undefined): string | null => {
  const value = String(raw ?? '').trim();
  return ID_PATTERN.test(value) ? value : null;
};

export interface DesktopHandoffParams {
  state: string | null;
  device: string | null;
}


export const readDesktopHandoffParams = (search: string): DesktopHandoffParams => {
  const params = new URLSearchParams(search);
  return {
    state: sanitizeDesktopId(params.get(DESKTOP_STATE_PARAM)),
    device: sanitizeDesktopId(params.get(DESKTOP_DEVICE_PARAM)),
  };
};


export const buildBrowserLoginUrl = (origin: string): string => {
  const base = String(origin ?? '').replace(/\/+$/, '');
  return `${base}/staff-portal?from=${DESKTOP_FROM_PARAM}`;
};


export const buildAuthDeepLink = (token: string, state: string, device?: string | null): string => {
  const base = `dermave://auth?token=${encodeURIComponent(token)}&state=${encodeURIComponent(state)}`;
  return device ? `${base}&device=${encodeURIComponent(device)}` : base;
};


export const DESKTOP_AUTH_HREF = '/staff-portal?desktop_auth=1';
