import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps } from 'react';
import { navigate } from 'astro:transitions/client';
import { Camera, Clock, FileText, MapPin, Pill } from 'lucide-react';
import Skeleton from '../../ui/react/Skeleton';
import PhoneInput from '../../forms/PhoneInput';
import {
  $bookings,
  $slots,
  availableSlotsOn,
  createBooking,
  nextOpenDate,
} from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import { dayKeyOfIso, type Booking } from '../../../stores/seed';
import { formatDateLong } from '../../../lib/date';
import { formatTime } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { useHydrated, useHydratedStore } from '../../../lib/useHydrated';
import { createPublicBooking } from '../../../lib/api';
import { preparePrescriptionPhoto } from '../../../lib/image';
import { focusFirstInvalid } from '../../../lib/formFocus';

type Field = 'name' | 'phone' | 'photo';

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

export default function PrescriptionBooking() {
  const { lang, t } = useI18n();
  // Slot pengambilan dihitung dari tanggal perangkat, jadi baru ditampilkan
  // setelah hidrasi (HTML server memakai nilai awal store).
  const hydrated = useHydrated();
  const bookings = useHydratedStore($bookings);
  const slots = useHydratedStore($slots);
  const settings = useHydratedStore($settings);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneValid, setPhoneValid] = useState(false);
  const [photoName, setPhotoName] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoData, setPhotoData] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const pickup = useMemo(() => {
    if (!hydrated) return null;
    const date = nextOpenDate(slots, bookings, 7, settings);
    if (!date) return null;
    const times = availableSlotsOn(slots, bookings, date, settings);
    if (times.length === 0) return null;
    return { date, time: times[0] };
  }, [hydrated, slots, bookings, settings]);

  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  const pickPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setPhotoName('');
      setPhotoData('');
      setErrors((current) => ({ ...current, photo: t('rx.photoTooLarge') }));
      return;
    }
    setPhotoName(file.name);
    setPhotoUrl(URL.createObjectURL(file));
    setPhotoData('');
    setPhotoBusy(true);
    setErrors((current) => ({ ...current, photo: undefined }));
    // WebP + ImgBB; bila layanan belum dikonfigurasi, helper mengembalikan
    // data URL lokal sehingga booking resep tetap bisa dikirim.
    void preparePrescriptionPhoto(file)
      .then((prepared) => setPhotoData(prepared.url))
      .finally(() => setPhotoBusy(false));
  };

  const submit: NonNullable<ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    const nextErrors: Partial<Record<Field, string>> = {};
    if (name.trim().length < 3) nextErrors.name = t('rx.errName');
    if (!phoneValid) nextErrors.phone = t('phone.invalid');
    if (!photoName || !photoData) nextErrors.photo = t('rx.errPhoto');
    if (photoBusy) nextErrors.photo = 'Foto sedang diunggah, tunggu sebentar.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) {
      focusFirstInvalid(formRef.current);
      return;
    }
    if (!pickup) return;

    setBusy(true);
    const input = {
      name: name.trim(),
      phone,
      category: 'Resep' as const,
      concern: 'Tebus resep',
      date: pickup.date,
      time: pickup.time,
      website,
      skipPatient: true,
      prescription: { photoName, photo: photoData },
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
        profileIncomplete: false,
        skipPatient: true,
      });
    }
    void navigate(`/booking/tiket/${encodeURIComponent(booking.publicId ?? booking.code)}`);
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

      <form
        ref={formRef}
        onSubmit={submit}
        noValidate
        className="mt-6 grid gap-5 lg:grid-cols-[1.35fr_0.9fr] lg:items-start"
      >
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
                maxLength={80}
                className={inputClass}
                aria-invalid={Boolean(errors.name)}
              />
              {errors.name && <span className="mt-1 block text-[11px] text-danger-ink">{errors.name}</span>}
            </label>
            <PhoneInput
              name="rx-phone"
              label={t('rx.phone')}
              required
              value={phone || null}
              onChange={(value, meta) => {
                setPhone(value ?? '');
                setPhoneValid(meta.isValid);
                setErrors((current) => ({ ...current, phone: undefined }));
              }}
              error={errors.phone}
            />
          </div>

          <div data-invalid={Boolean(errors.photo) || undefined}>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('rx.photo')} <span className="text-danger-ink">*</span>
            </span>
            {photoUrl ? (
              <div className="overflow-hidden rounded-sm border border-border">
                <img src={photoUrl} alt={t('rx.photo')} className="max-h-[260px] w-full object-contain bg-surface-alt" />
                <div className="flex items-center justify-between gap-2 border-t border-border px-2.5 py-2">
                  <span className="min-w-0 truncate text-[11px] text-muted">
                    {photoName}
                  </span>
                  <label className="inline-flex min-h-9 shrink-0 cursor-pointer items-center px-1 text-[11px] font-medium text-brand hover:text-brand-hover">
                    {t('rx.photo')}
                    <input type="file" accept="image/*" capture="environment" onChange={pickPhoto} className="hidden" />
                  </label>
                </div>
              </div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-sm border border-dashed border-border bg-surface-alt px-4 py-7 text-center hover:bg-sand">
                <Camera size={20} strokeWidth={1.7} className="text-brand" aria-hidden="true" />
                <span className="text-[12px] font-medium text-ink">{t('rx.photo')}</span>
                <input type="file" accept="image/*" capture="environment" onChange={pickPhoto} className="hidden" />
              </label>
            )}
            {errors.photo && <span className="mt-1 block text-[11px] text-danger-ink">{errors.photo}</span>}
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
                {!hydrated ? (
                  <Skeleton className="ml-auto h-4 w-32" />
                ) : pickup ? (
                  `${formatDateLong(pickup.date, lang)} · ${formatTime(pickup.time, lang)}`
                ) : (
                  t('rx.slotMissing')
                )}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="flex items-center gap-1.5 text-muted">
                <MapPin size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.room')}
              </dt>
              <dd className="text-right font-medium text-ink">{t('rx.room')}</dd>
            </div>
          </dl>
        </aside>
      </form>
    </div>
  );
}
