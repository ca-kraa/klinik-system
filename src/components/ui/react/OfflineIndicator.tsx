import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';

/**
 * Indikator jaringan global. Baru dirender setelah hidrasi dan hanya saat
 * perangkat kehilangan koneksi, sehingga HTML server tetap identik.
 */
export default function OfflineIndicator() {
  const { t } = useI18n();
  const [offline, setOffline] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(window.navigator.onLine === false);
    setMounted(true);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  if (!mounted || !offline) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className="anim-rise fixed bottom-4 left-4 z-[60] flex max-w-[280px] items-center gap-2.5 rounded-sm border border-danger-ink/30 bg-surface px-3 py-2 shadow-hairline"
    >
      <span
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-danger-bg text-danger-ink"
        aria-hidden="true"
      >
        <span className="offline-ring absolute inset-0 rounded-full border border-danger-ink/45" />
        <WifiOff size={15} strokeWidth={1.9} className="offline-wifi relative" />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-semibold text-ink">{t('offline.title')}</span>
        <span className="mt-0.5 block text-[10px] leading-snug text-muted">{t('offline.body')}</span>
      </span>
    </div>
  );
}
