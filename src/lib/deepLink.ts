

export type DeepLinkAction =
  | 'download-pdf'
  | 'view-patient'
  | 'view-prescription'
  | 'open-payment'
  | 'view-booking';

export interface DeepLinkIntent {
  route: string;
  action?: DeepLinkAction;
  params: Record<string, string>;
}

export const ACTION_MARKER = 'dv_action';


export const ALLOWED_ROUTES = [
  '/workspace/register',
  '/workspace/dokter',
  '/workspace/pasien',
  '/workspace/apoteker',
  '/workspace/siap-bayar',
  '/workspace/log-transaksi',
  '/workspace/stok',
  '/workspace/terapis',
  '/workspace/pengaturan',
  '/staff-portal',
] as const;

const PARAM_PATTERN = /^[A-Za-z0-9._-]{1,40}$/;


const ACTION_PARAMS: Record<DeepLinkAction, string> = {
  'download-pdf': 'invoice',
  'open-payment': 'invoice',
  'view-patient': 'patientId',
  'view-prescription': 'prescriptionId',
  'view-booking': 'ticketId',
};

const ACTIONS = Object.keys(ACTION_PARAMS) as DeepLinkAction[];

export const isDeepLinkAction = (value: string): value is DeepLinkAction =>
  (ACTIONS as string[]).includes(value);

export const isAllowedRoute = (route: string): boolean =>
  (ALLOWED_ROUTES as readonly string[]).some(
    (allowed) => route === allowed || route.startsWith(`${allowed}/`),
  );


export const paramsOfAction = (action: DeepLinkAction): string[] => [ACTION_PARAMS[action]];


export const validateIntent = (
  route: string,
  action: string | null | undefined,
  params: Record<string, string>,
): DeepLinkIntent | null => {
  if (!isAllowedRoute(route)) return null;
  if (!action) return { route, params: {} };
  if (!isDeepLinkAction(action)) return { route, params: {} };
  const key = ACTION_PARAMS[action];
  const value = params[key] ?? '';
  if (!PARAM_PATTERN.test(value)) return { route, params: {} };
  return { route, action, params: { [key]: value } };
};


export const readIntentFromSearch = (search: string, route?: string): DeepLinkIntent | null => {
  const params = new URLSearchParams(search);
  const action = params.get(ACTION_MARKER);
  if (!action) return null;
  const path = route ?? (typeof window === 'undefined' ? '' : window.location.pathname);
  const values: Record<string, string> = {};
  for (const key of Object.values(ACTION_PARAMS)) {
    const value = params.get(`dv_${key}`);
    if (value) values[key] = value;
  }
  const intent = validateIntent(path, action, values);
  
  
  return intent ?? { route: path, params: {} };
};


export const clearIntentFromUrl = (): void => {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  let changed = false;
  for (const key of [...params.keys()]) {
    if (key === ACTION_MARKER || key.startsWith('dv_')) {
      params.delete(key);
      changed = true;
    }
  }
  if (!changed) return;
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
};

const PENDING_KEY = 'dv_clinic:pendingDeepLink';
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

interface PendingRecord {
  intent: DeepLinkIntent;
  at: number;
}


export const savePendingIntent = (intent: DeepLinkIntent): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ intent, at: Date.now() } satisfies PendingRecord));
  } catch {
    
  }
};

export const readPendingIntent = (): DeepLinkIntent | null => {
  if (typeof localStorage === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingRecord;
    if (!parsed?.intent || typeof parsed.at !== 'number') {
      clearPendingIntent();
      return null;
    }
    if (Date.now() - parsed.at > PENDING_TTL_MS) {
      clearPendingIntent();
      return null;
    }
    const checked = validateIntent(parsed.intent.route, parsed.intent.action, parsed.intent.params);
    if (!checked) {
      clearPendingIntent();
      return null;
    }
    return checked;
  } catch {
    clearPendingIntent();
    return null;
  }
};

export const clearPendingIntent = (): void => {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    
  }
};


export const intentHref = (intent: DeepLinkIntent): string => {
  if (!intent.action) return intent.route;
  const params = new URLSearchParams({ [ACTION_MARKER]: intent.action });
  for (const key of paramsOfAction(intent.action)) {
    const value = intent.params[key];
    if (value) params.set(`dv_${key}`, value);
  }
  return `${intent.route}?${params.toString()}`;
};


export const DEEP_LINK_EVENT = 'dermave:action';

export const dispatchIntent = (intent: DeepLinkIntent): void => {
  if (typeof window === 'undefined' || !intent.action) return;
  window.dispatchEvent(
    new CustomEvent<DeepLinkIntent>(DEEP_LINK_EVENT, {
      detail: { route: intent.route, action: intent.action, params: intent.params },
    }),
  );
};
