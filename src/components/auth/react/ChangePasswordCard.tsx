import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { useMounted } from '../../workspace/WorkspaceGate';
import { $sessionId, $staff, changePassword } from '../../../stores/clinic';
import { ROLE_HOME } from '../../../stores/seed';
import { safeNextPath } from '../../../lib/safeRedirect';
import { focusFirstInvalid } from '../../../lib/formFocus';
import Skeleton from '../../ui/react/Skeleton';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

export default function ChangePasswordCard() {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const mounted = useMounted();
  const me = mounted ? staff.find((member) => member.id === sessionId) ?? null : null;

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'password' | 'confirm' | null>(null);
  const [busy, setBusy] = useState(false);

  const nextHref = (): string | null =>
    safeNextPath(new URLSearchParams(window.location.search).get('next'));

  useEffect(() => {
    if (!mounted || sessionId) return;
    const next = nextHref();
    window.location.replace(`/staff-portal${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  }, [mounted, sessionId]);

  if (!mounted || !me) {
    return (
      <div className="w-full max-w-[420px] rounded-md border border-border bg-surface p-8 shadow-hairline">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-3 h-9 w-full" />
        <Skeleton className="mt-3 h-9 w-full" />
      </div>
    );
  }

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (password.length < 6) {
      setError('Password baru minimal 6 karakter.');
      setInvalidField('password');
      focusFirstInvalid();
      return;
    }
    if (password !== confirm) {
      setError('Ulangi password baru dengan tepat.');
      setInvalidField('confirm');
      focusFirstInvalid();
      return;
    }
    setBusy(true);
    const result = await changePassword(password);
    if (!result.ok) {
      setBusy(false);
      setError(result.message ?? 'Password gagal disimpan.');
      return;
    }
    window.location.href = nextHref() ?? result.home ?? ROLE_HOME[me.role];
  };

  return (
    <div className="anim-scale w-full max-w-[420px] rounded-md border border-border bg-surface p-8 shadow-hairline">
      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
        Keamanan akun
      </p>
      <h1 className="mt-1.5 text-[22px] font-semibold leading-tight text-ink">
        Ganti password
      </h1>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Staff ID <span className="font-mono text-ink">{me.id}</span> masih memakai password awal.
        Buat password baru sebelum melanjutkan.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Password baru</span>
          <input
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError('');
              setInvalidField(null);
            }}
            type="password"
            placeholder="Minimal 6 karakter"
            autoComplete="new-password"
            aria-invalid={invalidField === 'password'}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Ulangi password baru</span>
          <input
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              setError('');
              setInvalidField(null);
            }}
            type="password"
            placeholder="Ketik ulang password baru"
            autoComplete="new-password"
            aria-invalid={invalidField === 'confirm'}
            className={inputClass}
          />
        </label>

        {error && (
          <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="tap flex h-10 w-full items-center justify-center rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {busy ? 'Menyimpan…' : 'Simpan password'}
        </button>
      </form>
    </div>
  );
}
