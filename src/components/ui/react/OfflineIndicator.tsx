import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { WifiOff } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { isDesktopApp } from '../../../lib/platform';
import { $syncStatus } from '../../../lib/sync';

const FADE_OUT_MS = 220;
const INTERNET_POLL_MS = 45_000;

type ConnectionState = 'ok' | 'offline' | 'server' | 'lan';

/**
 * Indikator jaringan global. Baru dirender setelah hidrasi dan hanya saat
 * koneksi bermasalah, sehingga HTML server tetap identik. Ikon SVG berdenyut
 * dengan cincin radar; saat koneksi kembali badge memudar keluar.
 *
 * Tiga kondisi dibedakan:
 * - offline : perangkat tanpa jaringan sama sekali.
 * - server  : jaringan ada, tetapi server aplikasi tidak menjawab.
 * - lan     : hanya jaringan lokal, internet tidak tersedia (aplikasi desktop).
 */
export default function OfflineIndicator() {
  const { t } = useI18n();
  const syncStatus = useStore($syncStatus);
  const [mounted, setMounted] = useState(false);
  const [deviceOffline, setDeviceOffline] = useState(false);
  const [internetOffline, setInternetOffline] = useState(false);
  const [shown, setShown] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const sync = () => setDeviceOffline(window.navigator.onLine === false);
    setMounted(true);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  // Aplikasi desktop: server lokal tahu apakah perangkat benar-benar punya
  // internet. Tanpa ini, jaringan LAN saja tetap terbaca "online" oleh browser.
  useEffect(() => {
    if (!mounted || !isDesktopApp()) return;
    let cancelled = false;
    const check = async () => {
      if (window.navigator.onLine === false) return;
      try {
        const response = await fetch('/api/local/internet', { cache: 'no-store' });
        if (!response.ok) return;
        const data = (await response.json()) as { online?: boolean };
        if (!cancelled && typeof data.online === 'boolean') setInternetOffline(!data.online);
      } catch {
        // Server tidak terjangkau: badge "server" yang menangani kasus ini.
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), INTERNET_POLL_MS);
    window.addEventListener('online', check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [mounted]);

  const state: ConnectionState = deviceOffline
    ? 'offline'
    : syncStatus === 'offline'
      ? 'server'
      : internetOffline
        ? 'lan'
        : 'ok';

  // Tahan elemen selama animasi keluar, lalu lepaskan dari DOM.
  useEffect(() => {
    if (state !== 'ok') {
      setShown(true);
      setLeaving(false);
      return;
    }
    if (!shown) return;
    setLeaving(true);
    const timer = window.setTimeout(() => {
      setShown(false);
      setLeaving(false);
    }, FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [state, shown]);

  if (!mounted || !shown) return null;

  const titleKey =
    state === 'lan' ? 'offline.lanTitle' : state === 'server' ? 'offline.serverTitle' : 'offline.title';
  const bodyKey =
    state === 'lan' ? 'offline.lanBody' : state === 'server' ? 'offline.serverBody' : 'offline.body';

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`anim-rise fixed bottom-4 left-4 z-[60] flex max-w-[320px] items-center gap-2.5 rounded-sm border ${
        state === 'lan' ? 'border-warn-ink/30' : 'border-danger-ink/30'
      } bg-surface px-3 py-2 shadow-hairline transition-opacity duration-200 motion-reduce:transition-none ${
        leaving ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <span
        className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          state === 'lan' ? 'bg-warn-bg text-warn-ink' : 'bg-danger-bg text-danger-ink'
        }`}
        aria-hidden="true"
      >
        <span
          className={`offline-ring absolute inset-0 rounded-full border ${
            state === 'lan' ? 'border-warn-ink/45' : 'border-danger-ink/45'
          }`}
        />
        <WifiOff size={15} strokeWidth={1.9} className="offline-wifi relative" />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold text-ink">{t(titleKey)}</span>
        <span className="mt-0.5 block text-[10px] leading-snug text-muted">{t(bodyKey)}</span>
      </span>
    </div>
  );
}
