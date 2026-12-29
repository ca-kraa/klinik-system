import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, RefreshCw, Save } from 'lucide-react';
import { apiFetch } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { isDesktopApp } from '../../../lib/platform';
import Select from '../../ui/react/Select';

interface Props {
  canManage?: boolean;
}

interface UpdateConfig {
  configured: boolean;
  endpoint: string;
  hasSecret: boolean;
  header: string;
  headerFormat: string;
  autoCheck: boolean;
  lastCheck: number;
}

type UpdateInfo = { version: string; notes: string };

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface';

const isNewerVersion = (candidate: string, current: string): boolean => {
  const parse = (value: string) =>
    value
      .replace(/^v/i, '')
      .split(/[.\-+]/)
      .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(candidate);
  const b = parse(current);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
};

/**
 * Kartu pembaruan aplikasi desktop (Tauri Updater).
 * Konfigurasi (endpoint, secret terenkripsi, header) disimpan di SQLite lewat
 * server lokal dan hanya bisa dikelola Super Admin di aplikasi desktop.
 */
export default function UpdateCard({ canManage = false }: Props) {
  const { t } = useI18n();
  const desktop = isDesktopApp();
  const visible = desktop && canManage;

  const [version, setVersion] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [secret, setSecret] = useState('');
  const [hasSecret, setHasSecret] = useState(false);
  const [headerMode, setHeaderMode] = useState<'Authorization' | 'X-API-Key' | 'custom'>('Authorization');
  const [headerCustom, setHeaderCustom] = useState('');
  const [headerFormat, setHeaderFormat] = useState('Bearer {{secret}}');
  const [autoCheck, setAutoCheck] = useState(false);
  const [lastCheck, setLastCheck] = useState(0);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [installed, setInstalled] = useState(false);

  const applyConfig = (data: Partial<UpdateConfig>) => {
    setEndpoint(String(data.endpoint ?? ''));
    setHasSecret(Boolean(data.hasSecret));
    const header = String(data.header ?? 'Authorization');
    if (header === 'Authorization' || header === 'X-API-Key') {
      setHeaderMode(header);
      setHeaderCustom('');
    } else {
      setHeaderMode('custom');
      setHeaderCustom(header);
    }
    setHeaderFormat(String(data.headerFormat ?? 'Bearer {{secret}}'));
    setAutoCheck(Boolean(data.autoCheck));
    setLastCheck(Number(data.lastCheck ?? 0) || 0);
    setConfigLoaded(true);
  };

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void (async () => {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const current = await getVersion();
        if (!cancelled) setVersion(current);
      } catch {
        // Versi tidak tersedia; tampilan tetap berjalan tanpa nomor versi.
      }
      try {
        const response = await apiFetch('/api/local/app-config/update');
        if (response.ok) {
          const data = (await response.json()) as Partial<UpdateConfig>;
          if (!cancelled) applyConfig(data);
        }
      } catch {
        // Gagal memuat konfigurasi; form tetap bisa diisi manual.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  if (!visible) return null;

  const effectiveHeader =
    headerMode === 'custom' ? headerCustom.trim().replace(/[^A-Za-z0-9-]/g, '') || 'Authorization' : headerMode;

  const saveConfig = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const payload: Record<string, unknown> = {
        endpoint: endpoint.trim(),
        header: effectiveHeader,
        headerFormat: headerFormat.trim(),
        autoCheck,
      };
      if (secret.trim()) payload.secret = secret.trim();
      const response = await apiFetch('/api/local/app-config/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error('save');
      const data = (await response.json()) as Partial<UpdateConfig>;
      applyConfig(data);
      setSecret('');
      setMessage(t('update.saved'));
    } catch {
      setError(t('update.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const checkUpdate = async () => {
    if (checking || installing) return;
    setChecking(true);
    setError('');
    setMessage('');
    setUpdate(null);
    setInstalled(false);
    try {
      const response = await apiFetch('/api/local/app-config/update/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        manifest?: { version?: string; notes?: string };
      };
      if (!response.ok) throw new Error('request');
      if (!data.ok) {
        if (data.error === 'not_configured') setMessage(t('update.notConfigured'));
        else setError(t('update.endpointError'));
        return;
      }
      const newVersion = String(data.manifest?.version ?? '');
      if (newVersion && isNewerVersion(newVersion, version)) {
        setUpdate({ version: newVersion, notes: String(data.manifest?.notes ?? '') });
      } else {
        setMessage(t('update.upToDate', { version: version ? `v${version}` : '' }));
      }
    } catch {
      setError(t('update.endpointError'));
    } finally {
      setChecking(false);
    }
  };

  const downloadAndInstall = async () => {
    if (!update) return;
    if (installing) return;
    setInstalling(true);
    setError('');
    setProgress(0);
    try {
      // Endpoint + header selalu diambil dari konfigurasi SQLite (bukan
      // endpoint statis di tauri.conf.json).
      const preparedResponse = await apiFetch('/api/local/app-config/update/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!preparedResponse.ok) throw new Error('prepare');
      const prepared = (await preparedResponse.json()) as {
        endpoint?: string;
        headers?: [string, string][];
      };
      if (!prepared.endpoint) throw new Error('endpoint');
      const { invoke, Channel } = await import('@tauri-apps/api/core');
      let total = 0;
      let downloaded = 0;
      const progressChannel = new Channel<{ event?: string; chunk?: number; total?: number | null }>();
      progressChannel.onmessage = (message) => {
        if (message.event === 'progress') {
          if (typeof message.total === 'number' && message.total > 0) total = message.total;
          downloaded += message.chunk ?? 0;
          if (total > 0) setProgress(Math.min(99, Math.round((downloaded / total) * 100)));
        } else if (message.event === 'finished') {
          setProgress(100);
        }
      };
      await invoke('update_install_custom', {
        endpoint: prepared.endpoint,
        headers: prepared.headers ?? [],
        onProgress: progressChannel,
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

  const headerOptions = [
    { value: 'Authorization', label: t('update.headerAuthorization') },
    { value: 'X-API-Key', label: t('update.headerApiKey') },
    { value: 'custom', label: t('update.headerCustom') },
  ];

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
            {version && (
              <p className="mt-1 text-[12px] text-ink">
                {t('update.version')}: <span className="font-mono">v{version}</span>
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void checkUpdate()}
          disabled={checking || installing || !configLoaded}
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
      </div>

      {!endpoint && configLoaded && (
        <p className="mt-3 text-[12px] text-muted">{t('update.notConfigured')}</p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {t('update.endpoint')}
          </span>
          <input
            type="url"
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
            placeholder="https://dermave.id/updates/latest.json"
            className={`${inputClass} mt-1`}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {t('update.secret')}
          </span>
          <input
            type="password"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            placeholder={hasSecret ? t('update.secretPlaceholder') : ''}
            className={`${inputClass} mt-1`}
            autoComplete="new-password"
          />
          {hasSecret && (
            <span className="mt-1 block text-[11px] text-muted">{t('update.secretSaved')}</span>
          )}
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {t('update.header')}
          </span>
          <div className="mt-1">
            <Select
              value={headerMode}
              options={headerOptions}
              onChange={(value) => setHeaderMode(value as 'Authorization' | 'X-API-Key' | 'custom')}
              ariaLabel={t('update.header')}
              className="w-full"
              size="md"
            />
          </div>
        </label>
        {headerMode === 'custom' && (
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              {t('update.headerCustom')}
            </span>
            <input
              type="text"
              value={headerCustom}
              onChange={(event) => setHeaderCustom(event.target.value)}
              placeholder="X-Custom-Key"
              className={`${inputClass} mt-1`}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
        )}
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            {t('update.headerFormat')}
          </span>
          <input
            type="text"
            value={headerFormat}
            onChange={(event) => setHeaderFormat(event.target.value)}
            placeholder="Bearer {{secret}}"
            className={`${inputClass} mt-1 font-mono text-[12px]`}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="mt-1 inline-flex items-center gap-2 text-[12px] text-ink sm:col-span-2">
          <input
            type="checkbox"
            checked={autoCheck}
            onChange={(event) => setAutoCheck(event.target.checked)}
            className="h-4 w-4 accent-brand"
          />
          {t('update.autoCheck')}
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void saveConfig()}
          disabled={saving}
          className="tap inline-flex h-9 items-center justify-center gap-1.5 rounded-sm bg-brand px-3 text-[12px] font-medium text-white hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-60"
        >
          <Save size={13} strokeWidth={1.9} aria-hidden="true" />
          {saving ? t('update.saving') : t('update.save')}
        </button>
        {lastCheck > 0 && (
          <span className="text-[11px] text-muted">
            {t('update.lastCheck')}: {new Date(lastCheck).toLocaleString('id-ID')}
          </span>
        )}
      </div>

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
