import { useEffect, useRef, useState } from 'react';
import { Clock3, MapPin, MessageCircle } from 'lucide-react';
import { CLINIC } from '../../../stores/seed';
import { $settings, openDaysLabel } from '../../../stores/settings';
import { useI18n } from '../../../lib/i18n';
import { useHydratedStore } from '../../../lib/useHydrated';

const TRIPLE_WINDOW = 900;

export default function SiteFooter() {
  const { lang, t } = useI18n();
  const settings = useHydratedStore($settings);
  const clicks = useRef<number[]>([]);
  // Origin dibaca setelah mount agar HTML server dan klien tetap identik.
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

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
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto w-full max-w-[1200px] px-5 pb-16 pt-12 sm:px-8 sm:pb-14">
        <div className="grid gap-8 sm:grid-cols-3">
          <div>
            <button
              type="button"
              onClick={emblemClick}
              aria-label={CLINIC.name}
              className="flex h-6 w-6 items-center justify-center bg-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            />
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
            <p className="mt-2 font-mono text-[13px] tabular-nums text-ink">{CLINIC.whatsapp}</p>
          </div>

          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <Clock3 size={11} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              {t('footer.hours')}
            </p>
            <p className="mt-2 font-mono text-[13px] tabular-nums text-ink">
              {t('footer.hoursValue', {
                days: openDaysLabel(settings, lang),
                open: settings.openTime,
                close: settings.closeTime,
              })}
            </p>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <p className="text-[12px] text-muted">{t('footer.rights', { clinic: CLINIC.name })}</p>
          {origin && (
            <a
              href={origin}
              className="link-underline font-mono text-[11px] tabular-nums text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              {origin.replace(/^https?:\/\//, '')}
            </a>
          )}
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
