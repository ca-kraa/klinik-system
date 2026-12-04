import { useEffect, useMemo, useState, type ChangeEvent, type ComponentProps } from 'react';
import { useStore } from '@nanostores/react';
import { Camera, Clock, FileText, MapPin, Pill, ShieldCheck } from 'lucide-react';
import {
  $bookings,
  $slots,
  availableSlotsOn,
  createBooking,
  nextOpenDate,
} from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import { DOCTOR, dayKeyOfIso, type Booking } from '../../../stores/seed';
import { formatDateLong } from '../../../lib/date';
import { formatTime } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { createPublicBooking } from '../../../lib/api';

type Field = 'name' | 'phone' | 'note' | 'photo';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const areaClass =
  'w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

export default function PrescriptionBooking() {
  const { lang, t } = useI18n();
  const bookings = useStore($bookings);
  const slots = useStore($slots);
  const settings = useStore($settings);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [note, setNote] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);

  const pickup = useMemo(() => {
    const date = nextOpenDate(slots, bookings, 14, settings);
    if (!date) return null;
    const times = availableSlotsOn(slots, bookings, date, settings);
    if (times.length === 0) return null;
    return { date, time: times[0] };
  }, [slots, bookings, settings]);

  // Pratinjau foto hanya hidup di perangkat ini; blob lama dibersihkan.
  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  const pickPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoName(file.name);
    setPhotoUrl(URL.createObjectURL(file));
    setErrors((current) => ({ ...current, photo: undefined }));
  };

  const submit: NonNullable<ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    const digits = phone.replace(/\D/g, '');
    const nextErrors: Partial<Record<Field, string>> = {};
    if (name.trim().length < 3) nextErrors.name = t('rx.errName');
    if (digits.length < 9 || digits.length > 15) nextErrors.phone = t('rx.errPhone');
    if (note.trim().length < 3) nextErrors.note = t('rx.errNote');
    if (!photoName) nextErrors.photo = t('rx.errPhoto');
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0 || !pickup) return;

    setBusy(true);
    const noteText = note.trim();
    const input = {
      name: name.trim(),
      phone: digits,
      category: 'Resep' as const,
      concern: `Tebus resep${doctorName.trim() ? ` dari ${doctorName.trim()}` : ''}: ${noteText}`,
      date: pickup.date,
      time: pickup.time,
      website,
      prescription: {
        doctorName: doctorName.trim() || undefined,
        note: noteText,
        photoName,
      },
    };

    const remote = await createPublicBooking(input);
    if (remote && !remote.ok) {
      setBusy(false);
      setFormError(remote.message ?? t('booking.errServer'));
      return;
    }

    let booking: Booking;
    if (remote?.ok) {
      booking = remote.booking;
      $bookings.set([...$bookings.get().filter((row) => row.code !== booking.code), booking]);
    } else {
      booking = createBooking({
        ...input,
        day: dayKeyOfIso(pickup.date) ?? 'week',
        online: true,
        profileIncomplete: true,
      });
    }
    window.location.href = `/booking/tiket?code=${encodeURIComponent(booking.code)}`;
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-sm bg-sand px-2.5 py-1 text-[11px] font-semibold text-sand-ink">
          <Pill size={12} strokeWidth={1.9} aria-hidden="true" />
          {t('rx.eyebrow')}
        </span>
      </div>
      <h1 className="mt-3 text-[26px] font-semibold leading-tight text-ink sm:text-[32px]">{t('rx.title')}</h1>
      <p className="mt-2 max-w-[560px] text-sm leading-relaxed text-muted">{t('rx.lead')}</p>

      <form onSubmit={submit} noValidate className="mt-6 grid gap-5 lg:grid-cols-[1.35fr_0.9fr] lg:items-start">
        <input
          type="text"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="hidden"
        />
        <div className="space-y-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">
                {t('rx.name')} <span className="text-danger-ink">*</span>
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('booking.namePh')}
                autoComplete="name"
                className={inputClass}
                aria-invalid={Boolean(errors.name)}
              />
              {errors.name && <span className="mt-1 block text-[11px] text-danger-ink">{errors.name}</span>}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">
                {t('rx.phone')} <span className="text-danger-ink">*</span>
              </span>
              <input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="08xx xxxx xxxx"
                inputMode="tel"
                autoComplete="tel"
                className={inputClass}
                aria-invalid={Boolean(errors.phone)}
              />
              {errors.phone && <span className="mt-1 block text-[11px] text-danger-ink">{errors.phone}</span>}
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('rx.doctorName')}</span>
            <input
              value={doctorName}
              onChange={(event) => setDoctorName(event.target.value)}
              placeholder={t('rx.doctorPh')}
              className={inputClass}
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('rx.note')} <span className="text-danger-ink">*</span>
            </span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={t('rx.notePh')}
              rows={3}
              className={areaClass}
              aria-invalid={Boolean(errors.note)}
            />
            {errors.note && <span className="mt-1 block text-[11px] text-danger-ink">{errors.note}</span>}
          </label>

          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('rx.photo')} <span className="text-danger-ink">*</span>
            </span>
            {photoUrl ? (
              <div className="overflow-hidden rounded-sm border border-border">
                <img src={photoUrl} alt={t('rx.photo')} className="max-h-[260px] w-full object-contain bg-surface-alt" />
                <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-2">
                  <span className="min-w-0 truncate text-[11px] text-muted">{photoName}</span>
                  <label className="shrink-0 cursor-pointer text-[11px] font-medium text-brand hover:text-brand-hover">
                    {t('rx.photo')}
                    <input type="file" accept="image/*" capture="environment" onChange={pickPhoto} className="hidden" />
                  </label>
                </div>
              </div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-sm border border-dashed border-border bg-surface-alt px-4 py-7 text-center hover:bg-sand">
                <Camera size={20} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                <span className="text-[12px] font-medium text-ink">{t('rx.photo')}</span>
                <span className="text-[10px] text-muted">{t('rx.photoHint')}</span>
                <input type="file" accept="image/*" capture="environment" onChange={pickPhoto} className="hidden" />
              </label>
            )}
            {errors.photo && <span className="mt-1 block text-[11px] text-danger-ink">{errors.photo}</span>}
            <p className="mt-1.5 flex items-start gap-1.5 text-[10px] leading-relaxed text-muted">
              <ShieldCheck size={11} strokeWidth={1.9} className="mt-0.5 shrink-0" aria-hidden="true" />
              {t('rx.photoPending')}
            </p>
          </div>

          {formError && (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !pickup}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <FileText size={15} strokeWidth={1.9} aria-hidden="true" />
            {t('rx.submit')}
          </button>
        </div>

        <aside className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('rx.summary')}</p>
          <dl className="mt-3 space-y-2.5 text-[12px]">
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted">
                <Pill size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.visit')}
              </dt>
              <dd className="text-right font-medium text-ink">{t('visit.prescription')}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted">
                <Clock size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('rx.nextPickup')}
              </dt>
              <dd className="text-right font-medium text-ink">
                {pickup ? `${formatDateLong(pickup.date, lang)} · ${formatTime(pickup.time, lang)}` : t('rx.slotMissing')}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted">
                <MapPin size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.room')}
              </dt>
              <dd className="text-right font-medium text-ink">{t('rx.room')}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted">
                <FileText size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.doctor')}
              </dt>
              <dd className="max-w-[55%] text-right font-medium text-ink">{doctorName.trim() || DOCTOR.name}</dd>
            </div>
          </dl>
          <p className="mt-4 border-t border-border pt-3 text-[10px] leading-relaxed text-muted">
            {t('booking.ticketNote')}
          </p>
        </aside>
      </form>
    </div>
  );
}
