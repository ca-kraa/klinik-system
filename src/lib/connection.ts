import { atom } from 'nanostores';
import { apiUrl } from './apiBase';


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


export function initConnectionMonitor(): void {
  if (typeof window === 'undefined' || monitorStarted) return;
  monitorStarted = true;
  window.addEventListener('online', () => $connection.set('online'));
  window.addEventListener('offline', () => $connection.set('offline'));
}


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


export function markConnectionReachable(): void {
  $connection.set('online');
}


export function markConnectionUnreachable(): void {
  $connection.set('offline');
}
