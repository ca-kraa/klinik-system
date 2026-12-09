import { atom } from 'nanostores';
import { pushToast } from '../components/ui/react/Toast';
import { translateNow } from './i18n';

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

// Status koneksi perangkat dibaca dari event `online`/`offline`; heartbeat ke
// server hanya untuk memastikan server terjangkau dan mengukur latensi.
// 45 detik cukup untuk mendeteksi gangguan tanpa membanjiri jaringan.
const HEARTBEAT_MS = 45_000;
const TIMEOUT_MS = 5000;

export const qualityOf = (latency: number): NetworkQuality => {
  if (latency <= 80) return 'excellent';
  if (latency <= 180) return 'good';
  if (latency <= 400) return 'fair';
  return 'poor';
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

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

/** Info koneksi perangkat bila browser mendukung Network Information API. */
const connectionInfo = (): NetworkInformationLike | null => {
  if (typeof navigator === 'undefined') return null;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (!connection) return null;
  return {
    effectiveType: connection.effectiveType,
    downlink: connection.downlink,
    rtt: connection.rtt,
  };
};

/** Kualitas cadangan dari Network Information API saat latensi belum terukur. */
const qualityFromConnection = (): NetworkQuality => {
  const info = connectionInfo();
  if (!info) return 'offline';
  if (info.effectiveType === '4g' && (info.downlink ?? 0) >= 10) return 'excellent';
  if (info.effectiveType === '4g') return 'good';
  if (info.effectiveType === '3g') return 'fair';
  if (info.effectiveType === '2g' || info.effectiveType === 'slow-2g') return 'poor';
  return 'good';
};

const measure = async (signal: AbortSignal): Promise<number | null> => {
  const startedAt = performance.now();
  try {
    let response = await fetch('/api/ping', {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    });
    // Deployment statis tanpa API tetap bisa diukur lewat dokumen root.
    if (response.status === 404 || response.status === 405) {
      response = await fetch('/', { method: 'HEAD', cache: 'no-store', signal });
    }
    if (!response.ok) return null;
    return Math.max(0, Math.round(performance.now() - startedAt));
  } catch {
    return null;
  }
};

/**
 * Memantau koneksi perangkat + keterjangkauan server. Singleton per halaman,
 * sehingga tidak ada timer ganda saat komponen di-remount. Tidak ada polling
 * cepat: pembaruan hanya dari event online/offline dan heartbeat 45 detik.
 */
export function startPing(): void {
  if (typeof window === 'undefined') return;
  const globalKey = '__dvClinicPingStarted';
  if ((window as unknown as Record<string, unknown>)[globalKey]) return;
  (window as unknown as Record<string, unknown>)[globalKey] = true;

  let stopped = false;
  let timer = 0;
  let inFlight: AbortController | null = null;

  const publish = (next: NetworkState) => {
    const previous = $network.get();
    if (next.status === 'online' && previous.status === 'offline' && previous.at > 0) {
      pushToast(translateNow('network.restored'), 'success');
    }
    if (next.status === 'offline' && previous.status !== 'offline') {
      pushToast(translateNow('network.lost'), 'error');
    }
    $network.set(next);
  };

  const offlineState = (): NetworkState => ({
    status: 'offline',
    quality: 'offline',
    latency: null,
    at: Date.now(),
  });

  const check = async () => {
    if (stopped) return;
    if (navigator.onLine === false) {
      inFlight?.abort();
      publish(offlineState());
      schedule();
      return;
    }

    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
    const latency = await measure(controller.signal);
    window.clearTimeout(timeout);
    if (stopped || inFlight !== controller) return;
    inFlight = null;

    if (latency === null) {
      // Masih online menurut perangkat, tetapi server belum terjawab.
      publish({
        status: 'reconnecting',
        quality: 'offline',
        latency: null,
        at: Date.now(),
      });
    } else {
      publish({
        status: 'online',
        quality: qualityOf(latency),
        latency,
        at: Date.now(),
      });
    }
    schedule();
  };

  const schedule = () => {
    if (stopped) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void check(), HEARTBEAT_MS);
  };

  const onOffline = () => {
    inFlight?.abort();
    inFlight = null;
    window.clearTimeout(timer);
    publish(offlineState());
  };

  const onOnline = () => {
    // Saat perangkat kembali online, tampilkan status "menyambung ulang" lalu
    // verifikasi ke server sekali.
    const info = connectionInfo();
    publish({
      status: 'reconnecting',
      quality: info ? qualityFromConnection() : 'offline',
      latency: null,
      at: Date.now(),
    });
    void check();
  };

  const onPageHide = () => {
    stopped = true;
    inFlight?.abort();
    window.clearTimeout(timer);
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('pagehide', onPageHide);

  // Status awal dari perangkat (bukan polling): langsung online/offline, lalu
  // satu pengukuran latensi ke server.
  if (navigator.onLine === false) {
    publish(offlineState());
    schedule();
  } else {
    publish({
      status: 'online',
      quality: qualityFromConnection(),
      latency: null,
      at: Date.now(),
    });
    void check();
  }
}
