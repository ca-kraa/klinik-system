import { useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  Boxes,
  ClipboardList,
  ExternalLink,
  FlaskConical,
  IdCard,
  LogOut,
  Megaphone,
  RotateCcw,
  Settings2,
  Stethoscope,
  Users,
} from 'lucide-react';
import {
  $activeCall,
  $bookings,
  $prescriptions,
  $sessionId,
  $staff,
  logout,
  requestCall,
  resetDemoData,
} from '../../stores/clinic';
import { useMounted } from './WorkspaceGate';
import { CLINIC, ROLE_LABEL, type StaffRole } from '../../stores/seed';

type NavKey =
  | 'register'
  | 'panggilan'
  | 'dokter'
  | 'pasien'
  | 'apoteker'
  | 'stok'
  | 'staf'
  | 'pengaturan';

interface NavItem {
  key: NavKey;
  label: string;
  href: string;
  roles: StaffRole[];
  icon: typeof Users;
  newTab?: boolean;
}

const ITEMS: NavItem[] = [
  {
    key: 'register',
    label: 'Register',
    href: '/workspace/register',
    roles: ['register', 'dokter', 'superadmin'],
    icon: ClipboardList,
  },
  {
    key: 'panggilan',
    label: 'Panggilan',
    href: '/workspace/panggilan',
    roles: ['register', 'dokter', 'apoteker', 'superadmin'],
    icon: Megaphone,
    newTab: true,
  },
  {
    key: 'dokter',
    label: 'Dokter Utama',
    href: '/workspace/dokter',
    roles: ['dokter', 'superadmin'],
    icon: Stethoscope,
  },
  {
    key: 'pasien',
    label: 'Data Pasien',
    href: '/workspace/pasien',
    roles: ['dokter', 'superadmin'],
    icon: IdCard,
  },
  {
    key: 'apoteker',
    label: 'Apoteker',
    href: '/workspace/apoteker',
    roles: ['apoteker', 'dokter', 'superadmin'],
    icon: FlaskConical,
  },
  {
    key: 'stok',
    label: 'Stok Obat',
    href: '/workspace/stok',
    roles: ['apoteker', 'superadmin'],
    icon: Boxes,
  },
  {
    key: 'staf',
    label: 'Manajemen Staf',
    href: '/workspace/staf',
    roles: ['superadmin'],
    icon: Users,
  },
  {
    key: 'pengaturan',
    label: 'Pengaturan',
    href: '/workspace/pengaturan',
    roles: ['dokter', 'superadmin'],
    icon: Settings2,
  },
];

const initialsOf = (name: string) =>
  name
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

