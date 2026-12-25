import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Bell, BellOff, LogOut, RefreshCw, VolumeX } from 'lucide-react';
import { $sessionId, logout } from '../../stores/clinic';
import { useI18n } from '../../lib/i18n';
import { preloadNotifAudio, unlockNotifAudio } from '../../lib/notifAudio';

type PermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

const readPermission = (): PermissionState => {
  if (typeof window === 'undefined') return 'default';
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission as PermissionState;
};

const storageKeyOf = (sessionId: string): string => `dv_clinic:notif-gate-v1:${sessionId}`;

const readSeen = (sessionId: string): boolean => {
  try {
    return window.localStorage.getItem(storageKeyOf(sessionId)) === 'seen';
  } catch {
    return false;
  }
};

const markSeen = (sessionId: string): void => {
  try {
    window.localStorage.setItem(storageKeyOf(sessionId), 'seen');
  } catch {
    // localStorage bisa diblokir; gate tetap tidak boleh memblokir selamanya.
  }
};

/**
 * Gerbang izin notifikasi browser setelah login. Gate hanya tampil sekali per
 * pengguna/perangkat; setelah itu status izin ditampilkan sebagai banner
 * non-blocking dan dasbor tetap bisa dipakai.
 */
export default function NotificationGate() {
  const sessionId = useStore($sessionId);
  const { t } = useI18n();
  const [permission, setPermission] = useState<PermissionState>('default');
  const [busy, setBusy] = useState(false);
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const [seen, setSeen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setLoaded(false);
      return;
    }
    preloadNotifAudio();
    setPermission(readPermission());
    setSeen(readSeen(sessionId));
    setLoaded(true);
    const onChange = () => setPermission(readPermission());
    const onAudioUnavailable = () => setAudioUnavailable(true);
    window.addEventListener('focus', onChange);
    document.addEventListener('visibilitychange', onChange);
    window.addEventListener('dv:notif-audio-unavailable', onAudioUnavailable);
    return () => {
      window.removeEventListener('focus', onChange);
      document.removeEventListener('visibilitychange', onChange);
      window.removeEventListener('dv:notif-audio-unavailable', onAudioUnavailable);
    };
  }, [sessionId]);

  if (!sessionId || !loaded) return null;

  const acknowledge = () => {
    markSeen(sessionId);
    setSeen(true);
  };

  const audioBanner = audioUnavailable ? (
    <div
      role="status"
      className="no-print fixed bottom-4 left-1/2 z-[80] flex w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 items-start gap-2 rounded-md border border-border bg-surface p-3 shadow-hairline"
    >
      <VolumeX size={14} strokeWidth={1.8} className="mt-0.5 shrink-0 text-warn-ink" aria-hidden="true" />
      <p className="text-[11.5px] leading-relaxed text-muted">{t('notif.audioMissing')}</p>
    </div>
  ) : null;

  if (permission === 'granted') return audioBanner;

  const request = async () => {
    // Klik ini adalah gestur pengguna: sekaligus membuka kunci audio.
    unlockNotifAudio();
    if (typeof Notification === 'undefined') {
      setPermission('unsupported');
      acknowledge();
      return;
    }
    if (Notification.permission === 'denied') {
      setPermission('denied');
      acknowledge();
      return;
    }
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result as PermissionState);
    } catch {
      setPermission(readPermission());
    } finally {
      setBusy(false);
      // Jangan blokir navigasi berikutnya, termasuk bila izin ditolak/ditutup.
      acknowledge();
    }
  };

  const statusBanner = (title: string, body: string, detail?: string) => (
    <div
      role="status"
      className="no-print fixed bottom-4 left-1/2 z-[80] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 rounded-md border border-border bg-surface p-3 shadow-hairline"
    >
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
        <BellOff size={12} strokeWidth={1.9} aria-hidden="true" /> {title}
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-muted">{body}</p>
      {detail && <p className="mt-1 font-mono text-[10.5px] text-muted">{detail}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => void request()} className="btn btn-primary btn-sm">
          <Bell size={12} strokeWidth={1.9} aria-hidden="true" /> {t('notif.grant')}
        </button>
        <button
          type="button"
          onClick={() => {
            logout();
            window.location.href = '/staff-portal/';
          }}
          className="btn btn-secondary btn-sm"
        >
          <LogOut size={12} strokeWidth={1.9} aria-hidden="true" /> {t('notif.logout')}
        </button>
      </div>
    </div>
  );

  if (permission === 'unsupported') {
    if (seen) return audioBanner;
    return (
      <div
        role="status"
        className="no-print fixed bottom-4 left-1/2 z-[80] w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 rounded-md border border-border bg-surface p-3 shadow-hairline"
      >
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          <BellOff size={12} strokeWidth={1.9} aria-hidden="true" /> {t('notif.unsupportedTitle')}
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">{t('notif.unsupportedBody')}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={acknowledge} className="btn btn-secondary btn-sm">
            {t('notif.continue')}
          </button>
          <button
            type="button"
            onClick={() => {
              logout();
              window.location.href = '/staff-portal/';
            }}
            className="btn btn-secondary btn-sm"
          >
            <LogOut size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('notif.logout')}
          </button>
        </div>
      </div>
    );
  }

  if (seen) {
    if (permission === 'denied') {
      return (
        <>
          {audioBanner}
          {statusBanner(t('notif.deniedTitle'), t('notif.deniedBody'), t('notif.deniedPath'))}
        </>
      );
    }
    if (permission === 'default') {
      return (
        <>
          {audioBanner}
          {statusBanner(t('notif.gateTitle'), t('notif.gateBody'))}
        </>
      );
    }
    return audioBanner;
  }

  return (
    <div className="no-print fixed inset-0 z-[95] flex items-center justify-center bg-bg/85 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notif-gate-title"
        className="w-full max-w-[440px] rounded-md border border-border bg-surface p-5 shadow-hairline"
      >
        <span
          className="flex h-10 w-10 items-center justify-center rounded-sm bg-sand text-sand-ink"
          aria-hidden="true"
        >
          <Bell size={18} strokeWidth={1.8} />
        </span>
        <h2 id="notif-gate-title" className="mt-3 text-[16px] font-semibold text-ink">
          {t('notif.gateTitle')}
        </h2>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{t('notif.gateBody')}</p>

        {permission === 'denied' ? (
          <div className="mt-3 rounded-sm border border-border bg-surface-alt p-3 text-[11.5px] leading-relaxed text-muted">
            <p className="font-semibold text-ink">{t('notif.deniedTitle')}</p>
            <p className="mt-1">{t('notif.deniedBody')}</p>
            <p className="mt-1 font-mono text-[10.5px]">{t('notif.deniedPath')}</p>
          </div>
        ) : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {permission === 'denied' ? (
            <button
              type="button"
              onClick={() => void request()}
              className="btn btn-primary flex-1"
            >
              <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
              {t('notif.retry')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void request()}
              disabled={busy}
              className="btn btn-primary flex-1 disabled:opacity-60"
            >
              <Bell size={14} strokeWidth={1.8} aria-hidden="true" />
              {busy ? t('common.loading') : t('notif.grant')}
            </button>
          )}
          <button type="button" onClick={acknowledge} className="btn btn-secondary sm:w-auto">
            {t('notif.continue')}
          </button>
          <button
            type="button"
            onClick={() => {
              logout();
              window.location.href = '/staff-portal/';
            }}
            className="btn btn-secondary sm:w-auto"
          >
            <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
            {t('notif.logout')}
          </button>
        </div>
      </div>
    </div>
  );
}
