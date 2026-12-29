import { atom } from 'nanostores';
import {
  $activeCall,
  $bookings,
  $callHistory,
  $calledCodes,
  $catalog,
  $invoices,
  $sessionId,
  $medicalRecords,
  clearLocalStateCache,
  $patients,
  $prescriptions,
  $rxDrafts,
  $services,
  $slots,
  $soap,
  $staff,
  $stock,
  $stockMovements,
  migratePhoneState,
} from '../stores/clinic';
import { $displayCode, $settings, normalizeClinicSettings } from '../stores/settings';
import { apiFetch } from './api';
import { apiBaseUrl, apiUrl } from './apiBase';
import { clearDesktopStoredSession } from './desktopSession';
import { isDesktopApp, readDesktopDevice, readDesktopToken } from './platform';

type SyncAtom = {
  get: () => unknown;
  set: (value: never) => void;
  subscribe: (listener: (value: unknown) => void) => () => void;
};

const ATOMS: Record<string, SyncAtom> = {
  bookings: $bookings as unknown as SyncAtom,
  slots: $slots as unknown as SyncAtom,
  patients: $patients as unknown as SyncAtom,
  prescriptions: $prescriptions as unknown as SyncAtom,
  invoices: $invoices as unknown as SyncAtom,
  soap: $soap as unknown as SyncAtom,
  medicalRecords: $medicalRecords as unknown as SyncAtom,
  rxDrafts: $rxDrafts as unknown as SyncAtom,
  staff: $staff as unknown as SyncAtom,
  stock: $stock as unknown as SyncAtom,
  stockMovements: $stockMovements as unknown as SyncAtom,
  catalog: $catalog as unknown as SyncAtom,
  services: $services as unknown as SyncAtom,
  activeCall: $activeCall as unknown as SyncAtom,
  callHistory: $callHistory as unknown as SyncAtom,
  calledCodes: $calledCodes as unknown as SyncAtom,
  settings: $settings as unknown as SyncAtom,
  displayCode: $displayCode as unknown as SyncAtom,
};

const KEYS = Object.keys(ATOMS);
const ENDPOINT = '/api/state';
const SYNC_ENDPOINT = '/api/sync';
const EVENTS_ENDPOINT = '/api/events';
const PUSH_DELAY_MS = 220;
const MIN_PUSH_INTERVAL_MS = 1_000;
/**
 * Cadangan saat SSE putus: 25 detik di aplikasi desktop, dan hanya berjalan
 * saat jendela terlihat. Tab web (mode darurat) tidak memakai poll; selama SSE
 * sehat timer ini tidak dipasang sama sekali. `MAX_BACKOFF_MS` (1 menit)
 * membatasi jeda percobaan ulang saat server tidak terjangkau.
 */
const SAFETY_POLL_MS = 25_000;
const WEB_SAFETY_POLL_MS = 0;
const MAX_BACKOFF_MS = 60_000;
const BASE_BACKOFF_MS = 5_000;

/** Status koneksi real-time untuk indikator di layar antrean. */
export type SyncStatus = 'online' | 'reconnecting' | 'offline';
export const $syncStatus = atom<SyncStatus>('reconnecting');

interface SyncMetrics {
  pulls: number;
  pushes: number;
  errors: number;
}

const DEV = Boolean(import.meta.env?.DEV);
const metrics: SyncMetrics = { pulls: 0, pushes: 0, errors: 0 };

const snapshot = (): Record<string, unknown> =>
  KEYS.reduce<Record<string, unknown>>((acc, key) => {
    acc[key] = ATOMS[key].get();
    return acc;
  }, {});

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// Nilai null dari server tidak boleh menimpa store yang punya default non-null
// (mis. `settings: null` pada state seed lama). `activeCall` justru sah bernilai null.
const NULLABLE_KEYS = new Set(['activeCall']);

const normalize = (key: string, value: unknown): unknown => {
  if (key === 'settings' && value && typeof value === 'object' && !Array.isArray(value)) {
    return normalizeClinicSettings(value);
  }
  return value;
};

const expireSession = (endpoint?: string, status?: number, body?: string): void => {
  // Sesi ditolak backend (401/403): hapus sesi + cache lokal + token Credential
  // Manager, lalu arahkan ke halaman login agar staf masuk lagi ke D1 produksi.
  if (!$sessionId.get() && !isDesktopApp()) return;
  const hadToken = Boolean(readDesktopToken() || $sessionId.get());
  const hadDevice = Boolean(readDesktopDevice());
  console.error('[DERMA VE] Sesi ditolak', {
    endpoint: endpoint ?? 'unknown',
    status: status ?? 0,
    body: body ?? '',
    hadToken,
    hadDevice,
  });
  clearLocalStateCache();
  void clearDesktopStoredSession().catch(() => undefined);
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/staff-portal')) {
    const params = new URLSearchParams({ expired: '1' });
    if (endpoint) params.set('rejected', endpoint);
    if (status) params.set('status', String(status));
    window.location.replace(`/staff-portal?${params.toString()}`);
  }
};

