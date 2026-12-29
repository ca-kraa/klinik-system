import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  IdCard,
  LogIn,
  LogOut,
} from 'lucide-react';
import { $sessionId, $staff, logout } from '../../../stores/clinic';
import { CLINIC, ROLE_HOME, type StaffRole } from '../../../stores/seed';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { useHydrated, useHydratedStore } from '../../../lib/useHydrated';
import LangSwitcher from '../../ui/react/LangSwitcher';
import NetworkPing from '../../ui/react/NetworkPing';

const ROLE_KEYS: Record<StaffRole, TranslationKey> = {
  register: 'role.register',
  dokter: 'role.dokter',
  apoteker: 'role.apoteker',
  terapis: 'role.therapist',
  superadmin: 'role.superadmin',
};

const initialsOf = (name: string) =>
  name
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

export default function DocsTopbar() {
  const { t } = useI18n();
  const hydrated = useHydrated();
  const staff = useHydratedStore($staff);
  const sessionId = useHydratedStore($sessionId);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const me = hydrated ? (staff.find((member) => member.id === sessionId) ?? null) : null;
  const displayName = me ? me.name?.trim() || me.id : t('nav.notLoggedIn');
  const workspaceHref = me ? (ROLE_HOME[me.role] ?? '/workspace/register') : '/staff-portal';

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleLogout = () => {
    setOpen(false);
    void logout().finally(() => {
      window.location.href = '/staff-portal';
    });
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface">
      <div className="mx-auto flex min-h-16 w-full max-w-[1400px] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <a
            href="/workspace/dokumentasi"
            className="flex min-w-0 items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label={CLINIC.name}
          >
            <img
              src="/images/brand/derma-ve-logo-horizontal.svg"
              alt={CLINIC.name}
              className="h-7 w-auto max-w-[135px] object-contain sm:h-8 sm:max-w-[180px]"
            />
          </a>
          <span className="hidden h-4 w-px shrink-0 bg-border sm:block" aria-hidden="true" />
          <span className="hidden min-w-0 items-center gap-1.5 text-[12px] font-medium text-muted sm:inline-flex">
            <BookOpen size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('nav.dokumentasi')}
          </span>
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2.5">
          <span className="max-lg:hidden">
            <NetworkPing compact />
          </span>
          <a
            href={workspaceHref}
            className="tap hidden h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface md:inline-flex"
          >
            <ArrowLeft size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('docs.backWorkspace')}
          </a>
          <LangSwitcher />
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-haspopup="menu"
              aria-label={t('docs.account')}
              className="tap flex h-9 max-w-[190px] items-center gap-2 rounded-sm border border-border bg-surface px-1.5 pr-2 text-left hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              {me?.avatarUrl ? (
                <img
                  src={me.avatarUrl}
                  alt=""
                  className="h-6 w-6 shrink-0 rounded-sm border border-border object-cover"
                />
              ) : (
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-sand text-[10px] font-semibold text-sand-ink"
                  aria-hidden="true"
                >
                  {me ? initialsOf(displayName) : '—'}
                </span>
              )}
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-[110px] truncate text-[11px] font-medium leading-tight text-ink">
                  {displayName}
                </span>
                {me ? (
                  <span className="block max-w-[110px] truncate text-[10px] leading-tight text-muted">
                    {t(ROLE_KEYS[me.role])}
                  </span>
                ) : null}
              </span>
              <ChevronDown
                size={13}
                strokeWidth={1.9}
                aria-hidden="true"
                className={`shrink-0 text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
              />
            </button>

            {open && (
              <div
                role="menu"
                aria-label={t('docs.account')}
                className="anim-fade absolute right-0 top-full z-40 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-md border border-border bg-surface p-1.5 shadow-hairline"
              >
                <div className="border-b border-border px-2 pb-2 pt-1">
                  <p className="truncate text-[12px] font-semibold text-ink">{displayName}</p>
                  <p className="truncate text-[11px] text-muted">
                    {me ? t(ROLE_KEYS[me.role]) : t('nav.notLoggedIn')}
                  </p>
                </div>
                {me ? (
                  <>
                    <a
                      role="menuitem"
                      href="/workspace/profil"
                      className="tap mt-1 flex h-9 items-center gap-2 rounded-sm px-2 text-[12px] text-ink hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <IdCard size={14} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                      {t('nav.profil')}
                    </a>
                    <a
                      role="menuitem"
                      href={workspaceHref}
                      className="tap flex h-9 items-center gap-2 rounded-sm px-2 text-[12px] text-ink hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <ArrowLeft size={14} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                      {t('docs.backWorkspace')}
                    </a>
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleLogout}
                      className="tap flex h-9 w-full items-center gap-2 rounded-sm px-2 text-left text-[12px] text-muted hover:bg-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <LogOut size={14} strokeWidth={1.7} aria-hidden="true" />
                      {t('nav.logout')}
                    </button>
                  </>
                ) : (
                  <a
                    role="menuitem"
                    href="/staff-portal"
                    className="tap mt-1 flex h-9 items-center gap-2 rounded-sm px-2 text-[12px] text-ink hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <LogIn size={14} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                    {t('nav.loginAction')}
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
