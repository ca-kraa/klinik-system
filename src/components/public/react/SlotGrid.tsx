import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { $bookings, $slots, SLOT_CAPACITY, availableSlotsOn, seatsLeft } from '../../../stores/clinic';
import { $settings, timeSlotsOf } from '../../../stores/settings';
import { formatDateLong, formatDayMonth, isSlotPast, upcomingOpenDates, weekdayShort } from '../../../lib/date';
import { useI18n } from '../../../lib/i18n';
import { formatTime } from '../../../lib/format';

export default function SlotGrid() {
  const { lang, t } = useI18n();
  const slots = useStore($slots);
  const bookings = useStore($bookings);
  const settings = useStore($settings);
  const dates = useMemo(() => upcomingOpenDates(3, settings.closedDays), [settings.closedDays]);
  const slotTimes = timeSlotsOf(settings);
  const [active, setActive] = useState(
    () => dates.find((date) => availableSlotsOn(slots, bookings, date, settings).length > 0) ?? dates[0],
  );
  const available = availableSlotsOn(slots, bookings, active, settings);

  return (
    <section id="slots" className="mx-auto w-full max-w-[1200px] scroll-mt-24 px-5 pb-6 pt-4 sm:px-8">
      <div className="border-t border-border pt-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              <CalendarDays size={11} strokeWidth={1.9} aria-hidden="true" />
              {t('doctor.schedule')}
            </p>
            <h3 className="mt-1 text-[17px] font-semibold text-ink">{t('doctor.pickSlot')}</h3>
            <p className="mt-1 font-mono text-[12px] tabular-nums text-muted">
              {t('slots.availableCount', { count: available.length })} · {t('slots.session')}
            </p>
          </div>
          <a
            href="/booking"
            className="tap inline-flex h-9 w-fit items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
          >
            {t('slots.seeAll')}
            <ArrowRight size={13} strokeWidth={1.9} aria-hidden="true" />
          </a>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 sm:max-w-[520px]">
          {dates.map((date) => {
            const isActive = date === active;
            return (
              <button
                key={date}
                type="button"
                onClick={() => setActive(date)}
                aria-pressed={isActive}
                className={`tap rounded-sm border px-2 py-2 text-left focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                  isActive ? 'border-brand bg-brand text-white' : 'border-border bg-surface text-ink hover:bg-sand'
                }`}
              >
                <span className={`block text-[10px] font-semibold uppercase tracking-[0.08em] ${isActive ? 'text-white/70' : 'text-muted'}`}>
                  {weekdayShort(date, lang)}
                </span>
                <span className="mt-0.5 block font-mono text-[14px] tabular-nums">{formatDayMonth(date, lang)}</span>
              </button>
            );
          })}
        </div>

        <p className="mt-2 text-[11px] capitalize text-muted">
          {formatDateLong(active, lang)} · {t('time.wibNote')}
        </p>

        <div key={active} className="anim-fade mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {slotTimes.map((time, index) => {
            const past = isSlotPast(active, time);
            const seats = seatsLeft(slots, bookings, active, time);
            if (past || seats === 0) {
              return (
                <span
                  key={time}
                  className="flex items-center justify-between gap-2 rounded-sm border border-border bg-surface-alt px-3 py-2.5 text-left text-muted"
                >
                  <span className={`font-mono text-[13px] tabular-nums ${past ? '' : 'line-through'}`}>
                    {formatTime(time, lang)}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em]">
                    {past ? t('slots.past') : t('common.booked')}
                  </span>
                </span>
              );
            }
            return (
              <a
                key={time}
                href={`/booking?date=${active}&time=${time}`}
                style={{ animationDelay: `${index * 20}ms` }}
                className="anim-fade-up tap flex items-center justify-between gap-2 rounded-sm border border-border bg-surface px-3 py-2.5 text-left text-ink hover:border-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <span className="font-mono text-[13px] tabular-nums">{formatTime(time, lang)}</span>
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] tabular-nums text-muted">
                    {seats}/{SLOT_CAPACITY}
                  </span>
                  <ArrowRight size={13} strokeWidth={1.9} className="text-muted" aria-hidden="true" />
                </span>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
}
