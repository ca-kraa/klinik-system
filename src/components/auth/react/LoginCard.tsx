import { useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, IdCard, Lock, ShieldCheck } from 'lucide-react';
import { $staff, adoptSession, type LoginErrorCode } from '../../../stores/clinic';
import { ROLE_HOME, type StaffRole } from '../../../stores/seed';
import { loginRemote } from '../../../lib/api';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { safeNextPath } from '../../../lib/safeRedirect';
import { focusFirstInvalid } from '../../../lib/formFocus';
import Spinner from '../../ui/react/Spinner';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const ERROR_KEYS: Record<LoginErrorCode, TranslationKey> = {
  'invalid-id': 'login.errId',
  inactive: 'login.errInactive',
  password: 'login.errPassword',
};

const CHANGE_PASSWORD_HREF = '/staff-portal/ganti-password';

const nextHref = (): string | null =>
  safeNextPath(new URLSearchParams(window.location.search).get('next'));

export default function LoginCard() {
  const { t } = useI18n();
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'id' | 'password' | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordUpdated, setPasswordUpdated] = useState(false);

  useEffect(() => {
    const notice = new URLSearchParams(window.location.search).get('notice');
    if (notice === 'password-updated') setPasswordUpdated(true);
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
    const remote = await loginRemote(staffId, password);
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
      window.location.href = needsOnboarding
        ? `${CHANGE_PASSWORD_HREF}${next ? `?next=${encodeURIComponent(next)}` : ''}`
        : (next ?? ROLE_HOME[remote.role as StaffRole] ?? '/workspace/register');
      return;
    }
    if (remote === null) {
      // Mode tanpa backend: verifikasi terhadap data staf di localStorage.
      const id = staffId.trim().toUpperCase();
      const member = $staff.get().find((row) => row.id.toUpperCase() === id);
      const expected = member?.password ?? member?.id;
      if (member && member.active && password === expected) {
        adoptSession(member);
        setError('');
        const next = nextHref();
        const needsOnboarding = member.mustChangePassword === true || !member.name?.trim();
        window.location.href = needsOnboarding
          ? `${CHANGE_PASSWORD_HREF}${next ? `?next=${encodeURIComponent(next)}` : ''}`
          : (next ?? ROLE_HOME[member.role]);
        return;
      }
      setBusy(false);
      setError(
        member && member.active ? t('login.errPassword') : t('login.errId'),
      );
      return;
    }
    setBusy(false);
    const code = remote.ok === false ? remote.code : undefined;
    setError(code ? t(ERROR_KEYS[code]) : t('login.errPassword'));
  };

  return (
    <div className="anim-scale w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-8">
      <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
        <ShieldCheck size={18} strokeWidth={1.6} />
      </div>
      <h1 className="mt-5 text-[22px] font-semibold leading-tight text-ink">{t('login.title')}</h1>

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
                setStaffId(event.target.value.toUpperCase());
                setError('');
                setInvalidField(null);
              }}
              placeholder="RG-K7M2Q"
              autoComplete="username"
              aria-invalid={invalidField === 'id'}
              className={`${inputClass} font-mono uppercase tabular-nums`}
            />
          </div>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('login.password')}</span>
          <div className="relative">
            <Lock
              size={15}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError('');
                setInvalidField(null);
              }}
              type={visible ? 'text' : 'password'}
              placeholder="••••••••"
              autoComplete="current-password"
              aria-invalid={invalidField === 'password'}
              className={`${inputClass} pr-10`}
            />
            <button
              type="button"
              onClick={() => setVisible((current) => !current)}
              aria-label={visible ? t('login.hidePassword') : t('login.showPassword')}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              {visible ? <EyeOff size={15} strokeWidth={1.6} /> : <Eye size={15} strokeWidth={1.6} />}
            </button>
          </div>
        </label>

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
  );
}
