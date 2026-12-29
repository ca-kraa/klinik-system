import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Globe, IdCard, Lock, ShieldCheck } from 'lucide-react';
import {
  $sessionId,
  $staff,
  adoptSession,
  clearLocalStateCache,
  clearSensitiveCache,
} from '../../../stores/clinic';
import { ROLE_HOME, type StaffRole } from '../../../stores/seed';
import { fetchActiveSession, loginRemote, requestDesktopToken } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { safeNextPath } from '../../../lib/safeRedirect';
import { isDesktopApp, readDesktopDevice } from '../../../lib/platform';
import { apiBaseUrl } from '../../../lib/apiBase';
import {
  clearDesktopStoredSession,
  loadDesktopDevice,
  loadDesktopSession,
  storeDesktopStoredSession,
} from '../../../lib/desktopSession';
import {
  DESKTOP_FROM_PARAM,
  buildAuthDeepLink,
  readDesktopHandoffParams,
} from '../../../lib/desktopAuth';
import {
  clearPendingIntent,
  intentHref,
  readIntentFromSearch,
  readPendingIntent,
  savePendingIntent,
} from '../../../lib/deepLink';
import { focusFirstInvalid } from '../../../lib/formFocus';
import PasswordInput from '../../ui/react/PasswordInput';
import { unlockNotifAudio } from '../../../lib/notifAudio';
import Spinner from '../../ui/react/Spinner';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';
/** Halaman ganti password; login lewat browser harus kembali ke handoff. */
const changePasswordHref = (next: string | null, handoff: boolean): string => {
  const target = next ?? (handoff ? `/staff-portal?from=${DESKTOP_FROM_PARAM}` : null);
  return `${CHANGE_PASSWORD_HREF}${target ? `?next=${encodeURIComponent(target)}` : ''}`;
};

const nextHref = (): string | null =>
  safeNextPath(new URLSearchParams(window.location.search).get('next'));

/**
 * Deep link yang mendarat di halaman login membawa tujuan lengkap di `next`.
 * Simpan sebagai pending intent (24 jam) agar tetap dilanjutkan walau aplikasi
 * ditutup sebelum staf sempat login.
 */
const rememberDeepLinkTarget = (next: string | null): void => {
  if (!next) return;
  try {
    const target = new URL(next, window.location.origin);
    const intent = readIntentFromSearch(target.search, target.pathname);
    if (intent?.action) savePendingIntent(intent);
  } catch {
    // Tujuan tidak valid: abaikan.
  }
};

/** Tujuan setelah login: `next` > pending deep link > halaman peran. */
const resumeTarget = (next: string | null, fallback: string): string => {
  if (next) return next;
  const pending = readPendingIntent();
  if (!pending) return fallback;
  clearPendingIntent();
  return intentHref(pending);
};

