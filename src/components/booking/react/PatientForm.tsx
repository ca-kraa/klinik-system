import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import Segmented from '../../ui/react/Segmented';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import BookingSteps from './BookingSteps';
import { $slotDraft, createBooking } from '../../../stores/clinic';
import { DOCTOR, TIME_SLOTS, dayKeyOfIso, type Booking, type VisitCategory } from '../../../stores/seed';
import { formatDateLong, isBookable, todayIso } from '../../../lib/date';
import { categoryKey, useI18n, type TranslationKey } from '../../../lib/i18n';
import { formatTime } from '../../../lib/format';

interface FormState {
  name: string;
  phone: string;
  dob: string;
  nik: string;
  category: VisitCategory;
  concern: string;
}

const BLANK: FormState = { name: '', phone: '', dob: '', nik: '', category: 'Kulit', concern: '' };

type Errors = Partial<Record<keyof FormState, string>>;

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
  const [form, setForm] = useState<FormState>(BLANK);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const date = params.get('date');
    const time = params.get('time');
    const draft = $slotDraft.get();
    const fromUrl = date && time && TIME_SLOTS.includes(time) && isBookable(date) ? { date, time } : null;
    setSlot(fromUrl ?? (draft && isBookable(draft.date) && TIME_SLOTS.includes(draft.time) ? draft : null));
    setReady(true);
  }, []);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const validate = (): boolean => {
    const next: Errors = {};
    if (form.name.trim().length < 3) next.name = t('booking.errName');
    if (!/^[0-9+\s-]{9,18}$/.test(form.phone.trim())) next.phone = t('booking.errPhone');
    if (!form.dob) next.dob = t('booking.errDob');
    if (!/^\d{16}$/.test(form.nik.trim())) next.nik = t('booking.errNik');
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!slot || !validate()) return;
    setSubmitting(true);
    const booking: Booking = createBooking({
      ...form,
      date: slot.date,
      day: dayKeyOfIso(slot.date) ?? 'week',
      time: slot.time,
      online: true,
    });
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
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.name')}</span>
            <input
              value={form.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder={t('booking.namePh')}
              className={inputClass}
            />
            {errors.name && <span className="mt-1 block text-[11px] text-danger-ink">{errors.name}</span>}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.phone')}</span>
            <input
              value={form.phone}
              onChange={(event) => update('phone', event.target.value)}
              placeholder="0812xxxxxxx"
              inputMode="tel"
              className={`${inputClass} font-mono tabular-nums`}
            />
            {errors.phone && <span className="mt-1 block text-[11px] text-danger-ink">{errors.phone}</span>}
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.dob')}</span>
              <input
                type="date"
                max={todayIso()}
                value={form.dob}
                onChange={(event) => update('dob', event.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
              {errors.dob && <span className="mt-1 block text-[11px] text-danger-ink">{errors.dob}</span>}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.nik')}</span>
              <input
                value={form.nik}
                onChange={(event) => update('nik', event.target.value.replace(/\D/g, '').slice(0, 16))}
                placeholder={t('booking.nikPh')}
                inputMode="numeric"
                className={`${inputClass} font-mono tabular-nums`}
              />
              {errors.nik && <span className="mt-1 block text-[11px] text-danger-ink">{errors.nik}</span>}
            </label>
          </div>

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
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.concern')}</span>
            <textarea
              rows={3}
              value={form.concern}
              onChange={(event) => update('concern', event.target.value)}
              placeholder={t('booking.concernPh')}
              className="w-full rounded-sm border border-border bg-surface p-3 text-sm leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </label>

          <p className="text-[11px] leading-relaxed text-muted">{t('booking.note')}</p>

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
              <dt className="text-muted">{t('booking.date')}</dt>
              <dd className="text-right font-mono tabular-nums text-ink">{formatDateLong(slot.date, lang)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.time')}</dt>
              <dd className="font-mono tabular-nums text-ink">{formatTime(slot.time, lang)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.room')}</dt>
              <dd className="font-mono tabular-nums text-ink">{DOCTOR.room}</dd>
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
