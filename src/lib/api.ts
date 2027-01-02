import type { ActiveCall, MedicalRecord, Soap } from '../stores/clinic';
import type { TransactionPage } from './transactions';
import { doneProgress, startProgress } from './progress';
import { sanitizeDesktopToken } from './desktopAuth';
import { ensureDesktopSessionLoaded, isDesktopApp, withAppHeaders } from './platform';
import { apiBaseUrl, apiUrl, mediaKeyFromUrl } from './apiBase';
import { markConnectionReachable, markConnectionUnreachable } from './connection';
import { pushToast } from '../components/ui/react/Toast';
import { translateNow } from './i18n';
import type {
  Booking,
  ClinicService,
  Drug,
  Invoice,
  Patient,
  Prescription,
  StaffMember,
  StaffRole,
  StockItem,
} from '../stores/seed';

type JsonObject = Record<string, unknown>;

const ENDPOINT = '/api';
const timers = new Map<string, number>();


export const REQUEST_TIMEOUT_MS = 12_000;
const UPLOAD_TIMEOUT_MS = 60_000;

const SESSION_CHECK_TIMEOUT_MS = 3_000;


const fetchWithTimeout = async (
  input: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const external = init.signal;
  const forwardAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', forwardAbort, { once: true });
  }
  try {
    return await fetch(apiUrl(input), {
      ...init,
      headers: withAppHeaders(init.headers),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', forwardAbort);
  }
};

const segment = (value: string): string => encodeURIComponent(value);
const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';


const redirectOnMustChangePassword = async (response: Response): Promise<void> => {
  if (response.status !== 403 || typeof window === 'undefined') return;
  if (window.location.pathname.startsWith(CHANGE_PASSWORD_HREF)) return;
  try {
    const data = (await response.clone().json()) as { error?: { code?: string } };
    if (data.error?.code !== 'must_change_password') return;
    window.location.replace(CHANGE_PASSWORD_HREF);
  } catch {
    
  }
};


export const apiFetch = async (
  input: string,
  init: RequestInit = {},
): Promise<Response> => {
  
  
  if (isDesktopApp()) await ensureDesktopSessionLoaded();
  const methods = (init.method ?? 'GET').toUpperCase();
  const track = methods !== 'GET';
  if (track) startProgress();
  const isUpload = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const run = (): Promise<Response> =>
    fetchWithTimeout(
      input,
      { ...init, credentials: 'include', cache: 'no-store' },
      isUpload ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
    );
  try {
    let response = await run();
    if (
      response.status === 401 &&
      input.startsWith('/api/') &&
      !input.startsWith('/api/auth/')
    ) {
      try {
        const refreshed = await fetch(apiUrl('/api/auth/refresh'), {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: withAppHeaders(),
        });
        if (refreshed.ok) response = await run();
      } catch {
        
      }
    }
    await redirectOnMustChangePassword(response);
    return response;
  } finally {
    if (track) doneProgress();
  }
};

interface OfflineQueueItem {
  id: string;
  method: string;
  path: string;
  body?: JsonObject;
  timestamp: number;
}

const OFFLINE_QUEUE_KEY = 'dv_clinic:offline-queue';

const readQueue = (): OfflineQueueItem[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
};

const writeQueue = (items: OfflineQueueItem[]): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    
  }
};

const queueOffline = (method: string, path: string, body?: JsonObject): void => {
  const items = readQueue();
  items.push({
    id: `oq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    method,
    path,
    body,
    timestamp: Date.now(),
  });
  writeQueue(items);
};

export const offlineQueueSize = (): number => readQueue().length;

let flushingQueue = false;


export const flushOfflineQueue = async (): Promise<void> => {
  if (flushingQueue || typeof window === 'undefined') return;
  let items = readQueue();
  if (items.length === 0) return;
  flushingQueue = true;
  try {
    while (items.length > 0) {
      const item = items[0];
      let response: Response;
      try {
        response = await apiFetch(`${ENDPOINT}${item.path}`, {
          method: item.method,
          headers: item.body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: item.body === undefined ? undefined : JSON.stringify(item.body),
        });
      } catch {
        
        break;
      }
      if (response.status === 401) break;
      items = items.slice(1);
      writeQueue(items);
      if (!response.ok && response.status !== 403) {
        pushToast(translateNow('offline.replayFailed'), 'warning');
      }
    }
  } finally {
    flushingQueue = false;
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushOfflineQueue());
}

const send = async (method: string, path: string, body?: JsonObject): Promise<unknown | null> => {
  const mutating = method !== 'GET' && method !== 'HEAD';
  if (mutating && typeof navigator !== 'undefined' && navigator.onLine === false) {
    queueOffline(method, path, body);
    return { queued: true };
  }
  try {
    const response = await apiFetch(`${ENDPOINT}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) return null;
    return (await response.json().catch(() => ({}))) as unknown;
  } catch {
    if (mutating) {
      queueOffline(method, path, body);
      return { queued: true };
    }
    return null;
  }
};

