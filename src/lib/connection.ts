import { atom } from 'nanostores';
import { apiUrl } from './apiBase';

/**
 * Status koneksi ke backend produksi (`https://dermave.id` di aplikasi desktop).
 *
 * Sengaja TIDAK memakai polling / `setInterval`. Pemeriksaan hanya terjadi:
 * 1. sekali saat aplikasi dibuka (`checkConnection()` dari Splash/indikator),
 * 2. saat event perangkat `online`/`offline`,
 * 3. saat pengguna menekan aksi (Masuk, Refresh, atau tombol Cek Koneksi).
 *
 * Status `offline` hanya diberikan bila pemeriksaan ke server gagal di level
 * jaringan (fetch gagal/timeout/DNS). Respons HTTP 4xx/5xx berarti server
 * terjangkau, jadi status tetap `online`.
 */
export type ConnectionStatus = 'unknown' | 'online' | 'offline';

export const $connection = atom<ConnectionStatus>('unknown');

const CHECK_TIMEOUT_MS = 5_000;

let inflight: Promise<ConnectionStatus> | null = null;
let monitorStarted = false;

const withTimeout = async (
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Respons HTTP apa pun (termasuk 401/403/404/500) membuktikan server
 * terjangkau. Bila fetch CORS gagal, coba probe `no-cors`: bila probe berhasil
 * berarti server hidup (hanya CORS yang menolak), bukan offline.
 */
const probeReachable = async (): Promise<boolean> => {
  const url = apiUrl('/api/ping');
  try {
    await withTimeout(url, { method: 'GET', cache: 'no-store', credentials: 'omit' }, CHECK_TIMEOUT_MS);
    return true;
  } catch {
    try {
      await withTimeout(
        url,
        { method: 'GET', mode: 'no-cors', cache: 'no-store', credentials: 'omit' },
        CHECK_TIMEOUT_MS,
      );
      return true;
    } catch {
      return false;
    }
  }
};

/**
 * Pasang listener event perangkat sekali per halaman. Event `online`/`offline`
 * langsung memperbarui indikator tanpa request tambahan.
 */
export function initConnectionMonitor(): void {
  if (typeof window === 'undefined' || monitorStarted) return;
  monitorStarted = true;
  window.addEventListener('online', () => $connection.set('online'));
  window.addEventListener('offline', () => $connection.set('offline'));
}

/**
 * Cek koneksi on-demand. Tanpa `force`, hasil yang sudah diketahui dipakai
 * ulang (cache) sehingga pemeriksaan awal hanya terjadi sekali. `force: true`
 * dipakai hanya sebagai respons langsung dari aksi pengguna.
 */
export function checkConnection(options: { force?: boolean } = {}): Promise<ConnectionStatus> {
  const force = options.force === true;
  if (!force && $connection.get() !== 'unknown') {
    return Promise.resolve($connection.get());
  }
  if (inflight) return inflight;
  const run = (async (): Promise<ConnectionStatus> => {
    const reachable = await probeReachable();
    const next: ConnectionStatus = reachable ? 'online' : 'offline';
    $connection.set(next);
    return next;
  })();
  inflight = run;
  void run.finally(() => {
    if (inflight === run) inflight = null;
  });
  return run;
}

/** Tandai server terjangkau dari respons HTTP permintaan pengguna. */
export function markConnectionReachable(): void {
  $connection.set('online');
}

/** Tandai server tidak terjangkau dari kegagalan jaringan permintaan pengguna. */
export function markConnectionUnreachable(): void {
  $connection.set('offline');
}
