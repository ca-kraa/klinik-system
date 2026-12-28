import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, IdCard, Lock, ShieldCheck } from 'lucide-react';
import {
  $sessionId,
  $staff,
  adoptSession,
  clearSensitiveCache,
} from '../../../stores/clinic';
import { ROLE_HOME, type StaffRole } from '../../../stores/seed';
import { fetchActiveSession, loginRemote } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { safeNextPath } from '../../../lib/safeRedirect';
import { isDesktopApp } from '../../../lib/platform';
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
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import Spinner from '../../ui/react/Spinner';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';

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
  const [checkingSession, setCheckingSession] = useState(true);
  // Tombol kembali hanya untuk web: di aplikasi desktop tidak ada halaman
  // pemasaran untuk dituju. `null` berarti platform belum diketahui (SSR).
  const [desktopApp, setDesktopApp] = useState<boolean | null>(null);

  useEffect(() => {
    const notice = new URLSearchParams(window.location.search).get('notice');
    if (notice === 'password-updated') setPasswordUpdated(true);
    setDesktopApp(isDesktopApp());
    rememberDeepLinkTarget(nextHref());
  }, []);

  // Cegah form login berkedip saat sesi staf masih aktif: periksa sesi dulu,
  // lalu arahkan ke halaman peran (atau onboarding) tanpa merender form.
  // Pemeriksaan dibatasi ~3 detik di fetchActiveSession; apa pun hasilnya,
  // status "memeriksa" selalu ditutup di finally agar form login tampil.
  useEffect(() => {
    let active = true;
    let redirecting = false;
    // Pengaman terakhir: apa pun yang terjadi (fetch macet, WebView2 lambat,
    // backend belum siap), skeleton wajib berhenti setelah 5 detik.
    const watchdog = window.setTimeout(() => {
      if (active && !redirecting) setCheckingSession(false);
    }, 5_000);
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

    void (async () => {
      let result: Awaited<ReturnType<typeof fetchActiveSession>>;
      try {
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
          go(redirectFor(session));
          return;
        }
        if (result.status === 'none') {
          const hadLocal = Boolean($sessionId.get());
          if (hadLocal) {
            $sessionId.set(null);
            clearSensitiveCache();
            setExpiredNotice(true);
          } else if (new URLSearchParams(window.location.search).get('expired') === '1') {
            setExpiredNotice(true);
          }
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
        window.clearTimeout(watchdog);
        if (active && !redirecting) setCheckingSession(false);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(watchdog);
    };
  }, []);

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
        const next = nextHref();
        navigating = true;
        window.location.href = needsOnboarding
          ? `${CHANGE_PASSWORD_HREF}${next ? `?next=${encodeURIComponent(next)}` : ''}`
          : resumeTarget(next, ROLE_HOME[remote.role as StaffRole] ?? '/workspace/register');
        return;
      }
      if (remote === null) {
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
            ? `${CHANGE_PASSWORD_HREF}${next ? `?next=${encodeURIComponent(next)}` : ''}`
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

  if (checkingSession) {
    return (
      <SkeletonScreen label={t('login.checkingSession')}>
        {backLink}
        <div className="w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
          <Skeleton className="h-9 w-9" />
          <Skeleton className="mt-5 h-7 w-48" />
          <Skeleton className="mt-6 h-10 w-full" />
          <Skeleton className="mt-4 h-10 w-full" />
          <Skeleton className="mt-5 h-10 w-full" />
        </div>
      </SkeletonScreen>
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
