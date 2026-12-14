import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { localeOf } from '../../../lib/i18n';
import {
  formatDateLong,
  formatMonthYear,
  isBookable,
  isClosed,
  monthCells,
  monthOfIso,
  shiftMonth,
  todayIso,
  weekdayNarrow,
} from '../../../lib/date';

export interface CalendarMarker {
  count: number;
  label: string;
}

interface CalendarProps {
  month: Date;
  onMonthChange: (month: Date) => void;
  selected: string | null;
  onSelect: (iso: string) => void;
  markers: Record<string, CalendarMarker>;
  closedDays?: number[];
  holidays?: string[];
  maxDate?: string;
}

type PickerView = 'days' | 'months' | 'years';

const navButton =
  'tap flex h-10 w-10 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface sm:h-8 sm:w-8';

export default function Calendar({
  month,
  onMonthChange,
  selected,
  onSelect,
  markers,
  closedDays = [0],
  holidays = [],
  maxDate,
}: CalendarProps) {
  const { lang, t } = useI18n();
  const [view, setView] = useState<PickerView>('days');
  const today = todayIso();
  const currentYear = Number(today.slice(0, 4));
  const cells = monthCells(month);
  const weekdays = weekdayNarrow(lang);
  const year = month.getFullYear();
  const decade = Math.floor(year / 10) * 10;
  const monthNames = Array.from({ length: 12 }, (_, index) =>
    new Intl.DateTimeFormat(localeOf(lang), { month: 'short' }).format(new Date(year, index, 1)),
  );
  const years = Array.from({ length: 12 }, (_, index) => decade + index);
  const yearChoices = Array.from(
    { length: Math.max(1, currentYear - 1920 + 1) },
    (_, index) => 1920 + index,
  ).reverse();

  const shiftYear = (delta: number) =>
    onMonthChange(new Date(year + delta, month.getMonth(), 1));

  const shiftDecade = (delta: number) =>
    onMonthChange(new Date(year + delta * 10, month.getMonth(), 1));

  const pickMonth = (monthIndex: number) => {
    onMonthChange(new Date(year, monthIndex, 1));
    setView('days');
  };

  const pickYear = (nextYear: number) => {
    onMonthChange(new Date(nextYear, month.getMonth(), 1));
    setView('months');
  };

  const title =
    view === 'days'
      ? formatMonthYear(month, lang)
      : view === 'months'
        ? String(year)
        : `${decade}–${decade + 11}`;

  const titleAction = () => {
    if (view === 'days') setView('months');
    else if (view === 'months') setView('years');
    else setView('months');
  };

  const step = (delta: number) => {
    if (view === 'days') onMonthChange(shiftMonth(month, delta));
    else if (view === 'months') shiftYear(delta);
    else shiftDecade(delta);
  };

  const prevLabel = view === 'days' ? t('cal.prev') : t('cal.prev');
  const nextLabel = view === 'days' ? t('cal.next') : t('cal.next');

  return (
    <div className="rounded-md border border-border bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => step(-1)} aria-label={prevLabel} className={navButton}>
          <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {view === 'days' ? (
          <div className="flex min-w-0 items-center gap-1">
            <select
              value={month.getMonth()}
              onChange={(event) =>
                onMonthChange(new Date(year, Number(event.target.value), 1))
              }
              aria-label={t('cal.pickMonth')}
              className="h-8 max-w-[96px] rounded-sm border border-border bg-surface px-1 font-mono text-[11px] capitalize tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            >
              {monthNames.map((label, index) => (
                <option key={label} value={index}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(event) =>
                onMonthChange(new Date(Number(event.target.value), month.getMonth(), 1))
              }
              aria-label={t('cal.pickYear')}
              className="h-8 rounded-sm border border-border bg-surface px-1 font-mono text-[11px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
            >
              {yearChoices.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            onClick={titleAction}
            aria-label={view === 'months' ? t('cal.pickYear') : t('cal.yearView')}
            className="tap rounded-sm px-2 py-1 font-mono text-[12px] capitalize tabular-nums text-ink transition-colors hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
          >
            {title}
          </button>
        )}
        <button
          type="button"
          onClick={() => step(1)}
          aria-label={nextLabel}
          disabled={view === 'days' && Boolean(maxDate && month >= monthOfIso(maxDate))}
          className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {view === 'days' && (
        <>
          <div className="mt-3 grid grid-cols-7 gap-1">
            {weekdays.map((weekday, index) => (
              <span
                key={`${weekday}-${index}`}
                className="text-center text-[9px] font-semibold uppercase tracking-[0.06em] text-muted"
              >
                {weekday}
              </span>
            ))}
          </div>

          <div key={`${year}-${month.getMonth()}`} className="anim-fade mt-1 grid grid-cols-7 gap-1">
            {cells.map((cell, index) => {
              if (!cell.iso || cell.day === null) return <span key={`empty-${index}`} aria-hidden="true" />;
              const closed = isClosed(cell.iso, closedDays, holidays);
              const outsideWindow = Boolean(maxDate && cell.iso > maxDate);
              const disabled = !isBookable(cell.iso, closedDays, holidays) || outsideWindow;
              const marker = markers[cell.iso];
              const isSelected = selected === cell.iso;
              const isToday = cell.iso === today;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelect(cell.iso as string)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={closed ? t('cal.closed', { date: formatDateLong(cell.iso, lang) }) : formatDateLong(cell.iso, lang)}
                  className={`tap relative flex h-10 items-center justify-center rounded-sm border font-mono text-[12px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface sm:h-8 ${
                    isSelected
                      ? 'border-brand bg-brand text-white'
                      : disabled
                        ? 'cursor-not-allowed border-transparent text-muted opacity-40'
                        : isToday
                          ? 'border-brand/60 bg-sand text-sand-ink hover:bg-surface-alt'
                          : 'border-transparent text-ink hover:border-border hover:bg-sand'
                  }`}
                >
                  {cell.day}
                  {marker && marker.count > 0 && !isSelected && !disabled && (
                    <span className="absolute bottom-1 h-1 w-1 rounded-full bg-brand" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-2 space-y-1">
            <p className="flex items-center gap-1.5 text-[10px] text-muted">
              <span className="h-1 w-1 rounded-full bg-brand" aria-hidden="true" />
              {t('cal.legend')}
            </p>
            <p className="text-[10px] leading-relaxed text-muted">{t('cal.pastNote')}</p>
          </div>

        </>
      )}

      {view === 'months' && (
        <>
          <div key={`months-${year}`} className="anim-fade mt-3 grid grid-cols-3 gap-1.5" role="grid" aria-label={t('cal.pickMonth')}>
            {monthNames.map((label, index) => {
              const active = index === month.getMonth();
              return (
                <button
                  key={label}
                  type="button"
                  role="gridcell"
                  onClick={() => pickMonth(index)}
                  aria-selected={active}
                  className={`tap flex h-11 items-center justify-center rounded-sm border text-[12px] font-medium capitalize focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface sm:h-9 ${
                    active
                      ? 'border-brand bg-brand text-white'
                      : 'border-border text-ink hover:bg-sand'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setView('days')}
            className="mt-2 w-full rounded-sm px-2 py-1.5 text-[11px] font-medium text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
          >
            {t('cal.backToCalendar')}
          </button>
        </>
      )}

      {view === 'years' && (
        <>
          <div key={`years-${decade}`} className="anim-fade mt-3 grid grid-cols-3 gap-1.5" role="grid" aria-label={t('cal.pickYear')}>
            {years.map((value) => {
              const active = value === year;
              return (
                <button
                  key={value}
                  type="button"
                  role="gridcell"
                  onClick={() => pickYear(value)}
                  aria-selected={active}
                  className={`tap flex h-11 items-center justify-center rounded-sm border font-mono text-[12px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface sm:h-9 ${
                    active
                      ? 'border-brand bg-brand text-white'
                      : 'border-border text-ink hover:bg-sand'
                  }`}
                >
                  {value}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setView('days')}
            className="mt-2 w-full rounded-sm px-2 py-1.5 text-[11px] font-medium text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
          >
            {t('cal.backToCalendar')}
          </button>
        </>
      )}
    </div>
  );
}
