import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { RefreshCw, ShieldCheck, UserPlus, Users } from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { $sessionId, $staff, addStaff, generateStaffId, toggleStaffActive } from '../../../stores/clinic';
import { ROLE_LABEL, type StaffRole } from '../../../stores/seed';

const ROLES: StaffRole[] = ['register', 'dokter', 'apoteker', 'kasir', 'superadmin'];

const ACCESS_MATRIX: { role: StaffRole; menus: string }[] = [
  { role: 'register', menus: 'Register' },
  { role: 'dokter', menus: 'Register, Dokter, Apoteker, Kasir' },
  { role: 'apoteker', menus: 'Apoteker' },
  { role: 'kasir', menus: 'Kasir' },
  { role: 'superadmin', menus: 'Semua menu + Manajemen Staf' },
];

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const initialsOf = (name: string) =>
  name
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

export default function StafView() {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const me = staff.find((member) => member.id === sessionId) ?? null;

  const [open, setOpen] = useState(false);
  const [staffId, setStaffId] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRole>('register');
  const [shift, setShift] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const { mounted, allowed } = useWorkspaceAccess(['superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const activeCount = staff.filter((member) => member.active).length;

  const submit = () => {
    const result = addStaff({ id: staffId, name, role, shift, password });
    if (!result.ok) {
      setError(result.message ?? 'Gagal menambah staf.');
      return;
    }
    pushToast(`Staf ${result.id ?? staffId} ditambahkan.`);
    setOpen(false);
    setStaffId('');
    setName('');
    setRole('register');
    setShift('');
    setPassword('');
    setError('');
  };

  return (
    <div className="space-y-4">
      <div className="anim-fade-up flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
            <Users size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              Manajemen Staf
              <ShieldCheck size={13} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Hanya Super Admin yang dapat membuat akun staf. Login memakai Staff ID.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-muted">
            {activeCount}/{staff.length} aktif
          </span>
          <button
            type="button"
            onClick={() => {
              setStaffId(generateStaffId(role));
              setOpen(true);
            }}
            className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <UserPlus size={14} strokeWidth={1.8} aria-hidden="true" />
            Tambah Staf
          </button>
        </div>
      </div>

      <section className="anim-fade-up anim-delay-1 overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            <Users size={12} strokeWidth={1.8} aria-hidden="true" /> Daftar staf
          </p>
          <span className="font-mono text-[11px] tabular-nums text-muted">{staff.length} akun</span>
        </div>

        <ul>
          {staff.map((member) => (
            <li
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-surface-alt"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-surface-alt text-[11px] font-semibold text-brand"
                  aria-hidden="true"
                >
                  {initialsOf(member.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {member.name}
                    {member.id === sessionId && (
                      <span className="ml-1.5 rounded-sm bg-sand px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-sand-ink">
                        Anda
                      </span>
                    )}
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-muted">
                    {member.id} · {ROLE_LABEL[member.role]}
                  </p>
                  <p className="text-[10px] text-muted sm:hidden">{member.shift}</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="hidden text-[11px] text-muted sm:inline">{member.shift}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] ${
                    member.active ? 'bg-ok-bg text-ok-ink' : 'bg-danger-bg text-danger-ink'
                  }`}
                >
                  <span className="h-1 w-1 rounded-full bg-current" aria-hidden="true" />
                  {member.active ? 'Aktif' : 'Nonaktif'}
                </span>
                <button
                  type="button"
                  disabled={member.id === sessionId}
                  onClick={() => {
                    toggleStaffActive(member.id);
                    pushToast(`${member.id} ${member.active ? 'dinonaktifkan' : 'diaktifkan'}.`);
                  }}
                  className="tap h-7 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {member.active ? 'Nonaktifkan' : 'Aktifkan'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          <ShieldCheck size={12} strokeWidth={1.8} aria-hidden="true" /> Matriks akses
        </p>
        <ul className="mt-2 divide-y divide-border">
          {ACCESS_MATRIX.map((row) => (
            <li key={row.role} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="text-[12px] font-medium text-ink">{ROLE_LABEL[row.role]}</span>
              <span className="font-mono text-[10px] tabular-nums text-muted">{row.menus}</span>
            </li>
          ))}
        </ul>
      </section>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        eyebrow="Super Admin"
        title="Tambah Staf"
        footer={
          <button
            type="button"
            onClick={submit}
            className="tap h-10 w-full rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            Simpan Staf
          </button>
        }
      >
        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Staff ID</span>
            <div className="flex items-center gap-2">
              <span className="flex h-10 flex-1 items-center rounded-sm border border-border bg-surface-alt px-3 font-mono text-sm uppercase tabular-nums tracking-[0.04em] text-ink">
                {staffId}
              </span>
              <button
                type="button"
                onClick={() => setStaffId(generateStaffId(role))}
                className="tap inline-flex h-10 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
              >
                <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
                Acak
              </button>
            </div>
            <span className="mt-1 block text-[11px] text-muted">
              Dibuat otomatis dari kode peran + 5 karakter acak. Bagikan ID ini ke staf untuk login.
            </span>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Nama Lengkap</span>
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError('');
              }}
              placeholder="Nama staf"
              className={inputClass}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Peran</span>
            <select
              value={role}
              onChange={(event) => {
                const nextRole = event.target.value as StaffRole;
                setRole(nextRole);
                setStaffId(generateStaffId(nextRole));
              }}
              className={inputClass}
            >
              {ROLES.map((option) => (
                <option key={option} value={option}>
                  {ROLE_LABEL[option]}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Shift</span>
            <input
              value={shift}
              onChange={(event) => setShift(event.target.value)}
              placeholder="Pagi · 08:00–16:00"
              className={inputClass}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">Kata sandi</span>
            <input
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError('');
              }}
              type="text"
              placeholder="Minimal 6 karakter"
              className={inputClass}
            />
          </label>

          {error && <p className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">{error}</p>}

          <p className="text-[11px] leading-relaxed text-muted">
            Staf langsung aktif dan dapat login dengan Staff ID serta kata sandi ini. Tidak ada email yang
            digunakan.
          </p>
        </div>
      </Drawer>

      <ToastHost />
    </div>
  );
}
