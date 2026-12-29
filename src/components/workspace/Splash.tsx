import { useEffect, useRef, useState } from 'react';
import { isDesktopApp } from '../../lib/platform';
import { apiUrl } from '../../lib/apiBase';
import { CLINIC } from '../../stores/seed';
import { useI18n, type TranslationKey } from '../../lib/i18n';

type SplashStep = 'preparing' | 'ping' | 'sync' | 'ready' | 'offline' | 'error';

const STEP_KEYS: Record<SplashStep, TranslationKey> = {
  preparing: 'splash.preparing',
  ping: 'splash.checking',
  sync: 'splash.loading',
  ready: 'splash.ready',
  offline: 'splash.offline',
  error: 'splash.error',
};

const SPLASH_DONE_KEY = 'dv_splash_done';
const SIDECAR_TIMEOUT_MS = 15_000;

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Beri tahu shell Tauri bahwa halaman siap dirender (tutup splash native). */
const notifyAppReady = (): void => {
  if (!isDesktopApp()) return;
  void import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke('app_ready'))
    .catch(() => undefined);
};

/** Tampilkan isi halaman lagi setelah splash selesai. */
const releaseBootLock = (): void => {
  document.documentElement.classList.remove('dv-booting');
};

const fetchWithTimeout = async (url: string, timeoutMs: number): Promise<Response | null> => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    return response.ok ? response : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
};

/**
 * Preloader splash (opsi B: overlay pada jendela utama).
 * Hanya tampil di aplikasi desktop, sekali per peluncuran.
 */
export default function Splash() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [step, setStep] = useState<SplashStep>('preparing');
  const [logoFailed, setLogoFailed] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current || !isDesktopApp()) return;
    startedRef.current = true;
    try {
      if (window.sessionStorage.getItem(SPLASH_DONE_KEY)) {
        notifyAppReady();
        return;
      }
    } catch {
      // sessionStorage tidak tersedia: tetap tampilkan splash.
    }

    let cancelled = false;
    // Tandai splash sudah dimulai segera, supaya halaman tujuan (mis. workspace)
    // yang dimuat saat navigasi di tengah splash tidak menampilkan splash kedua.
    try {
      window.sessionStorage.setItem(SPLASH_DONE_KEY, '1');
    } catch {
      // sessionStorage tidak tersedia: abaikan.
    }
    setVisible(true);

    const failTimer = window.setTimeout(() => {
      if (!cancelled) {
        setStep('error');
        notifyAppReady();
      }
    }, SIDECAR_TIMEOUT_MS);

    const finish = async (finalStep: SplashStep) => {
      if (cancelled) return;
      setStep(finalStep);
      await sleep(320);
      if (cancelled) return;
      setLeaving(true);
      await sleep(220);
      if (cancelled) return;
      try {
        window.sessionStorage.setItem(SPLASH_DONE_KEY, '1');
      } catch {
        // abaikan
      }
      setVisible(false);
      releaseBootLock();
      notifyAppReady();
    };

    void (async () => {
      await sleep(220);
      if (cancelled) return;
      setStep('ping');
      // Status jaringan dari perangkat saja (tanpa request ke server).
      await Promise.race([document.fonts?.ready ?? Promise.resolve(), sleep(1_200)]).catch(() => undefined);
      if (cancelled) return;
      if (window.navigator.onLine === false) {
        setStep('offline');
        await sleep(1_200);
        window.clearTimeout(failTimer);
        await finish('offline');
        return;
      }
      setStep('sync');
      await fetchWithTimeout(apiUrl('/api/ping'), 4_500);
      if (cancelled) return;
      window.clearTimeout(failTimer);
      await finish('ready');
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(failTimer);
      // Navigasi atau unmount tidak boleh meninggalkan halaman tersembunyi.
      releaseBootLock();
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 bg-bg px-6 text-center transition-opacity duration-200 motion-reduce:transition-none ${
        leaving ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {logoFailed ? (
        <p className="anim-fade-up text-[22px] font-semibold tracking-[0.08em] text-ink motion-reduce:animate-none">
          {CLINIC.name}
        </p>
      ) : (
        <img
          src="/images/brand/derma-ve-logo-square.svg"
          alt={CLINIC.name}
          width={120}
          height={120}
          onError={() => setLogoFailed(true)}
          className="anim-fade-up h-[120px] w-[120px] object-contain motion-reduce:animate-none"
        />
      )}
      {step !== 'error' && (
        <div
          aria-hidden="true"
          className="h-7 w-7 rounded-full border-2 border-border border-t-brand animate-spin motion-reduce:animate-none"
        />
      )}
      <p
        className={`text-[13px] font-medium ${
          step === 'error' ? 'max-w-[320px] text-danger' : step === 'offline' ? 'text-warn-ink' : 'text-muted'
        }`}
      >
        {t(STEP_KEYS[step])}
      </p>
      {step === 'error' && (
        <button
          type="button"
          onClick={() => {
            setVisible(false);
            releaseBootLock();
            notifyAppReady();
          }}
          className="tap inline-flex h-9 items-center rounded-md border border-border bg-surface px-3 text-[12px] font-semibold text-ink hover:bg-surface-alt"
        >
          {t('splash.dismiss')}
        </button>
      )}
    </div>
  );
}
