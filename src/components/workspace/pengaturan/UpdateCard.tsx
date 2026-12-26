import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, RefreshCw } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { isDesktopApp } from '../../../lib/platform';
import type { Update } from '@tauri-apps/plugin-updater';

type UpdateInfo = { version: string; notes: string };

/** Kartu pembaruan aplikasi desktop (Tauri Updater). */
export default function UpdateCard() {
  const { t } = useI18n();
  const desktop = isDesktopApp();
  const [version, setVersion] = useState('');
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [installed, setInstalled] = useState(false);
  const updateRef = useRef<Update | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    void (async () => {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const current = await getVersion();
        if (!cancelled) setVersion(current);
      } catch {
        // Versi tidak tersedia; tampilan tetap berjalan tanpa nomor versi.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktop]);

  const checkUpdate = async () => {
    if (checking || installing) return;
    setChecking(true);
    setError('');
    setMessage('');
    setUpdate(null);
    setInstalled(false);
    updateRef.current = null;
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const result = await check();
      if (result) {
        updateRef.current = result;
        setUpdate({ version: result.version, notes: result.body ?? '' });
      } else {
        setMessage(t('update.upToDate', { version: version ? `v${version}` : '' }));
      }
    } catch {
      setError(t('update.error'));
    } finally {
      setChecking(false);
    }
  };

  const downloadAndInstall = async () => {
    const pending = updateRef.current;
    if (!pending || installing) return;
    setInstalling(true);
    setError('');
    setProgress(0);
    try {
      let total = 0;
      let downloaded = 0;
      await pending.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? 0;
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (total > 0) setProgress(Math.min(99, Math.round((downloaded / total) * 100)));
        } else if (event.event === 'Finished') {
          setProgress(100);
        }
      });
      setProgress(100);
      setInstalled(true);
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch {
      setError(t('update.error'));
      setInstalling(false);
    }
  };

  return (
    <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <RefreshCw size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('update.title')}
            </p>
            <p className="mt-1 text-[12px] text-muted">{t('update.desc')}</p>
            {desktop && version && (
              <p className="mt-1 text-[12px] text-ink">
                {t('update.version')}: <span className="font-mono">v{version}</span>
              </p>
            )}
          </div>
        </div>
        {desktop && (
          <button
            type="button"
            onClick={() => void checkUpdate()}
            disabled={checking || installing}
            className="tap inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-60"
          >
            <RefreshCw
              size={13}
              strokeWidth={1.9}
              aria-hidden="true"
              className={checking ? 'animate-spin motion-reduce:animate-none' : ''}
            />
            {checking ? t('update.checking') : t('update.check')}
          </button>
        )}
      </div>

      {!desktop && <p className="mt-3 text-[12px] text-muted">{t('update.appOnly')}</p>}

      {message && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink">
          <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" className="text-brand" />
          {message}
        </p>
      )}

      {update && !installed && (
        <div className="mt-3 space-y-2 rounded-sm border border-border bg-bg/40 p-3">
          <p className="text-[12px] font-medium text-ink">
            {t('update.available', { version: update.version })}
          </p>
          {update.notes.trim() && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                {t('update.notes')}
              </p>
              <p className="mt-1 whitespace-pre-line text-[12px] leading-relaxed text-ink">
                {update.notes}
              </p>
            </div>
          )}
          {installing ? (
            <div>
              <p className="text-[12px] text-ink">
                {t('update.downloading', { percent: progress })}
              </p>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-sm bg-sand">
                <div
                  className="h-full bg-brand transition-[width] duration-200 motion-reduce:transition-none"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void downloadAndInstall()}
              className="tap inline-flex h-9 items-center justify-center gap-1.5 rounded-sm bg-brand px-3 text-[12px] font-medium text-white hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Download size={13} strokeWidth={1.9} aria-hidden="true" />
              {t('update.download')}
            </button>
          )}
        </div>
      )}

      {installed && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink">
          <CheckCircle2 size={14} strokeWidth={1.9} aria-hidden="true" className="text-brand" />
          {t('update.installed')}
        </p>
      )}

      {error && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-warn-ink" role="alert">
          <AlertCircle size={14} strokeWidth={1.9} aria-hidden="true" />
          {error}
        </p>
      )}
    </section>
  );
}
