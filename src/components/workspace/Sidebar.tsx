import { useEffect, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  Banknote,
  BookOpen,
  Boxes,
  ClipboardList,
  ExternalLink,
  FlaskConical,
  History,
  IdCard,
  Images,
  Layers3,
  Sparkles,
  LogIn,
  LogOut,
  Megaphone,
  MessageSquare,
  RotateCcw,
  ScrollText,
  Settings2,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import { $bookings, $invoices, $sessionId, $staff, logout } from '../../stores/clinic';
import { $settings } from '../../stores/settings';
import { $sidebarOpen } from '../../stores/ui';
import { lockBodyScroll } from '../../lib/scrollLock';
import { useMounted } from './WorkspaceGate';
import { todayIso } from '../../lib/date';
import { CLINIC, dateOfBooking, type StaffRole } from '../../stores/seed';
import { useI18n, type TranslationKey } from '../../lib/i18n';
import { isDesktopApp } from '../../lib/platform';
import { fetchChatUnread } from '../../lib/chat';

type NavKey =
  | 'register'
  | 'chat'
  | 'siap-bayar'
  | 'log-transaksi'
  | 'panggilan'
  | 'dokter'
  | 'terapis'
  | 'pasien'
  | 'apoteker'
  | 'arsip-resep'
  | 'layanan'
  | 'stok'
  | 'staf'
  | 'data-terhapus'
  | 'log'
  | 'pengaturan'
  | 'dokumentasi'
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
        key: 'chat',
        label: 'Chat',
        href: '/workspace/chat',
        roles: ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'],
        icon: MessageSquare,
      },
      {
        key: 'siap-bayar',
        label: 'Siap Bayar',
        href: '/workspace/siap-bayar',
        roles: ['register', 'dokter', 'superadmin'],
        icon: Banknote,
      },
      {
        key: 'log-transaksi',
        label: 'Log Transaksi',
        href: '/workspace/log-transaksi',
        roles: ['register', 'superadmin'],
        icon: History,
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
      {
        key: 'terapis',
        label: 'Terapis',
        href: '/workspace/terapis',
        roles: ['terapis', 'superadmin'],
        icon: Sparkles,
      },
    ],
  },
  {
    key: 'farmasi',
    label: 'FARMASI',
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
        key: 'data-terhapus',
        label: 'Data Terhapus / Restore',
        href: '/workspace/data-terhapus',
        roles: ['superadmin'],
        icon: RotateCcw,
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
        key: 'dokumentasi',
        label: 'Panduan / Dokumentasi',
        href: '/workspace/dokumentasi',
        roles: ['register', 'dokter', 'apoteker', 'superadmin'],
        icon: BookOpen,
        newTab: true,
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


const GROUP_LABEL_KEYS: Record<string, TranslationKey> = {
  frontdesk: 'nav.group.frontdesk',
  klinis: 'nav.group.klinis',
  farmasi: 'nav.group.farmasi',
  manajemen: 'nav.group.manajemen',
};

const NAV_LABEL_KEYS: Record<NavKey, TranslationKey> = {
  register: 'nav.register',
  chat: 'nav.chat',
  'siap-bayar': 'nav.siapBayar',
  'log-transaksi': 'nav.logTransaksi',
  panggilan: 'nav.panggilan',
  dokter: 'nav.dokter',
  terapis: 'nav.terapis',
  pasien: 'nav.pasien',
  apoteker: 'nav.apoteker',
  'arsip-resep': 'nav.arsipResep',
  layanan: 'nav.layanan',
  stok: 'nav.stok',
  staf: 'nav.staf',
  'data-terhapus': 'nav.dataTerhapus',
  log: 'nav.log',
  pengaturan: 'nav.pengaturan',
  dokumentasi: 'nav.dokumentasi',
  profil: 'nav.profil',
  sesi: 'nav.sesi',
};

const ROLE_KEYS: Record<StaffRole, TranslationKey> = {
  register: 'role.register',
  dokter: 'role.dokter',
  apoteker: 'role.apoteker',
  terapis: 'role.therapist',
  superadmin: 'role.superadmin',
};

const DOKTER_KEYS: NavKey[] = ['dokter', 'pasien', 'layanan', 'pengaturan', 'dokumentasi', 'sesi'];

const visibleToRole = (item: NavItem, role: StaffRole): boolean => {
  
  if (item.key === 'chat' && !isDesktopApp()) return false;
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
  const bookings = useStore($bookings);
  const invoices = useStore($invoices);
  const sessionId = useStore($sessionId);
  const settings = useStore($settings);
  const sidebarOpen = useStore($sidebarOpen);
  const mounted = useMounted();
  const me = mounted ? staff.find((member) => member.id === sessionId) ?? null : null;
  const [chatUnread, setChatUnread] = useState(0);
  const navRef = useRef<HTMLElement | null>(null);

  
  
  useEffect(() => {
    if (!mounted || !isDesktopApp() || !me) return;
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      const items = await fetchChatUnread();
      if (!cancelled) setChatUnread(items.reduce((total, item) => total + item.count, 0));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const onUnread = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === 'number') setChatUnread(detail);
    };
    void load();
    window.addEventListener('focus', onVisible);
    window.addEventListener('dv-chat-unread', onUnread);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('dv-chat-unread', onUnread);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [mounted, me]);

  // Pulihkan posisi scroll sidebar setelah navigasi halaman.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    try {
      const saved = sessionStorage.getItem('dermave_sidebar_scroll');
      if (saved !== null) nav.scrollTop = Number(saved) || 0;
    } catch {
      // ignore
    }
    const save = () => {
      try {
        sessionStorage.setItem('dermave_sidebar_scroll', String(nav.scrollTop));
      } catch {
        // ignore
      }
    };
    const onScroll = () => save();
    nav.addEventListener('scroll', onScroll, { passive: true });
    nav.addEventListener('click', save);
    window.addEventListener('beforeunload', save);
    return () => {
      nav.removeEventListener('scroll', onScroll);
      nav.removeEventListener('click', save);
      window.removeEventListener('beforeunload', save);
    };
  }, []);

  useEffect(() => {
    $sidebarOpen.set(false);
  }, [active]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const unlock = lockBodyScroll();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') $sidebarOpen.set(false);
    };
    const media = window.matchMedia('(min-width: 1024px)');
    const onMedia = () => {
      if (media.matches) $sidebarOpen.set(false);
    };
    document.addEventListener('keydown', onKey);
    media.addEventListener('change', onMedia);
    return () => {
      unlock();
      document.removeEventListener('keydown', onKey);
      media.removeEventListener('change', onMedia);
    };
  }, [sidebarOpen]);

  const groups = me
    ? GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => visibleToRole(item, me.role)),
      })).filter((group) => group.items.length > 0)
    : [];

  
  
  const showGroupHeaders = me?.role === 'superadmin';
  const flatItems = groups.flatMap((group) => group.items);
  const today = todayIso(settings.timezone);
  const todayBookings = bookings.filter((booking) => dateOfBooking(booking) === today);
  const unpaidCount = invoices.filter(
    (invoice) =>
      invoice.status === 'Open' &&
      invoice.stage === 'Ready' &&
      !bookings.some((booking) => booking.code === invoice.code && booking.status === 'Completed'),
  ).length;
  const badgeCounts: Partial<Record<NavKey, number>> = {
    chat: chatUnread,
    register: todayBookings.filter((booking) => booking.status !== 'Completed').length,
    dokter: todayBookings.filter(
      (booking) =>
        booking.handledBy !== 'therapist' &&
        booking.category !== 'Resep' &&
        (booking.status === 'Checked-In' || booking.status === 'In Room'),
    ).length,
    apoteker: todayBookings.filter(
      (booking) =>
        booking.handledBy !== 'therapist' &&
        (booking.status === 'Waiting Medicine' ||
          (booking.consultationDone && booking.status !== 'Completed')),
    ).length,
    terapis: todayBookings.filter(
      (booking) =>
        booking.handledBy === 'therapist' &&
        (booking.status === 'Checked-In' || booking.status === 'In Room'),
    ).length,
    'siap-bayar': unpaidCount,
  };

  const handleLogout = () => {
    void logout().finally(() => {
      window.location.href = '/staff-portal';
    });
  };

  
  const openDisplayWindow = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    $sidebarOpen.set(false);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_display_window');
    } catch {
      window.open('/workspace/panggilan', '_blank', 'noopener');
    }
  };

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const isActive = active === item.key;
    const appWindow = item.key === 'panggilan' && mounted && isDesktopApp();
    const label = t(NAV_LABEL_KEYS[item.key]);
    const badgeCount = badgeCounts[item.key] ?? 0;
    return (
      <li key={item.key}>
        <a
          href={item.href}
          title={item.newTab ? `${label} ${t('nav.newTab')}` : label}
          target={item.newTab && !appWindow ? '_blank' : undefined}
          rel={item.newTab && !appWindow ? 'noopener' : undefined}
          aria-current={isActive ? 'page' : undefined}
          onClick={(event) => (appWindow ? void openDisplayWindow(event) : $sidebarOpen.set(false))}
          className={`tap flex h-11 items-center gap-3 border-l-2 px-3 text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt lg:h-10 ${
            isActive
              ? 'border-brand bg-surface text-ink'
              : 'border-transparent text-muted hover:bg-surface hover:text-ink'
          }`}
        >
          <Icon size={17} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {badgeCount > 0 && (
            <span
              title={
                item.key === 'siap-bayar'
                  ? t('nav.siapBayarBadge', { count: unpaidCount })
                  : `${label} (${badgeCount})`
              }
              className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-sm bg-brand px-1.5 font-mono text-[10px] font-semibold tabular-nums text-white"
            >
              {badgeCount}
            </span>
          )}
          {item.newTab && (
            <ExternalLink
              size={11}
              strokeWidth={1.8}
              className="shrink-0 text-muted"
              aria-hidden="true"
            />
          )}
        </a>
      </li>
    );
  };

  const displayName = me ? me.name?.trim() || me.id : t('nav.notLoggedIn');

  return (
    <>
      {sidebarOpen && (
        <div
          className="anim-fade fixed inset-0 z-30 bg-ink/35 lg:hidden"
          onClick={() => $sidebarOpen.set(false)}
          aria-hidden="true"
        />
      )}
      <aside
        id="workspace-sidebar"
        aria-label={t('nav.menuAria')}
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] max-w-[85vw] flex-col border-r border-border bg-surface-alt transition-[transform,visibility] duration-300 ease-out lg:z-30 lg:w-[240px] lg:translate-x-0 lg:visible lg:shadow-none ${
          sidebarOpen ? 'translate-x-0 shadow-hairline' : '-translate-x-full max-lg:invisible'
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
          <a
            href="/"
            title={CLINIC.name}
            onClick={() => $sidebarOpen.set(false)}
            className="flex min-w-0 items-center"
          >
            <img
              src="/images/brand/derma-ve-logo-horizontal.svg"
              alt={CLINIC.name}
              className="h-7 w-auto max-w-[145px] object-contain"
            />
          </a>
          <button
            type="button"
            onClick={() => $sidebarOpen.set(false)}
            aria-label={t('nav.menuClose')}
            className="tap flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand lg:hidden"
          >
            <X size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        <nav
          ref={navRef}
          className="scroll-slim min-h-0 flex-1 overflow-y-auto px-2 py-4"
          aria-label="Workspace"
        >
          <p className="px-2 pb-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            {me ? t(ROLE_KEYS[me.role]) : 'Workspace'}
          </p>

          {showGroupHeaders ? (
            groups.map((group) => (
              <div key={group.key} className="mb-4 last:mb-0">
                <p className="px-2 pb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {t(GROUP_LABEL_KEYS[group.key] ?? 'nav.group.frontdesk')}
                </p>
                <ul className="space-y-1">{group.items.map(renderItem)}</ul>
              </div>
            ))
          ) : (
            <ul className="space-y-1">{flatItems.map(renderItem)}</ul>
          )}

          {me && groups.length === 0 && (
            <p className="px-2 pt-2 text-[11px] text-muted">
              {t('nav.empty')}
            </p>
          )}
        </nav>

        <div className="shrink-0 border-t border-border p-3">
          <a
            href="/workspace/profil"
            onClick={() => $sidebarOpen.set(false)}
            title={t('nav.profil')}
            aria-current={active === 'profil' ? 'page' : undefined}
            className={`tap -m-1 mb-2 flex items-center gap-2.5 rounded-sm p-1 hover:bg-surface focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt ${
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
            <div className="min-w-0">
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
              className="tap mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-sm text-[11px] text-muted hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-alt lg:h-8"
            >
              <LogOut size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
              <span>{t('nav.logout')}</span>
            </button>
          )}

          {mounted && !me && (
            <a
              href="/staff-portal"
              onClick={() => $sidebarOpen.set(false)}
              className="tap mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface text-[11px] text-ink hover:bg-sand lg:h-8"
            >
              <LogOut size={13} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
              <span>{t('nav.loginAction')}</span>
            </a>
          )}
        </div>
      </aside>
    </>
  );
}
