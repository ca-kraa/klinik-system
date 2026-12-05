import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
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
  maxDate?: string;
}

const navButton =
  'tap flex h-7 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface';

export default function Calendar({
  month,
  onMonthChange,
  selected,
  onSelect,
  markers,
  closedDays = [0],
  maxDate,
}: CalendarProps) {
  const { lang, t } = useI18n();
  const today = todayIso();
  const cells = monthCells(month);
  const weekdays = weekdayNarrow(lang);

  return (
    <div className="rounded-md border border-border bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => onMonthChange(shiftMonth(month, -1))} aria-label={t('cal.prev')} className={navButton}>
          <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <div className="flex items-center gap-2">
          <p className="font-mono text-[12px] capitalize tabular-nums text-ink">{formatMonthYear(month, lang)}</p>
          <button
            type="button"
            onClick={() => {
              onMonthChange(monthOfIso(today));
              if (isBookable(today, closedDays)) onSelect(today);
            }}
            className="tap rounded-sm border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted hover:bg-surface-alt hover:text-ink"
          >
            {t('cal.today')}
          </button>
        </div>
        <button
          type="button"
          onClick={() => onMonthChange(shiftMonth(month, 1))}
          disabled={Boolean(maxDate && month >= monthOfIso(maxDate))}
          aria-label={t('cal.next')}
          className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
        >
          <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1">
        {weekdays.map((weekday, index) => (
          <span key={`${weekday}-${index}`} className="text-center text-[9px] font-semibold uppercase tracking-[0.06em] text-muted">
            {weekday}
          </span>
        ))}
      </div>

      <div key={`${month.getFullYear()}-${month.getMonth()}`} className="anim-fade mt-1 grid grid-cols-7 gap-1">
        {cells.map((cell, index) => {
          if (!cell.iso || cell.day === null) return <span key={`empty-${index}`} aria-hidden="true" />;
          const closed = isClosed(cell.iso, closedDays);
          const outsideWindow = Boolean(maxDate && cell.iso > maxDate);
          const disabled = !isBookable(cell.iso, closedDays) || outsideWindow;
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
              className={`tap relative flex h-8 items-center justify-center rounded-sm border font-mono text-[12px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface ${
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
        <p className="text-[10px] leading-relaxed text-muted">{t('cal.closedNote')} {t('cal.pastNote')}</p>
      </div>
    </div>
  );
}
