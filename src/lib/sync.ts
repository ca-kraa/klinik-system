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
  clearSensitiveCache,
  $patients,
  $prescriptions,
  $rxDrafts,
  $slots,
  $soap,
  $staff,
  $stock,
  migratePhoneState,
} from '../stores/clinic';
import { $displayCode, $settings, DEFAULT_SETTINGS } from '../stores/settings';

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
  catalog: $catalog as unknown as SyncAtom,
  activeCall: $activeCall as unknown as SyncAtom,
  callHistory: $callHistory as unknown as SyncAtom,
  calledCodes: $calledCodes as unknown as SyncAtom,
  settings: $settings as unknown as SyncAtom,
  displayCode: $displayCode as unknown as SyncAtom,
};

const KEYS = Object.keys(ATOMS);
const ENDPOINT = '/api/state';
const EVENTS_ENDPOINT = '/api/events';
const PUSH_DELAY_MS = 220;
const POLL_INTERVAL_MS = 1500;

/** Status koneksi real-time untuk indikator di layar antrean. */
export type SyncStatus = 'online' | 'reconnecting' | 'offline';
export const $syncStatus = atom<SyncStatus>('reconnecting');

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
    const settings = value as Record<string, unknown>;
    return {
      ...DEFAULT_SETTINGS,
      ...settings,
      holidays: Array.isArray(settings.holidays) ? settings.holidays : [],
    };
  }
  return value;
};

const expireSession = (): void => {
  // Cookie sesi server bisa hilang (server restart) atau kedaluwarsa. Bersihkan
  // sesi lokal agar guard workspace mengarahkan ke halaman login, bukan 401 diam-diam.
  if ($sessionId.get()) $sessionId.set(null);
  clearSensitiveCache();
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

/** Mengambil ulang seluruh state dari API tanpa memuat ulang halaman. */
export async function refreshFromServer(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
    if (response.status === 401) {
      expireSession();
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

  let applying = false;
  let dirty = false;
  let lastVersion = 0;
  let pushTimer = window.setTimeout(() => undefined, 0);
  let active = false;
  let unsubscribers: (() => void)[] = [];
  let events: EventSource | null = null;
  let offlineTimer = 0;

  const canPush = () => {
    const id = $sessionId.get();
    if (!id) return false;
    return $staff.get().find((member) => member.id === id)?.role === 'superadmin';
  };

  const applyRemote = (state: Record<string, unknown>) => {
    applying = true;
    try {
      applySnapshot(state);
    } finally {
      applying = false;
    }
  };

  const push = async () => {
    if (applying || !canPush()) return;
    dirty = false;
    try {
      const response = await fetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: snapshot() }),
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (response.status === 401) {
        expireSession();
        return;
      }
      if (!response.ok) return;
      const data = (await response.json()) as { version?: number };
      if (typeof data.version === 'number') lastVersion = data.version;
    } catch {
    }
  };

  const schedulePush = () => {
    if (applying) return;
    if (!canPush()) return;
    dirty = true;
    window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => void push(), PUSH_DELAY_MS);
  };

  const pull = async (): Promise<boolean> => {
    try {
      const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
      if (response.status === 401) {
        expireSession();
        return false;
      }
      if (!response.ok) return false;
      const data = (await response.json()) as {
        version?: number;
        state?: Record<string, unknown> | null;
      };
      if (!data.state || typeof data.version !== 'number') return false;
      if (data.version <= lastVersion) return true;
      if (dirty) {
        void push();
        return true;
      }
      applyRemote(data.state);
      lastVersion = data.version;
      return true;
    } catch {
      return false;
    }
  };

  const poll = () => void pull();

  const connectEvents = () => {
    if (typeof EventSource === 'undefined') {
      $syncStatus.set('offline');
      return;
    }
    if (events) return;
    events = new EventSource(EVENTS_ENDPOINT, { withCredentials: true });

    events.addEventListener('open', () => {
      window.clearTimeout(offlineTimer);
      $syncStatus.set('online');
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
      // EventSource otomatis menyambung ulang; tampilkan status jujur dan
      // tandai offline bila 20 detik tidak pulih. Polling tetap berjalan.
      $syncStatus.set('reconnecting');
      window.clearTimeout(offlineTimer);
      offlineTimer = window.setTimeout(() => {
        if (events?.readyState !== EventSource.OPEN) $syncStatus.set('offline');
      }, 20_000);
    });
  };

  const boot = async () => {
    try {
      const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
      if (response.status === 401) {
        expireSession();
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        version?: number;
        state?: Record<string, unknown> | null;
      };
      if (data.state) {
        applyRemote(data.state);
        lastVersion = typeof data.version === 'number' ? data.version : 0;
      }
    } catch {
      return;
    }

    active = true;
    if (canPush()) {
      unsubscribers = KEYS.map((key) => ATOMS[key].subscribe(() => schedulePush()));
    }
    // Polling tetap menjadi cadangan bila SSE tidak didukung/terputus.
    window.setInterval(poll, POLL_INTERVAL_MS);
    connectEvents();
  };

  void boot();

  window.addEventListener('pagehide', () => {
    if (!active) return;
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    window.clearTimeout(pushTimer);
    window.clearTimeout(offlineTimer);
    events?.close();
    events = null;
  });
}
