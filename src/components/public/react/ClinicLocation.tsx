import { Car, Clock3, ExternalLink, MapPin, Train } from 'lucide-react';
import { useStore } from '@nanostores/react';
import { CLINIC } from '../../../stores/seed';
import { $settings, openDaysLabel } from '../../../stores/settings';
import { useI18n } from '../../../lib/i18n';

export default function ClinicLocation() {
  const { lang, t } = useI18n();
  const settings = useStore($settings);

  const query = encodeURIComponent(CLINIC.address);
  const embedSrc = `https://maps.google.com/maps?q=${query}&z=16&hl=${lang}&output=embed`;
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${query}`;

  return (
    <section className="mx-auto w-full max-w-[1200px] px-5 pb-2 pt-10 sm:px-8">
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

            <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <Car size={14} strokeWidth={1.7} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
                <div>
                  <p className="text-[12px] font-medium text-ink">{t('map.parking')}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t('map.parkingNote')}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Train size={14} strokeWidth={1.7} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
                <div>
                  <p className="text-[12px] font-medium text-ink">{t('map.transit')}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t('map.transitNote')}</p>
                </div>
              </div>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-muted">{t('map.note')}</p>
        </div>

        <div className="overflow-hidden rounded-md border border-border bg-surface-alt shadow-hairline">
          <iframe
            src={embedSrc}
            title={t('map.frameTitle')}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            allowFullScreen
            className="block h-[260px] w-full border-0 sm:h-[320px] lg:h-full lg:min-h-[300px]"
          />
        </div>
      </div>
    </section>
  );
}
