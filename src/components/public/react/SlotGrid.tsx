import { useStore } from '@nanostores/react';
import { CalendarDays } from 'lucide-react';
import Segmented from '../../ui/react/Segmented';
import { $selectedSlot, $slots, $ui, setDay } from '../../../stores/clinic';
import { DAY_OPTIONS, TIME_SLOTS, type DayKey } from '../../../stores/seed';

export default function SlotGrid() {
  const ui = useStore($ui);
  const slots = useStore($slots);
  const selected = useStore($selectedSlot);

  const daySlots = slots[ui.day] ?? {};
  const dayMeta = DAY_OPTIONS.find((option) => option.key === ui.day) ?? DAY_OPTIONS[0];
  const availableCount = TIME_SLOTS.filter((time) => daySlots[time] !== 'booked').length;

  return (
    <div id="slots" className="mt-8 scroll-mt-24 border-t border-border pt-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            <CalendarDays size={11} strokeWidth={1.9} aria-hidden="true" /> Jadwal praktik
          </p>
          <h3 className="mt-1 text-[17px] font-semibold text-ink">Pilih slot kunjungan</h3>
          <p className="mt-1 font-mono text-[12px] tabular-nums text-muted">
            {dayMeta.date} · {availableCount} slot tersedia · 30 menit / sesi
          </p>
        </div>
        <Segmented
          ariaLabel="Filter hari"
          value={ui.day}
          onChange={(value) => setDay(value as DayKey)}
          options={DAY_OPTIONS.map((option) => ({ value: option.key, label: option.label }))}
        />
      </div>

      <div key={ui.day} className="anim-fade mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {TIME_SLOTS.map((time, index) => {
          const booked = daySlots[time] === 'booked';
          const isSelected = !booked && selected?.day === ui.day && selected?.time === time;

          return (
            <button
              key={time}
              type="button"
              disabled={booked}
              aria-pressed={isSelected}
              style={{ animationDelay: `${index * 22}ms` }}
              onClick={() => $selectedSlot.set({ day: ui.day, time })}
              className={`anim-fade-up tap flex items-center justify-between gap-2 rounded-sm border px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                booked
                  ? 'cursor-not-allowed border-border bg-surface-alt text-muted line-through'
                  : isSelected
                    ? 'border-brand bg-brand text-white'
                    : 'border-border bg-surface text-ink hover:bg-sand'
              }`}
            >
              <span className="font-mono text-[13px] tabular-nums">{time}</span>
              <span
                className={`text-[10px] font-semibold uppercase tracking-[0.1em] ${
                  isSelected ? 'text-white/80' : booked ? 'text-muted' : 'text-muted'
                }`}
              >
                {booked ? 'Terisi' : isSelected ? 'Dipilih' : 'Tersedia'}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-border bg-surface" aria-hidden="true" /> Tersedia
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border border-border bg-surface-alt" aria-hidden="true" /> Terisi
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-brand" aria-hidden="true" /> Dipilih
        </span>
      </div>
    </div>
  );
}
