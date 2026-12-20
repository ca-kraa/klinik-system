import { useEffect, useMemo, useState } from 'react';
import { navigate } from 'astro:transitions/client';
import { useStore } from '@nanostores/react';
import { ArrowLeft, ArrowRight, CalendarClock, Clock, Search, ShieldCheck } from 'lucide-react';
import Calendar from '../../ui/react/Calendar';
import { $bookings, $slots, availableSlotsOn, rescheduleBooking } from '../../../stores/clinic';
import { dateOfBooking, DOCTOR, type Booking } from '../../../stores/seed';
import { $settings, WEEKDAYS, consultationDayForWeekday } from '../../../stores/settings';
import { bookingWindowMax, formatDateLong, isSlotPast, monthOfIso, todayIso } from '../../../lib/date';
import { formatTime } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { focusFirstInvalid } from '../../../lib/formFocus';

const primary =
  'tap inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50';

const inputClass =
  'h-11 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm uppercase tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const findBooking = (bookings: Booking[], value: string): Booking | undefined => {
  const raw = value.trim();
  const query = raw.toUpperCase();
  if (!query) return undefined;
  return (
    // Bandingkan persis dulu agar ID tiket lama berbentuk UUID (huruf kecil)
    // tetap bisa ditemukan.
    bookings.find((booking) => booking.publicId === raw) ??
    bookings.find((booking) => (booking.publicId ?? '').toUpperCase() === query) ??
    bookings.find((booking) => booking.code.toUpperCase() === query)
  );
};

