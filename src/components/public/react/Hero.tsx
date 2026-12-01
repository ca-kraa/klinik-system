import { useStore } from '@nanostores/react';
import { ArrowRight, CalendarCheck2, ShieldCheck, Sparkles, Stethoscope } from 'lucide-react';
import { $slots, availableSlotsOn } from '../../../stores/clinic';
import { formatDateLong, formatDayMonth, upcomingOpenDates, weekdayShort } from '../../../lib/date';
import { useI18n } from '../../../lib/i18n';
import { formatTime } from '../../../lib/format';

const HIGHLIGHTS = [
  { key: 'privacy', title: 'hero.privacyTitle', body: 'hero.privacyBody', icon: ShieldCheck },
  { key: 'doctor', title: 'hero.doctorTitle', body: 'hero.doctorBody', icon: Stethoscope },
  { key: 'evidence', title: 'hero.evidenceTitle', body: 'hero.evidenceBody', icon: Sparkles },
] as const;

const STATS = [
  { value: '12.4k', key: 'hero.statPatients' },
  { value: '4.9', key: 'hero.statRating' },
  { value: '8', key: 'hero.statYears' },
] as const;

export default function Hero() {
  const { lang, t } = useI18n();
  const slots = useStore($slots);

  const next = upcomingOpenDates(7)
    .map((date) => ({ date, times: availableSlotsOn(slots, date) }))
    .find((entry) => entry.times.length > 0);

  return (
    <section className="mx-auto w-full max-w-[1100px] px-5 pb-8 pt-12 sm:px-8 sm:pt-20">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-10">
        <div>
          <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
            {t('hero.eyebrow')}
          </p>
          <h1 className="anim-fade-up mt-4 max-w-[720px] text-[32px] font-semibold leading-[1.1] text-ink sm:text-[42px]">
            {t('hero.title')}
          </h1>
          <p className="anim-fade-up anim-delay-1 mt-5 max-w-[540px] text-[15px] leading-relaxed text-muted">
            {t('hero.lead')}
          </p>
          <div className="anim-fade-up anim-delay-2 mt-7 flex flex-wrap items-center gap-3">
            <a
              href="/booking"
              className="tap inline-flex h-11 items-center gap-2 rounded-sm border border-brand bg-brand px-5 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              {t('hero.book')}
              <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
            </a>
            <a
              href="#dokter"
              className="tap inline-flex h-11 items-center gap-2 rounded-sm border border-border bg-surface px-5 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              {t('hero.services')}
            </a>
          </div>

          <div className="mt-8 grid gap-2.5 sm:grid-cols-3">
            {HIGHLIGHTS.map((item, index) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.key}
                  style={{ animationDelay: `${120 + index * 60}ms` }}
                  className="anim-fade-up hover-lift flex items-start gap-3 rounded-md border border-border bg-surface p-3.5"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink" aria-hidden="true">
                    <Icon size={15} strokeWidth={1.7} />
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold text-ink">{t(item.title)}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t(item.body)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <aside className="anim-slide-right anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              <CalendarCheck2 size={12} strokeWidth={1.8} aria-hidden="true" />
              {t('hero.nextTitle')}
            </p>
            <span className="flex items-center gap-1.5 rounded-sm bg-ok-bg px-1.5 py-0.5 font-mono text-[10px] text-ok-ink">
              <span className="live-dot h-1 w-1 rounded-full bg-current" aria-hidden="true" />
              live
            </span>
          </div>

          {next ? (
            <>
              <div className="mt-3 flex items-end justify-between gap-2 border-b border-border pb-3">
                <div>
                  <p className="font-mono text-[34px] font-semibold leading-none tabular-nums text-ink">
                    {formatDayMonth(next.date, lang)}
                  </p>
                  <p className="mt-1 text-[12px] capitalize text-muted">
                    {weekdayShort(next.date, lang)} · {formatDateLong(next.date, lang)}
                  </p>
                </div>
                <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                  {next.times.length}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {next.times.slice(0, 4).map((time) => (
                  <a
                    key={time}
                    href={`/booking?date=${next.date}&time=${time}`}
                    className="tap rounded-sm border border-border bg-bg px-2 py-1 font-mono text-[11px] tabular-nums text-ink hover:border-brand hover:bg-sand"
                  >
                    {formatTime(time, lang)}
                  </a>
                ))}
              </div>

              <a
                href={`/booking?date=${next.date}`}
                className="tap mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand text-[12px] font-medium text-white hover:bg-brand-hover"
              >
                {t('hero.nextCta')}
                <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
              </a>
              <p className="mt-2 text-center font-mono text-[10px] tabular-nums text-muted">
                {t('hero.slotsLeft', { count: next.times.length })}
              </p>
            </>
          ) : (
            <p className="mt-3 text-[12px] text-muted">{t('hero.nextEmpty')}</p>
          )}
        </aside>
      </div>

      <dl className="anim-fade-up anim-delay-3 mt-8 grid grid-cols-3 divide-x divide-border rounded-md border border-border bg-surface-alt">
        {STATS.map((stat) => (
          <div key={stat.key} className="px-4 py-3">
            <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{t(stat.key)}</dt>
            <dd className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-ink">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
