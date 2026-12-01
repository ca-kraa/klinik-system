import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { CalendarDays, CalendarX2, Clock, DoorOpen, Search, Ticket, UserRound } from 'lucide-react';
import Modal from '../../ui/react/Modal';
import Calendar, { type CalendarMarker } from '../../ui/react/Calendar';
import { BookingStatusPill } from '../../ui/react/StatusPill';
import { $bookings, $slots, slotsOn } from '../../../stores/clinic';
import { DATE_BY_DAY, DOCTOR, TIME_SLOTS, dateOfBooking } from '../../../stores/seed';
import { formatDateLong, formatDateShort, isBookable, monthOfIso, todayIso } from '../../../lib/date';
import { categoryKey, useI18n } from '../../../lib/i18n';
import { formatTime, maskName } from '../../../lib/format';
import { positionOf } from '../../../lib/queue';

export default function BookingStatusModal() {
  const { lang, t } = useI18n();
  const bookings = useStore($bookings);
  const slots = useStore($slots);

  const today = todayIso();
  const initialDate = isBookable(today) ? today : DATE_BY_DAY.tomorrow.iso;

  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [foundCode, setFoundCode] = useState<string | null>(null);
  const [month, setMonth] = useState(() => monthOfIso(initialDate));
  const [selectedIso, setSelectedIso] = useState(initialDate);

  const booking = foundCode ? bookings.find((item) => item.code === foundCode) : undefined;
  const position = foundCode ? positionOf(bookings, foundCode) : 0;
  const activeQueue = bookings.filter((item) => item.status !== 'Completed').length;

  const markers = useMemo(() => {
    const result: Record<string, CalendarMarker> = {};
    bookings.forEach((item) => {
      const iso = dateOfBooking(item);
      result[iso] = { count: (result[iso]?.count ?? 0) + 1, label: '' };
    });
    Object.keys(slots).forEach((iso) => {
      const booked = Object.values(slotsOn(slots, iso)).filter((state) => state === 'booked').length;
      result[iso] = { count: Math.max(result[iso]?.count ?? 0, booked), label: '' };
    });
    return result;
  }, [bookings, slots]);

  const dayBookings = bookings
    .filter((item) => dateOfBooking(item) === selectedIso)
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time));
  const bookedTimes = Object.entries(slotsOn(slots, selectedIso))
    .filter(([, state]) => state === 'booked')
    .map(([time]) => time)
    .sort();

  const isClinicDay = isBookable(selectedIso);

  const lookup = () => {
    const clean = code.trim().toUpperCase();
    const match = bookings.find((item) => item.code.toUpperCase() === clean);
    if (!match) {
      setFoundCode(null);
      setError(t('status.notFound'));
      return;
    }
    setError('');
    setFoundCode(match.code);
    const iso = dateOfBooking(match);
    setSelectedIso(iso);
    setMonth(monthOfIso(iso));
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-surface px-2.5 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:px-3"
      >
        <Ticket size={14} strokeWidth={1.7} aria-hidden="true" />
        <span className="hidden sm:inline">{t('header.checkBooking')}</span>
        <span className="sm:hidden">{t('common.check')}</span>
      </button>

      <Modal open={open} onClose={() => setOpen(false)} eyebrow={t('status.eyebrow')} title={t('status.title')} widthClass="max-w-[720px]">
        <div className="space-y-4">
          <div className="rounded-md border border-border bg-surface-alt p-3">
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                <Search size={12} strokeWidth={1.9} aria-hidden="true" />
                {t('status.searchLabel')}
              </span>
              <div className="flex gap-2">
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') lookup();
                  }}
                  placeholder={t('status.placeholder')}
                  className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <button
                  type="button"
                  onClick={lookup}
                  className="tap h-10 shrink-0 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  {t('common.check')}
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
                      <UserRound size={10} strokeWidth={2} aria-hidden="true" /> {t('status.patient')}
                    </dt>
                    <dd className="mt-0.5 text-[12px] text-ink">
                      {booking.category === 'Kelamin' ? maskName(booking.name) : booking.name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{t('status.position')}</dt>
                    <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">
                      {position > 0 ? `${position} / ${activeQueue}` : t('status.done')}
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <Clock size={10} strokeWidth={2} aria-hidden="true" /> {t('status.schedule')}
                    </dt>
                    <dd className="mt-0.5 font-mono text-[12px] tabular-nums text-ink">
                      {formatDateShort(dateOfBooking(booking), lang)} · {formatTime(booking.time, lang)}
                    </dd>
                  </div>
                  <div>
                    <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <DoorOpen size={10} strokeWidth={2} aria-hidden="true" /> {t('status.room')}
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
                    <CalendarDays size={11} strokeWidth={1.9} aria-hidden="true" /> {t('status.daySchedule')}
                  </p>
                  <p className="mt-0.5 text-[12px] font-medium capitalize text-ink">{formatDateLong(selectedIso, lang)}</p>
                </div>
                <a
                  href={`/booking?date=${selectedIso}`}
                  className="tap shrink-0 rounded-sm border border-border px-2 py-1 text-[10px] font-medium text-muted hover:bg-surface-alt hover:text-ink"
                >
                  {t('common.book')}
                </a>
              </div>

              {!isClinicDay && (
                <div className="flex flex-col items-center justify-center gap-1.5 px-2 py-8 text-center">
                  <CalendarX2 size={20} strokeWidth={1.4} className="text-muted" aria-hidden="true" />
                  <p className="text-[12px] font-medium text-ink">{t('status.empty')}</p>
                  <p className="text-[11px] leading-relaxed text-muted">{t('status.emptyHint')}</p>
                </div>
              )}

              {isClinicDay && (
                <div className="mt-2">
                  {dayBookings.length > 0 && (
                    <ul className="max-h-[190px] space-y-1 overflow-y-auto pr-1">
                      {dayBookings.map((item) => (
                        <li key={item.code} className="flex items-center justify-between gap-2 rounded-sm border border-border px-2 py-1.5">
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-ink">
                              {item.code}
                              <span className="text-muted">·</span>
                              <span className="font-sans text-[11px]">
                                {item.category === 'Kelamin' ? maskName(item.name) : item.name}
                              </span>
                            </p>
                            <p className="font-mono text-[10px] tabular-nums text-muted">
                              {formatTime(item.time, lang)} · {t(categoryKey(item.category))}
                            </p>
                          </div>
                          <BookingStatusPill status={item.status} />
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className={`text-[11px] text-muted ${dayBookings.length > 0 ? 'mt-2 border-t border-border pt-2' : ''}`}>
                    {t('status.filled', { filled: bookedTimes.length, total: TIME_SLOTS.length })}
                  </p>

                  {bookedTimes.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {bookedTimes.map((time) => (
                        <span
                          key={time}
                          className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-muted line-through"
                        >
                          {formatTime(time, lang)}
                        </span>
                      ))}
                    </div>
                  )}

                  <a
                    href={`/booking?date=${selectedIso}`}
                    className="mt-3 flex rounded-sm bg-ok-bg px-2 py-1.5 text-[10px] leading-relaxed text-ok-ink hover:underline"
                  >
                    {t('status.freeHint')}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
