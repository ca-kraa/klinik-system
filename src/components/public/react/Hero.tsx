import { useStore } from '@nanostores/react';
import { ArrowRight, ShieldCheck, Sparkles, Stethoscope } from 'lucide-react';
import { $bookings, $slots, availableSlotsOn, nextOpenDate } from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import { formatDateLong, formatDayMonth, todayIso, weekdayShort } from '../../../lib/date';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import { formatTime } from '../../../lib/format';
import { useHydrated } from '../../../lib/useHydrated';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';

interface Highlight {
  key: string;
  title: TranslationKey;
  body: TranslationKey;
  image: string;
  alt: TranslationKey;
  icon: typeof ShieldCheck;
}

const HIGHLIGHTS: Highlight[] = [
  {
    key: 'privacy',
    title: 'hero.privacyTitle',
    body: 'hero.privacyBody',
    image: '/images/hero-privacy.jpg',
    alt: 'hero.privacyAlt',
    icon: ShieldCheck,
  },
  {
    key: 'doctor',
    title: 'hero.doctorTitle',
    body: 'hero.doctorBody',
    image: '/images/hero-doctor.jpg',
    alt: 'hero.doctorAlt',
    icon: Stethoscope,
  },
  {
    key: 'evidence',
    title: 'hero.evidenceTitle',
    body: 'hero.evidenceBody',
    image: '/images/hero-aesthetic.jpg',
    alt: 'hero.aestheticAlt',
    icon: Sparkles,
  },
];

export default function Hero() {
  const { lang, t } = useI18n();
  const slots = useStore($slots);
  const bookings = useStore($bookings);
  const settings = useStore($settings);

  const today = todayIso();
  const todayTimes = availableSlotsOn(slots, bookings, today, settings);
  const date = todayTimes.length > 0 ? today : (nextOpenDate(slots, bookings, 14, settings) ?? today);
  const isToday = date === today;
  const times = isToday ? todayTimes : availableSlotsOn(slots, bookings, date, settings);
  const hydrated = useHydrated();

  if (!hydrated) {
    return (
      <SkeletonScreen label={t('common.loading')}>
        <section className="mx-auto w-full max-w-[1200px] px-5 pb-8 pt-12 sm:px-8 sm:pt-20">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
            <div className="space-y-4">
              <Skeleton className="h-3 w-48" />
              <Skeleton className="h-10 w-full max-w-[620px]" />
              <Skeleton className="h-10 w-4/5 max-w-[520px]" />
              <Skeleton className="h-4 w-full max-w-[560px]" />
              <Skeleton className="h-4 w-2/3 max-w-[420px]" />
              <div className="flex gap-3 pt-2">
                <Skeleton className="h-11 w-40" />
                <Skeleton className="h-11 w-40" />
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <Skeleton className="h-9 w-24" />
              <Skeleton className="mt-2 h-3 w-48" />
              <div className="mt-4 grid grid-cols-3 gap-1.5">
                {[0, 1, 2, 3, 4, 5].map((item) => (
                  <Skeleton key={item} className="h-8 w-full" />
                ))}
              </div>
            </div>
          </div>
        </section>
      </SkeletonScreen>
    );
  }

  return (
    <section className="relative mx-auto w-full max-w-[1200px] overflow-hidden px-5 pb-8 pt-12 sm:px-8 sm:pt-20">
      <img
        src="/images/clinic-hallway.jpg"
        alt=""
        aria-hidden="true"
        loading="lazy"
        className="pointer-events-none absolute right-0 top-0 hidden h-[420px] w-[38%] rounded-bl-md object-cover opacity-[0.14] lg:block"
      />
      <div className="relative z-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-12">
        <div>
          <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
            {t('hero.eyebrow')}
          </p>
          <h1 className="anim-fade-up mt-4 max-w-[640px] text-[32px] font-semibold leading-[1.1] text-ink sm:text-[44px]">
            {t('hero.title')}
          </h1>
          <p className="anim-fade-up anim-delay-1 mt-5 max-w-[560px] text-[15px] leading-relaxed text-muted">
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
        </div>

        <aside className="anim-slide-right anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
          <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
            <div>
              <p className="font-mono text-[34px] font-semibold leading-none tabular-nums text-ink">
                {formatDayMonth(date, lang)}
              </p>
              <p className="mt-1 text-[12px] capitalize text-muted">
                {weekdayShort(date, lang)} · {formatDateLong(date, lang)} · WIB
              </p>
            </div>
            <span className="flex shrink-0 items-center gap-1.5 rounded-sm bg-ok-bg px-1.5 py-0.5 font-mono text-[10px] text-ok-ink">
              <span className="live-dot h-1 w-1 rounded-full bg-current" aria-hidden="true" />
              {isToday ? t('hero.todayTag') : t('hero.nextTag')}
            </span>
          </div>

          {times.length > 0 ? (
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {times.slice(0, 6).map((time) => (
                <a
                  key={time}
                  href={`/booking?date=${date}&time=${time}`}
                  className="tap rounded-sm border border-border bg-bg px-2 py-1.5 text-center font-mono text-[11px] tabular-nums text-ink hover:border-brand hover:bg-sand"
                >
                  {formatTime(time, lang)}
                </a>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-[12px] text-muted">{t('hero.nextEmpty')}</p>
          )}

          <a
            href={`/booking?date=${date}`}
            className="tap mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand text-[12px] font-medium text-white hover:bg-brand-hover"
          >
            {isToday ? t('hero.todayCta') : t('hero.nextCta')}
            <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
          </a>
          {times.length > 0 && (
            <p className="mt-2 text-center font-mono text-[10px] tabular-nums text-muted">
              {t('hero.slotsLeft', { count: times.length })}
            </p>
          )}
        </aside>
      </div>

      <div className="mt-9 grid gap-4 sm:grid-cols-3">
        {HIGHLIGHTS.map((item, index) => {
          const Icon = item.icon;
          return (
            <article
              key={item.key}
              style={{ animationDelay: `${120 + index * 60}ms` }}
              className="anim-fade-up hover-lift overflow-hidden rounded-md border border-border bg-surface"
            >
              <img
                src={item.image}
                alt={t(item.alt)}
                loading="lazy"
                width={1184}
                height={880}
                className="h-[150px] w-full border-b border-border object-cover sm:h-[132px]"
              />
              <div className="p-3.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                  <Icon size={12} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
                  {t(item.title)}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">{t(item.body)}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