/** 403 selain wajib ganti password dianggap sesi tidak sah. */
const rejectForbidden = async (response: Response, endpoint?: string): Promise<boolean> => {
  let body = '';
  try {
    const cloned = response.clone();
    body = await cloned.text().catch(() => '');
    const data = JSON.parse(body) as { error?: { code?: string } };
    if (data.error?.code === 'must_change_password') return false;
  } catch {
    // Bukan JSON: tetap anggap sesi tidak sah.
  }
  expireSession(endpoint, response.status, body);
  return true;
};

const applySnapshot = (state: Record<string, unknown>): void => {
  for (const key of KEYS) {
    if (!(key in state)) continue;
    const value = normalize(key, state[key]);
    if (value === null && !NULLABLE_KEYS.has(key)) continue;
    if (same(ATOMS[key].get(), value)) continue;
    ATOMS[key].set(value as never);
  }
};

const logRequest = (
  method: string,
  endpoint: string,
  status: number,
  startedAt: number,
): void => {
  if (!DEV) return;
  const duration = Math.round(performance.now() - startedAt);
  // Satu baris per request; tanpa log per render agar konsol dev tetap bersih.
  console.debug(`[sync] ${method} ${endpoint} ${status} ${duration}ms`);
};

const exposeMetrics = (): void => {
  if (!DEV || typeof window === 'undefined') return;
  (window as unknown as Record<string, unknown>).__syncMetrics = metrics;
};

/** Mengambil ulang seluruh state dari API tanpa memuat ulang halaman. */
export async function refreshFromServer(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const startedAt = performance.now();
  try {
    const response = await apiFetch(ENDPOINT);
    logRequest('GET', ENDPOINT, response.status, startedAt);
    if (response.status === 401 || response.status === 403) {
      const body = await response.clone().text().catch(() => '');
      expireSession(ENDPOINT, response.status, body);
      return false;
    }
    if (!response.ok) return false;
    const data = (await response.json()) as { state?: Record<string, unknown> | null };
    if (!data.state) return false;
    applySnapshot(data.state);
    return true;
  } catch {
    return false;
  }
}