export default function RescheduleBooking() {
  const { lang } = useI18n();
  const bookings = useStore($bookings);
  const slots = useStore($slots);
  const settings = useStore($settings);

  const [ticket, setTicket] = useState('');
  const [booking, setBooking] = useState<Booking | null>(null);
  const [date, setDate] = useState(() => todayIso(settings.timezone));
  const [month, setMonth] = useState(() => monthOfIso(todayIso(settings.timezone)));
  const [time, setTime] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'ticket' | 'time' | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get('ticket') ?? params.get('code') ?? '';
    if (!value) return;
    setTicket(value);
    const found = findBooking($bookings.get(), value);
    if (!found) {
      setError('ID tiket tidak ditemukan. Periksa kembali tiket Anda.');
      return;
    }
    setBooking(found);
    const current = dateOfBooking(found);
    setDate(current);
    setMonth(monthOfIso(current));
    // Slot lama tidak boleh dipilih lagi.
    setTime(null);
  }, []);

  const today = todayIso(settings.timezone);
  const maxDate = bookingWindowMax(today);
  const originalDate = booking ? dateOfBooking(booking) : null;
  const category = booking?.category;
  const available = useMemo(
    () =>
      availableSlotsOn(slots, bookings, date, settings, category).filter(
        (slot) => !(booking && date === originalDate && slot === booking.time),
      ),
    [slots, bookings, date, settings, booking, originalDate, category],
  );
  const calendarClosedDays = useMemo(() => {
    if (category === 'Resep') return settings.closedDays;
    const inactive = WEEKDAYS.filter(
      (day) => !consultationDayForWeekday(settings, day.value).active,
    ).map((day) => day.value);
    return Array.from(new Set([...settings.closedDays, ...inactive]));
  }, [settings, category]);

  const lookup = () => {
    setError('');
    setInvalidField(null);
    const found = findBooking(bookings, ticket);
    if (!found) {
      setBooking(null);
      setError('ID tiket tidak ditemukan. Gunakan ID tiket acak dari PDF/tiket Anda.');
      setInvalidField('ticket');
      focusFirstInvalid();
      return;
    }
    setBooking(found);
    const current = dateOfBooking(found);
    setDate(current < today ? today : current);
    setMonth(monthOfIso(current < today ? today : current));
    setTime(null);
  };

  const pickDate = (iso: string) => {
    setDate(iso);
    setTime(null);
    setError('');
    setInvalidField(null);
  };

  const submit = () => {
    if (!booking) return;
    if (!time) {
      setError('Pilih jam baru terlebih dahulu.');
      setInvalidField('time');
      focusFirstInvalid();
      return;
    }
    if (date === originalDate && time === booking.time) {
      setError('Pilih jadwal yang berbeda dari jadwal sebelumnya.');
      setInvalidField('time');
      focusFirstInvalid();
      return;
    }
    const result = rescheduleBooking(booking.code, date, time, settings);
    if (!result.ok) {
      setError(result.message ?? 'Jadwal gagal diubah.');
      setInvalidField('time');
      focusFirstInvalid();
      return;
    }
    setError('');
    setInvalidField(null);
    // Kembali ke tiket dengan penanda agar halaman tiket menampilkan toast.
    void navigate(
      `/booking/tiket/${encodeURIComponent(booking.publicId ?? booking.code)}?rescheduled=1`,
    );
  };

  const alreadyRescheduled = (booking?.rescheduleCount ?? 0) >= 1;
  const canReschedule = booking?.status === 'Booked' && !alreadyRescheduled;

  return (
    <div className="space-y-6">
      <header className="anim-fade-up">
        <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
          Ubah jadwal kunjungan
        </p>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight text-ink sm:text-[34px]">
          Reschedule booking
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-muted">
          Masukkan ID tiket acak yang tertulis di tiket atau PDF Anda, lalu pilih tanggal dan jam
          pengganti.
        </p>
        <a
          href="/booking"
          className="mt-3 inline-flex min-h-9 items-center gap-1.5 py-1 text-[12px] font-medium text-brand hover:text-brand-hover"
        >
          <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
          Kembali ke booking
        </a>
      </header>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          lookup();
        }}
        className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-4 shadow-hairline"
      >
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            ID Tiket
          </span>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search
                size={15}
                strokeWidth={1.6}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={ticket}
                onChange={(event) => {
                  setTicket(event.target.value);
                  setError('');
                  setInvalidField(null);
                }}
                placeholder="Contoh: A7K2Q"
                aria-label="ID tiket"
                aria-invalid={invalidField === 'ticket'}
                className={`${inputClass} pl-9`}
              />
            </div>
            <button type="submit" className={`${primary} sm:w-auto sm:px-5`}>
              Cari Tiket
            </button>
          </div>
        </label>
        {error && (
          <p role="alert" className="mt-2 rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {error}
          </p>
        )}
      </form>

      {booking && (
        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <div className="anim-fade-up anim-delay-1">
            <Calendar
              month={month}
              onMonthChange={setMonth}
              selected={date}
              onSelect={pickDate}
              markers={{}}
              closedDays={calendarClosedDays}
              holidays={settings.holidays}
              timezone={settings.timezone}
              maxDate={maxDate}
            />
          </div>

          <div className="space-y-4">
            <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Tiket ditemukan
                  </p>
                  <p className="mt-1 text-[14px] font-medium text-ink">{booking.name}</p>
                  <p className="font-mono text-[11px] tabular-nums text-muted">
                    {booking.code} · {booking.rm ?? 'Tanpa No. RM'}
                  </p>
                </div>
                <span className="rounded-sm border border-border bg-surface-alt px-2.5 py-1 text-[11px] text-muted">
                  {booking.status}
                </span>
              </div>

              <dl className="mt-3 grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Jadwal saat ini
                  </dt>
                  <dd className="mt-0.5 text-[12px] text-ink">
                    {formatDateLong(dateOfBooking(booking), lang)} · {formatTime(booking.time, lang)} WIB
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    Dokter
                  </dt>
                  <dd className="mt-0.5 text-[12px] text-ink">{DOCTOR.name}</dd>
                </div>
              </dl>

              {alreadyRescheduled ? (
                <p className="mt-3 rounded-sm bg-warn-bg px-3 py-2 text-[11px] leading-relaxed text-warn-ink">
                  Tiket ini sudah pernah dijadwalkan ulang. Silakan buat booking baru.
                </p>
              ) : (
                !canReschedule && (
                  <p className="mt-3 rounded-sm bg-warn-bg px-3 py-2 text-[11px] leading-relaxed text-warn-ink">
                    Jadwal hanya bisa diubah selama status tiket masih Booked. Hubungi front desk untuk
                    perubahan setelah check-in.
                  </p>
                )
              )}
            </section>

            {canReschedule && (
              <section
                data-invalid={invalidField === 'time' || undefined}
                className="anim-fade-up anim-delay-3 rounded-md border border-border bg-surface p-4 shadow-hairline"
              >
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                      <CalendarClock size={11} strokeWidth={1.9} aria-hidden="true" />
                      Pilih jadwal baru
                    </p>
                    <p className="mt-1 text-[14px] font-medium capitalize text-ink">
                      {formatDateLong(date, lang)}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-muted">
                    {available.length} slot tersedia
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {available.map((slot) => {
                    const selected = slot === time;
                    return (
                      <button
                        key={slot}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setTime(slot);
                          setError('');
                          setInvalidField(null);
                        }}
                        className={`tap flex min-h-11 items-center justify-center gap-1.5 rounded-sm border font-mono text-[13px] tabular-nums focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                          selected
                            ? 'border-brand bg-brand text-white'
                            : isSlotPast(date, slot, settings.timezone)
                              ? 'cursor-not-allowed border-border bg-surface-alt text-muted'
                              : 'border-border bg-surface text-ink hover:bg-sand'
                        }`}
                      >
                        <Clock size={12} strokeWidth={1.9} aria-hidden="true" />
                        {formatTime(slot, lang)}
                      </button>
                    );
                  })}
                </div>
                {available.length === 0 && (
                  <p className="mt-3 text-[12px] text-muted">
                    Tidak ada slot tersisa pada tanggal ini. Pilih tanggal lain.
                  </p>
                )}

                {date === originalDate && (
                  <p className="mt-3 text-[11px] leading-relaxed text-muted">
                    Slot sebelumnya ({formatTime(booking.time, lang)}) tidak dapat dipilih. Pilih jadwal
                    yang berbeda.
                  </p>
                )}

                <button
                  type="button"
                  onClick={submit}
                  disabled={!time || (date === originalDate && time === booking.time)}
                  className={`${primary} mt-4`}
                >
                  Simpan Jadwal Baru
                  <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
                </button>
                <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
                  <ShieldCheck size={12} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
                  Kursi pada jadwal lama otomatis dilepas setelah jadwal baru tersimpan.
                </p>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
