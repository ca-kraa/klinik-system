import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Bell, BellOff, LogOut, RefreshCw, VolumeX } from 'lucide-react';
import { $sessionId, logout } from '../../stores/clinic';
import { useI18n } from '../../lib/i18n';
import { preloadNotifAudio, unlockNotifAudio } from '../../lib/notifAudio';
import { ensureNotificationPermission, isTauriRuntime } from '../../lib/notifications';

type PermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

const readPermission = (): PermissionState => {
  if (typeof window === 'undefined') return 'default';
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission as PermissionState;
};

const storageKeyOf = (sessionId: string): string => `dv_clinic:notif-gate-v1:${sessionId}`;

const markSeen = (sessionId: string): void => {
  try {
    window.localStorage.setItem(storageKeyOf(sessionId), 'seen');
  } catch {
    // localStorage bisa diblokir; izin granted tetap menjadi sumber kebenaran.
  }
};

/**
 * Gerbang izin notifikasi browser setelah login. Staf wajib mengizinkan
 * notifikasi atau keluar; modal tidak bisa ditutup lewat backdrop, Escape,
 * atau tombol tutup. Setelah izin diberikan, gerbang tidak tampil lagi untuk
 * pengguna/perangkat tersebut.
 */
export default function NotificationGate() {
  const sessionId = useStore($sessionId);
  const { t } = useI18n();
  const [permission, setPermission] = useState<PermissionState>('default');
  const [busy, setBusy] = useState(false);
  const [retryNotice, setRetryNotice] = useState(false);
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setLoaded(false);
      return;
    }
    preloadNotifAudio();
    setRetryNotice(false);
    setLoaded(true);
    // Aplikasi desktop Tauri: lewati gerbang izin browser (WebView2 selalu
    // menolak Notification.requestPermission). Izin diminta lewat API native.
    if (isTauriRuntime()) {
      setPermission('granted');
      void ensureNotificationPermission();
      const onAudioUnavailable = () => setAudioUnavailable(true);
      window.addEventListener('dv:notif-audio-unavailable', onAudioUnavailable);
      return () => {
        window.removeEventListener('dv:notif-audio-unavailable', onAudioUnavailable);
      };
    }
    setPermission(readPermission());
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

  const blocking = Boolean(sessionId) && loaded && permission !== 'granted';

  useEffect(() => {
    if (!blocking) return;
    const blockEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockEscape, true);
    return () => window.removeEventListener('keydown', blockEscape, true);
  }, [blocking]);

  if (!sessionId || !loaded) return null;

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
    if (isTauriRuntime()) {
      setBusy(true);
      const granted = await ensureNotificationPermission();
      setBusy(false);
      if (granted) {
        setPermission('granted');
        markSeen(sessionId);
      }
      return;
    }
    if (typeof Notification === 'undefined') {
      setPermission('unsupported');
      return;
    }
    setBusy(true);
    setRetryNotice(false);
    try {
      const result = await Notification.requestPermission();
      setPermission(result as PermissionState);
      if (result === 'granted') {
        markSeen(sessionId);
      } else if (result === 'default') {
        setRetryNotice(true);
      }
    } catch {
      const current = readPermission();
      setPermission(current);
      if (current !== 'denied' && current !== 'granted') setRetryNotice(true);
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    void logout().finally(() => {
      window.location.href = '/staff-portal/';
    });
  };

  const logoutButton = (
    <button
      type="button"
      onClick={signOut}
      className="btn btn-secondary w-full justify-center"
    >
      <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
      {t('notif.logout')}
    </button>
  );

  const unsupported = permission === 'unsupported';

  return (
    <div className="no-print fixed inset-0 z-[95] flex items-center justify-center bg-bg/85 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="notif-gate-title"
        className="w-full max-w-[460px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-6"
      >
        <span
          className="flex h-10 w-10 items-center justify-center rounded-sm bg-sand text-sand-ink"
          aria-hidden="true"
        >
          <Bell size={18} strokeWidth={1.8} />
        </span>
        <h2 id="notif-gate-title" className="mt-3 text-[16px] font-semibold text-ink">
          {t(unsupported ? 'notif.unsupportedTitle' : 'notif.gateTitle')}
        </h2>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          {t(unsupported ? 'notif.unsupportedBody' : 'notif.gateBody')}
        </p>

        {permission === 'denied' ? (
          <div className="mt-3 rounded-sm border border-border bg-surface-alt p-3 text-[11.5px] leading-relaxed text-muted">
            <p className="font-semibold text-ink">{t('notif.deniedTitle')}</p>
            <p className="mt-1">{t('notif.deniedBody')}</p>
          </div>
        ) : null}

        {retryNotice && permission !== 'denied' && !unsupported ? (
          <p
            role="alert"
            className="mt-3 rounded-sm border border-warn-ink/30 bg-warn-bg px-3 py-2 text-[11.5px] leading-relaxed text-warn-ink"
          >
            {t('notif.retryPrompt')}
          </p>
        ) : null}

        <div className="mt-4 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
          {unsupported ? (
            <div className="sm:col-span-2">{logoutButton}</div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void request()}
                disabled={busy}
                className="btn btn-primary w-full justify-center disabled:opacity-60"
              >
                {permission === 'denied' ? (
                  <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <Bell size={14} strokeWidth={1.8} aria-hidden="true" />
                )}
                {busy
                  ? t('common.loading')
                  : t(permission === 'denied' ? 'notif.retry' : 'notif.grant')}
              </button>
              {logoutButton}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
