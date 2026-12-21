import { useEffect, useState } from 'react';
import { Clock3, ExternalLink, MapPin, MapPinOff } from 'lucide-react';
import { CLINIC } from '../../../stores/seed';
import { $settings, openDaysLabel } from '../../../stores/settings';
import { useI18n } from '../../../lib/i18n';
import { useHydratedStore } from '../../../lib/useHydrated';

const MAP_LOAD_TIMEOUT_MS = 8000;

export default function ClinicLocation() {
  const { lang, t } = useI18n();
  const settings = useHydratedStore($settings);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const query = encodeURIComponent(CLINIC.address);
  const embedSrc = `https://maps.google.com/maps?q=${query}&z=16&hl=${lang}&output=embed`;
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${query}`;

  useEffect(() => {
    if (mapState !== 'loading') return;
    const timer = window.setTimeout(() => {
      setMapState((current) => (current === 'loading' ? 'failed' : current));
    }, MAP_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [mapState, lang]);

  const retry = () => setMapState('loading');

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

      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col justify-between gap-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
          <div className="space-y-4">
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

            <div className="flex items-start gap-2.5">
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
                <p className="mt-1 font-mono text-[12px] tabular-nums text-ink">
                  {t('footer.hoursValue', {
                    days: openDaysLabel(settings, lang),
                    open: settings.openTime,
                    close: settings.closeTime,
                  })}
                </p>
              </div>
            </div>

          </div>

          <p className="text-[11px] leading-relaxed text-muted">{t('map.note')}</p>
        </div>

        <div
          className="map-warm relative min-h-[260px] overflow-hidden rounded-md border border-border bg-surface-alt shadow-hairline sm:min-h-[320px] lg:min-h-[300px]"
          aria-label={t('map.frameTitle')}
        >
          {mapState === 'failed' ? (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 p-6 text-center sm:min-h-[320px]">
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
                className="block h-[260px] w-full border-0 outline-none sm:h-[320px] lg:h-full lg:min-h-[300px]"
              />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