const debounced = (method: string, path: string, body: JsonObject, delay = 250): void => {
  const key = `${method} ${path}`;
  const pending = timers.get(key);
  if (pending) window.clearTimeout(pending);
  timers.set(
    key,
    window.setTimeout(() => {
      timers.delete(key);
      void send(method, path, body);
    }, delay),
  );
};

export type DisplayUnlock = 'ok' | 'invalid' | 'unconfigured';

export interface RemoteLogin {
  ok: boolean;
  code?: 'invalid-id' | 'inactive' | 'password';
  id?: string;
  uuid?: string;
  name?: string;
  role?: StaffRole;
  mustChangePassword?: boolean;
  avatarUrl?: string;
  
  desktopToken?: string;
}

export interface RemoteSession {
  id: string;
  uuid?: string;
  name: string;
  role: StaffRole;
  mustChangePassword?: boolean;
  avatarUrl?: string;
}

export type ActiveSessionResult =
  | { status: 'active'; staff: RemoteSession }
  | { status: 'none' }
  | { status: 'unreachable' };


export const fetchActiveSession = async (): Promise<ActiveSessionResult> => {
  
  
  if (isDesktopApp()) await ensureDesktopSessionLoaded();
  
  
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SESSION_CHECK_TIMEOUT_MS);
  try {
    const me = await fetch(apiUrl(`${ENDPOINT}/auth/me`), {
      credentials: 'include',
      cache: 'no-store',
      headers: withAppHeaders(),
      signal: controller.signal,
    });
    if (me.ok) {
      const data = (await me.json().catch(() => null)) as { staff?: RemoteSession } | null;
      if (data?.staff?.id) return { status: 'active', staff: data.staff };
      return { status: 'none' };
    }
    if (me.status === 404 || me.status === 405) return { status: 'unreachable' };
    if (me.status !== 401) return { status: 'none' };
    const refreshed = await fetch(apiUrl(`${ENDPOINT}/auth/refresh`), {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: withAppHeaders(),
      signal: controller.signal,
    });
    if (!refreshed.ok) return { status: 'none' };
    const data = (await refreshed.json().catch(() => null)) as RemoteLogin | null;
    if (data?.ok && data.id && data.role) {
      return {
        status: 'active',
        staff: {
          id: data.id,
          uuid: data.uuid,
          name: data.name ?? '',
          role: data.role,
          mustChangePassword: data.mustChangePassword,
          avatarUrl: data.avatarUrl,
        },
      };
    }
    return { status: 'none' };
  } catch {
    return { status: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
};

export type LoginFailureKind =
  | 'network'
  | 'timeout'
  | 'cors'
  | 'unauthorized'
  | 'forbidden'
  | 'server'
  | 'http'
  | 'unknown';

export interface RemoteLoginFailure {
  ok: false;
  failure: LoginFailureKind;
  status?: number;
  code?: string;
  message?: string;
}

export type LoginResult = RemoteLogin | RemoteLoginFailure;

const LOGIN_TIMEOUT_MS = 15_000;

const backendMessageOf = (data: unknown): string | undefined => {
  if (!data || typeof data !== 'object') return undefined;
  const row = data as {
    message?: unknown;
    code?: unknown;
    error?: { message?: unknown; code?: unknown } | string;
  };
  if (row.error && typeof row.error === 'object') {
    if (typeof row.error.message === 'string' && row.error.message.trim()) return row.error.message;
  } else if (typeof row.error === 'string' && row.error.trim()) {
    return row.error;
  }
  if (typeof row.message === 'string' && row.message.trim()) return row.message;
  return undefined;
};


const isCorsBlocked = async (): Promise<boolean> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    await fetch(apiUrl(`${ENDPOINT}/ping`), {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};


export const loginRemote = async (
  staffId: string,
  password: string,
  rememberMe = true,
): Promise<LoginResult> => {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, LOGIN_TIMEOUT_MS);
  try {
    const response = await fetch(apiUrl(`${ENDPOINT}/auth/login`), {
      method: 'POST',
      headers: withAppHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      body: JSON.stringify({ staffId, username: staffId, password, rememberMe }),
      cache: 'no-store',
      credentials: 'include',
      signal: controller.signal,
    });
    
    markConnectionReachable();
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      
    }
    const record = (data && typeof data === 'object' ? data : {}) as RemoteLogin & {
      error?: { code?: string; message?: string };
    };
    if (response.ok && record.ok && record.id && record.role) return record as RemoteLogin;
    const message = backendMessageOf(data);
    const code = typeof record.code === 'string' ? record.code : record.error?.code;
    if (response.status === 401) return { ok: false, failure: 'unauthorized', status: 401, code, message };
    if (response.status === 403) return { ok: false, failure: 'forbidden', status: 403, code, message };
    if (response.status >= 500) return { ok: false, failure: 'server', status: response.status, code, message };
    return { ok: false, failure: 'http', status: response.status, code, message };
  } catch (error) {
    if (timedOut) {
      markConnectionUnreachable();
      return { ok: false, failure: 'timeout' };
    }
    const message = error instanceof Error ? error.message : undefined;
    const networkLike =
      error instanceof TypeError || /failed to fetch|networkerror|load failed|fetch failed/i.test(message ?? '');
    if (networkLike) {
      if (await isCorsBlocked()) {
        markConnectionReachable();
        return { ok: false, failure: 'cors', message };
      }
      markConnectionUnreachable();
      return { ok: false, failure: 'network', message };
    }
    return { ok: false, failure: 'unknown', message };
  } finally {
    clearTimeout(timer);
  }
};