export default function LoginCard() {
  const { t } = useI18n();
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'id' | 'password' | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const [expiredNotice, setExpiredNotice] = useState(false);
  // Halaman login ini dibuka di browser sistem lewat `?from=desktop`: setelah
  // masuk, token sesi dikirim balik ke aplikasi desktop, bukan ke workspace web.
  const [browserHandoff, setBrowserHandoff] = useState(false);
  const [handoff, setHandoff] = useState<'idle' | 'busy' | 'ready' | 'failed'>('idle');
  const [handoffLink, setHandoffLink] = useState('');
  const [handoffAttempt, setHandoffAttempt] = useState(0);
  // Nonce + Device ID dari aplikasi (hanya ada di halaman `?from=desktop`).
  const [handoffParams, setHandoffParams] = useState<{
    state: string | null;
    device: string | null;
  }>({ state: null, device: null });
  const [browserBusy, setBrowserBusy] = useState(false);
  // Form login dirender sejak awal, bukan skeleton. Kalau hidrasi lambat atau
  // gagal (WebView2), HTML pertama tetap berisi form yang bisa dipakai.
  const [checkingSession, setCheckingSession] = useState(false);
  // Tombol kembali hanya untuk web: di aplikasi desktop tidak ada halaman
  // pemasaran untuk dituju. `null` berarti platform belum diketahui (SSR).
  const [desktopApp, setDesktopApp] = useState<boolean | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const notice = params.get('notice');
    if (notice === 'password-updated') setPasswordUpdated(true);
    setDesktopApp(isDesktopApp());
    setBrowserHandoff(params.get('from') === DESKTOP_FROM_PARAM);
    // Nonce + Device ID dari aplikasi dipakai untuk mengikat token handoff.
    setHandoffParams(readDesktopHandoffParams(window.location.search));
    // Rust menolak deep link dengan nonce yang salah/kedaluwarsa, lalu membuka
    // halaman login ini dengan penanda galat.
    if (params.get('auth_error') === 'state') setError(t('login.errDeepLinkState'));
    rememberDeepLinkTarget(nextHref());
  }, []);

  // Periksa sesi di latar belakang setelah form tampil. Bila sesi masih aktif,
  // staf langsung diarahkan ke halaman perannya. Pemeriksaan dibatasi ~3 detik
  // di fetchActiveSession dan tidak pernah menyembunyikan form login.
  useEffect(() => {
    let active = true;
    let redirecting = false;
    const go = (target: string) => {
      redirecting = true;
      window.location.replace(target);
    };
    const redirectFor = (staff: {
      name?: string;
      role?: StaffRole;
      mustChangePassword?: boolean;
    }) => {
      const next = nextHref();
      rememberDeepLinkTarget(next);
      const needsOnboarding =
        staff.mustChangePassword === true || !String(staff.name ?? '').trim();
      if (needsOnboarding) {
        return `/staff-portal/ganti-password${next ? `?next=${encodeURIComponent(next)}` : ''}`;
      }
      return resumeTarget(
        next,
        ROLE_HOME[(staff.role ?? '') as StaffRole] ?? '/workspace/register',
      );
    };

    setCheckingSession(true);
    const pageHandoff =
      new URLSearchParams(window.location.search).get('from') === DESKTOP_FROM_PARAM;
    void (async () => {
      let result: Awaited<ReturnType<typeof fetchActiveSession>>;
      let desktopHadToken = false;
      try {
        // Aplikasi desktop: token diambil dari Windows Credential Manager lewat
        // Rust dan hanya disimpan di memori. Device ID selalu dimuat dulu agar
        // header X-Derma-Device ikut terkirim ke backend produksi.
        if (isDesktopApp()) {
          await loadDesktopDevice();
          desktopHadToken = await loadDesktopSession();
        }
        result = await fetchActiveSession();
      } catch {
        result = { status: 'unreachable' };
      }
      if (!active) return;
      try {
        if (result.status === 'active') {
          const session = result.staff;
          adoptSession({
            id: session.id,
            uuid: session.uuid,
            name: session.name ?? '',
            role: session.role,
            mustChangePassword:
              session.mustChangePassword === true || !String(session.name ?? '').trim(),
            avatarUrl: session.avatarUrl,
          });
          if (pageHandoff) {
            // Login lewat browser: kirim sesi kembali ke aplikasi desktop.
            setHandoffAttempt((attempt) => attempt + 1);
            return;
          }
          go(redirectFor(session));
          return;
        }
        if (result.status === 'none') {
          const hadLocal = Boolean($sessionId.get());
          // Token desktop ditolak/tidak sah di backend produksi: hapus dari
          // Credential Manager dan bersihkan cache state lokal lama.
          if (isDesktopApp()) {
            await clearDesktopStoredSession();
            clearLocalStateCache();
            if (hadLocal || desktopHadToken) setExpiredNotice(true);
          } else if (hadLocal) {
            $sessionId.set(null);
            clearSensitiveCache();
            setExpiredNotice(true);
          } else if (new URLSearchParams(window.location.search).get('expired') === '1') {
            setExpiredNotice(true);
          }
          return;
        }
        if (result.status === 'unreachable' && isDesktopApp()) {
          // Aplikasi desktop tidak memakai sesi lokal lama saat backend tidak
          // terjangkau; cache lokal dibersihkan agar data lama tidak tampil.
          const hadLocal = Boolean($sessionId.get());
          clearLocalStateCache();
          if (hadLocal) setExpiredNotice(true);
          return;
        }
        // Tanpa backend (mode localStorage): pakai sesi lokal yang masih sah.
        const localId = $sessionId.get();
        const member = localId
          ? $staff.get().find((row) => row.id === localId && row.active !== false)
          : undefined;
        if (member) {
          go(redirectFor(member));
          return;
        }
        if (localId) {
          $sessionId.set(null);
          clearSensitiveCache();
          setExpiredNotice(true);
        }
      } finally {
        if (active && !redirecting) setCheckingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Login lewat browser: minta token sesi ke server, tampilkan status, lalu buka
  // `dermave://auth?token=...`. Bila browser menolak protokol kustom, tombol
  // manual di kartu tetap bisa dipakai.
  useEffect(() => {
    if (!handoffAttempt) return;
    let active = true;
    setHandoff('busy');
    const { state, device } = handoffParams;
    void (async () => {
      // Tanpa nonce + Device ID, aplikasi akan menolak deep link. Jangan buat
      // token yang tidak bisa dipakai.
      if (!state || !device) {
        setHandoff('failed');
        return;
      }
      const token = await requestDesktopToken(device);
      if (!active) return;
      if (!token) {
        setHandoff('failed');
        return;
      }
      const link = buildAuthDeepLink(token, state);
      setHandoffLink(link);
      setHandoff('ready');
      window.location.href = link;
    })();
    return () => {
      active = false;
    };
  }, [handoffAttempt]);

  // Aplikasi desktop membuka halaman login ini di browser sistem agar staf tidak
  // bergantung pada cookie WebView2. Port server lokal ditentukan oleh Rust.
  const openBrowserLogin = async () => {
    if (browserBusy) return;
    setBrowserBusy(true);
    setError('');
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_browser_login');
    } catch (error) {
      console.error('[DERMA VE] Gagal membuka browser untuk login:', error);
      setError(t('login.browserErr'));
    } finally {
      setBrowserBusy(false);
    }
  };

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (busy) return;
    if (!staffId.trim()) {
      setError(t('login.errId'));
      setInvalidField('id');
      focusFirstInvalid();
      return;
    }
    if (!password) {
      setError(t('login.errPassword'));
      setInvalidField('password');
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    unlockNotifAudio();
    let navigating = false;
    try {
      const remote = await loginRemote(staffId, password, rememberMe);
      if (remote?.ok && remote.id && remote.role) {
        // Aplikasi desktop memakai Bearer token ke backend produksi (D1), bukan
        // cookie WebView2. Simpan token dari respons login ke Credential Manager.
        if (isDesktopApp()) {
          let stored = false;
          if (remote.desktopToken) {
            stored = await storeDesktopStoredSession(remote.desktopToken);
          }
          if (!stored) {
            const device = readDesktopDevice() ?? (await loadDesktopDevice());
            if (device) {
              const token = await requestDesktopToken(device);
              if (token) stored = await storeDesktopStoredSession(token);
            }
          }
          if (!stored) {
            setError(t('login.errServer'));
            return;
          }
          // Buang cache lama (mis. akun dari server lokal) sebelum memakai data D1.
          clearLocalStateCache();
        }
        const remoteName = remote.name ?? '';
        const needsOnboarding = remote.mustChangePassword === true || !remoteName.trim();
        adoptSession({
          id: remote.id,
          uuid: remote.uuid,
          name: remoteName,
          role: remote.role,
          mustChangePassword: needsOnboarding,
          avatarUrl: remote.avatarUrl,
        });
        setError('');
        if (needsOnboarding) {
          navigating = true;
          window.location.href = changePasswordHref(nextHref(), browserHandoff);
          return;
        }
        if (browserHandoff) {
          // Halaman ini dibuka dari aplikasi desktop: token dikirim balik.
          navigating = true;
          setHandoffAttempt((attempt) => attempt + 1);
          return;
        }
        navigating = true;
        window.location.href = resumeTarget(
          nextHref(),
          ROLE_HOME[remote.role as StaffRole] ?? '/workspace/register',
        );
        return;
      }
      if (remote === null) {
        if (isDesktopApp()) {
          // Aplikasi desktop wajib login ke backend produksi (D1); jangan pakai
          // akun dari database/staf lokal.
          console.error('[DERMA VE] Login gagal: backend produksi tidak terjangkau.');
          setError(t('login.errServer'));
          return;
        }
        // Mode tanpa backend: verifikasi terhadap data staf di localStorage.
        const id = staffId.trim().toUpperCase();
        const lower = staffId.trim().toLowerCase();
        const member = $staff
          .get()
          .find(
            (row) =>
              row.id.toUpperCase() === id ||
              String(row.username ?? '').trim().toLowerCase() === lower,
          );
        const expected = member?.password ?? member?.id;
        if (member && member.active && password === expected) {
          adoptSession(member);
          setError('');
          const next = nextHref();
          const needsOnboarding = member.mustChangePassword === true || !member.name?.trim();
          navigating = true;
          window.location.href = needsOnboarding
            ? changePasswordHref(next, browserHandoff)
            : resumeTarget(next, ROLE_HOME[member.role]);
          return;
        }
        setError(t('login.errId'));
        return;
      }
      const code = remote.ok === false ? remote.code : undefined;
      setError(code === 'inactive' ? t('login.errInactive') : t('login.errId'));
    } catch {
      setError(t('login.errServer'));
    } finally {
      if (!navigating) setBusy(false);
    }
  };

  // Tautan kembali hanya untuk web: aplikasi desktop langsung membuka login,
  // tanpa halaman pemasaran untuk dituju. Di web tombol tampil melayang di
  // pojok kiri atas (di luar kartu) dan tetap ada selama sesi diperiksa agar
  // halaman tidak pernah terkunci tanpa jalan keluar.
  const backLink =
    desktopApp === false ? (
      <a
        href="/"
        className="fixed left-5 top-5 z-50 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface/75 px-3.5 text-xs font-medium text-brand backdrop-blur-sm transition-colors hover:border-brand hover:bg-surface focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        <ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" />
        {t('login.back')}
      </a>
    ) : null;

  // Halaman login yang dibuka dari aplikasi desktop (browser sistem) berhenti
  // di sini: token sesi sudah diteruskan, jadi form tidak ditampilkan lagi.
  if (handoff !== 'idle') {
    return (
      <>
        {backLink}
        <div className="anim-scale w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <ShieldCheck size={18} strokeWidth={1.6} />
          </div>
          <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">
            {t('login.handoffTitle')}
          </h1>
          <p role="status" aria-live="polite" className="mt-2 text-[12.5px] leading-relaxed text-muted">
            {handoff === 'failed'
              ? t('login.handoffFailed')
              : handoff === 'ready'
                ? t('login.handoffStatus')
                : t('login.handoffBusy')}
          </p>
          {handoffLink && handoff === 'ready' && (
            <a
              href={handoffLink}
              className="tap mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
              {t('login.handoffOpen')}
            </a>
          )}
          {handoff === 'failed' && (
            <button
              type="button"
              onClick={() => setHandoffAttempt((attempt) => attempt + 1)}
              className="tap mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              {t('login.handoffRetry')}
            </button>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      {backLink}
      <div className="anim-scale w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
        <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
        <ShieldCheck size={18} strokeWidth={1.6} />
      </div>
      <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">{t('login.title')}</h1>
      {checkingSession && (
        <p role="status" className="mt-2 text-[12px] text-muted">
          {t('login.checkingSession')}
        </p>
      )}
      {desktopApp === true && (
        <p className="mt-1 font-mono text-[10px] text-muted" data-api-base={apiBaseUrl()}>
          API: {apiBaseUrl()}
        </p>
      )}

      {expiredNotice && (
        <p
          role="status"
          className="mt-4 rounded-sm border border-warn-ink/30 bg-warn-bg px-3 py-2 text-[12px] leading-relaxed text-warn-ink"
        >
          {t('login.expiredNotice')}
        </p>
      )}

      {passwordUpdated && (
        <p
          role="status"
          className="mt-4 rounded-sm border border-ok-ink/25 bg-ok-bg px-3 py-2 text-[12px] leading-relaxed text-ok-ink"
        >
          {t('login.passwordChangedNotice')}
        </p>
      )}

      {desktopApp === true && (
        <div className="mt-6">
          <button
            type="button"
            onClick={() => void openBrowserLogin()}
            disabled={browserBusy}
            aria-busy={browserBusy}
            className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60"
          >
            {browserBusy ? (
              <Spinner />
            ) : (
              <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
            )}
            {browserBusy ? t('common.loading') : t('login.browserSubmit')}
          </button>
          <p className="mt-2 text-center text-[11px] leading-relaxed text-muted">
            {t('login.browserHint')}
          </p>
          <p className="mt-5 flex items-center gap-3 text-[11px] uppercase tracking-wide text-muted">
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
            {t('login.or')}
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
          </p>
        </div>
      )}

      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('login.staffId')}</span>
          <div className="relative">
            <IdCard
              size={15}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={staffId}
              onChange={(event) => {
                setStaffId(event.target.value);
                setError('');
                setInvalidField(null);
              }}
              placeholder={t('login.identifierPlaceholder')}
              autoComplete="username"
              aria-invalid={invalidField === 'id'}
              className={inputClass}
            />
          </div>
        </label>

        <div className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('login.password')}</span>
          <PasswordInput
            value={password}
            onChange={(value) => {
              setPassword(value);
              setError('');
              setInvalidField(null);
            }}
            placeholder="••••••••"
            autoComplete="current-password"
            ariaLabel={t('login.password')}
            ariaInvalid={invalidField === 'password'}
            className={inputClass}
            leading={
              <Lock
                size={15}
                strokeWidth={1.6}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
            }
          />
        </div>

        <div>
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-ink">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              aria-describedby="remember-me-hint"
              className="h-4 w-4 rounded-sm border border-border accent-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
            <span>{t('login.rememberMe')}</span>
          </label>
          <p id="remember-me-hint" className="mt-1 pl-6 text-[11px] leading-relaxed text-muted">
            {t('login.rememberHint')}
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? <Spinner /> : null}
          {busy ? t('common.loading') : t('login.submit')}
          {!busy && <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />}
        </button>
        </form>
      </div>
    </>
  );
}
