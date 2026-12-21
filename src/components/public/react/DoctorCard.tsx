import { ArrowRight, CalendarDays, Clock3, ScanFace, ShieldCheck, Sparkles } from 'lucide-react';
import { DOCTOR } from '../../../stores/seed';
import {
  $settings,
  WEEKDAYS,
  consultationDayForWeekday,
  isClosedOn,
} from '../../../stores/settings';
import { parseIso, todayIso } from '../../../lib/date';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { useHydrated, useHydratedStore } from '../../../lib/useHydrated';
import Skeleton from '../../ui/react/Skeleton';

const SERVICES: { key: TranslationKey; icon: typeof ScanFace }[] = [
  { key: 'doctor.service.skin', icon: ScanFace },
  { key: 'doctor.service.private', icon: ShieldCheck },
  { key: 'doctor.service.aesthetic', icon: Sparkles },
];

export default function DoctorCard() {
  const { t } = useI18n();
  const hydrated = useHydrated();
  const settings = useHydratedStore($settings);
  const today = todayIso(settings.timezone);
  const todayDay = consultationDayForWeekday(settings, parseIso(today).getDay());
  const todayActive = hydrated && !isClosedOn(settings, today) && todayDay.active;

  return (
    <section
      id="dokter"
      data-reveal
      className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-5 pb-4 pt-10 sm:px-8"
    >
      <div className="anim-fade-up rounded-md border border-border bg-surface p-6 shadow-hairline sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <img
              src="/images/doctor.jpg"
              alt={t('doctor.photoAlt')}
              width={880}
              height={1184}
              loading="lazy"
              className="h-20 w-20 shrink-0 rounded-sm border border-border object-cover object-top sm:h-24 sm:w-24"
            />
            <div>
              <h2 className="text-[20px] font-semibold text-ink">{DOCTOR.name}</h2>
              <p className="mt-0.5 text-[13px] text-muted">{t('doctor.title')}</p>
              <p className="mt-2 max-w-[440px] text-[13px] leading-relaxed text-muted">{t('doctor.bio')}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
            {!hydrated ? (
              <Skeleton className="h-4 w-44" />
            ) : todayActive ? (
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-alt px-2.5 py-1.5 font-mono text-[12px] tabular-nums text-ink">
                <Clock3 size={11} strokeWidth={1.8} aria-hidden="true" />
                {t('consult.landingToday', {
                  start: todayDay.start,
                  end: todayDay.end,
                })}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-sand px-2.5 py-1.5 text-[12px] font-medium text-sand-ink">
                <Clock3 size={11} strokeWidth={1.8} aria-hidden="true" />
                {t('doctor.dayOffBadge')}
              </span>
            )}
            <a
              href="/booking"
              className="tap inline-flex h-9 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <CalendarDays size={13} strokeWidth={1.8} aria-hidden="true" />
              {t('doctor.viewSchedule')}
              <ArrowRight size={12} strokeWidth={1.9} aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="mt-6 border-t border-border pt-5">
          <div className="flex flex-wrap gap-2">
            {SERVICES.map((service) => {
              const Icon = service.icon;
              return (
                <span
                  key={service.key}
                  className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-bg px-2.5 py-1 text-[12px] text-ink"
                >
                  <Icon size={12} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                  {t(service.key)}
                </span>
              );
            })}
          </div>

          <details className="group mt-4 rounded-sm border border-border bg-surface-alt px-3 py-2">
            <summary className="cursor-pointer list-none text-[11px] font-semibold uppercase tracking-[0.1em] text-muted focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface">
              {t('consult.perDayTitle')}
            </summary>
            <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
              {WEEKDAYS.map((day) => {
                const config = consultationDayForWeekday(settings, day.value);
                const label = t(`weekday.${day.value}` as TranslationKey);
                return (
                  <li
                    key={day.value}
                    className="flex items-baseline justify-between gap-2 rounded-sm border border-border bg-surface px-2 py-1 text-[11px]"
                  >
                    <span className="text-muted">{label}</span>
                    <span className="font-mono tabular-nums text-ink">
                      {config.active
                        ? `${config.start} – ${config.end}`
                        : t('consult.dayOff')}
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        </div>
      </div>
    </section>
  );
}
