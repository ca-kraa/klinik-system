import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Globe, IdCard, Lock, ShieldCheck } from 'lucide-react';
import {
  $sessionId,
  $staff,
  adoptSession,
  clearLocalStateCache,
  clearSensitiveCache,
  logout as logoutSession,
} from '../../../stores/clinic';
import { ROLE_HOME, type StaffRole } from '../../../stores/seed';
import {
  fetchActiveSession,
  loginRemote,
  loginWithCode,
  requestDesktopToken,
  type RemoteLoginFailure,
} from '../../../lib/api';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { safeNextPath } from '../../../lib/safeRedirect';
import { readClipboardText, writeClipboardText } from '../../../lib/clipboard';
import { isDesktopApp, readDesktopDevice } from '../../../lib/platform';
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
import Avatar from '../../ui/react/Avatar';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';
const ROLE_LABEL_KEYS: Record<string, TranslationKey> = {
  register: 'role.register',
  dokter: 'role.dokter',
  apoteker: 'role.apoteker',
  terapis: 'role.therapist',
  superadmin: 'role.superadmin',
};
const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase() || '?';

const changePasswordHref = (next: string | null, handoff: boolean): string => {
  const handoffTarget =
    handoff && typeof window !== 'undefined'
      ? `/staff-portal${window.location.search}`
      : null;
  const target = next ?? handoffTarget;
  return `${CHANGE_PASSWORD_HREF}${target ? `?next=${encodeURIComponent(target)}` : ''}`;
};

const nextHref = (): string | null =>
  safeNextPath(new URLSearchParams(window.location.search).get('next'));


const rememberDeepLinkTarget = (next: string | null): void => {
  if (!next) return;
  try {
    const target = new URL(next, window.location.origin);
    const intent = readIntentFromSearch(target.search, target.pathname);
    if (intent?.action) savePendingIntent(intent);
  } catch {
    
  }
};


const resumeTarget = (next: string | null, fallback: string): string => {
  if (next) return next;
  const pending = readPendingIntent();
  if (!pending) return fallback;
  clearPendingIntent();
  return intentHref(pending);
};