export const fetchDeviceCodeStatus = async (
  code: string,
): Promise<{ used: boolean; expired: boolean } | null> => {
  try {
    const response = await fetchWithTimeout(
      `${ENDPOINT}/auth/login-code/status?code=${encodeURIComponent(code)}`,
      { cache: 'no-store' },
    );
    if (!response.ok) return null;
    const data = (await response.json().catch(() => ({}))) as {
      used?: boolean;
      expired?: boolean;
    };
    return { used: data.used === true, expired: data.expired === true };
  } catch {
    return null;
  }
};

export const generateDeviceCode = async (): Promise<string | null> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/auth/device-code`, {
      method: 'POST',
    });
    if (!response.ok) return null;
    const data = (await response.json().catch(() => ({}))) as { code?: string };
    return typeof data.code === 'string' ? data.code : null;
  } catch {
    return null;
  }
};

export const loginWithCode = async (code: string): Promise<LoginResult> => {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, LOGIN_TIMEOUT_MS);
  try {
    const response = await fetch(apiUrl(`${ENDPOINT}/auth/login-code`), {
      method: 'POST',
      headers: withAppHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }),
      body: JSON.stringify({ code: String(code ?? '').replace(/\s+/g, '').trim().toUpperCase() }),
      cache: 'no-store',
      credentials: 'include',
      signal: controller.signal,
    });
    markConnectionReachable();
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      
    }
    const record = (data && typeof data === 'object' ? data : {}) as RemoteLogin & {
      error?: { code?: string; message?: string };
      message?: string;
    };
    if (response.ok && record.ok && record.id && record.role) return record as RemoteLogin;
    const message = backendMessageOf(data) ?? record.message;
    const codeValue = typeof record.code === 'string' ? record.code : record.error?.code;
    if (response.status === 401) return { ok: false, failure: 'unauthorized', status: 401, code: codeValue, message };
    if (response.status === 403) return { ok: false, failure: 'forbidden', status: 403, code: codeValue, message };
    if (response.status >= 500) return { ok: false, failure: 'server', status: response.status, code: codeValue, message };
    return { ok: false, failure: 'http', status: response.status, code: codeValue, message };
  } catch (error) {
    if (timedOut) {
      markConnectionUnreachable();
      return { ok: false, failure: 'timeout' };
    }
    const message = error instanceof Error ? error.message : undefined;
    const networkLike =
      error instanceof TypeError || /failed to fetch|networkerror|load failed|fetch failed/i.test(message ?? '');
    if (networkLike) {
      if (await isCorsBlocked()) {
        markConnectionReachable();
        return { ok: false, failure: 'cors', message };
      }
      markConnectionUnreachable();
      return { ok: false, failure: 'network', message };
    }
    return { ok: false, failure: 'unknown', message };
  } finally {
    clearTimeout(timer);
  }
};

export const requestDesktopToken = async (device: string): Promise<string | null> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/auth/desktop-token`, {
      method: 'POST',
      headers: { 'X-Derma-Device': device },
    });
    if (!response.ok) return null;
    const data = (await response.json().catch(() => ({}))) as { token?: string };
    return sanitizeDesktopToken(data.token);
  } catch {
    return null;
  }
};

