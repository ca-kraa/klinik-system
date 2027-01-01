import { useRef } from 'react';
import { CalendarClock, CalendarPlus, Clock3, Link2, MapPin, MessageCircle, Pill, Search, ShieldCheck } from 'lucide-react';
import { CLINIC } from '../../../stores/seed';
import { $settings, openDaysLabel } from '../../../stores/settings';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { useHydratedStore } from '../../../lib/useHydrated';

const TRIPLE_WINDOW = 900;

const QUICK_LINKS: { href: string; label: TranslationKey; icon: typeof CalendarPlus }[] = [
  { href: '/booking', label: 'footer.quickBooking', icon: CalendarPlus },
  { href: '/booking/reschedule', label: 'footer.quickReschedule', icon: CalendarClock },
  { href: '/booking/resep', label: 'footer.quickRx', icon: Pill },
  { href: '/cek-status', label: 'status.title', icon: Search },
  { href: '/privasi', label: 'footer.quickPrivacy', icon: ShieldCheck },
];

export default function SiteFooter() {
  const { lang, t } = useI18n();
  const settings = useHydratedStore($settings);
  const clicks = useRef<number[]>([]);

  const mapsQuery = encodeURIComponent(CLINIC.address);
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${mapsQuery}`;

  const emblemClick = () => {
    const now = Date.now();
    clicks.current = clicks.current.filter((time) => now - time < TRIPLE_WINDOW);
    clicks.current.push(now);
    if (clicks.current.length >= 3) {
      clicks.current = [];
      window.location.href = '/staff-portal';
    }
  };

  return (
    <footer className="mt-auto w-full shrink-0 border-t border-border bg-surface">
      <div data-reveal className="mx-auto w-full max-w-[1200px] px-5 pb-4 pt-10 sm:px-8 sm:pb-5 sm:pt-12">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <button
              type="button"
              onClick={emblemClick}
              aria-label={CLINIC.name}
              className="inline-flex items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <img
                src="/images/brand/derma-ve-logo-square.svg"
                alt=""
                aria-hidden="true"
                className="h-11 w-auto object-contain"
              />
            </button>
            <p className="mt-4 flex items-start gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <MapPin size={11} strokeWidth={1.8} className="mt-0.5 text-brand" aria-hidden="true" />
              {t('footer.location')}
            </p>
            <a
              href={mapsHref}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 block max-w-[240px] text-[13px] leading-relaxed text-muted hover:text-ink"
            >
              {CLINIC.address}
            </a>
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <MessageCircle size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {t('footer.whatsapp')}
            </p>
            <p className="mt-2 break-words font-mono text-[13px] tabular-nums text-ink">
              {settings.whatsapp || CLINIC.whatsapp}
            </p>
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Clock3 size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {t('footer.hours')}
            </p>
            <p className="mt-2 break-words font-mono text-[13px] tabular-nums text-ink">
              {t('footer.hoursValue', {
                days: openDaysLabel(settings, lang),
                open: settings.openTime,
                close: settings.closeTime,
              })}
            </p>
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Link2 size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {t('footer.quick')}
            </p>
            <ul className="mt-2 space-y-1.5">
              {QUICK_LINKS.map((link) => {
                const Icon = link.icon;
                return (
                  <li key={link.href}>
                    <a
                      href={link.href}
                      className="link-underline inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                    >
                      <Icon size={12} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                      {t(link.label)}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pb-1 pt-3">
          <p className="text-[12px] text-muted">
            {t('footer.rights', { clinic: CLINIC.name, year: new Date().getFullYear() })}
            {' · '}
            {t('footer.poweredBy')}
            {' '}
            <a
              href="https://cakwe.id/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              Cakwe Team
            </a>
          </p>
          <span className="font-mono text-[11px] tabular-nums text-muted">{settings.sip}</span>
          <a
            href="/staff-portal"
            className="link-underline text-[11px] text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            {t('footer.staffAccess')} →
          </a>
        </div>
      </div>
    </footer>
  );
}
