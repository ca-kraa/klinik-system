import { useStore } from '@nanostores/react';
import {
  Banknote,
  Boxes,
  ClipboardList,
  ExternalLink,
  FlaskConical,
  IdCard,
  Images,
  Layers3,
  LogIn,
  LogOut,
  Megaphone,
  ScrollText,
  Settings2,
  Stethoscope,
  Users,
} from 'lucide-react';
import { $sessionId, $staff, logout } from '../../stores/clinic';
import { useMounted } from './WorkspaceGate';
import { CLINIC, type StaffRole } from '../../stores/seed';
import { useI18n, type TranslationKey } from '../../lib/i18n';

type NavKey =
  | 'register'
  | 'panggilan'
  | 'dokter'
  | 'pasien'
  | 'apoteker'
  | 'kasir'
  | 'arsip-resep'
  | 'layanan'
  | 'stok'
  | 'staf'
  | 'log'
  | 'pengaturan'
  | 'profil'
  | 'sesi';

interface NavItem {
  key: NavKey;
  label: string;
  href: string;
  roles: StaffRole[];
  icon: typeof Users;
  newTab?: boolean;
}

interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

const GROUPS: NavGroup[] = [
  {
    key: 'frontdesk',
    label: 'FRONTDESK',
    items: [
      {
        key: 'register',
        label: 'Register',
        href: '/workspace/register',
        roles: ['register', 'dokter', 'superadmin'],
        icon: ClipboardList,
      },
      {
        key: 'pasien',
        label: 'Data Pasien',
        href: '/workspace/pasien',
        roles: ['register', 'dokter', 'superadmin'],
        icon: IdCard,
      },
      {
        key: 'panggilan',
        label: 'Panggilan',
        href: '/workspace/panggilan',
        roles: ['register', 'dokter', 'apoteker', 'superadmin'],
        icon: Megaphone,
        newTab: true,
      },
    ],
  },
  {
    key: 'klinis',
    label: 'KLINIS',
    items: [
      {
        key: 'dokter',
        label: 'Dokter Utama',
        href: '/workspace/dokter',
        roles: ['dokter', 'superadmin'],
        icon: Stethoscope,
      },
    ],
  },
  {
    key: 'farmasi',
    label: 'FARMASI & KASIR',
    items: [
      {
        key: 'apoteker',
        label: 'Apoteker',
        href: '/workspace/apoteker',
        roles: ['apoteker', 'dokter', 'superadmin'],
        icon: FlaskConical,
      },
      {
        key: 'arsip-resep',
        label: 'Arsip Foto Resep',
        href: '/workspace/arsip-resep',
        roles: ['apoteker', 'superadmin'],
        icon: Images,
      },
      {
        key: 'kasir',
        label: 'Kasir Apotek',
        href: '/workspace/kasir',
        roles: ['apoteker', 'superadmin'],
        icon: Banknote,
      },
      {
        key: 'stok',
        label: 'Stok Obat',
        href: '/workspace/stok',
        roles: ['apoteker', 'superadmin'],
        icon: Boxes,
      },
    ],
  },
  {
    key: 'manajemen',
    label: 'MANAJEMEN & SISTEM',
    items: [
      {
        key: 'layanan',
        label: 'Layanan & Tarif',
        href: '/workspace/layanan',
        roles: ['dokter', 'superadmin'],
        icon: Layers3,
      },
      {
        key: 'staf',
        label: 'Manajemen Staf',
        href: '/workspace/staf',
        roles: ['superadmin'],
        icon: Users,
      },
      {
        key: 'log',
        label: 'Log Aktivitas',
        href: '/workspace/log',
        roles: ['superadmin'],
        icon: ScrollText,
      },
      {
        key: 'pengaturan',
        label: 'Pengaturan',
        href: '/workspace/pengaturan',
        roles: ['register', 'dokter', 'superadmin'],
        icon: Settings2,
      },
      {
        key: 'sesi',
        label: 'Log Sesi Login',
        href: '/workspace/sesi',
        roles: ['register', 'dokter', 'apoteker', 'superadmin'],
        icon: LogIn,
      },
    ],
  },
];

// Dokter hanya membuka menu klinis yang relevan untuknya.
const GROUP_LABEL_KEYS: Record<string, TranslationKey> = {
  frontdesk: 'nav.group.frontdesk',
  klinis: 'nav.group.klinis',
  farmasi: 'nav.group.farmasi',
  manajemen: 'nav.group.manajemen',
};

const NAV_LABEL_KEYS: Record<NavKey, TranslationKey> = {
  register: 'nav.register',
  panggilan: 'nav.panggilan',
  dokter: 'nav.dokter',
  pasien: 'nav.pasien',
  apoteker: 'nav.apoteker',
  kasir: 'nav.kasir',
  'arsip-resep': 'nav.arsipResep',
  layanan: 'nav.layanan',
  stok: 'nav.stok',
  staf: 'nav.staf',
  log: 'nav.log',
  pengaturan: 'nav.pengaturan',
  profil: 'nav.profil',
  sesi: 'nav.sesi',
};