export const api = {
  addPatient: (patient: Patient, options?: { frontDesk?: boolean }) =>
    void send('POST', '/patients', { patient, ...(options?.frontDesk ? { frontDesk: true } : {}) }),
  updatePatient: (rm: string, patch: Partial<Patient>, options?: { frontDesk?: boolean }) =>
    void send('PATCH', `/patients/${segment(rm)}`, {
      patch,
      ...(options?.frontDesk ? { frontDesk: true } : {}),
    }),
  deletePatient: (rm: string, reason?: string) =>
    void send('DELETE', `/patients/${segment(rm)}`, { reason }),
  restorePatient: (rm: string) => void send('POST', `/patients/${segment(rm)}/restore`, {}),
  deleteMedicine: (name: string, reason?: string) =>
    void send('DELETE', `/stock/${segment(name)}`, { reason }),
  restoreMedicine: (name: string) => void send('POST', `/stock/${segment(name)}/restore`, {}),

  addBooking: (booking: Booking, options?: { frontDesk?: boolean }) =>
    void send('POST', '/bookings', { booking, ...(options?.frontDesk ? { frontDesk: true } : {}) }),
  deleteBooking: (code: string) => void send('DELETE', `/bookings/${segment(code)}`),
  setSlot: (date: string, time: string, state: string) =>
    void send('POST', '/slots', { date, time, state }),

  addPrescription: (prescription: Prescription) =>
    void send('POST', '/prescriptions', { prescription }),
  updatePrescription: (id: string, patch: Partial<Prescription>) =>
    debounced('PATCH', `/prescriptions/${segment(id)}`, { patch }, 120),

  addInvoice: (invoice: Invoice) => send('POST', '/invoices', { invoice }),
  updateInvoice: (id: string, patch: Partial<Invoice>) =>
    send('PATCH', `/invoices/${segment(id)}`, { patch }),
  payInvoice: (invoice: Invoice) =>
    void send('POST', `/invoices/${segment(invoice.id)}/pay`, { payment: invoice }),

  saveMedicalRecord: (code: string, record: MedicalRecord) =>
    debounced('PUT', `/medical-records/${segment(code)}`, { record }, 300),
  saveMedicalRecordNow: async (code: string, record: MedicalRecord): Promise<boolean> =>
    (await send('PUT', `/medical-records/${segment(code)}`, { record })) !== null,
  saveSoap: (code: string, soap: Soap) => debounced('PUT', `/soap/${segment(code)}`, { soap }, 400),
  setBookingAllergies: (code: string, allergies: string[]) =>
    void send('PUT', `/bookings/${segment(code)}/allergies`, { allergies }),

  postCall: async (call: ActiveCall): Promise<boolean> =>
    (await send('POST', '/calls', { call })) !== null,
  clearCall: () => void send('DELETE', '/calls'),

  addStaff: (staff: StaffMember) => void send('POST', '/staff', { staff }),
  createStaff: async (staff: StaffMember): Promise<'ok' | 'network' | 'unauthorized' | 'error'> => {
    try {
      const response = await apiFetch(`${ENDPOINT}/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staff }),
      });
      if (response.ok) return 'ok';
      if (response.status === 401) return 'unauthorized';
      return 'error';
    } catch {
      return 'network';
    }
  },
  updateStaff: (id: string, patch: Partial<StaffMember>) =>
    void send('PATCH', `/staff/${segment(id)}`, { patch }),
  deleteStaff: async (
    id: string,
  ): Promise<'ok' | 'network' | 'unauthorized' | 'forbidden' | 'error'> => {
    try {
      const response = await apiFetch(`${ENDPOINT}/staff/${segment(id)}`, { method: 'DELETE' });
      if (response.ok) return 'ok';
      if (response.status === 401) return 'unauthorized';
      if (response.status === 403) return 'forbidden';
      return 'error';
    } catch {
      return 'network';
    }
  },
  resetStaffPassword: async (
    id: string,
    password: string,
  ): Promise<'ok' | 'network' | 'unauthorized' | 'error'> => {
    try {
      const response = await apiFetch(`${ENDPOINT}/staff/${segment(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patch: { password, mustChangePassword: true } }),
      });
      if (response.ok) return 'ok';
      if (response.status === 401) return 'unauthorized';
      return 'error';
    } catch {
      return 'network';
    }
  },

  addStock: (item: StockItem) => void send('POST', '/stock', { item }),
  saveStockEntry: (originalName: string, drug: Drug | undefined, item: StockItem | undefined) =>
    void send('POST', '/stock-entry', { originalName, drug, item }),
  addDrug: (drug: Drug, item: StockItem) => void send('POST', '/drugs', { drug, item }),
  addService: (service: ClinicService) => void send('POST', '/services', { service }),
  updateService: (id: string, patch: Partial<ClinicService>) =>
    void send('PATCH', `/services/${segment(id)}`, { patch }),
  deleteService: (id: string, reason?: string) =>
    void send('DELETE', `/services/${segment(id)}`, { reason }),
  restoreService: (id: string) => void send('POST', `/services/${segment(id)}/restore`, {}),
  checkUsername: async (
    username: string,
    ignoreId?: string,
  ): Promise<{ available: boolean; valid: boolean; message?: string }> => {
    try {
      const query = `username=${encodeURIComponent(username)}${ignoreId ? `&ignore=${encodeURIComponent(ignoreId)}` : ''}`;
      const response = await apiFetch(`${ENDPOINT}/staff/username-check?${query}`);
      if (!response.ok) return { available: false, valid: false };
      const data = (await response.json()) as { available?: boolean; valid?: boolean; message?: string };
      return { available: data.available === true, valid: data.valid === true, message: data.message };
    } catch {
      return { available: false, valid: false };
    }
  },

  logout: () => send('POST', '/auth/logout'),

  uploadAvatar: async (
    file: File,
  ): Promise<{ ok: true; url: string } | { ok: false; message: string }> => {
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await apiFetch(`${ENDPOINT}/upload/avatar`, {
        method: 'POST',
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: { message?: string };
      };
      if (response.ok && data.url) return { ok: true, url: data.url };
      return {
        ok: false,
        message: data.error?.message ?? 'Foto profil gagal diunggah. Coba lagi.',
      };
    } catch {
      return { ok: false, message: 'Server tidak terjangkau. Coba lagi.' };
    }
  },

  deleteMedia: async (url: string): Promise<{ ok: boolean; message?: string }> => {
    try {
      const key = mediaKeyFromUrl(url);
      if (!key) return { ok: false, message: 'Foto tidak valid.' };
      const response = await apiFetch(`${ENDPOINT}/media/${key}`, { method: 'DELETE' });
      if (response.ok) return { ok: true };
      const data = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return { ok: false, message: data.error?.message ?? 'Foto gagal dihapus.' };
    } catch {
      return { ok: false, message: 'Server tidak terjangkau. Coba lagi.' };
    }
  },

  updateProfile: async (patch: { avatarUrl?: string }): Promise<{ ok: boolean; message?: string }> => {
    try {
      const response = await apiFetch(`${ENDPOINT}/auth/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (response.ok) return { ok: true };
      const data = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return {
        ok: false,
        message: data.error?.message ?? 'Profil gagal disimpan. Coba lagi.',
      };
    } catch {
      return { ok: false, message: 'Server tidak terjangkau. Coba lagi.' };
    }
  },

  changePassword: async (input: {
    password: string;
    name: string;
    username?: string;
    avatarUrl?: string;
  }): Promise<{ ok: boolean; message?: string; requireLogin?: boolean; desktopToken?: string }> => {
    try {
      const response = await apiFetch(`${ENDPOINT}/auth/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          requireLogin?: boolean;
          desktopToken?: string;
        };
        return {
          ok: true,
          requireLogin: data.requireLogin === true,
          ...(data.desktopToken ? { desktopToken: data.desktopToken } : {}),
        };
      }
      const data = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return {
        ok: false,
        message: data.error?.message ?? 'Password gagal disimpan. Coba lagi.',
      };
    } catch {
      return { ok: false, message: 'Server tidak terjangkau. Coba lagi.' };
    }
  },

  unlockDisplay: async (code: string): Promise<DisplayUnlock | null> => {
    try {
      const response = await fetch(apiUrl(`${ENDPOINT}/public/display/unlock`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (response.ok) return 'ok';
      const data = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
      return data.error?.code === 'display_not_configured' ? 'unconfigured' : 'invalid';
    } catch {
      return null;
    }
  },

  saveSettings: (settings: JsonObject) => void send('PUT', '/settings', { settings }),
  saveDisplayCode: (displayCode: string) => void send('PUT', '/settings', { displayCode }),
};

export interface ApiKeyMeta {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export const listApiKeys = async (): Promise<ApiKeyMeta[]> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/keys`);
    if (!response.ok) return [];
    const data = (await response.json()) as { items?: ApiKeyMeta[] };
    return Array.isArray(data.items) ? data.items.filter((item) => !item.revokedAt) : [];
  } catch {
    return [];
  }
};

export const createApiKey = async (
  name: string,
): Promise<{ key: string; meta: ApiKeyMeta } | null> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!response.ok) return null;
    return (await response.json()) as { key: string; meta: ApiKeyMeta };
  } catch {
    return null;
  }
};

export const revokeApiKey = async (id: string): Promise<boolean> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return response.ok;
  } catch {
    return false;
  }
};

export interface RecipePhoto {
  key: string;
  url: string;
  uploadedAt: string | null;
  patientName: string | null;
  ticketCode: string | null;
  dispensed: boolean;
}

export const fetchRecipePhotos = async (): Promise<RecipePhoto[] | null> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/recipe-photos`);
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: RecipePhoto[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return null;
  }
};

