import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArrowRight, Eye, EyeOff, IdCard, Lock, ShieldCheck } from 'lucide-react';
import { $staff, adoptSession, login, type LoginErrorCode } from '../../../stores/clinic';
import { DEMO_PASSWORD, ROLE_HOME, ROLE_LABEL, type StaffRole } from '../../../stores/seed';
import { loginRemote } from '../../../lib/api';
import LangSwitcher from '../../ui/react/LangSwitcher';
import { useI18n, type TranslationKey } from '../../../lib/i18n';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const ERROR_KEYS: Record<LoginErrorCode, TranslationKey> = {
  'invalid-id': 'login.errId',
  inactive: 'login.errInactive',
  password: 'login.errPassword',
};

export default function LoginCard() {
  const { t } = useI18n();
  const staff = useStore($staff);
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    // Server adalah sumber kebenaran: cookie sesi httpOnly hanya dibuat setelah
    // password cocok. Login lokal hanya fallback saat backend tidak tersedia.
    const remote = await loginRemote(staffId, password);
    if (remote?.ok && remote.id && remote.name && remote.role) {
      adoptSession({ id: remote.id, name: remote.name, role: remote.role });
      setError('');
      window.location.href = ROLE_HOME[remote.role as StaffRole] ?? '/workspace/register';
      return;
    }
    if (remote !== null) {
      const code = remote.ok === false ? remote.code : undefined;
      setError(code ? t(ERROR_KEYS[code]) : t('login.errPassword'));
      return;
    }
    const result = login(staffId, password);
    if (!result.ok) {
      setError(result.code ? t(ERROR_KEYS[result.code]) : (result.message ?? t('login.errPassword')));
      return;
    }
    setError('');
    window.location.href = result.home ?? '/workspace/register';
  };

  const fillDemo = (id: string) => {
    setStaffId(id);
    setPassword(DEMO_PASSWORD);
    setError('');
  };

  return (
    <div className="anim-scale w-full max-w-[420px] rounded-md border border-border bg-surface p-8 shadow-hairline">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
          <ShieldCheck size={18} strokeWidth={1.6} />
        </div>
        <LangSwitcher />
      </div>
      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{t('login.eyebrow')}</p>
      <h1 className="mt-1.5 text-[22px] font-semibold leading-tight text-ink">{t('login.title')}</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">{t('login.lead')}</p>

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
              }}
              placeholder="NK-0142"
              autoComplete="username"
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
              }}
              type={visible ? 'text' : 'password'}
              placeholder="••••••••"
              autoComplete="current-password"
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
          className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          {t('login.submit')}
          <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </form>

      <div className="mt-6 border-t border-border pt-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('login.demoTitle')}</p>
        <p className="mt-1 text-[11px] text-muted">
          {t('login.demoHint').replace('aura2026', '')}
          <span className="font-mono tabular-nums text-ink">{DEMO_PASSWORD}</span>
        </p>
        <ul className="mt-2 space-y-1">
          {staff.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => fillDemo(member.id)}
                className="tap flex w-full items-center justify-between gap-2 rounded-sm border border-border px-2 py-1.5 text-left hover:border-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <span className="min-w-0">
                  <span className="block font-mono text-[11px] tabular-nums text-ink">{member.id}</span>
                  <span className="block truncate text-[10px] text-muted">
                    {ROLE_LABEL[member.role]}
                    {!member.active && ' · nonaktif'}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] font-medium text-brand">→</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[10px] leading-relaxed text-muted">{t('login.noRegister')}</p>
      </div>
    </div>
  );
}