const ROLE_KEYS: Record<StaffRole, TranslationKey> = {
  register: 'role.register',
  dokter: 'role.dokter',
  apoteker: 'role.apoteker',
  superadmin: 'role.superadmin',
};

const DOKTER_KEYS: NavKey[] = ['dokter', 'pasien', 'layanan', 'pengaturan', 'sesi'];

const visibleToRole = (item: NavItem, role: StaffRole): boolean => {
  if (!item.roles.includes(role)) return false;
  if (role === 'dokter') return DOKTER_KEYS.includes(item.key);
  return true;
};

const initialsOf = (name: string) =>
  name
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

export default function Sidebar({ active }: { active: NavKey }) {
  const { t } = useI18n();
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const mounted = useMounted();
  const me = mounted ? staff.find((member) => member.id === sessionId) ?? null : null;

  const groups = me
    ? GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => visibleToRole(item, me.role)),
      })).filter((group) => group.items.length > 0)
    : [];

  // Sub-header kategori hanya untuk Super Admin. Peran lain melihat daftar
  // menu yang diizinkan tanpa pengelompokan agar tampilan lebih ringkas.
  const showGroupHeaders = me?.role === 'superadmin';
  const flatItems = groups.flatMap((group) => group.items);

  const handleLogout = () => {
    logout();
    window.location.href = '/staff-portal';
  };

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = active === item.key;
    const label = t(NAV_LABEL_KEYS[item.key]);
    return (
      <li key={item.key}>
        <a
          href={item.href}
          title={item.newTab ? `${label} ${t('nav.newTab')}` : label}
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
          <span className="min-w-0 flex-1 truncate max-[899px]:hidden">{label}</span>
          {item.newTab && (
            <ExternalLink
              size={11}
              strokeWidth={1.8}
              className="shrink-0 text-muted max-[899px]:hidden"
              aria-hidden="true"
            />
          )}
        </a>
      </li>
    );
  };

  const displayName = me ? me.name?.trim() || me.id : t('nav.notLoggedIn');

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

      <nav
        className="scroll-slim min-h-0 flex-1 overflow-y-auto px-2 py-4"
        aria-label="Workspace"
      >
        <p className="px-2 pb-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted max-[899px]:hidden">
          {me ? t(ROLE_KEYS[me.role]) : 'Workspace'}
        </p>

        {showGroupHeaders ? (
          groups.map((group) => (
            <div key={group.key} className="mb-4 last:mb-0">
              <p className="px-2 pb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted max-[899px]:hidden">
                {t(GROUP_LABEL_KEYS[group.key] ?? 'nav.group.frontdesk')}
              </p>
              <ul className="space-y-1">{group.items.map(renderItem)}</ul>
            </div>
          ))
        ) : (
          <ul className="space-y-1">{flatItems.map(renderItem)}</ul>
        )}

        {me && groups.length === 0 && (
          <p className="px-2 pt-2 text-[11px] text-muted max-[899px]:hidden">
            {t('nav.empty')}
          </p>
        )}
      </nav>

      <div className="shrink-0 border-t border-border p-3">
        <a
          href="/workspace/profil"
          title={t('nav.profil')}
          aria-current={active === 'profil' ? 'page' : undefined}
          className={`tap -m-1 mb-2 flex items-center gap-2.5 rounded-sm p-1 hover:bg-surface focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt max-[899px]:justify-center ${
            active === 'profil' ? 'bg-surface' : ''
          }`}
        >
          {me?.avatarUrl ? (
            <img
              src={me.avatarUrl}
              alt={`Foto ${displayName}`}
              className="h-8 w-8 shrink-0 rounded-sm border border-border object-cover"
            />
          ) : (
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-[11px] font-semibold text-sand-ink"
              aria-hidden="true"
            >
              {me ? initialsOf(displayName) : '—'}
            </span>
          )}
          <div className="min-w-0 max-[899px]:hidden">
            <p className="truncate text-[12px] font-medium text-ink">{displayName}</p>
            <p className="truncate text-[11px] text-muted">
              {me ? t(ROLE_KEYS[me.role]) : t('nav.login')}
            </p>
          </div>
        </a>

        {me && (
          <button
            type="button"
            onClick={handleLogout}
            title={t('nav.logout')}
            className="tap mt-3 flex h-8 w-full items-center justify-center gap-1.5 rounded-sm text-[11px] text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt"
          >
            <LogOut size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
            <span className="max-[899px]:hidden">{t('nav.logout')}</span>
          </button>
        )}

        {mounted && !me && (
          <a
            href="/staff-portal"
            className="tap mt-3 flex h-8 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface text-[11px] text-ink hover:bg-sand"
          >
            <LogOut size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
            <span className="max-[899px]:hidden">{t('nav.loginAction')}</span>
          </a>
        )}
      </div>
    </aside>
  );
}
