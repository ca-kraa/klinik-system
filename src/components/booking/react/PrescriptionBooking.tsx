import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps } from 'react';
import { navigate } from 'astro:transitions/client';
import { Camera, Check, Clock, FileText, MapPin, Pill, ScanLine, Trash2, X, ZoomIn } from 'lucide-react';
import Skeleton from '../../ui/react/Skeleton';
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
import { formatRmInput, formatTime } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { useHydrated, useHydratedStore } from '../../../lib/useHydrated';
import { api, createPublicBooking, lookupBookingPatient } from '../../../lib/api';
import { MAX_PRESCRIPTION_BYTES, uploadPrescriptionPhoto } from '../../../lib/image';
import { focusFirstInvalid } from '../../../lib/formFocus';
import Spinner from '../../ui/react/Spinner';

type Field = 'rm' | 'dob' | 'photo';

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

  const [rm, setRm] = useState('');
  const [dob, setDob] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoData, setPhotoData] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoStage, setPhotoStage] = useState<'uploading' | 'saving' | null>(null);
  const [photoProgress, setPhotoProgress] = useState(0);
  const [photoDrag, setPhotoDrag] = useState(false);
  const [photoLightbox, setPhotoLightbox] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState('');
  const [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const pickup = useMemo(() => {
    if (!hydrated) return null;
    const date = nextOpenDate(slots, bookings, 7, settings, 'Resep');
    if (!date) return null;
    const times = availableSlotsOn(slots, bookings, date, settings, 'Resep');
    if (times.length === 0) return null;
    return { date, time: times[0] };
  }, [hydrated, slots, bookings, settings]);

  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  useEffect(() => {
    if (!photoLightbox) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPhotoLightbox(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [photoLightbox]);

  const removePhoto = async () => {
    if (photoBusy) return;
    // Foto resep yang sudah terunggah ke R2 harus dihapus di server juga agar
    // tidak menjadi file yatim. Bila gagal, referensi lokal tidak dihapus.
    if (photoData.startsWith('/api/media/')) {
      setPhotoBusy(true);
      const deleted = await api.deleteMedia(photoData);
      setPhotoBusy(false);
      if (!deleted.ok) {
        setErrors((current) => ({
          ...current,
          photo: deleted.message ?? t('rx.photoUploadError'),
        }));
        return;
      }
    }
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoName('');
    setPhotoUrl('');
    setPhotoData('');
    setPhotoProgress(0);
    setPhotoStage(null);
    setPhotoLightbox(false);
    setErrors((current) => ({ ...current, photo: undefined }));
  };

  const pickPhotoFile = (file?: File | null) => {
    if (!file) return;
    if (file.size > MAX_PRESCRIPTION_BYTES) {
      setErrors((current) => ({ ...current, photo: t('rx.photoTooLarge') }));
      return;
    }
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoName(file.name);
    setPhotoUrl(URL.createObjectURL(file));
    setPhotoData('');
    setPhotoBusy(true);
    setPhotoStage('uploading');
    setPhotoProgress(0);
    setErrors((current) => ({ ...current, photo: undefined }));
    void uploadPrescriptionPhoto(file, {
      onProgress: (percent) => setPhotoProgress(Math.min(88, Math.round(percent * 0.88))),
      onStage: (stage) => {
        setPhotoStage(stage);
        if (stage === 'saving') setPhotoProgress(92);
      },
    })
      .then((prepared) => {
        setPhotoProgress(100);
        setPhotoData(prepared.url);
      })
      .catch((error: { code?: string }) => {
        const code = error?.code;
        setPhotoData('');
        setPhotoUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return '';
        });
        setPhotoName('');
        setErrors((current) => ({
          ...current,
          photo: code === 'image_too_large' ? t('rx.photoTooLarge') : t('rx.photoUploadError'),
        }));
      })
      .finally(() => {
        setPhotoBusy(false);
        setPhotoStage(null);
      });
  };

  const pickPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    pickPhotoFile(file);
  };

  const submit: NonNullable<ComponentProps<'form'>['onSubmit']> = async (event) => {
    event.preventDefault();
    const nextErrors: Partial<Record<Field, string>> = {};
    if (!/^RM-\d{6}-\d{3}$/.test(formatRmInput(rm))) nextErrors.rm = t('rx.errRm');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) nextErrors.dob = t('rx.errDob');
    if (!photoName || !photoData) nextErrors.photo = t('rx.errPhoto');
    if (photoBusy) nextErrors.photo = t('rx.photoBusy');
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length > 0) {
      focusFirstInvalid(formRef.current);
      return;
    }
    if (!pickup) return;

    setBusy(true);
    const lookup = await lookupBookingPatient({
      identifierType: 'rm',
      identifier: formatRmInput(rm),
      dateOfBirth: dob,
    });
    if (!lookup || !('found' in lookup) || !lookup.found || !('token' in lookup) || !lookup.patient) {
      setBusy(false);
      setFormError(
        lookup && 'message' in lookup && lookup.message ? lookup.message : t('rx.lookupFailed'),
      );
      return;
    }
    const input = {
      name: '',
      phone: '',
      rm: lookup.patient.rm,
      patientToken: lookup.token,
      category: 'Resep' as const,
      concern: 'Tebus resep',
      date: pickup.date,
      time: pickup.time,
      website,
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
          <div className="rounded-sm border border-border bg-surface-alt p-3">
            <p className="text-[12px] leading-relaxed text-muted">{t('rx.newPatientBody')}</p>
            <a href="/booking" className="btn btn-secondary btn-sm mt-2">
              {t('rx.newPatientGo')}
            </a>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">
                {t('rx.rm')} <span className="text-danger-ink">*</span>
              </span>
              <input
                value={rm}
                onChange={(event) => {
                  setRm(formatRmInput(event.target.value));
                  setErrors((current) => ({ ...current, rm: undefined }));
                }}
                placeholder={t('rx.rmPh')}
                autoComplete="off"
                maxLength={20}
                className={`${inputClass} font-mono`}
                aria-invalid={Boolean(errors.rm)}
              />
              {errors.rm && <span className="mt-1 block text-[11px] text-danger-ink">{errors.rm}</span>}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">
                {t('rx.dob')} <span className="text-danger-ink">*</span>
              </span>
              <input
                type="date"
                value={dob}
                onChange={(event) => {
                  setDob(event.target.value);
                  setErrors((current) => ({ ...current, dob: undefined }));
                }}
                className={inputClass}
                aria-invalid={Boolean(errors.dob)}
              />
              {errors.dob && <span className="mt-1 block text-[11px] text-danger-ink">{errors.dob}</span>}
            </label>
          </div>

          <div data-invalid={Boolean(errors.photo) || undefined}>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('rx.photo')} <span className="text-danger-ink">*</span>
            </span>
            <input
              ref={photoInputRef}
              id="rx-photo-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              capture="environment"
              onChange={pickPhoto}
              className="hidden"
            />
            {photoUrl ? (
              <div className="anim-fade overflow-hidden rounded-sm border border-border bg-surface">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => !photoBusy && setPhotoLightbox(true)}
                    disabled={photoBusy}
                    aria-label={`Perbesar ${t('rx.photo')}`}
                    className="group relative block w-full cursor-zoom-in disabled:cursor-default"
                  >
                    <img
                      src={photoUrl}
                      alt={t('rx.photo')}
                      className="max-h-[260px] w-full bg-surface-alt object-contain"
                    />
                    {photoBusy && (
                      <span className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                        <span className="upload-scan absolute left-0 right-0 top-0 h-0.5 bg-brand/80" />
                        <span className="upload-scan absolute left-0 right-0 top-0 h-10 bg-white/25" />
                        <span className="absolute inset-0 bg-ink/15" />
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-brand bg-surface text-brand shadow-hairline">
                            <ScanLine size={17} strokeWidth={1.8} />
                          </span>
                        </span>
                      </span>
                    )}
                    {!photoBusy && (
                      <span className="pointer-events-none absolute bottom-2 right-2 inline-flex h-7 w-7 items-center justify-center rounded-sm border border-border bg-surface text-ink opacity-0 transition-opacity group-hover:opacity-100">
                        <ZoomIn size={13} strokeWidth={1.8} aria-hidden="true" />
                      </span>
                    )}
                  </button>
                </div>

                {photoBusy ? (
                  <div className="border-t border-border px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="flex items-center gap-1.5 font-medium">
                        <ScanLine size={12} strokeWidth={1.8} aria-hidden="true" />
                        {photoStage === 'saving' ? t('rx.photoSaving') : t('rx.photoUploading')}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums">{photoProgress}%</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-sm bg-border">
                      <div
                        className="h-full rounded-sm bg-brand transition-[width] duration-300 ease-out"
                        style={{ width: `${Math.max(4, Math.min(100, photoProgress))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="anim-fade flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5">
                    <span className="anim-pop inline-flex items-center gap-1.5 text-[12px] font-semibold text-ok-ink">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-ok-ink bg-ok-bg">
                        <Check size={10} strokeWidth={2.6} aria-hidden="true" />
                      </span>
                      {t('rx.photoUploaded')}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="btn btn-secondary btn-sm"
                      >
                        {t('rx.photoChange')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removePhoto()}
                        className="btn btn-ghost btn-sm text-danger-ink hover:bg-danger-bg"
                      >
                        <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
                        {t('rx.photoRemove')}
                      </button>
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <label
                htmlFor="rx-photo-input"
                onDragOver={(event) => {
                  event.preventDefault();
                  setPhotoDrag(true);
                }}
                onDragLeave={(event) => {
                  event.preventDefault();
                  setPhotoDrag(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setPhotoDrag(false);
                  pickPhotoFile(event.dataTransfer.files?.[0]);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-sm border px-4 py-8 text-center transition-all duration-200 ${
                  photoDrag
                    ? 'scale-[1.01] border-solid border-brand bg-sand'
                    : 'border-dashed border-border bg-surface-alt hover:border-brand/60 hover:bg-sand'
                }`}
              >
                <span
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-sm border transition-colors ${
                    photoDrag ? 'border-brand bg-surface text-brand' : 'border-border bg-surface text-brand'
                  }`}
                >
                  <Camera size={19} strokeWidth={1.7} aria-hidden="true" />
                </span>
                <span className="max-w-[260px] text-[12px] font-medium leading-relaxed text-ink">
                  {t('rx.photoDrop')}
                </span>
              </label>
            )}
            {errors.photo && (
              <span className="anim-fade mt-1 block text-[11px] text-danger-ink">{errors.photo}</span>
            )}
          </div>

          {formError && (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !pickup}
            aria-busy={busy}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            {busy ? <Spinner /> : <FileText size={15} strokeWidth={1.9} aria-hidden="true" />}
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

      {photoLightbox && photoUrl && (
        <div
          className="anim-fade fixed inset-0 z-[80] flex items-center justify-center bg-ink/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('rx.photo')}
          onClick={() => setPhotoLightbox(false)}
        >
          <div className="anim-scale relative max-h-full max-w-[920px]" onClick={(event) => event.stopPropagation()}>
            <img
              src={photoUrl}
              alt={t('rx.photo')}
              className="max-h-[86vh] w-auto max-w-full rounded-sm border border-border bg-surface object-contain"
            />
            <button
              type="button"
              onClick={() => setPhotoLightbox(false)}
              aria-label="Tutup"
              className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-border bg-surface text-ink transition-colors hover:bg-sand absolute right-2 top-2"
            >
              <X size={16} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
