import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  min?: string;
  max?: string;
  placeholder?: string;
  ariaLabel?: string;
}

const displayOf = (iso: string): string =>
  new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(
    new Date(`${iso}T00:00:00`),
  );

const shortOf = (iso: string): string =>
  new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${iso}T00:00:00`),
  );

const monthName = (date: Date): string =>
  new Intl.DateTimeFormat('id-ID', { month: 'long' }).format(date);

const navButton =
  'tap flex h-7 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface';

export default function DateField({
  value,
  onChange,
  min,
  max,
  placeholder = 'Pilih tanggal',
  ariaLabel,
}: DateFieldProps) {
  const floor = min ?? (max ? '1900-01-01' : todayIso());
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => monthOfIso(value ?? max ?? floor));
  const [menu, setMenu] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // Popup memakai posisi fixed agar tidak terpotong container ber-overflow
    // (mis. body drawer rekam medis); tutup saat halaman di-scroll.
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const cells = monthCells(month);
  const weekdays = weekdayNarrow('id');
  const minMonth = monthOfIso(floor);
  const maxMonth = monthOfIso(max ?? '2999-12-31');
  const canGoBack =
    month.getFullYear() > minMonth.getFullYear() ||
    (month.getFullYear() === minMonth.getFullYear() && month.getMonth() > minMonth.getMonth());
  const canGoForward =
    month.getFullYear() < maxMonth.getFullYear() ||
    (month.getFullYear() === maxMonth.getFullYear() && month.getMonth() < maxMonth.getMonth());
  const years = max
    ? Array.from(
        { length: Number(max.slice(0, 4)) - Number(floor.slice(0, 4)) + 1 },
        (_, index) => Number(max.slice(0, 4)) - index,
      )
    : [];

  const toggle = () => {
    if (!open) {
      setMonth(monthOfIso(value ?? max ?? floor));
      // Bila ruang di bawah field tidak cukup (mis. di dalam drawer yang
      // bisa di-scroll), buka kalender ke atas agar tidak terpotong.
      const rect = rootRef.current?.getBoundingClientRect();
      if (rect) {
        const width = Math.min(252, window.innerWidth - 16);
        const spaceBelow = window.innerHeight - rect.bottom - 8;
        const above = spaceBelow < 330 && rect.top > 330;
        setMenu({
          top: above ? rect.top - 4 : rect.bottom + 4,
          left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
          above,
        });
      }
    }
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

      {open &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          ref={popRef}
          role="dialog"
          aria-label={ariaLabel ?? placeholder}
          style={{
            position: 'fixed',
            top: menu.top,
            left: menu.left,
            width: 252,
            transform: menu.above ? 'translateY(-100%)' : undefined,
          }}
          className="z-[60] max-w-[calc(100vw-2rem)] rounded-sm border border-border bg-surface p-3 shadow-hairline"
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
            {max ? (
              <span className="flex items-center gap-1">
                <select
                  value={month.getFullYear()}
                  onChange={(event) =>
                    setMonth(new Date(Number(event.target.value), month.getMonth(), 1))
                  }
                  aria-label="Pilih tahun"
                  className="h-7 rounded-sm border border-border bg-surface px-1 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {years.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
                <span className="font-mono text-[12px] capitalize tabular-nums text-ink">
                  {monthName(month)}
                </span>
              </span>
            ) : (
              <p className="font-mono text-[12px] capitalize tabular-nums text-ink">
                {formatMonthYear(month, 'id')}
              </p>
            )}
            <button
              type="button"
              onClick={() => setMonth(shiftMonth(month, 1))}
              disabled={!canGoForward}
              aria-label="Bulan berikutnya"
              className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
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
              const disabled = iso < floor || (max !== undefined && iso > max);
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
            <p className="text-[10px] leading-snug text-muted">
              {max ? 'Pilih tanggal pada rentang yang tersedia.' : 'Tidak bisa sebelum hari ini.'}
            </p>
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
        </div>,
        document.body,
      )}
    </div>
  );
}
