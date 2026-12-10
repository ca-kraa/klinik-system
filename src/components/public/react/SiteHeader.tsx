import { useEffect, useState } from 'react';
import { CalendarClock, Pill } from 'lucide-react';
import { useStore } from '@nanostores/react';
import { useI18n } from '../../../lib/i18n';
import { useHydrated, useHydratedStore } from '../../../lib/useHydrated';
import { CLINIC, type StaffRole } from '../../../stores/seed';
import { $sessionId, $staff } from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import LangSwitcher from '../../ui/react/LangSwitcher';

const RESCHEDULE_ROLES: StaffRole[] = ['register', 'dokter', 'superadmin'];

export default function SiteHeader() {
  const { t } = useI18n();
  const settings = useHydratedStore($settings);
  const hydrated = useHydrated();
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);
  const me = hydrated ? (staff.find((member) => member.id === sessionId) ?? null) : null;
  const canReschedule = Boolean(me && RESCHEDULE_ROLES.includes(me.role));
  const [pathname, setPathname] = useState('');

  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname);
    syncPath();
    document.addEventListener('astro:page-load', syncPath);
    return () => document.removeEventListener('astro:page-load', syncPath);
  }, []);

  const rescheduleActive = pathname.startsWith('/booking/reschedule');

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg">
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8">
        <a href="/" className="flex min-w-0 items-center gap-2.5" aria-label={CLINIC.name}>
          <span className="h-5 w-5 shrink-0 bg-brand" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold uppercase tracking-[0.12em] text-ink sm:text-[14px] sm:tracking-[0.16em]">{CLINIC.name}</span>
        </a>

        <div className="flex shrink-0 items-center gap-2">
          {canReschedule && (
            <a
              href="/booking/reschedule"
              aria-current={rescheduleActive ? 'page' : undefined}
              title="Ubah Jadwal"
              className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                rescheduleActive
                  ? 'border-brand bg-sand text-sand-ink'
                  : 'border-border bg-surface text-ink hover:bg-sand'
              }`}
            >
              <CalendarClock size={12} strokeWidth={1.9} className="text-brand" aria-hidden="true" />
              <span className="hidden sm:inline">Ubah Jadwal</span>
              <span className="sr-only sm:hidden">Ubah Jadwal</span>
            </a>
          )}
          <a
            href="/booking/resep"
            className="hidden items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-sand sm:inline-flex"
          >
            <Pill size={12} strokeWidth={1.9} className="text-brand" aria-hidden="true" />
            {t('rx.entry')}
          </a>
          <span className="hidden items-center gap-2 rounded-sm bg-ok-bg px-2.5 py-1 text-[11px] font-medium text-ok-ink lg:inline-flex">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
            {t('header.open', { open: settings.openTime, close: settings.closeTime })}
          </span>
          <LangSwitcher />
        </div>
      </div>
    </header>
  );
}
