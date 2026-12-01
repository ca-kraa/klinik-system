import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { CalendarDays, CalendarX2, Clock, DoorOpen, Search, Ticket, UserRound } from 'lucide-react';
import Modal from '../../ui/react/Modal';
import Calendar, { type CalendarMarker } from '../../ui/react/Calendar';
import { BookingStatusPill } from '../../ui/react/StatusPill';
import { $bookings, $slots } from '../../../stores/clinic';
import { DATE_BY_DAY, DOCTOR, type DayKey } from '../../../stores/seed';
import { formatTime, maskName } from '../../../lib/format';
import { positionOf } from '../../../lib/queue';

const dayKeyOf = (iso: string): DayKey | null => {
  const entry = (Object.entries(DATE_BY_DAY) as [DayKey, { iso: string }][]).find(
    ([, value]) => value.iso === iso,
  );
  return entry ? entry[0] : null;
};

const dateLabel = (iso: string): string => {
  const known = Object.values(DATE_BY_DAY).find((value) => value.iso === iso);
  if (known) return known.label;
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

export default function BookingStatusModal() {
  const bookings = useStore($bookings);
  const slots = useStore($slots);

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [foundCode, setFoundCode] = useState<string | null>(null);
  const [month, setMonth] = useState(() => new Date(2026, 11, 1));
  const [selectedIso, setSelectedIso] = useState<string>(DATE_BY_DAY.today.iso);

  const booking = foundCode ? bookings.find((item) => item.code === foundCode) : undefined;
  const position = foundCode ? positionOf(bookings, foundCode) : 0;
  const activeQueue = bookings.filter((item) => item.status !== 'Completed').length;

  const markers = useMemo(() => {
    const result: Record<string, CalendarMarker> = {};
    const todayCount = bookings.filter((item) => item.day === 'today').length;
    result[DATE_BY_DAY.today.iso] = { count: todayCount, label: `${todayCount} kunjungan` };
    (['tomorrow', 'week'] as DayKey[]).forEach((day) => {
      const booked = Object.values(slots[day] ?? {}).filter((state) => state === 'booked').length;
      result[DATE_BY_DAY[day].iso] = { count: booked, label: `${booked} slot terisi` };
    });
    return result;
  }, [bookings, slots]);

  const dayKey = dayKeyOf(selectedIso);
  const dayBookings =
    dayKey === 'today'
      ? bookings.filter((item) => item.day === 'today').slice().sort((a, b) => a.time.localeCompare(b.time))
      : [];
  const bookedTimes = dayKey
    ? Object.entries(slots[dayKey] ?? {})
        .filter(([, state]) => state === 'booked')
        .map(([time]) => time)
        .sort()
    : [];

  const lookup = () => {
    const clean = code.trim().toUpperCase();
    const match = bookings.find((item) => item.code.toUpperCase() === clean);
    if (!match) {
      setFoundCode(null);
      setError('Kode booking tidak ditemukan. Periksa kembali tiket Anda.');
      return;
    }
    setError('');
    setFoundCode(match.code);
    setSelectedIso(DATE_BY_DAY[match.day].iso);
    setMonth(new Date(2026, 11, 1));
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      >
        <Ticket size={14} strokeWidth={1.7} aria-hidden="true" />
        Check Booking Status
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        eyebrow="Status Kunjungan"
        title="Check Booking Status"
        widthClass="max-w-[720px]"
      >
        <div className="space-y-4">
          <div className="rounded-md border border-border bg-surface-alt p-3">
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                <Search size={12} strokeWidth={1.9} aria-hidden="true" />
                Cari dengan Queue Code
              </span>
              <div className="flex gap-2">
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') lookup();
                  }}
                  placeholder="DV-003"
                  className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <button
                  type="button"
                  onClick={lookup}
                  className="tap h-10 shrink-0 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  Cek
                </button>
              </div>
            </label>

            {error && <p className="mt-2 text-[12px] text-danger-ink">{error}</p>}

            {booking && (
              <div className="anim-fade-up mt-3 rounded-sm border border-border bg-surface p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 font-mono text-[13px] tabular-nums text-ink">
                    <Ticket size={13} strokeWidth={1.7} aria-hidden="true" />
                    {booking.code}
                  </span>
                  <BookingStatusPill status={booking.status} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <UserRound size={10} strokeWidth={2} aria-hidden="true" /> Pasien
                    </dt>
                    <dd className="mt-0.5 text-[12px] text-ink">
                      {booking.category === 'Kelamin' ? maskName(booking.name) : booking.name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Posisi</dt>
                    <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">
                      {position > 0 ? `${position} / ${activeQueue}` : 'Selesai'}
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <Clock size={10} strokeWidth={2} aria-hidden="true" /> Jadwal
                    </dt>
                    <dd className="mt-0.5 font-mono text-[12px] tabular-nums text-ink">{formatTime(booking.time)}</dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <DoorOpen size={10} strokeWidth={2} aria-hidden="true" /> Ruang
                    </dt>
                    <dd className="mt-0.5 font-mono text-[12px] tabular-nums text-ink">{DOCTOR.room}</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-[258px_minmax(0,1fr)]">
            <Calendar
              month={month}
              onMonthChange={setMonth}
              selected={selectedIso}
              onSelect={(iso) => {
                setSelectedIso(iso);
                setError('');
                setFoundCode(null);
              }}
              markers={markers}
            />

            <div className="rounded-md border border-border bg-surface p-3">
              <div className="flex items-start justify-between gap-2 border-b border-border pb-2">
                <div>
                  <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <CalendarDays size={11} strokeWidth={1.9} aria-hidden="true" /> Jadwal tanggal
                  </p>
                  <p className="mt-0.5 text-[12px] font-medium text-ink">{dateLabel(selectedIso)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIso(DATE_BY_DAY.today.iso);
                    setMonth(new Date(2026, 11, 1));
                  }}
                  className="tap shrink-0 rounded-sm border border-border px-2 py-1 text-[10px] font-medium text-muted hover:bg-surface-alt hover:text-ink"
                >
                  Hari ini
                </button>
              </div>

              {!dayKey && (
                <div className="flex flex-col items-center justify-center gap-1.5 px-2 py-8 text-center">
                  <CalendarX2 size={20} strokeWidth={1.4} className="text-muted" aria-hidden="true" />
                  <p className="text-[12px] font-medium text-ink">Belum ada jadwal</p>
                  <p className="text-[11px] text-muted">
                    Klinik melayani Senin–Sabtu. Pilih tanggal 1, 2, atau 4 Desember 2026.
                  </p>
                </div>
              )}

              {dayKey === 'today' && (
                <ul className="mt-2 max-h-[210px] space-y-1 overflow-y-auto pr-1">
                  {dayBookings.map((item) => (
                    <li
                      key={item.code}
                      className="flex items-center justify-between gap-2 rounded-sm border border-border px-2 py-1.5"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-ink">
                          {item.code}
                          <span className="text-muted">·</span>
                          <span className="font-sans text-[11px]">
                            {item.category === 'Kelamin' ? maskName(item.name) : item.name}
                          </span>
                        </p>
                        <p className="font-mono text-[10px] tabular-nums text-muted">
                          {formatTime(item.time)} · {item.category}
                        </p>
                      </div>
                      <BookingStatusPill status={item.status} />
                    </li>
                  ))}
                </ul>
              )}

              {dayKey && dayKey !== 'today' && (
                <div className="mt-2">
                  <p className="text-[11px] text-muted">
                    <span className="font-mono tabular-nums">{bookedTimes.length}</span> dari{' '}
                    <span className="font-mono tabular-nums">{Object.keys(slots[dayKey] ?? {}).length}</span> slot
                    sudah terisi.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {bookedTimes.map((time) => (
                      <span
                        key={time}
                        className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-muted line-through"
                      >
                        {time}
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 rounded-sm bg-ok-bg px-2 py-1.5 text-[10px] leading-relaxed text-ok-ink">
                    Slot kosong masih tersedia. Tutup dialog ini lalu pilih waktu pada jadwal dokter.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
