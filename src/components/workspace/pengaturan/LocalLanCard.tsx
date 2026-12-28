import { useEffect, useState } from 'react';
import { Network, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { pushToast } from '../../ui/react/Toast';

interface LocalSettings {
  local: boolean;
  desktop: boolean;
  lan: boolean;
  port: number;
  lanUrls: string[];
}

/** Kartu khusus aplikasi desktop (Tauri): toggle akses LAN, default mati. */
export default function LocalLanCard() {
  const { t } = useI18n();
  const [info, setInfo] = useState<LocalSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch('/api/local/settings');
        if (!res.ok) return;
        const data = (await res.json()) as LocalSettings;
        if (!cancelled && data?.local && data?.desktop) setInfo(data);
      } catch {
        // Bukan server lokal desktop; kartu tidak ditampilkan.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!info) return null;

  const toggle = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch('/api/local/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lan: !info.lan }),
      });
      if (!res.ok) {
        setError(t('settings.lanError'));
        return;
      }
      const data = (await res.json()) as Partial<LocalSettings>;
      setInfo({ ...info, ...data });
      pushToast(t('settings.lanSaved'));
    } catch {
      setError(t('settings.lanError'));
    } finally {
      setSaving(false);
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
            <Network size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('settings.lanTitle')}
            </p>
            <p className="mt-1 text-[12px] text-muted">{t('settings.lanDesc')}</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={info.lan}
          aria-label={t('settings.lanTitle')}
          onClick={toggle}
          disabled={saving}
          className={`tap inline-flex h-9 shrink-0 items-center gap-2 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 ${
            info.lan
              ? 'border-brand bg-brand text-white hover:bg-brand-hover'
              : 'border-border bg-surface text-ink hover:bg-sand'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${info.lan ? 'bg-white' : 'bg-muted'}`}
            aria-hidden="true"
          />
          {info.lan ? t('settings.lanOn') : t('settings.lanOff')}
        </button>
      </div>

      {info.lan && (
        <div className="mt-3 space-y-1 rounded-sm border border-border bg-bg p-3">
          <p className="text-[11px] font-medium text-muted">{t('settings.lanUrls')}</p>
          {info.lanUrls.length > 0 ? (
            <ul className="space-y-0.5">
              {info.lanUrls.map((url) => (
                <li key={url} className="font-mono text-[12px] tabular-nums text-ink">
                  {url}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-muted">{t('settings.lanNoNetwork')}</p>
          )}
        </div>
      )}

      <div className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-muted">
        <ShieldAlert size={13} strokeWidth={1.8} className="mt-0.5 shrink-0 text-warn-ink" aria-hidden="true" />
        <div className="space-y-1">
          <p>{t('settings.lanWarning')}</p>
          {info.lan && (
            <p>
              {t('settings.lanFirewall', { port: info.port })}{' '}
              <code className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10.5px] text-ink">
                {`New-NetFirewallRule -DisplayName "CAKWE TEAM" -Direction Inbound -LocalPort ${info.port} -Protocol TCP -Action Allow`}
              </code>
            </p>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
          {error}
        </p>
      )}
    </section>
  );
}
