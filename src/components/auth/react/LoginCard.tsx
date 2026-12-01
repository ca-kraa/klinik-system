import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const QUICK_ACCESS = [
  { href: '/workspace/register', label: 'Register' },
  { href: '/workspace/dokter', label: 'Dokter Utama' },
  { href: '/workspace/apoteker', label: 'Apoteker' },
  { href: '/workspace/kasir', label: 'Kasir' },
];

export default function LoginCard() {
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);

  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    window.location.href = '/workspace/register';
  };

  return (
    <div className="anim-scale w-full max-w-[400px] rounded-md border border-border bg-surface p-8 shadow-hairline">
      <div className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
        <ShieldCheck size={18} strokeWidth={1.6} />
      </div>
      <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
        Internal Clinical Operations
      </p>
      <h1 className="mt-1.5 text-[22px] font-semibold leading-tight text-ink">Authorized Personnel Only</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Akses workspace klinis untuk register, dokter, apoteker, dan kasir.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Staff ID or Email</span>
          <div className="relative">
            <ShieldCheck
              size={15}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={staffId}
              onChange={(event) => setStaffId(event.target.value)}
              placeholder="NK-0142"
              autoComplete="username"
              className={inputClass}
            />
          </div>
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Password</span>
          <div className="relative">
            <Lock
              size={15}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type={visible ? 'text' : 'password'}
              placeholder="••••••••"
              autoComplete="current-password"
              className={`${inputClass} pr-10`}
            />
            <button
              type="button"
              onClick={() => setVisible((current) => !current)}
              aria-label={visible ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              {visible ? <EyeOff size={15} strokeWidth={1.6} /> : <Eye size={15} strokeWidth={1.6} />}
            </button>
          </div>
        </label>

        <button
          type="submit"
          className="tap flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          Sign In to Workspace
          <ArrowRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </form>

      <div className="mt-6 border-t border-border pt-5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Demo Quick-Access</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {QUICK_ACCESS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="flex h-9 items-center justify-center rounded-sm border border-border bg-surface text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              {item.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