export default function Sidebar({ active }: { active: NavKey }) {
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const bookings = useStore($bookings);
  const prescriptions = useStore($prescriptions);
  const activeCall = useStore($activeCall);
  const mounted = useMounted();
  const me = mounted ? staff.find((member) => member.id === sessionId) ?? null : null;

  const [resetLabel, setResetLabel] = useState('Reset demo data');
  // Dokter hanya membuka halaman utama praktik dan data pasien.
  const items = me
    ? ITEMS.filter(
        (item) =>
          item.roles.includes(me.role) &&
          (me.role !== 'dokter' || item.key === 'dokter' || item.key === 'pasien'),
      )
    : [];
  const callItem = items.find((item) => item.key === 'panggilan') ?? null;
  const navItems = items.filter((item) => item.key !== 'panggilan');

  // Daftar yang menunggu dipanggil: pasien check-in (ke ruang konsultasi) dan
  // resep siap diambil (ke apotek). Panggilan diputar langsung tanpa validasi.
  const seenCodes = new Set<string>();
  const callQueue = [
    ...prescriptions
      .filter((rx) => rx.status === 'Ready for Pickup')
      .map((rx) => ({ code: rx.code, name: rx.patient, point: 'apoteker' as const, place: 'Apotek' })),
    ...bookings
      .filter((booking) => booking.status === 'Checked-In')
      .map((booking) => ({
        code: booking.code,
        name: booking.name,
        point: 'dokter' as const,
        place: 'Ruang konsultasi',
      })),
  ].filter((entry) => {
    if (seenCodes.has(entry.code)) return false;
    seenCodes.add(entry.code);
    return true;
  });

  const handleReset = () => {
    resetDemoData();
    setResetLabel('Demo direset');
    window.setTimeout(() => setResetLabel('Reset demo data'), 1800);
  };

  const handleLogout = () => {
    logout();
    window.location.href = '/staff-portal';
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-[240px] flex-col border-r border-border bg-surface-alt max-[899px]:w-[64px]">
      <a
        href="/"
        title={CLINIC.name}
        className="flex h-16 shrink-0 items-center gap-2.5 border-b border-border px-4 max-[899px]:justify-center max-[899px]:px-0"
      >
        <span className="h-5 w-5 shrink-0 bg-brand" aria-hidden="true" />
        <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-ink max-[899px]:hidden">
          {CLINIC.name}
        </span>
      </a>

      <nav className="scroll-slim flex-1 overflow-y-auto px-2 py-4" aria-label="Workspace">
        <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted max-[899px]:hidden">
          {me ? ROLE_LABEL[me.role] : 'Workspace'}
        </p>
        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.key;
            return (
              <li key={item.key}>
                <a
                  href={item.href}
                  title={item.newTab ? `${item.label} (tab baru)` : item.label}
                  target={item.newTab ? '_blank' : undefined}
                  rel={item.newTab ? 'noopener' : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={`tap flex h-10 items-center gap-3 border-l-2 px-3 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt ${
                    isActive
                      ? 'border-brand bg-surface text-ink'
                      : 'border-transparent text-muted hover:bg-surface hover:text-ink'
                  } max-[899px]:justify-center max-[899px]:gap-0 max-[899px]:px-0`}
                >
                  <Icon size={17} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
                  <span className="max-[899px]:hidden">{item.label}</span>
                </a>
              </li>
            );
          })}

          {callItem && (
            <li className="!mt-4 pt-4 before:block before:border-t before:border-border">
              <a
                href={callItem.href}
                title={`${callItem.label} — buka di tab baru`}
                target="_blank"
                rel="noopener"
                aria-current={active === callItem.key ? 'page' : undefined}
                className={`tap flex h-11 items-center gap-3 border-l-2 px-3 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt ${
                  active === callItem.key
                    ? 'border-brand bg-surface text-ink'
                    : 'border-transparent text-muted hover:bg-surface hover:text-ink'
                } max-[899px]:justify-center max-[899px]:gap-0 max-[899px]:px-0`}
              >
                <Megaphone size={17} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 items-center justify-between gap-1.5 max-[899px]:hidden">
                  <span>{callItem.label}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[10px] font-medium text-muted">
                    <ExternalLink size={10} strokeWidth={2} aria-hidden="true" /> Tab baru
                  </span>
                </span>
              </a>
              <p className="mt-1.5 px-3 text-[10px] leading-snug text-muted max-[899px]:hidden">
                Layar antrean untuk monitor ruang tunggu.
              </p>
            </li>
          )}
        </ul>

        {me && items.length === 0 && (
          <p className="px-2 pt-2 text-[11px] text-muted max-[899px]:hidden">
            Belum ada menu untuk peran ini.
          </p>
        )}

        {me && (
          <div className="mt-4 rounded-sm border border-border bg-surface max-[899px]:hidden">
            <div className="flex items-center justify-between gap-1.5 border-b border-border px-2 py-1.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <Megaphone size={11} strokeWidth={1.9} aria-hidden="true" /> Antrean panggil
              </p>
              <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                {callQueue.length}
              </span>
            </div>
            {callQueue.length === 0 ? (
              <p className="px-2 py-3 text-[10.5px] leading-snug text-muted">
                Belum ada pasien yang menunggu dipanggil.
              </p>
            ) : (
              <ul className="scroll-slim max-h-[220px] divide-y divide-border overflow-y-auto">
                {callQueue.map((entry) => {
                  const called =
                    activeCall?.code === entry.code || (activeCall?.codes ?? []).includes(entry.code);
                  return (
                    <li key={entry.code}>
                      <button
                        type="button"
                        onClick={() =>
                          requestCall({ code: entry.code, name: entry.name, point: entry.point })
                        }
                        title={`Panggil ${entry.code} ke ${entry.place}`}
                        className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[11px] text-ink">{entry.name}</span>
                          <span className="block font-mono text-[10px] tabular-nums text-muted">
                            {entry.code} · {entry.place}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-sm border px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] ${
                            called
                              ? 'border-transparent bg-ok-bg text-ok-ink'
                              : 'border-border bg-surface text-ink'
                          }`}
                        >
                          {called ? 'Dipanggil' : 'Panggil'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </nav>

      <div className="border-t border-border p-3">
        <div className="flex items-center gap-2.5 max-[899px]:justify-center">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-[11px] font-semibold text-sand-ink"
            aria-hidden="true"
          >
            {me ? initialsOf(me.name) : '—'}
          </span>
          <div className="min-w-0 max-[899px]:hidden">
            <p className="truncate text-[12px] font-medium text-ink">{me ? me.name : 'Belum login'}</p>
            <p className="text-[11px] text-muted">{me ? ROLE_LABEL[me.role] : 'Masuk dengan Staff ID'}</p>
            {me && <p className="font-mono text-[10px] tabular-nums text-muted">Shift: {me.shift}</p>}
          </div>
        </div>

        {me && (
          <>
            <button
              type="button"
              onClick={handleReset}
              title="Reset demo data"
              className="tap mt-3 flex h-8 w-full items-center justify-center gap-2 rounded-sm text-[11px] text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt"
            >
              <RotateCcw size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
              <span className="max-[899px]:hidden">{resetLabel}</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="tap mt-1 flex h-8 w-full items-center justify-center gap-1.5 rounded-sm text-[11px] text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt"
            >
              <LogOut size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
              <span className="max-[899px]:hidden">Sign out</span>
            </button>
          </>
        )}

        {mounted && !me && (
          <a
            href="/staff-portal"
            className="tap mt-3 flex h-8 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface text-[11px] text-ink hover:bg-sand"
          >
            <LogOut size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
            <span className="max-[899px]:hidden">Masuk</span>
          </a>
        )}
      </div>
    </aside>
  );
}