export default function LoginCard() {
  const { t } = useI18n();
  const loginFailureMessage = (failure: RemoteLoginFailure): string => {
    switch (failure.failure) {
      case 'timeout':
        return t('login.errTimeout');
      case 'network':
        return t('login.errNetwork');
      case 'cors':
        return t('login.errCors');
      case 'unauthorized':
        return t('login.errUnauthorized');
      case 'forbidden':
        return t('login.errForbidden');
      case 'server':
        return t('login.errServerStatus', { status: failure.status ?? 500 });
      case 'http':
      case 'unknown': {
        const detail = failure.message?.trim() || failure.code;
        if (failure.status && detail) {
          return t('login.errHttp', { status: failure.status, message: detail });
        }
        if (failure.status) return t('login.errServerStatus', { status: failure.status });
        if (detail) return t('login.errUnknownDetail', { message: detail });
        return t('login.errUnknown');
      }
    }
  };
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'id' | 'password' | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordUpdated, setPasswordUpdated] = useState(false);
  const [expiredNotice, setExpiredNotice] = useState(false);
  
  
  const [browserHandoff, setBrowserHandoff] = useState(false);
  const [handoff, setHandoff] = useState<'idle' | 'confirm' | 'busy' | 'ready' | 'failed'>('idle');
  const [handoffLink, setHandoffLink] = useState('');
  const [handoffAttempt, setHandoffAttempt] = useState(0);
  const [handoffStaff, setHandoffStaff] = useState<{
    id: string;
    name: string;
    role: StaffRole;
    avatarUrl?: string;
  } | null>(null);
  const [switching, setSwitching] = useState(false);
  
  const [handoffParams, setHandoffParams] = useState<{
    state: string | null;
    device: string | null;
  }>({ state: null, device: null });
  const [browserLoginState, setBrowserLoginState] = useState<'idle' | 'generating' | 'waiting'>('idle');
  const [browserLoginUrl, setBrowserLoginUrl] = useState('');
  const [browserCopied, setBrowserCopied] = useState(false);
  const [loginTab, setLoginTab] = useState<'password' | 'code'>('password');
  const [codeValue, setCodeValue] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeBrowserOpened, setCodeBrowserOpened] = useState(false);
  
  
  const [checkingSession, setCheckingSession] = useState(false);
  const [verifyingAccount, setVerifyingAccount] = useState(false);
  
  
  const [desktopApp, setDesktopApp] = useState<boolean | null>(null);
  const desktopAuthInFlight = useRef(false);
  const desktopAuthDone = useRef(false);

  const verifyDesktopAuth = useCallback(async () => {
    if (!isDesktopApp()) return;
    if (desktopAuthInFlight.current || desktopAuthDone.current) return;
    desktopAuthInFlight.current = true;
    setVerifyingAccount(true);
    setError('');
    let redirecting = false;
    try {
      await loadDesktopDevice();
      await loadDesktopSession();
      const result = await fetchActiveSession();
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
        desktopAuthDone.current = true;
        const next = nextHref();
        rememberDeepLinkTarget(next);
        const needsOnboarding =
          session.mustChangePassword === true || !String(session.name ?? '').trim();
        redirecting = true;
        window.location.replace(
          needsOnboarding
            ? changePasswordHref(next, false)
            : resumeTarget(next, ROLE_HOME[session.role as StaffRole] ?? '/workspace/register'),
        );
        return;
      }
      if (result.status === 'none') {
        await clearDesktopStoredSession();
        clearLocalStateCache();
        setError(t('login.errDeepLink'));
        return;
      }
      if (result.status === 'unreachable') {
        setError(t('login.errNetwork'));
        return;
      }
    } catch (error) {
      console.error('[DERMA VE] Verifikasi sesi desktop gagal:', error);
      setError(t('login.errUnknown'));
    } finally {
      if (!redirecting) {
        desktopAuthInFlight.current = false;
        setVerifyingAccount(false);
      }
    }
  }, [t]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const notice = params.get('notice');
    if (notice === 'password-updated') setPasswordUpdated(true);
    else setPasswordUpdated(false);
    setDesktopApp(isDesktopApp());
    setBrowserHandoff(params.get('from') === DESKTOP_FROM_PARAM);
    // Clear stale auth/error state on a fresh login page mount.
    setError('');
    setExpiredNotice(params.get('expired') === '1');
    setCodeBrowserOpened(false);
    
    setHandoffParams(readDesktopHandoffParams(window.location.search));
    
    
    if (params.get('auth_error') === 'state') setError(t('login.errDeepLinkState'));
    
    const rejectedEndpoint = params.get('rejected');
    if (params.get('expired') === '1' && rejectedEndpoint) {
      const rejectedStatus = params.get('status') ?? '401';
      setError(`Sesi ditolak oleh ${rejectedEndpoint} (${rejectedStatus}): token/device tidak cocok`);
    }
    rememberDeepLinkTarget(nextHref());
  }, []);

  
  
  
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

    const desktopAuthCallback =
      new URLSearchParams(window.location.search).get('desktop_auth') === '1';
    if (desktopAuthCallback) {
      setVerifyingAccount(true);
      void verifyDesktopAuth();
      return () => {
        active = false;
      };
    }
    setCheckingSession(true);
    const pageHandoff =
      new URLSearchParams(window.location.search).get('from') === DESKTOP_FROM_PARAM;
    void (async () => {
      let result: Awaited<ReturnType<typeof fetchActiveSession>>;
      let desktopHadToken = false;
      // Local cache first: redirect instantly when a cached staff session exists.
      if (!isDesktopApp() && !pageHandoff) {
        const localId = $sessionId.get();
        const localMember = localId
          ? $staff.get().find((row) => row.id === localId && row.active !== false)
          : undefined;
        if (localMember) {
          adoptSession(localMember);
          go(redirectFor(localMember));
          return;
        }
      }
      try {
        
        
        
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
            
            
            const displayName = String(session.name ?? '').trim() || session.id;
            setHandoffStaff({
              id: session.id,
              name: displayName,
              role: session.role,
              avatarUrl: session.avatarUrl,
            });
            setHandoff('confirm');
            return;
          }
          go(redirectFor(session));
          return;
        }
        if (result.status === 'none') {
          if (isDesktopApp() && desktopAuthCallback) {
            setError(t('login.errDeepLink'));
          }
          const hadLocal = Boolean($sessionId.get());
          
          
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
          if (desktopAuthCallback) setError(t('login.errNetwork'));
          
          
          const hadLocal = Boolean($sessionId.get());
          clearLocalStateCache();
          if (hadLocal) setExpiredNotice(true);
          return;
        }
        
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
        if (active && !redirecting) {
          setCheckingSession(false);
          setVerifyingAccount(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  
  
  useEffect(() => {
    if (!isDesktopApp()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        if (cancelled) return;
        unlisten = await listen('desktop-auth', () => {
          void verifyDesktopAuth();
        });
      } catch {
        
      }
    })();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [verifyDesktopAuth]);

  
  
  
  useEffect(() => {
    if (!handoffAttempt) return;
    let active = true;
    setHandoff('busy');
    const { state, device } = handoffParams;
    void (async () => {
      
      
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
      const link = buildAuthDeepLink(token, state, device);
      setHandoffLink(link);
      setHandoff('ready');
      window.location.href = link;
    })();
    return () => {
      active = false;
    };
  }, [handoffAttempt]);

  
  
  const openBrowserLogin = async () => {
    if (browserLoginState !== 'idle') return;
    setBrowserLoginState('generating');
    setError('');
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const url = await invoke<string>('open_browser_login');
      setBrowserLoginUrl(url);
      setBrowserLoginState('waiting');
    } catch (error) {
      console.error('[DERMA VE] Gagal membuka browser untuk login:', error);
      setError(t('login.browserErr'));
      setBrowserLoginState('idle');
      setBrowserLoginUrl('');
    }
  };

  const reopenBrowserLogin = async () => {
    if (!browserLoginUrl) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('reopen_browser_login');
    } catch (error) {
      console.error('[DERMA VE] Gagal membuka ulang browser:', error);
      setError(t('login.browserErr'));
    }
  };

  const cancelBrowserLogin = async () => {
    setBrowserLoginState('idle');
    setBrowserLoginUrl('');
    setBrowserCopied(false);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('cancel_browser_login');
    } catch {
      
    }
  };

  const copyBrowserLoginUrl = async () => {
    if (!browserLoginUrl) return;
    const ok = await writeClipboardText(browserLoginUrl);
    if (ok) {
      setBrowserCopied(true);
      window.setTimeout(() => setBrowserCopied(false), 2000);
    } else {
      console.error('[DERMA VE] Gagal menyalin tautan');
    }
  };

  const pasteCodeFromClipboard = async () => {
    try {
      const text = await readClipboardText();
      setCodeValue(text.trim());
      setError('');
    } catch (error) {
      console.error('[DERMA VE] Gagal membaca clipboard:', error);
    }
  };

  const openBrowserForCode = async () => {
    const url = 'https://dermave.id/login/token';
    let opened = false;
    if (isDesktopApp()) {
      try {
        const { openUrl } = await import('@tauri-apps/plugin-opener');
        await openUrl(url);
        opened = true;
      } catch (error) {
        console.error('[DERMA VE] Gagal membuka browser:', error);
        setError(t('login.browserErr'));
      }
    } else {
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      opened = Boolean(win);
      if (!opened) setError(t('login.browserErr'));
    }
    if (opened) {
      setCodeBrowserOpened(true);
      setError('');
    }
  };

  const submitCode = async (event?: { preventDefault?: () => void }) => {
    event?.preventDefault?.();
    if (codeBusy) return;
    const value = codeValue.replace(/\s+/g, '').trim().toUpperCase();
    if (!value) {
      setError(t('login.codeInvalid'));
      return;
    }
    setCodeBusy(true);
    unlockNotifAudio();
    let navigating = false;
    try {
      if (isDesktopApp() && !readDesktopDevice()) await loadDesktopDevice();
      const result = await loginWithCode(value);
      if ('failure' in result) {
        setError(result.message || t('login.codeInvalid'));
        return;
      }
      const remote = result;
      if (remote.ok && remote.id && remote.role) {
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
            setError(t('login.errDesktopSession'));
            return;
          }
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
        navigating = true;
        try {
          window.location.href = needsOnboarding
            ? changePasswordHref(nextHref(), browserHandoff)
            : resumeTarget(nextHref(), ROLE_HOME[remote.role as StaffRole] ?? '/workspace/register');
        } catch (error) {
          console.error('[DERMA VE] Redirect setelah login kode gagal:', error);
          setError(t('login.errUnknown'));
          navigating = false;
          setCodeBusy(false);
        }
        return;
      }
      setError(t('login.codeInvalid'));
    } catch (error) {
      console.error('[DERMA VE] Login kode gagal:', error);
      setError(t('login.codeInvalid'));
      setCodeBusy(false);
    } finally {
      if (!navigating) setCodeBusy(false);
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
      
      
      if (isDesktopApp() && !readDesktopDevice()) await loadDesktopDevice();
      const result = await loginRemote(staffId, password, rememberMe);
      if ('failure' in result) {
        
        if (!isDesktopApp() && (result.failure === 'network' || result.failure === 'timeout')) {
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
        }
        setError(loginFailureMessage(result));
        return;
      }
      const remote = result;
      if (remote.ok && remote.id && remote.role) {
        
        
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
            console.error('[DERMA VE] Login berhasil, tetapi token sesi desktop gagal dibuat/disimpan.');
            setError(t('login.errDesktopSession'));
            return;
          }
          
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
          
          
          setHandoffStaff({
            id: remote.id,
            name: remoteName.trim() || remote.id,
            role: remote.role,
            avatarUrl: remote.avatarUrl,
          });
          setHandoff('confirm');
          return;
        }
        navigating = true;
        window.location.href = resumeTarget(
          nextHref(),
          ROLE_HOME[remote.role as StaffRole] ?? '/workspace/register',
        );
        return;
      }
      setError(t('login.errUnknown'));
    } catch (error) {
      console.error('[DERMA VE] Login gagal:', error);
      setError(t('login.errUnknown'));
    } finally {
      if (!navigating) setBusy(false);
    }
  };

  const continueHandoff = () => {
    if (!handoffStaff || handoff === 'busy') return;
    setError('');
    setHandoffAttempt((attempt) => attempt + 1);
  };

  const switchAccount = async () => {
    if (switching) return;
    setSwitching(true);
    try {
      await logoutSession();
    } catch {
      
    }
    setHandoffStaff(null);
    setHandoffLink('');
    setHandoff('idle');
    setStaffId('');
    setPassword('');
    setError('');
    setSwitching(false);
  };

  
  
  
  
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

  
  if (handoff === 'confirm' && handoffStaff) {
    return (
      <>
        {backLink}
        <div className="anim-scale w-full max-w-[360px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <ShieldCheck size={18} strokeWidth={1.6} />
          </div>
          <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">
            {t('login.confirmTitle')}
          </h1>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{t('login.confirmHint')}</p>
          <div className="mt-5 flex items-center gap-3 rounded-md border border-border bg-bg p-4">
            <Avatar
              src={handoffStaff.avatarUrl}
              alt={handoffStaff.name}
              className="h-10 w-10 shrink-0 rounded-full object-cover"
              fallback={initialsOf(handoffStaff.name)}
              fallbackClassName="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[12px] font-semibold text-brand"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{handoffStaff.name}</span>
              <span className="mt-0.5 block truncate font-mono text-[11px] text-muted">
                {t('login.confirmStaffId')}: {handoffStaff.id}
              </span>
            </span>
            <span className="shrink-0 rounded-sm border border-border bg-surface-alt px-2 py-0.5 text-[10px] font-medium text-muted">
              {t(ROLE_LABEL_KEYS[handoffStaff.role] ?? 'chat.roleStaff')}
            </span>
          </div>
          <button
            type="button"
            onClick={continueHandoff}
            className="tap mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {t('login.confirmContinue', { name: handoffStaff.name })}
          </button>
          <button
            type="button"
            onClick={() => void switchAccount()}
            disabled={switching}
            className="tap mt-3 flex h-10 w-full items-center justify-center rounded-sm text-sm font-medium text-brand underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
          >
            {switching ? t('login.confirmSwitching') : t('login.confirmSwitch')}
          </button>
        </div>
      </>
    );
  }

  
  
  if (handoff !== 'idle') {
    return (
      <>
        {backLink}
        <div className="anim-scale w-full max-w-[360px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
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
            <>
              <button
                type="button"
                onClick={() => setHandoffAttempt((attempt) => attempt + 1)}
                className="tap mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                {t('login.handoffRetry')}
              </button>
              <button
                type="button"
                onClick={() => void switchAccount()}
                disabled={switching}
                className="tap mt-3 flex h-10 w-full items-center justify-center rounded-sm text-sm font-medium text-brand underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
              >
                {switching ? t('login.confirmSwitching') : t('login.confirmSwitch')}
              </button>
            </>
          )}
        </div>
      </>
    );
  }

  if (checkingSession) {
    return (
      <>
        {backLink}
        <div className="anim-scale w-full max-w-[360px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
          <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
            <ShieldCheck size={18} strokeWidth={1.6} />
          </div>
          <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">{t('login.title')}</h1>
          <div className="mt-4 flex justify-center" role="status" aria-live="polite">
            <Spinner className="h-4 w-4" />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {backLink}
      <div className="anim-scale w-full max-w-[360px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
        <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
        <ShieldCheck size={18} strokeWidth={1.6} />
      </div>
      <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">{t('login.title')}</h1>
      {checkingSession && (
        <div className="mt-4 flex justify-center" role="status" aria-live="polite">
          <Spinner className="h-4 w-4" />
        </div>
      )}
      {verifyingAccount && (
        <p role="status" className="mt-2 text-[12px] text-muted">
          {t('login.verifyingAccount')}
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
        <div className="mt-6 flex gap-2 rounded-sm border border-border bg-bg p-1">
          <button
            type="button"
            onClick={() => setLoginTab('password')}
            className={`tap flex-1 whitespace-nowrap rounded-sm px-3 py-2 text-sm font-medium transition-colors ${
              loginTab === 'password' ? 'bg-brand text-white' : 'text-ink hover:bg-surface'
            }`}
          >
            {t('login.passwordTab')}
          </button>
          <button
            type="button"
            onClick={() => setLoginTab('code')}
            className={`tap flex-1 whitespace-nowrap rounded-sm px-3 py-2 text-sm font-medium transition-colors ${
              loginTab === 'code' ? 'bg-brand text-white' : 'text-ink hover:bg-surface'
            }`}
          >
            {t('login.codeTab')}
          </button>
        </div>
      )}

      {loginTab === 'password' && desktopApp === true && (
        <div className="mt-6 space-y-3">
          {browserLoginState === 'idle' && (
            <>
              <button
                type="button"
                onClick={() => void openBrowserLogin()}
                className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('login.browserSubmit')}
              </button>
              <p className="text-center text-[11px] leading-relaxed text-muted">
                {t('login.browserHint')}
              </p>
            </>
          )}

          {browserLoginState === 'generating' && (
            <button
              type="button"
              disabled
              aria-busy="true"
              className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white opacity-60 disabled:cursor-not-allowed"
            >
              <Spinner />
              {t('login.browserPreparing')}
            </button>
          )}

          {browserLoginState === 'waiting' && (
            <div className="rounded-md border border-border bg-bg p-4 space-y-3">
              <p role="status" aria-live="polite" className="text-[12.5px] leading-relaxed text-muted">
                {t('login.browserWaiting')}
              </p>
              <p className="text-[11px] leading-relaxed text-muted">
                {t('login.browserWaitingHint')}
              </p>
              <button
                type="button"
                onClick={() => void copyBrowserLoginUrl()}
                className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                {browserCopied ? t('login.browserCopied') : t('login.browserCopy')}
              </button>
              <button
                type="button"
                onClick={() => void reopenBrowserLogin()}
                className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('login.browserReopen')}
              </button>
              <button
                type="button"
                onClick={() => void cancelBrowserLogin()}
                className="tap flex h-10 w-full items-center justify-center rounded-sm text-sm font-medium text-brand underline-offset-2 hover:underline"
              >
                {t('common.cancel')}
              </button>
            </div>
          )}
        </div>
      )}

      {loginTab === 'password' && desktopApp !== true && (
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
          {busy ? t('login.processing') : t('login.submit')}
          {!busy && <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />}
        </button>
        </form>
      )}

      {desktopApp === true && loginTab === 'code' && (
        <div className="mt-6 space-y-4">
          {!codeBrowserOpened && (
            <>
              <button
                type="button"
                onClick={() => void openBrowserForCode()}
                className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('login.openBrowserForCode')}
              </button>
              <p className="text-center text-[11px] leading-relaxed text-muted">
                {t('login.codeTabHint')}
              </p>
            </>
          )}

          {codeBrowserOpened && (
            <>
              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('login.codeLabel')}</span>
                <div className="relative">
                  <input
                    value={codeValue}
                    onChange={(event) => {
                      setCodeValue(event.target.value);
                      setError('');
                    }}
                    placeholder={t('login.codePlaceholder')}
                    autoComplete="one-time-code"
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={() => void pasteCodeFromClipboard()}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm border border-border bg-surface px-2 py-1 text-[11px] font-medium text-brand hover:border-brand"
                  >
                    {t('login.paste')}
                  </button>
                </div>
              </label>

              {error && (
                <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={() => void submitCode()}
                disabled={codeBusy}
                aria-busy={codeBusy}
                className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-60"
              >
                {codeBusy ? <Spinner /> : null}
                {codeBusy ? t('login.processing') : t('login.pasteAndLogin')}
              </button>

              <button
                type="button"
                onClick={() => void openBrowserForCode()}
                className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Globe size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('login.openBrowserForCode')}
              </button>
            </>
          )}
        </div>
      )}
      </div>
    </>
  );
}
