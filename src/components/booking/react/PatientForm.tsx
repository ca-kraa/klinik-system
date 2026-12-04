import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import Segmented from '../../ui/react/Segmented';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import BookingSteps from './BookingSteps';
import {
  $bookings,
  $slotDraft,
  createBooking,
  findPatientByRm,
  searchPatients,
} from '../../../stores/clinic';
import { DOCTOR, dayKeyOfIso, type Booking, type Patient, type VisitCategory } from '../../../stores/seed';
import { $settings, timeSlotsOf } from '../../../stores/settings';
import { formatDateLong, isBookable } from '../../../lib/date';
import { categoryKey, useI18n, type TranslationKey } from '../../../lib/i18n';
import { digitsOnly, formatTime, maskBirthDate, maskName, maskPhone } from '../../../lib/format';
import { createPublicBooking } from '../../../lib/api';

type PatientMode = 'new' | 'existing';

interface FormState {
  name: string;
  phone: string;
  category: VisitCategory;
  concern: string;
}

const BLANK: FormState = { name: '', phone: '', category: 'Kulit', concern: '' };

type Errors = Partial<Record<'name' | 'phone' | 'rm' | 'concern' | 'form', string>>;

function RequiredMark() {
  return (
    <span className="ml-0.5 text-danger-ink" aria-hidden="true">
      *
    </span>
  );
}

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

interface Slot {
  date: string;
  time: string;
}

