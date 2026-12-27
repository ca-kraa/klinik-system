import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { appHeaders, isDesktopApp } from '../../lib/platform';
import { useI18n } from '../../lib/i18n';

const AUTO_CHECK_DELAY_MS = 5_000;

/**
 * Cek pembaruan otomatis saat aplikasi desktop dibuka (tanpa menahan boot).
 * Server lokal membaca flag autoCheck + rate limit 24 jam dari SQLite.
 * Kegagalan diabaikan tanpa toast error.
 */
export default function UpdateAutoCheck() {
  const { t } = useI18n();
  const [version, setVersion] = useState('');
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!isDesktopApp()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          let current = '';
          try {
            const { getVersion } = await import('@tauri-apps/api/app');
            current = await getVersion();
          } catch {
            // Versi tidak tersedia; server tetap mengecek manifest.
          }
          const response = await fetch('/api/local/app-config/update/auto-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...appHeaders() },
            body: JSON.stringify({ version: current }),
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!response.ok) return;
          const data = (await response.json()) as {
            update?: { version?: string } | null;
          };
          if (!cancelled && data.update?.version) setVersion(String(data.update.version));
        } catch {
          // Gagal diam-diam.
        }
      })();
    }, AUTO_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (!version || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-clarity-mask="true"
      className="anim-rise fixed bottom-4 right-4 z-[70] flex w-[300px] max-w-[calc(100vw-2rem)] items-start gap-2.5 rounded-sm border border-border bg-surface px-3 py-2.5 shadow-hairline"
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
        aria-hidden="true"
      >
        <Download size={15} strokeWidth={1.8} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] leading-snug text-ink">{t('update.banner', { version })}</p>
        <a
          href="/workspace/pengaturan"
          className="mt-1.5 inline-flex text-[12px] font-semibold text-brand underline-offset-2 hover:underline"
        >
          {t('update.bannerOpen')}
        </a>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label={t('update.bannerClose')}
        className="tap -mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-sand hover:text-ink"
      >
        <X size={14} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
