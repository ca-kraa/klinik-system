import { atom } from 'nanostores';
import { pushToast } from '../components/ui/react/Toast';
import { translateNow } from './i18n';

export type NetworkQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'offline';
export type NetworkStatus = 'online' | 'reconnecting' | 'offline';

export interface NetworkState {
  status: NetworkStatus;
  quality: NetworkQuality;
  /** Estimasi latensi dari Network Information API (bukan ping terukur). */
  latency: number | null;
  at: number;
}

const INITIAL: NetworkState = {
  status: 'reconnecting',
  quality: 'offline',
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

const qualityFromConnection = (info: NetworkInformationLike | null): NetworkQuality => {
  if (!info) return 'good';
  if (info.effectiveType === '4g' && (info.downlink ?? 0) >= 10) return 'excellent';
  if (info.effectiveType === '4g') return 'good';
  if (info.effectiveType === '3g') return 'fair';
  if (info.effectiveType === '2g' || info.effectiveType === 'slow-2g') return 'poor';
  return 'good';
};

/** Latensi hanya dari perangkat; null bila browser tidak menyediakannya. */
const latencyFromConnection = (info: NetworkInformationLike | null): number | null => {
  const value = info?.rtt;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
};

const stateFromDevice = (status: NetworkStatus): NetworkState => {
  const info = connectionInfo();
  const latency = latencyFromConnection(info);
  return {
    status,
    quality: status === 'offline' ? 'offline' : qualityFromConnection(info),
    latency: status === 'offline' ? null : latency,
    at: Date.now(),
  };
};

/**
 * Status jaringan murni dari perangkat: navigator.onLine, event online/offline,
 * dan Network Information API. Tidak ada fetch/ping ke server dan tidak ada
 * interval apa pun.
 */
export function startPing(): void {
  if (typeof window === 'undefined') return;
  const globalKey = '__dvClinicNetworkStarted';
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

  const sync = () => publish(stateFromDevice(navigator.onLine === false ? 'offline' : 'online'));
  const onOffline = () => publish(stateFromDevice('offline'));
  const onOnline = () => {
    // Saat perangkat kembali online, tampilkan "menyambung ulang" sebentar lalu
    // online berdasarkan data perangkat.
    publish(stateFromDevice('reconnecting'));
    window.setTimeout(sync, 600);
  };
  const onConnectionChange = () => {
    if (navigator.onLine === false) return;
    publish(stateFromDevice('online'));
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  const connection = connectionInfo();
  connection?.addEventListener?.('change', onConnectionChange);

  publish(stateFromDevice(navigator.onLine === false ? 'offline' : 'online'));

  window.addEventListener(
    'pagehide',
    () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      connection?.removeEventListener?.('change', onConnectionChange);
    },
    { once: true },
  );
}
