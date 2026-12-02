import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  formatMonthYear,
  monthCells,
  monthOfIso,
  shiftMonth,
  todayIso,
  weekdayNarrow,
} from '../../../lib/date';

interface DateFieldProps {
  value: string | null;
  onChange: (iso: string | undefined) => void;
  /** Tanggal paling awal yang boleh dipilih (ISO). */
  min?: string;
  placeholder?: string;
  ariaLabel?: string;
}

/** Tanggal tampil dengan format web (bukan input date bawaan browser). */
const displayOf = (iso: string): string =>
  new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(
    new Date(`${iso}T00:00:00`),
  );

const shortOf = (iso: string): string =>
  new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${iso}T00:00:00`),
  );

const navButton =
  'tap flex h-7 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface';

export default function DateField({
  value,
  onChange,
  min = todayIso(),
  placeholder = 'Pilih tanggal',
  ariaLabel,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthOfIso(value ?? min));
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const cells = monthCells(month);
  const weekdays = weekdayNarrow('id');
  const minMonth = monthOfIso(min);
  const canGoBack =
    month.getFullYear() > minMonth.getFullYear() ||
    (month.getFullYear() === minMonth.getFullYear() && month.getMonth() > minMonth.getMonth());

  const toggle = () => {
    if (!open) setMonth(monthOfIso(value ?? min));
    setOpen((current) => !current);
  };

  const pick = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`tap flex h-9 w-full items-center justify-between gap-2 rounded-sm border bg-surface px-3 text-left focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
          open ? 'border-brand' : 'border-border'
        }`}
      >
        <span
          className={`truncate text-[12px] tabular-nums ${value ? 'font-mono text-ink' : 'text-muted'}`}
        >
          {value ? displayOf(value) : placeholder}
        </span>
        <CalendarDays size={13} strokeWidth={1.7} className="shrink-0 text-muted" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel ?? placeholder}
          className="absolute left-0 top-full z-50 mt-1 w-[252px] rounded-sm border border-border bg-surface p-3 shadow-hairline"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, -1))}
              disabled={!canGoBack}
              aria-label="Bulan sebelumnya"
              className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <p className="font-mono text-[12px] capitalize tabular-nums text-ink">
              {formatMonthYear(month, 'id')}
            </p>
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, 1))}
              aria-label="Bulan berikutnya"
              className={navButton}
            >
              <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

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

          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((cell, index) => {
              if (!cell.iso) return <span key={`empty-${index}`} aria-hidden="true" />;
              const iso = cell.iso;
              const disabled = iso < min;
              const isSelected = value === iso;
              const isToday = iso === todayIso();
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={disabled}
                  onClick={() => pick(iso)}
                  aria-pressed={isSelected}
                  aria-label={shortOf(iso)}
                  className={`tap flex h-7 items-center justify-center rounded-sm border font-mono text-[11px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface ${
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
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
            <p className="text-[10px] leading-snug text-muted">Tidak bisa sebelum hari ini.</p>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className="tap inline-flex items-center gap-1 rounded-sm px-1 text-[10px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
              >
                <X size={10} strokeWidth={2} aria-hidden="true" />
                Hapus
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
