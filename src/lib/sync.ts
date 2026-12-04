// Sinkronisasi state klinik lintas perangkat lewat API lokal.
//
// Selama API `/api/state` tersedia (astro dev / astro preview / node server.mjs),
// setiap perubahan store dikirim ke server dan perubahan dari perangkat lain
// ditarik lewat polling. Bila API tidak ada (mis. hosting statis), aplikasi tetap
// berjalan seperti sebelumnya dengan localStorage.
//
// Data perangkat (sesi login, bahasa, preferensi suara) tidak ikut disinkronkan.
import {
  $activeCall,
  $bookings,
  $callHistory,
  $calledCodes,
  $catalog,
  $invoices,
  $sessionId,
  $medicalRecords,
  $patients,
  $prescriptions,
  $rxDrafts,
  $slots,
  $soap,
  $staff,
  $stock,
} from '../stores/clinic';
import { $displayCode, $settings } from '../stores/settings';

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
const PUSH_DELAY_MS = 220;
const POLL_INTERVAL_MS = 1500;

const snapshot = (): Record<string, unknown> =>
  KEYS.reduce<Record<string, unknown>>((acc, key) => {
    acc[key] = ATOMS[key].get();
    return acc;
  }, {});

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function startSync(): void {
  if (typeof window === 'undefined') return;
  const globalKey = '__dvClinicSyncStarted';
  if ((window as unknown as Record<string, unknown>)[globalKey]) return;
  (window as unknown as Record<string, unknown>)[globalKey] = true;

  let applying = false;
  let dirty = false;
  let lastVersion = 0;
  let pushTimer = window.setTimeout(() => undefined, 0);
  let active = false;
  let bootstrapping = false;
  let unsubscribers: (() => void)[] = [];

  // Hanya Super Admin yang boleh mendorong snapshot penuh. Peran lain menulis
  // lewat endpoint per aksi yang sudah diperiksa server (sesi + role).
  const canPush = () => {
    const id = $sessionId.get();
    if (!id) return false;
    return $staff.get().find((member) => member.id === id)?.role === 'superadmin';
  };

  const applyRemote = (state: Record<string, unknown>) => {
    applying = true;
    try {
      for (const key of KEYS) {
        if (!(key in state)) continue;
        if (same(ATOMS[key].get(), state[key])) continue;
        ATOMS[key].set(state[key] as never);
      }
    } finally {
      applying = false;
    }
  };

  const push = async () => {
    if (applying || (!canPush() && !bootstrapping)) return;
    dirty = false;
    try {
      const response = await fetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: snapshot() }),
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!response.ok) return;
      const data = (await response.json()) as { version?: number };
      if (typeof data.version === 'number') lastVersion = data.version;
    } catch {
      // Server sedang tidak tersedia; data lokal tetap dipakai.
    }
  };

  const schedulePush = () => {
    if (applying) return;
    if (!canPush()) return;
    dirty = true;
    window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => void push(), PUSH_DELAY_MS);
  };

  const poll = async () => {
    try {
      const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) return;
      const data = (await response.json()) as {
        version?: number;
        state?: Record<string, unknown> | null;
      };
      if (!data.state || typeof data.version !== 'number') return;
      if (data.version <= lastVersion) return;
      if (dirty) {
        // Perubahan lokal belum terkirim; jangan timpa dengan state lama.
        void push();
        return;
      }
      applyRemote(data.state);
      lastVersion = data.version;
    } catch {
      // Abaikan; coba lagi pada interval berikutnya.
    }
  };

  const boot = async () => {
    try {
      const response = await fetch(ENDPOINT, { cache: 'no-store', credentials: 'same-origin' });
      if (response.status === 401) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as {
        version?: number;
        state?: Record<string, unknown> | null;
      };
      if (data.state) {
        applyRemote(data.state);
        lastVersion = typeof data.version === 'number' ? data.version : 0;
      } else {
        // Server masih kosong: jadikan data demo di perangkat ini sebagai isi awal.
        bootstrapping = true;
        await push();
        bootstrapping = false;
      }
    } catch {
      // Tidak ada backend (hosting statis): biarkan localStorage bekerja sendiri.
      return;
    }

    active = true;
    if (canPush()) {
      unsubscribers = KEYS.map((key) => ATOMS[key].subscribe(() => schedulePush()));
    }
    window.setInterval(() => void poll(), POLL_INTERVAL_MS);
  };

  void boot();

  window.addEventListener('pagehide', () => {
    if (!active) return;
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    window.clearTimeout(pushTimer);
  });
}
