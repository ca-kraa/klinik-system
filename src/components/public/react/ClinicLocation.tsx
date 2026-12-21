import { useEffect, useState } from 'react';
import { Car, Clock3, ExternalLink, MapPin, MapPinOff, MessageCircle } from 'lucide-react';
import { CLINIC } from '../../../stores/seed';
import { $settings, WEEKDAYS } from '../../../stores/settings';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { useHydratedStore } from '../../../lib/useHydrated';

const MAP_LOAD_TIMEOUT_MS = 8000;

const timeLabel = (value: string) => value.replace(':', '.');

export default function ClinicLocation() {
  const { lang, t } = useI18n();
  const settings = useHydratedStore($settings);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const query = encodeURIComponent(CLINIC.address);
  const embedSrc = `https://maps.google.com/maps?q=${query}&z=16&hl=${lang}&output=embed`;
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${query}`;

  const whatsappDigits = CLINIC.whatsapp.replace(/\D/g, '');
  const whatsappHref = whatsappDigits
    ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
        t('map.whatsappMessage', { clinic: CLINIC.name }),
      )}`
    : '';

  // Group consecutive open days so the hours read compactly,
  // e.g. "Senin – Sabtu · 09.00 – 21.00 WIB".
  const dayName = (value: number) => t(`weekday.${value}` as TranslationKey);
  const openDays = WEEKDAYS.map((day, position) => ({ ...day, position })).filter(
    (day) => !settings.closedDays.includes(day.value),
  );
  const hourGroups: { start: (typeof openDays)[number]; end: (typeof openDays)[number] }[] = [];
  openDays.forEach((day) => {
    const last = hourGroups[hourGroups.length - 1];
    if (last && day.position === last.end.position + 1) {
      last.end = day;
    } else {
      hourGroups.push({ start: day, end: day });
    }
  });

  useEffect(() => {
    if (mapState !== 'loading') return;
    const timer = window.setTimeout(() => {
      setMapState((current) => (current === 'loading' ? 'failed' : current));
    }, MAP_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [mapState, lang]);

  const retry = () => setMapState('loading');

  const rowClass = 'border-t border-border pt-4';

  return (
    <section data-reveal className="mx-auto w-full max-w-[1200px] px-5 pb-2 pt-10 sm:px-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            {t('map.eyebrow')}
          </p>
          <h2 className="mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-[26px]">
            {t('map.title')}
          </h2>
        </div>
        <a
          href={mapsHref}
          target="_blank"
          rel="noreferrer noopener"
          className="tap inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:self-auto"
        >
          <ExternalLink size={13} strokeWidth={1.8} aria-hidden="true" />
          {t('map.directions')}
        </a>
      </div>

      <div className="mt-4 grid items-stretch gap-3 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="flex h-full flex-col justify-between gap-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
          <div>
            <div className="flex items-start gap-2.5">
              <span
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
                aria-hidden="true"
              >
                <MapPin size={15} strokeWidth={1.7} />
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {t('footer.location')}
                </p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink">{CLINIC.address}</p>
              </div>
            </div>

            <div className={`${rowClass} mt-4 flex items-start gap-2.5`}>
              <span
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
                aria-hidden="true"
              >
                <Clock3 size={15} strokeWidth={1.7} />
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {t('footer.hours')}
                </p>
                {hourGroups.length > 0 ? (
                  hourGroups.map((group) => (
                    <p
                      key={group.start.value}
                      className="mt-1 font-mono text-[12px] tabular-nums leading-relaxed text-ink"
                    >
                      {group.start.value === group.end.value
                        ? dayName(group.start.value)
                        : `${dayName(group.start.value)} – ${dayName(group.end.value)}`}{' '}
                      · {timeLabel(settings.openTime)} – {timeLabel(settings.closeTime)} WIB
                    </p>
                  ))
                ) : (
                  <p className="mt-1 text-[12px] text-muted">{t('consult.dayOff')}</p>
                )}
              </div>
            </div>

            {whatsappDigits ? (
              <div className={`${rowClass} mt-4 flex items-start gap-2.5`}>
                <span
                  className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
                  aria-hidden="true"
                >
                  <MessageCircle size={15} strokeWidth={1.7} />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    {t('footer.whatsapp')}
                  </p>
                  <p className="mt-1 break-words font-mono text-[12px] tabular-nums text-ink">
                    {CLINIC.whatsapp}
                  </p>
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tap mt-2 inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                  >
                    <MessageCircle size={13} strokeWidth={1.8} aria-hidden="true" />
                    {t('map.whatsappCta')}
                  </a>
                </div>
              </div>
            ) : null}

            <div className={`${rowClass} mt-4 flex items-start gap-2.5`}>
              <span
                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
                aria-hidden="true"
              >
                <Car size={15} strokeWidth={1.7} />
              </span>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {t('map.parkingLabel')}
                </p>
                {/* Static localized default; can be moved to settings later. */}
                <p className="mt-1 text-[12px] leading-relaxed text-muted">
                  {t('map.parkingNote')}
                </p>
              </div>
            </div>
          </div>

          <p className="border-t border-border pt-3 text-[11px] leading-relaxed text-muted">
            {t('map.note')}
          </p>
        </div>

        <div
          className="map-warm relative aspect-[16/10] w-full overflow-hidden rounded-md border border-border bg-surface-alt shadow-hairline"
          aria-label={t('map.frameTitle')}
        >
          {mapState === 'failed' ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-sm bg-sand text-sand-ink"
                aria-hidden="true"
              >
                <MapPinOff size={16} strokeWidth={1.7} />
              </span>
              <p className="text-[12px] text-muted">{t('map.failed')}</p>
              <a
                href={mapsHref}
                target="_blank"
                rel="noreferrer noopener"
                className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <ExternalLink size={13} strokeWidth={1.8} aria-hidden="true" />
                {t('map.directions')}
              </a>
              <button
                type="button"
                onClick={retry}
                className="tap text-[11px] font-medium text-brand underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                {t('map.retry')}
              </button>
            </div>
          ) : (
            <>
              <span
                className="pointer-events-none absolute inset-0 z-10 bg-sand/20 mix-blend-multiply"
                aria-hidden="true"
              />
              <iframe
                key={lang}
                src={embedSrc}
                title={t('map.frameTitle')}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
                onLoad={() => setMapState('ready')}
                onError={() => setMapState('failed')}
                className="absolute inset-0 block h-full w-full border-0 outline-none"
              />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
