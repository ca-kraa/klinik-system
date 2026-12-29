import { atom } from 'nanostores';
import { pushToast } from '../components/ui/react/Toast';
import { translateNow } from './i18n';
import { $connection, checkConnection, initConnectionMonitor } from './connection';

export type NetworkQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';
export type NetworkStatus = 'online' | 'offline';

export interface NetworkState {
  status: NetworkStatus;
  quality: NetworkQuality;
  /** Estimasi latensi dari Network Information API perangkat (ms), bila tersedia. */
  latency: number | null;
  at: number;
}

const INITIAL: NetworkState = {
  // Jangan mulai dari status offline: status offline hanya dari pemeriksaan
  // koneksi on-demand, bukan tebakan awal dari navigator.onLine.
  status: 'online',
  quality: 'good',
  latency: null,
  at: 0,
};

export const $network = atom<NetworkState>(INITIAL);

export const qualityOf = (latency: number): NetworkQuality => {
  if (latency <= 80) return 'excellent';
  if (latency <= 180) return 'good';
  if (latency <= 400) return 'fair';
  return 'poor';
};

/** 1–4 bar untuk indikator sinyal; 0 saat offline. */
export const barsOf = (state: NetworkState): number => {
  if (state.status !== 'online') return 0;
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

interface NetworkInformationLike extends EventTarget {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

/** Info koneksi perangkat bila browser mendukung Network Information API. */
const connectionInfo = (): NetworkInformationLike | null => {
  if (typeof navigator === 'undefined') return null;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return connection ?? null;
};

const offlineState = (): NetworkState => ({
  status: 'offline',
  quality: 'offline',
  latency: null,
  at: Date.now(),
});

/**
 * Status jaringan mengikuti pemeriksaan koneksi on-demand ($connection),
 * bukan navigator.onLine yang tidak bisa dipercaya. Latensi hanya ditampilkan
 * bila perangkat menyediakan navigator.connection.rtt.
 */
const readDeviceState = (): NetworkState => {
  if (typeof navigator === 'undefined') return offlineState();
  if ($connection.get() === 'offline') return offlineState();
  const connection = connectionInfo();
  const rtt =
    connection && typeof connection.rtt === 'number' && Number.isFinite(connection.rtt) && connection.rtt > 0
      ? Math.round(connection.rtt)
      : null;
  return {
    status: 'online',
    quality: rtt === null ? 'good' : qualityOf(rtt),
    latency: rtt,
    at: Date.now(),
  };
};

/**
 * Memantau status jaringan perangkat. Singleton per halaman agar listener
 * tidak terpasang ganda saat komponen di-remount.
 */
export function startPing(): void {
  if (typeof window === 'undefined') return;
  const globalKey = '__dvClinicPingStarted';
  if ((window as unknown as Record<string, unknown>)[globalKey]) return;
  (window as unknown as Record<string, unknown>)[globalKey] = true;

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

  const sync = () => publish(readDeviceState());
  const onConnectionChange = () => sync();

  initConnectionMonitor();
  void checkConnection();
  connectionInfo()?.addEventListener?.('change', onConnectionChange);
  const unsubscribe = $connection.subscribe(() => sync());

  // Status awal dari cache koneksi (tanpa request tambahan).
  $network.set(readDeviceState());

  window.addEventListener(
    'pagehide',
    () => {
      unsubscribe();
      connectionInfo()?.removeEventListener?.('change', onConnectionChange);
    },
    { once: true },
  );
}