export interface AuditEntry {
  id: string;
  at: string;
  actor: { id?: string; name?: string; role?: string };
  action: string;
  detail: string | null;
  method?: string;
  status?: number;
}

export const fetchAuditLog = async (limit = 200): Promise<AuditEntry[] | null> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/audit?limit=${limit}`);
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: AuditEntry[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return null;
  }
};

export interface TransactionQuery {
  from?: string;
  to?: string;
  method?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}


export const fetchTransactions = async (
  query: TransactionQuery,
): Promise<TransactionPage | null> => {
  try {
    const params = new URLSearchParams();
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.method) params.set('method', query.method);
    if (query.q) params.set('q', query.q);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    const response = await apiFetch(`${ENDPOINT}/transactions?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as TransactionPage;
  } catch {
    return null;
  }
};


export const fetchSignedReceiptLink = async (invoiceId: string): Promise<string> => {
  try {
    const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/receipt-link`, {
      method: 'POST',
    });
    if (!response.ok) return '';
    const data = (await response.json()) as { url?: string };
    if (typeof data.url !== 'string' || !data.url) return '';
    const base =
      apiBaseUrl() ||
      (typeof window !== 'undefined' ? window.location.origin.replace(/\/$/, '') : '');
    return `${base}${data.url}`;
  } catch {
    return '';
  }
};

export const fetchMySessionLog = async (limit = 100): Promise<AuditEntry[] | null> => {
  try {
    const response = await apiFetch(`${ENDPOINT}/auth/sessions?limit=${limit}`);
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: AuditEntry[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return null;
  }
};

export interface PublicSlot {
  time: string;
  taken: number;
  seatsLeft: number;
  state: 'available' | 'booked' | 'past';
}

export interface PublicClinicSettings {
  openTime: string;
  closeTime: string;
  slotMinutes: number;
  closedDays: number[];
  holidays: string[];
  timezone: string;
  consultation?: unknown;
}

export const fetchPublicSettings = async (): Promise<PublicClinicSettings | null> => {
  try {
    const response = await fetchWithTimeout(`${ENDPOINT}/public/settings`, { cache: 'default' });
    if (!response.ok) return null;
    return (await response.json()) as PublicClinicSettings;
  } catch {
    return null;
  }
};

export interface PublicAvailability {
  date: string;
  closed: boolean;
  consultationClosed?: boolean;
  capacity: number;
  slots: PublicSlot[];
}

export const fetchPublicAvailability = async (
  date: string,
  options: { signal?: AbortSignal; category?: string; handledBy?: string } = {},
): Promise<PublicAvailability | null> => {
  try {
    const query = new URLSearchParams({ date });
    if (options.category) query.set('category', options.category);
    if (options.handledBy) query.set('handledBy', options.handledBy);
    const response = await fetchWithTimeout(`${ENDPOINT}/public/availability?${query.toString()}`, {
      cache: 'no-store',
      signal: options.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as PublicAvailability;
  } catch {
    return null;
  }
};

export type PatientLookupType = 'phone' | 'nik' | 'rm';

export interface PublicPatientLookup {
  rm: string;
  name: string;
  phone: string;
  birthDate: string;
  memberNo?: string | null;
}

export interface BookingLookupInput {
  identifierType: PatientLookupType;
  identifier: string;
  dateOfBirth?: string;
}

export type PublicPatientLookupResult =
  | { found: true; patient: PublicPatientLookup; token: string }
  | { found: true; requiresDob: true }
  | { found: false; status: number; code?: string; message?: string }
  | null;

export const lookupBookingPatient = async (
  input: BookingLookupInput,
): Promise<PublicPatientLookupResult> => {
  try {
    const response = await fetchWithTimeout(`${ENDPOINT}/booking/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    const data = (await response.json().catch(() => ({}))) as {
      found?: boolean;
      requiresDob?: boolean;
      patient?: PublicPatientLookup;
      token?: string;
      error?: { code?: string; message?: string };
    };
    if (!response.ok) {
      return {
        found: false,
        status: response.status,
        code: data.error?.code,
        message: data.error?.message,
      };
    }
    if (data.requiresDob) return { found: true, requiresDob: true };
    if (!data.found || !data.patient || !data.token) return null;
    return { found: true, patient: data.patient, token: data.token };
  } catch {
    return null;
  }
};

