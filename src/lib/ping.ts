import { atom } from 'nanostores';
import { pushToast } from '../components/ui/react/Toast';

export type NetworkQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';
export type NetworkStatus = 'online' | 'reconnecting' | 'offline';

export interface NetworkState {
  status: NetworkStatus;
  quality: NetworkQuality;
  latency: number | null;
  /** Waktu pengukuran terakhir (epoch ms). */
  at: number;
}

const INITIAL: NetworkState = {
  status: 'reconnecting',
  quality: 'offline',
  latency: null,
  at: 0,
};

export const $network = atom<NetworkState>(INITIAL);

const INTERVAL_MS = 2500;
const TIMEOUT_MS = 5000;
const OFFLINE_AFTER_FAILURES = 3;
const SAMPLES = 5;

export const qualityOf = (latency: number): NetworkQuality => {
  if (latency <= 80) return 'excellent';
  if (latency <= 180) return 'good';
  if (latency <= 400) return 'fair';
  return 'poor';
};

export const QUALITY_LABEL: Record<NetworkQuality, string> = {
  excellent: 'Sangat baik',
  good: 'Baik',
  fair: 'Cukup',
  poor: 'Buruk',
  offline: 'Offline',
};

/** 1–4 bar untuk indikator sinyal; 0 saat offline. */
export const barsOf = (state: NetworkState): number => {
  if (state.status !== 'online' || state.latency === null) return 0;
  switch (state.quality) {
    case 'excellent':
      return 4;
    case 'good':
      return 3;
    case 'fair':
      return 2;
    case 'poor':
      return 1;
    default:
      return 0;
  }
};

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
};

const measure = async (): Promise<number | null> => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  const startedAt = performance.now();
  try {
    let response = await fetch(`/api/ping?t=${Date.now()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    // Deployment statis tanpa API tetap bisa diukur lewat dokumen root.
    if (response.status === 404 || response.status === 405) {
      response = await fetch(`/?ping=${Date.now()}`, {
        method: 'HEAD',
        cache: 'no-store',
        signal: controller.signal,
      });
    }
    if (!response.ok) return null;
    return Math.max(0, Math.round(performance.now() - startedAt));
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
};

/**
 * Ping ringan dan asinkron: tidak menahan render, berjalan tiap 2,5 detik, dan
 * memberi tahu pengguna saat koneksi hilang/pulih. Singleton per halaman.
 */
export function startPing(): void {
  if (typeof window === 'undefined') return;
  const globalKey = '__dvClinicPingStarted';
  if ((window as unknown as Record<string, unknown>)[globalKey]) return;
  (window as unknown as Record<string, unknown>)[globalKey] = true;

  let samples: number[] = [];
  let failures = 0;
  let stopped = false;
  let inFlight = false;
  let timer = 0;

  const publish = (next: Partial<NetworkState>, latency: number | null) => {
    const previous = $network.get();
    const status = next.status ?? previous.status;
    const quality: NetworkQuality =
      status !== 'online' || latency === null ? 'offline' : qualityOf(latency);
    if (status === 'online' && previous.status !== 'online' && previous.at > 0) {
      pushToast('Koneksi jaringan pulih. Sinkronisasi real-time aktif kembali.', 'success');
    }
    if (status === 'offline' && previous.status !== 'offline') {
      pushToast(
        'Koneksi jaringan terputus. Data baru tidak tersinkron sampai jaringan pulih.',
        'error',
      );
    }
    $network.set({
      status,
      quality,
      latency: status === 'online' ? latency : null,
      at: Date.now(),
    });
  };

  const tick = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      inFlight = false;
      failures = OFFLINE_AFTER_FAILURES;
      samples = [];
      publish({ status: 'offline' }, null);
      timer = window.setTimeout(() => void tick(), INTERVAL_MS);
      return;
    }

    const latency = await measure();
    inFlight = false;
    if (stopped) return;

    if (latency === null) {
      failures += 1;
      publish({ status: failures >= OFFLINE_AFTER_FAILURES ? 'offline' : 'reconnecting' }, null);
    } else {
      failures = 0;
      samples = [...samples, latency].slice(-SAMPLES);
      publish({ status: 'online' }, Math.round(median(samples)));
    }
    timer = window.setTimeout(() => void tick(), INTERVAL_MS);
  };

  const onOffline = () => {
    failures = OFFLINE_AFTER_FAILURES;
    samples = [];
    publish({ status: 'offline' }, null);
  };
  const onOnline = () => {
    failures = 0;
    window.clearTimeout(timer);
    void tick();
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  void tick();
}
