import { useEffect, useState } from 'react';
import { CalendarClock, Pill } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { useHydratedStore } from '../../../lib/useHydrated';
import { CLINIC } from '../../../stores/seed';
import { $settings, syncPublicSettings } from '../../../stores/settings';
import LangSwitcher from '../../ui/react/LangSwitcher';

export default function SiteHeader() {
  const { t } = useI18n();
  const settings = useHydratedStore($settings);
  const [pathname, setPathname] = useState('');

  useEffect(() => {
    const syncPath = () => setPathname(window.location.pathname);
    syncPath();
    void syncPublicSettings();
    document.addEventListener('astro:page-load', syncPath);
    return () => document.removeEventListener('astro:page-load', syncPath);
  }, []);

  const rescheduleActive = pathname.startsWith('/booking/reschedule');
  const rxActive = pathname.startsWith('/booking/resep');

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg">
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8">
        <a href="/" className="flex min-w-0 items-center gap-2.5" aria-label={CLINIC.name}>
          <span className="h-5 w-5 shrink-0 bg-brand" aria-hidden="true" />
          <span className="truncate text-[13px] font-semibold uppercase tracking-[0.12em] text-ink sm:text-[14px] sm:tracking-[0.16em]">{CLINIC.name}</span>
        </a>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href="/booking/reschedule"
            aria-current={rescheduleActive ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-[11px] font-medium hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
              rescheduleActive
                ? 'border-brand bg-sand text-sand-ink'
                : 'border-border bg-surface text-ink'
            }`}
          >
            <CalendarClock size={12} strokeWidth={1.9} className="text-brand" aria-hidden="true" />
            <span className="hidden sm:inline">{t('header.reschedule')}</span>
            <span className="sr-only sm:hidden">{t('header.reschedule')}</span>
          </a>
          <a
            href="/booking/resep"
            aria-current={rxActive ? 'page' : undefined}
            aria-label={t('rx.entry')}
            className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1.5 text-[11px] font-medium hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:px-2.5 ${
              rxActive
                ? 'border-brand bg-sand text-sand-ink'
                : 'border-border bg-surface text-ink'
            }`}
          >
            <Pill size={12} strokeWidth={1.9} className="text-brand" aria-hidden="true" />
            <span className="sm:hidden">{t('header.rx')}</span>
            <span className="hidden sm:inline">{t('rx.entry')}</span>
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