export default function PatientForm() {
  const { lang, t } = useI18n();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<PatientMode>('new');
  const [rm, setRm] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [matched, setMatched] = useState<Patient | null>(null);
  const [website, setWebsite] = useState('');
  const [form, setForm] = useState<FormState>(BLANK);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const date = params.get('date');
    const time = params.get('time');
    const draft = $slotDraft.get();
    const settings = $settings.get();
    const slotTimes = timeSlotsOf(settings);
    const fromUrl =
      date && time && slotTimes.includes(time) && isBookable(date, settings.closedDays) ? { date, time } : null;
    setSlot(
      fromUrl ??
        (draft && isBookable(draft.date, settings.closedDays) && slotTimes.includes(draft.time) ? draft : null),
    );
    setReady(true);
  }, []);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const switchMode = (next: string) => {
    setMode(next === 'existing' ? 'existing' : 'new');
    setErrors({});
    setRm('');
    setPatientQuery('');
    setMatched(null);
  };

  /** Pilih pasien lama dari hasil pencarian: No. RM langsung terisi otomatis. */
  const choosePatient = (patient: Patient) => {
    setMatched(patient);
    setRm(patient.rm);
    setPatientQuery('');
    setErrors((current) => ({ ...current, rm: undefined }));
  };

  const patientResults =
    patientQuery.trim().length >= 2 ? searchPatients(patientQuery).slice(0, 5) : [];

  /** No. RM langsung mencari master pasien; hasilnya ditampilkan tersensor. */
  const lookupRm = (value: string) => {
    const next = value.toUpperCase();
    setRm(next);
    setErrors((current) => ({ ...current, rm: undefined }));
    setMatched(next.trim().length >= 4 ? findPatientByRm(next) ?? null : null);
  };

  const validate = (): boolean => {
    const next: Errors = {};
    if (mode === 'new') {
      if (form.name.trim().length < 3) next.name = t('booking.errName');
      if (!/^\d{9,13}$/.test(form.phone.trim())) next.phone = t('booking.errPhone');
    } else if (!rm.trim()) {
      next.rm = t('booking.errRm');
    } else if (!matched) {
      next.rm = t('booking.rmNotFound');
    }
    if (!form.concern.trim()) next.concern = t('booking.errConcern');
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!slot || !validate()) return;
    setSubmitting(true);
    const existing = mode === 'existing' ? matched : null;
    const input = {
      name: existing ? existing.name : form.name,
      phone: existing ? existing.phone : form.phone,
      rm: existing?.rm,
      category: form.category,
      concern: form.concern,
      date: slot.date,
      time: slot.time,
      website,
    };

    // Server publik memvalidasi slot & menyimpan booking; fallback lokal hanya
    // saat backend tidak tersedia (mode demo statis).
    const remote = await createPublicBooking(input);
    if (remote && !remote.ok) {
      setSubmitting(false);
      setErrors({ form: remote.message ?? t('booking.errServer') });
      return;
    }

    let booking: Booking;
    if (remote?.ok) {
      booking = remote.booking;
      $bookings.set([...$bookings.get().filter((row) => row.code !== booking.code), booking]);
    } else {
      booking = createBooking({
        ...input,
        day: dayKeyOfIso(slot.date) ?? 'week',
        online: true,
        profileIncomplete: !existing,
      });
    }
    $slotDraft.set(null);
    window.location.href = `/booking/tiket?code=${booking.code}`;
  };

  if (!ready) {
    return (
      <SkeletonScreen label={t('common.loading')}>
        <div className="space-y-6">
          <div className="space-y-3">
            <Skeleton className="h-3 w-36" />
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-3 w-full max-w-[420px]" />
            <Skeleton className="h-2 w-full max-w-[320px]" />
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-3 rounded-md border border-border bg-surface p-4 sm:p-5">
              {[0, 1, 2, 3, 4].map((item) => (
                <Skeleton key={item} className="h-10 w-full" />
              ))}
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-10 w-40" />
            </div>
            <div className="space-y-3 rounded-md border border-border bg-surface-alt p-4">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-24 w-full" />
            </div>
          </div>
        </div>
      </SkeletonScreen>
    );
  }

  if (!slot) {
    return (
      <div className="anim-fade-up rounded-md border border-border bg-surface p-6 shadow-hairline">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('booking.eyebrow')}</p>
        <h1 className="mt-2 text-[22px] font-semibold text-ink">{t('booking.missing')}</h1>
        <p className="mt-2 max-w-[440px] text-[13px] leading-relaxed text-muted">{t('booking.missingBody')}</p>
        <a
          href="/booking"
          className="tap mt-5 inline-flex h-10 items-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
        >
          {t('booking.startOver')}
          <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </a>
      </div>
    );
  }

  const rmMissing = mode === 'existing' && rm.trim().length >= 5 && !matched;

  return (
    <div className="space-y-6">
      <header className="anim-fade-up">
        <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
          {t('booking.eyebrow')}
        </p>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight text-ink sm:text-[34px]">{t('booking.formTitle')}</h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-muted">{t('booking.formLead')}</p>
        <div className="mt-5 max-w-[520px]">
          <BookingSteps current={2} />
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form onSubmit={submit} className="anim-fade-up anim-delay-1 space-y-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
          <input
            type="text"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
          />
          <p className="text-[10px] text-muted">
            <span className="text-danger-ink">*</span> {t('booking.requiredHint')}
          </p>
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.mode')}</span>
            <Segmented
              ariaLabel={t('booking.mode')}
              value={mode}
              onChange={switchMode}
              options={[
                { value: 'new', label: t('booking.modeNew') },
                { value: 'existing', label: t('booking.modeExisting') },
              ]}
              className="w-full"
            />
          </div>

          {mode === 'new' ? (
            <>
              <p className="flex items-start gap-2 rounded-sm border border-border bg-surface-alt p-2.5 text-[11px] leading-relaxed text-muted">
                <ShieldCheck size={13} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
                {t('booking.newLead')}
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-ink">
                    {t('booking.name')} <RequiredMark />
                  </span>
                  <input
                    value={form.name}
                    onChange={(event) => update('name', event.target.value)}
                    placeholder={t('booking.namePh')}
                    className={inputClass}
                  />
                  {errors.name && <span className="mt-1 block text-[11px] text-danger-ink">{errors.name}</span>}
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-ink">
                    {t('booking.phone')} <RequiredMark />
                  </span>
                  <input
                    value={form.phone}
                    onChange={(event) => update('phone', digitsOnly(event.target.value))}
                    placeholder="0812xxxxxxx"
                    inputMode="tel"
                    maxLength={13}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                  {errors.phone && <span className="mt-1 block text-[11px] text-danger-ink">{errors.phone}</span>}
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-sm border border-border bg-surface-alt p-3">
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-ink">
                    {t('booking.searchPatient')}
                  </span>
                  <input
                    value={patientQuery}
                    onChange={(event) => setPatientQuery(event.target.value)}
                    placeholder={t('booking.searchPatientPh')}
                    autoComplete="off"
                    className={inputClass}
                  />
                </label>
                {patientResults.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {patientResults.map((patient) => (
                      <li key={patient.rm}>
                        <button
                          type="button"
                          onClick={() => choosePatient(patient)}
                          className="flex w-full items-center justify-between gap-2 rounded-sm border border-border bg-surface px-2.5 py-2 text-left hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[12px] text-ink">{maskName(patient.name)}</span>
                            <span className="block font-mono text-[11px] tabular-nums text-muted">
                              {patient.rm} · {maskPhone(patient.phone)}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-brand">
                            {t('booking.usePatient')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-1 text-[10px] leading-relaxed text-muted">
                  {t('booking.searchHint')}
                </p>
              </div>

              <label className="block">
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  {t('booking.rm')} <RequiredMark />
                </span>
                <input
                  value={rm}
                  onChange={(event) => lookupRm(event.target.value)}
                  placeholder={t('booking.rmPh')}
                  autoComplete="off"
                  className={`${inputClass} font-mono uppercase tabular-nums`}
                />
                <span className="mt-1 block text-[11px] leading-relaxed text-muted">{t('booking.rmHint')}</span>
                {errors.rm && <span className="mt-1 block text-[11px] text-danger-ink">{errors.rm}</span>}
              </label>

              {matched ? (
                <div className="rounded-md border border-border bg-surface-alt p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ok-ink">
                    <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
                    {t('booking.rmFound')}
                  </p>
                  <dl className="mt-2 grid gap-2 text-[11px] sm:grid-cols-2">
                    <div>
                      <dt className="text-muted">{t('booking.rm')}</dt>
                      <dd className="font-mono tabular-nums text-ink">{matched.rm}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('booking.name')}</dt>
                      <dd className="text-ink">{maskName(matched.name)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('booking.phone')}</dt>
                      <dd className="font-mono tabular-nums text-ink">{maskPhone(matched.phone)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('booking.dob')}</dt>
                      <dd className="font-mono tabular-nums text-ink">{maskBirthDate(matched.birthDate)}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-[10px] leading-relaxed text-muted">{t('booking.maskedNote')}</p>
                </div>
              ) : (
                rmMissing && <p className="text-[11px] text-danger-ink">{t('booking.rmNotFound')}</p>
              )}
            </>
          )}

          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.visitType')}</span>
            <Segmented
              ariaLabel={t('booking.visitType')}
              value={form.category}
              onChange={(value) => update('category', value as VisitCategory)}
              options={[
                { value: 'Kulit', label: t('visit.skin') },
                { value: 'Kelamin', label: t('visit.private') },
                { value: 'Estetika', label: t('visit.aesthetic') },
              ]}
              className="w-full"
            />
          </div>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('booking.concern')} <RequiredMark />
            </span>
            <textarea
              rows={3}
              value={form.concern}
              onChange={(event) => update('concern', event.target.value)}
              placeholder={t('booking.concernPh')}
              className="w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
            {errors.concern && <span className="mt-1 block text-[11px] text-danger-ink">{errors.concern}</span>}
          </label>

          <p className="text-[11px] leading-relaxed text-muted">
            {mode === 'new' ? t('booking.verifyNote') : t('booking.note')}
          </p>

          {errors.form && (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
              {errors.form}
            </p>
          )}

          <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row">
            <a
              href={`/booking?date=${slot.date}`}
              className="tap inline-flex h-10 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
            >
              <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" />
              {t('common.back')}
            </a>
            <button
              type="submit"
              disabled={submitting}
              className="tap inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {t('booking.submit')}
              <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </form>

        <aside className="anim-fade-up anim-delay-2 h-fit rounded-md border border-border bg-surface-alt p-4 lg:sticky lg:top-20">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('booking.summary')}</p>
          <p className="mt-1 text-[14px] font-medium text-ink">{DOCTOR.name}</p>
          <p className="text-[12px] text-muted">{DOCTOR.title}</p>

          <dl className="mt-3 space-y-2 border-t border-border pt-3 text-[12px]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.mode')}</dt>
              <dd className="text-right text-ink">{mode === 'new' ? t('booking.modeNew') : t('booking.modeExisting')}</dd>
            </div>
            {mode === 'existing' && matched && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted">{t('booking.rm')}</dt>
                <dd className="font-mono tabular-nums text-ink">{matched.rm}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.date')}</dt>
              <dd className="text-right font-mono tabular-nums text-ink">{formatDateLong(slot.date, lang)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.time')}</dt>
              <dd className="font-mono tabular-nums text-ink">{formatTime(slot.time, lang)} WIB</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.visitType')}</dt>
              <dd className="text-right text-ink">{t(categoryKey(form.category) as TranslationKey)}</dd>
            </div>
          </dl>

          <p className="mt-3 flex items-start gap-2 rounded-sm border border-border bg-surface p-2.5 text-[11px] leading-relaxed text-muted">
            <ShieldCheck size={13} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
            {t('booking.privacyBody')}
          </p>
        </aside>
      </div>
    </div>
  );
}