export function startSync(): void {
  migratePhoneState();
  if (typeof window === 'undefined') return;
  const globalKey = '__dvClinicSyncStarted';
  if ((window as unknown as Record<string, unknown>)[globalKey]) return;
  (window as unknown as Record<string, unknown>)[globalKey] = true;

  exposeMetrics();

  let applying = false;
  let dirty = false;
  let lastVersion = 0;
  let lastPushedSnapshot = '';
  let pushTimer = 0;
  let safetyTimer = 0;
  let offlineTimer = 0;
  let active = false;
  let disposed = false;
  let pushInFlight = false;
  let queuedPush = false;
  let pullInFlight = false;
  let lastPushAt = 0;
  let failureCount = 0;
  let unsubscribers: (() => void)[] = [];
  let events: EventSource | null = null;
  // Web darurat: tanpa SSE dan tanpa push state; poll jarang (30 detik).
  const webEmergency = !isDesktopApp();
  // Backend produksi (Cloudflare Pages) tidak menyediakan SSE: gunakan polling.
  const continuousPoll = isDesktopApp() && Boolean(apiBaseUrl());
  const pollInterval = webEmergency ? WEB_SAFETY_POLL_MS : SAFETY_POLL_MS;

  const canPush = () => {
    if (webEmergency) return false;
    const id = $sessionId.get();
    if (!id) return false;
    return $staff.get().find((member) => member.id === id)?.role === 'superadmin';
  };

  const backoffDelay = (): number => {
    if (failureCount === 0) return 0;
    const base = BASE_BACKOFF_MS * 2 ** Math.min(failureCount - 1, 4);
    return Math.min(MAX_BACKOFF_MS, base) + Math.floor(Math.random() * 1_000);
  };

  const resetBackoff = () => {
    failureCount = 0;
  };

  const markFailure = () => {
    metrics.errors += 1;
    failureCount += 1;
  };

  const applyRemote = (state: Record<string, unknown>) => {
    applying = true;
    try {
      applySnapshot(state);
    } finally {
      applying = false;
    }
  };

  const stopTimers = () => {
    window.clearTimeout(pushTimer);
    window.clearTimeout(safetyTimer);
    window.clearTimeout(offlineTimer);
    pushTimer = 0;
    safetyTimer = 0;
    offlineTimer = 0;
  };

  const clearSafetyPoll = () => {
    window.clearTimeout(safetyTimer);
    safetyTimer = 0;
  };

  const scheduleSafetyPoll = () => {
    // Web darurat: tidak ada polling latar belakang; sinkron hanya saat muat
    // halaman atau tombol Refresh ditekan.
    if (webEmergency || pollInterval <= 0) return;
    if (safetyTimer !== 0) return;
    if (disposed || ($syncStatus.get() === 'online' && !continuousPoll)) return;
    if (document.visibilityState !== 'visible') return;
    if (navigator.onLine === false) return;
    // Tidak ada interval: satu timer, satu pull, lalu dijadwalkan lagi.
    safetyTimer = window.setTimeout(async () => {
      safetyTimer = 0;
      if (disposed || ($syncStatus.get() === 'online' && !continuousPoll)) return;
      if (document.visibilityState !== 'visible') return;
      if (navigator.onLine === false) return;
      await pull();
      scheduleSafetyPoll();
    }, pollInterval);
  };

  const pushNow = async (): Promise<void> => {
    if (applying || !canPush() || disposed) return;
    if (document.visibilityState !== 'visible') return;
    if (pushInFlight) {
      queuedPush = true;
      return;
    }
    const body = JSON.stringify({ state: snapshot() });
    if (!dirty && body === lastPushedSnapshot) return;
    if (body === lastPushedSnapshot) {
      dirty = false;
      return;
    }

    pushInFlight = true;
    dirty = false;
    const startedAt = performance.now();
    let ok = false;
    try {
      const response = await apiFetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      logRequest('PUT', ENDPOINT, response.status, startedAt);
      if (response.status === 401) {
        markFailure();
        const body401 = await response.clone().text().catch(() => '');
        expireSession(ENDPOINT, 401, body401);
        stopTimers();
        disposed = true;
        events?.close();
        events = null;
        return;
      }
      // 403 (mis. wajib ganti password) tidak akan pulih dengan retry; hentikan
      // sinkronisasi sampai halaman dimuat ulang setelah password diganti.
      if (response.status === 403) {
        stopTimers();
        disposed = true;
        events?.close();
        events = null;
        await rejectForbidden(response, ENDPOINT);
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { version?: number };
      if (typeof data.version === 'number') lastVersion = data.version;
      lastPushedSnapshot = body;
      lastPushAt = Date.now();
      ok = true;
      resetBackoff();
      metrics.pushes += 1;
    } catch {
      markFailure();
      dirty = true;
      window.clearTimeout(pushTimer);
      pushTimer = window.setTimeout(() => void pushNow(), backoffDelay());
    } finally {
      pushInFlight = false;
    }

    if (queuedPush) {
      queuedPush = false;
      if (ok) schedulePush();
    }
  };

  const schedulePush = () => {
    if (applying || !canPush() || disposed) return;
    dirty = true;
    if (document.visibilityState !== 'visible') return;
    window.clearTimeout(pushTimer);
    const sinceLast = Date.now() - lastPushAt;
    const wait = Math.max(PUSH_DELAY_MS, MIN_PUSH_INTERVAL_MS - sinceLast);
    pushTimer = window.setTimeout(() => void pushNow(), wait);
  };

  const pull = async (): Promise<boolean> => {
    if (disposed) return false;
    if (pullInFlight) return false;
    pullInFlight = true;
    const startedAt = performance.now();
    const url = `${SYNC_ENDPOINT}?since=${lastVersion}`;
    try {
      const response = await apiFetch(url);
      logRequest('GET', url, response.status, startedAt);
      if (response.status === 401) {
        markFailure();
        const body401 = await response.clone().text().catch(() => '');
        expireSession(url, 401, body401);
        stopTimers();
        disposed = true;
        events?.close();
        events = null;
        return false;
      }
      if (response.status === 403) {
        stopTimers();
        disposed = true;
        events?.close();
        events = null;
        await rejectForbidden(response, url);
        return false;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        version?: number;
        changed?: Record<string, unknown> | null;
      };
      if (!data.changed || typeof data.version !== 'number') throw new Error('invalid payload');
      metrics.pulls += 1;
      resetBackoff();
      if (!webEmergency) $syncStatus.set('online');
      if (data.version <= lastVersion) return true;
      // changed kosong = tidak ada perubahan; payload tetap kecil.
      if (Object.keys(data.changed).length === 0) {
        lastVersion = data.version;
        return true;
      }
      // Jangan pernah menimpa state lokal saat masih ada perubahan tertunda
      // atau PUT sedang berjalan: respons polling/SSE bisa berasal dari versi
      // server yang lebih lama daripada checklist yang baru dicentang.
      if (dirty || pushInFlight || queuedPush) {
        void pushNow();
        return true;
      }
      applyRemote(data.changed);
      lastVersion = data.version;
      return true;
    } catch {
      markFailure();
      scheduleSafetyPoll();
      return false;
    } finally {
      pullInFlight = false;
    }
  };

  const connectEvents = () => {
    if (typeof EventSource === 'undefined') {
      $syncStatus.set('offline');
      scheduleSafetyPoll();
      return;
    }
    if (events || disposed) return;
    // EventSource tidak bisa mengirim header Authorization: aplikasi desktop
    // yang login lewat browser membawa token sesi di query (hanya loopback).
    const desktopToken = isDesktopApp() ? readDesktopToken() : null;
    const desktopDevice = isDesktopApp() ? readDesktopDevice() : null;
    const eventsUrl = desktopToken
      ? `${apiUrl(EVENTS_ENDPOINT)}?token=${encodeURIComponent(desktopToken)}${desktopDevice ? `&device=${encodeURIComponent(desktopDevice)}` : ''}`
      : apiUrl(EVENTS_ENDPOINT);
    events = new EventSource(eventsUrl, { withCredentials: true });

    events.addEventListener('open', () => {
      window.clearTimeout(offlineTimer);
      $syncStatus.set('online');
      clearSafetyPoll();
      resetBackoff();
    });

    const onVersion = (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data) as { version?: number };
        if (typeof payload.version === 'number' && payload.version > lastVersion) void pull();
      } catch {
      }
    };
    events.addEventListener('hello', onVersion as EventListener);
    events.addEventListener('change', onVersion as EventListener);

    events.addEventListener('error', () => {
      // EventSource menyambung ulang sendiri. Jangan pernah jatuh ke polling
      // cepat: cadangan hanya satu pull per menit selama tab terlihat.
      $syncStatus.set('reconnecting');
      window.clearTimeout(offlineTimer);
      offlineTimer = window.setTimeout(() => {
        if (events?.readyState !== EventSource.OPEN) $syncStatus.set('offline');
      }, 20_000);
      scheduleSafetyPoll();
    });
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'hidden') {
      // Jeda semua poll dan push tertunda; SSE dibiarkan hidup.
      clearSafetyPoll();
      window.clearTimeout(pushTimer);
      pushTimer = 0;
      return;
    }
    void pull().then(() => {
      scheduleSafetyPoll();
      if (dirty) schedulePush();
    });
  };

  const handleOnline = () => {
    if ($syncStatus.get() === 'offline') $syncStatus.set('reconnecting');
    void pull().then(() => scheduleSafetyPoll());
  };

  const handleOffline = () => {
    $syncStatus.set('offline');
    clearSafetyPoll();
    window.clearTimeout(pushTimer);
    pushTimer = 0;
  };

  const boot = async () => {
    // Aplikasi desktop: pastikan token dari Windows Credential Manager sudah
    // dimuat sebelum permintaan pertama agar header auth ikut terkirim.
    if (isDesktopApp()) await (await import('./platform')).ensureDesktopSessionLoaded();
    const startedAt = performance.now();
    const url = `${SYNC_ENDPOINT}?since=0`;
    try {
      const response = await apiFetch(url);
      logRequest('GET', url, response.status, startedAt);
      if (response.status === 401) {
        const body401 = await response.clone().text().catch(() => '');
        expireSession(url, 401, body401);
        stopTimers();
        disposed = true;
        return;
      }
      if (response.status === 403) {
        stopTimers();
        disposed = true;
        if (await rejectForbidden(response, url)) return;
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        version?: number;
        changed?: Record<string, unknown> | null;
      };
      if (data.changed && Object.keys(data.changed).length > 0) {
        applyRemote(data.changed);
        lastVersion = typeof data.version === 'number' ? data.version : 0;
      }
      metrics.pulls += 1;
      resetBackoff();
      if (!webEmergency) $syncStatus.set('online');
    } catch {
      markFailure();
      scheduleSafetyPoll();
    }

    if (disposed) return;
    active = true;
    if (canPush()) {
      unsubscribers = KEYS.map((key) => ATOMS[key].subscribe(() => schedulePush()));
    }
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (webEmergency) {
      // Web darurat: tanpa SSE dan tanpa poll latar belakang.
      $syncStatus.set('online');
    } else if (continuousPoll) {
      // Backend produksi tidak punya SSE: polling berkala sebagai sumber utama.
      $syncStatus.set('online');
      scheduleSafetyPoll();
    } else {
      connectEvents();
      scheduleSafetyPoll();
    }
  };

  void boot();

  window.addEventListener('pagehide', () => {
    if (!active) return;
    disposed = true;
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    unsubscribers = [];
    stopTimers();
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    events?.close();
    events = null;
  });
}
