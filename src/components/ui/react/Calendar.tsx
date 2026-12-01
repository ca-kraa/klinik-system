import { ChevronLeft, ChevronRight } from 'lucide-react';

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
}

const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const pad = (value: number) => String(value).padStart(2, '0');

export const isoOf = (year: number, monthIndex: number, day: number) =>
  `${year}-${pad(monthIndex + 1)}-${pad(day)}`;

export default function Calendar({ month, onMonthChange, selected, onSelect, markers }: CalendarProps) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const startOffset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const cells: (number | null)[] = [
    ...Array.from({ length: startOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const shift = (delta: number) => onMonthChange(new Date(year, monthIndex + delta, 1));

  return (
    <div className="rounded-md border border-border bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => shift(-1)}
          aria-label="Bulan sebelumnya"
          className="tap flex h-7 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
        >
          <ChevronLeft size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <p className="font-mono text-[12px] tabular-nums text-ink">
          {MONTHS[monthIndex]} {year}
        </p>
        <button
          type="button"
          onClick={() => shift(1)}
          aria-label="Bulan berikutnya"
          className="tap flex h-7 w-7 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
        >
          <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1">
        {WEEKDAYS.map((weekday) => (
          <span
            key={weekday}
            className="text-center text-[9px] font-semibold uppercase tracking-[0.06em] text-muted"
          >
            {weekday}
          </span>
        ))}
      </div>

      <div key={`${year}-${monthIndex}`} className="anim-fade mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, index) => {
          if (day === null) return <span key={`empty-${index}`} aria-hidden="true" />;
          const iso = isoOf(year, monthIndex, day);
          const closed = new Date(year, monthIndex, day).getDay() === 0;
          const marker = markers[iso];
          const isSelected = selected === iso;

          return (
            <button
              key={iso}
              type="button"
              disabled={closed}
              onClick={() => onSelect(iso)}
              aria-pressed={isSelected}
              aria-label={`${day} ${MONTHS[monthIndex]} ${year}${closed ? ' — klinik tutup' : ''}`}
              className={`tap relative flex h-8 items-center justify-center rounded-sm border font-mono text-[12px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 focus-visible:ring-offset-surface ${
                isSelected
                  ? 'border-brand bg-brand text-white'
                  : closed
                    ? 'cursor-not-allowed border-transparent text-muted opacity-40'
                    : 'border-transparent text-ink hover:border-border hover:bg-sand'
              }`}
            >
              {day}
              {marker && marker.count > 0 && !isSelected && !closed && (
                <span className="absolute bottom-1 h-1 w-1 rounded-full bg-brand" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      <p className="mt-2 flex items-center gap-1.5 text-[10px] text-muted">
        <span className="h-1 w-1 rounded-full bg-brand" aria-hidden="true" />
        Tanggal dengan reservasi
      </p>
    </div>
  );
}
