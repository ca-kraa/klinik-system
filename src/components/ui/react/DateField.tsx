import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import Select from './Select';
import {
  formatDmy,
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
  disabled?: boolean;
}

type PickerView = 'days' | 'months' | 'years';

const displayOf = (iso: string): string => formatDmy(iso);

const shortOf = (iso: string): string => formatDmy(iso);

/** Rapikan ketikan menjadi DD-MM-YYYY saat pengguna mengetik. */
const maskDmy = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
};

const monthName = (date: Date): string =>
  new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(date);

const pad = (value: number): string => String(value).padStart(2, '0');

const isoOf = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** Validasi ketat DD-MM-YYYY termasuk jumlah hari tiap bulan dan tahun kabisat. */
const parseTyped = (raw: string): { date: string; month: number; year: number } | null => {
  const value = raw.trim();
  const match = value.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const currentYear = new Date().getFullYear();
  if (year < 1900 || year > currentYear) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return { date: isoOf(date), month: date.getMonth(), year };
};

const navButton =
  'tap flex h-7 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface';

export default function DateField({
  value,
  onChange,
  min,
  max,
  placeholder = 'Pilih tanggal',
  ariaLabel,
  disabled = false,
}: DateFieldProps) {
  const floor = min ?? (max ? '1900-01-01' : todayIso());
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [visible, setVisible] = useState(false);
  const [view, setView] = useState<PickerView>('days');
  const [month, setMonth] = useState(() => monthOfIso(value ?? max ?? floor));
  const [menu, setMenu] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setRendered(true);
      if (!menu) {
        const next = (() => {
          const rect = rootRef.current?.getBoundingClientRect();
          if (!rect) return null;
          const width = Math.min(268, Math.max(160, window.innerWidth - 16));
          const spaceBelow = window.innerHeight - rect.bottom - 8;
          const above = spaceBelow < 350 && rect.top > 350;
          return {
            top: above ? rect.top - 4 : rect.bottom + 4,
            left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
            above,
          };
        })();
        if (next) setMenu(next);
      }
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    setVisible(false);
    const timer = window.setTimeout(() => setRendered(false), 200);
    return () => window.clearTimeout(timer);
  }, [open]);

  const measureMenu = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const width = Math.min(268, Math.max(160, window.innerWidth - 16));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const above = spaceBelow < 350 && rect.top > 350;
    return {
      top: above ? rect.top - 4 : rect.bottom + 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      above,
    };
  };

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || popRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-select-menu]')) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const reposition = () => {
      const next = measureMenu();
      if (next) setMenu(next);
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && popRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-select-menu]')) return;
      reposition();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open]);

  const cells = monthCells(month);
  const weekdays = weekdayNarrow('id');
  const floorYear = Number(floor.slice(0, 4));
  const maxYear = Number((max ?? '2999-12-31').slice(0, 4));
  const year = month.getFullYear();
  const decade = Math.floor(year / 10) * 10;
  const minMonth = monthOfIso(floor);
  const maxMonth = monthOfIso(max ?? '2999-12-31');
  const canGoBack =
    month.getFullYear() > minMonth.getFullYear() ||
    (month.getFullYear() === minMonth.getFullYear() && month.getMonth() > minMonth.getMonth());
  const canGoForward =
    month.getFullYear() < maxMonth.getFullYear() ||
    (month.getFullYear() === maxMonth.getFullYear() && month.getMonth() < maxMonth.getMonth());
  const years = useMemo(
    () =>
      Array.from({ length: 12 }, (_, index) => decade + index).filter(
        (candidate) => candidate >= floorYear - 10 && candidate <= maxYear + 10,
      ),
    [decade, floorYear, maxYear],
  );
  const months = useMemo(
    () =>
      Array.from({ length: 12 }, (_, index) => {
        const candidate = new Date(year, index, 1);
        const earliest = new Date(minMonth.getFullYear(), minMonth.getMonth(), 1);
        const latest = new Date(maxMonth.getFullYear(), maxMonth.getMonth(), 1);
        return { index, label: monthName(candidate), disabled: candidate < earliest || candidate > latest };
      }),
    [year, minMonth, maxMonth],
  );

  const title =
    view === 'days'
      ? formatMonthYear(month, 'id')
      : view === 'months'
        ? String(year)
        : `${decade}–${decade + 11}`;

  const titleAction = () => {
    if (view === 'days') setView('months');
    else if (view === 'months') setView('years');
    else setView('months');
  };

  const setMonthYear = (nextMonth: number, nextYear: number) => {
    const candidate = new Date(nextYear, nextMonth, 1);
    const earliest = new Date(minMonth.getFullYear(), minMonth.getMonth(), 1);
    const latest = new Date(maxMonth.getFullYear(), maxMonth.getMonth(), 1);
    const clamped =
      candidate < earliest ? earliest : candidate > latest ? latest : candidate;
    setMonth(clamped);
  };

  const monthChoices = Array.from({ length: 12 }, (_, index) =>
    monthName(new Date(year, index, 1)),
  );
  const yearChoices = Array.from(
    { length: Math.max(0, maxYear - floorYear + 1) },
    (_, index) => maxYear - index,
  );

  const step = (delta: number) => {
    if (view === 'days') setMonth(shiftMonth(month, delta));
    else if (view === 'months') setMonth(new Date(year + delta, month.getMonth(), 1));
    else setMonth(new Date(year + delta * 10, month.getMonth(), 1));
  };

  const toggle = () => {
    if (disabled) return;
    if (!open) {
      setMonth(monthOfIso(value ?? max ?? floor));
      setView('days');
      setTyped(value ? displayOf(value) : '');
      setTypedError('');
      // Bila ruang di bawah field tidak cukup (mis. di dalam drawer yang
      // bisa di-scroll), buka kalender ke atas agar tidak terpotong.
      const next = measureMenu();
      if (next) setMenu(next);
      setRendered(true);
    }
    setOpen((current) => !current);
  };

  const pick = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  const applyTyped = () => {
    const parsed = parseTyped(typed);
    if (!parsed) {
      setTypedError('Tanggal tidak valid. Gunakan format DD-MM-YYYY');
      return;
    }
    if (parsed.date < floor || (max !== undefined && parsed.date > max)) {
      setTypedError('Tanggal di luar rentang yang tersedia.');
      return;
    }
    setTypedError('');
    setMonth(new Date(parsed.year, parsed.month, 1));
    pick(parsed.date);
  };
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`tap flex h-10 w-full items-center justify-between gap-2 rounded-sm border bg-surface px-3 text-left focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:bg-surface-alt disabled:opacity-70 ${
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

      {rendered &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: menu.top,
              left: menu.left,
              width: 268,
              transform: menu.above ? 'translateY(-100%)' : undefined,
            }}
            className={`z-[60] max-w-[calc(100vw-2rem)] ${visible ? '' : 'pointer-events-none'}`}
          >
          <div
            ref={popRef}
            role="dialog"
            aria-label={ariaLabel ?? placeholder}
            className={`max-w-[calc(100vw-2rem)] rounded-sm border border-border bg-surface p-3 shadow-hairline transition-[opacity,transform] duration-200 ease-out will-change-transform ${
              visible
                ? 'translate-y-0 scale-100 opacity-100'
                : 'translate-y-1 scale-95 opacity-0'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => step(-1)}
                aria-label={view === 'days' ? 'Bulan sebelumnya' : view === 'months' ? 'Tahun sebelumnya' : 'Dekade sebelumnya'}
                disabled={view === 'days' && !canGoBack}
                className={`${navButton} disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
              {view === 'days' ? (
                <div className="flex min-w-0 items-center gap-1">
                  <Select
                    value={String(month.getMonth())}
                    onChange={(next) => setMonthYear(Number(next), year)}
                    ariaLabel="Pilih bulan"
                    size="sm"
                    className="w-[96px]"
                    options={monthChoices.map((label, index) => ({
                      value: String(index),
                      label,
                      disabled:
                        new Date(year, index, 1) < new Date(minMonth.getFullYear(), minMonth.getMonth(), 1) ||
                        new Date(year, index, 1) > new Date(maxMonth.getFullYear(), maxMonth.getMonth(), 1),
                    }))}
                  />
                  <Select
                    value={String(year)}
                    onChange={(next) => setMonthYear(month.getMonth(), Number(next))}
                    ariaLabel="Pilih tahun"
                    size="sm"
                    className="w-[80px]"
                    options={yearChoices.map((candidate) => ({
                      value: String(candidate),
                      label: String(candidate),
                    }))}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={titleAction}
                  aria-label="Ubah tampilan kalender"
                  className="tap rounded-sm px-2 py-1 font-mono text-[12px] capitalize tabular-nums text-ink transition-colors hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {title}
                </button>
              )}
              <button
                type="button"
                onClick={() => step(1)}
                aria-label={view === 'days' ? 'Bulan berikutnya' : view === 'months' ? 'Tahun berikutnya' : 'Dekade berikutnya'}
                disabled={view === 'days' && !canGoForward}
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
                        className={`tap flex h-8 items-center justify-center rounded-sm border font-mono text-[11px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface ${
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
              </>
            )}

            {view === 'months' && (
              <div key={`months-${year}`} className="anim-fade mt-3 grid grid-cols-3 gap-1.5" role="grid">
                {months.map((item) => (
                  <button
                    key={item.index}
                    type="button"
                    role="gridcell"
                    disabled={item.disabled}
                    onClick={() => {
                      setMonth(new Date(year, item.index, 1));
                      setView('days');
                    }}
                    className={`tap flex h-9 items-center justify-center rounded-sm border text-[11px] font-medium capitalize focus-visible:ring-2 focus-visible:ring-brand ${
                      item.index === month.getMonth()
                        ? 'border-brand bg-brand text-white'
                        : item.disabled
                          ? 'cursor-not-allowed border-transparent text-muted opacity-40'
                          : 'border-border text-ink hover:bg-sand'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {view === 'years' && (
              <div key={`years-${decade}`} className="anim-fade mt-3 grid grid-cols-3 gap-1.5" role="grid">
                {years.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    role="gridcell"
                    disabled={candidate < floorYear || candidate > maxYear}
                    onClick={() => {
                      setMonth(new Date(candidate, month.getMonth(), 1));
                      setView('months');
                    }}
                    className={`tap flex h-9 items-center justify-center rounded-sm border font-mono text-[11px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand ${
                      candidate === year
                        ? 'border-brand bg-brand text-white'
                        : candidate < floorYear || candidate > maxYear
                          ? 'cursor-not-allowed border-transparent text-muted opacity-40'
                          : 'border-border text-ink hover:bg-sand'
                    }`}
                  >
                    {candidate}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
              <p className="text-[10px] leading-snug text-muted">
                {view === 'days'
                  ? max
                    ? 'Pilih tanggal pada rentang yang tersedia.'
                    : 'Tidak bisa sebelum hari ini.'
                  : 'Pilih bulan atau tahun.'}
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

            <form
              onSubmit={(event) => {
                event.preventDefault();
                applyTyped();
              }}
              className="mt-2 border-t border-border pt-2"
            >
              <label className="block">
                <span className="text-[9px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Atau ketik tanggal
                </span>
                <div className="mt-1 flex gap-1.5">
                  <input
                    value={typed}
                    inputMode="numeric"
                    onChange={(event) => {
                      setTyped(maskDmy(event.target.value));
                      setTypedError('');
                    }}
                    placeholder="DD-MM-YYYY"
                    aria-label="Ketik tanggal DD-MM-YYYY"
                    className="h-8 min-w-0 flex-1 rounded-sm border border-border bg-surface px-2 font-mono text-[11px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                  />
                  <button
                    type="submit"
                    className="h-8 shrink-0 rounded-sm border border-brand bg-brand px-2 text-[10px] font-medium text-white hover:bg-brand-hover"
                  >
                    Terapkan
                  </button>
                </div>
                {typedError && <span className="mt-1 block text-[10px] text-danger-ink">{typedError}</span>}
              </label>
            </form>
          </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