export interface PublicService {
  id: string;
  name: string;
  category: string;
  price: number;
  note?: string;
  handledBy: 'doctor' | 'therapist';
}

export const fetchPublicServices = async (): Promise<PublicService[]> => {
  try {
    const response = await fetchWithTimeout(`${ENDPOINT}/public/services`, { cache: 'no-store' });
    if (!response.ok) return [];
    const data = (await response.json()) as { items?: PublicService[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return [];
  }
};

export interface PublicBookingInput {
  name: string;
  phone: string;
  rm?: string;
  patientToken?: string;
  dob?: string;
  category: string;
  concern?: string;
  serviceId?: string;
  serviceName?: string;
  handledBy?: 'doctor' | 'therapist';
  date?: string;
  time?: string;
  prescription?: { doctorName?: string; note?: string; photoName?: string; photo?: string };
  website?: string;
  skipPatient?: boolean;
  turnstileToken?: string;
}

export type PublicBookingResult =
  | {
      ok: true;
      booking: Booking;
      patient: { rm: string; name: string; memberNo?: string | null } | null;
    }
  | { ok: false; status: number; code?: string; message?: string }
  | null;

export const createPublicBooking = async (
  input: PublicBookingInput,
): Promise<PublicBookingResult> => {
  try {
    const response = await fetchWithTimeout(`${ENDPOINT}/public/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    const data = (await response.json().catch(() => ({}))) as {
      booking?: Booking;
      patient?: { rm: string; name: string; memberNo?: string | null } | null;
      error?: { code?: string; message?: string };
    };
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: data.error?.code,
        message: data.error?.message,
      };
    }
    if (!data.booking) return null;
    return { ok: true, booking: data.booking, patient: data.patient ?? null };
  } catch {
    return null;
  }
};
