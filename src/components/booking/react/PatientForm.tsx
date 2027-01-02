import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { navigate } from 'astro:transitions/client';
import { ArrowLeft, ArrowRight, MessageCircle, RotateCw, Search, ShieldCheck } from 'lucide-react';
import Segmented from '../../ui/react/Segmented';
import DateField from '../../ui/react/DateField';
import PhoneInput from '../../forms/PhoneInput';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import BookingSteps from './BookingSteps';
import { $bookings, $slotDraft, $slots, availableSlotsOn, createBooking, nextOpenDate } from '../../../stores/clinic';
import { CLINIC, DOCTOR, dayKeyOfIso, type Booking, type VisitCategory } from '../../../stores/seed';
import { $settings, consultationSlotsOn } from '../../../stores/settings';
import {
  formatDateLong,
  isBookable,
  isWithinBookingWindow,
  todayIso,
} from '../../../lib/date';
import { categoryKey, useI18n, type TranslationKey } from '../../../lib/i18n';
import { formatRmInput, formatTime } from '../../../lib/format';
import { focusFirstInvalid } from '../../../lib/formFocus';
import Spinner from '../../ui/react/Spinner';
import {
  createPublicBooking,
  fetchPublicServices,
  lookupBookingPatient,
  type PatientLookupType,
  type PublicService,
} from '../../../lib/api';
import { buildWhatsAppTemplateUrl } from '../../../lib/whatsapp';

type PatientMode = 'new' | 'existing';

interface FormState {
  name: string;
  phone: string;
  category: VisitCategory;
  concern: string;
}

const BLANK: FormState = { name: '', phone: '', category: 'Kulit', concern: '' };

type Errors = Partial<
  Record<'name' | 'phone' | 'concern' | 'form' | 'lookup' | 'dob', string>
>;

interface MatchedPatient {
  rm: string;
  name: string;
  phone: string;
  birthDate: string;
  memberNo?: string | null;
  token: string;
}

function RequiredMark() {
  return (
    <span className="ml-0.5 text-danger-ink" aria-hidden="true">
      *
    </span>
  );
}

const inputClass =
  'h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

const primaryButton = 'btn btn-primary';

const isValidDob = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  value <= todayIso() &&
  Number(value.slice(0, 4)) >= 1906;

interface Slot {
  date: string;
  time: string;
}


const useMobilePicker = (): boolean => {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px), (pointer: coarse)');
    const sync = () => setMobile(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return mobile;
};

export default function PatientForm() {
  const { lang, t } = useI18n();
  const mobilePicker = useMobilePicker();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<PatientMode>('new');
  const [lookupType, setLookupType] = useState<PatientLookupType>('phone');
  const [identifier, setIdentifier] = useState('');
  const [phoneValid, setPhoneValid] = useState(false);
  const [dob, setDob] = useState('');
  const [step, setStep] = useState<'idle' | 'dob' | 'verified'>('idle');
  const [matched, setMatched] = useState<MatchedPatient | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [needsRelookup, setNeedsRelookup] = useState(false);
  const [website, setWebsite] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileError, setTurnstileError] = useState('');
  const [captchaOpen, setCaptchaOpen] = useState(false);
  const [modalMounted, setModalMounted] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const turnstileRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<FormState>(BLANK);
  const [phoneValidNew, setPhoneValidNew] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [services, setServices] = useState<PublicService[]>([]);
  const [serviceId, setServiceId] = useState('');
  const [servicesReady, setServicesReady] = useState(false);
  const lookupSeq = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!captchaOpen || !modalMounted) return;
    setTurnstileToken('');
    setTurnstileError('');
    const container = turnstileRef.current;
    if (container) container.innerHTML = '';
    const siteKey =
      (import.meta.env.PUBLIC_TURNSTILE_SITE_KEY as string | undefined)?.trim() ||
      '0x4AAAAAAHMS8-1R0Y2yl2hc';
    const renderWidget = () => {
      const turnstile = (window as unknown as { turnstile?: any }).turnstile;
      if (!turnstile || !turnstileRef.current) return;
      try {
        turnstile.reset(turnstileRef.current);
      } catch {
        // container may not have a widget yet
      }
      turnstileRef.current.innerHTML = '';
      turnstile.render(turnstileRef.current, {
        sitekey: siteKey,
        action: 'booking',
        theme: 'light',
        callback: (token: string) => {
          setTurnstileToken(token);
          setTurnstileError('');
        },
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => {
          setTurnstileToken('');
          setTurnstileError(t('booking.turnstileFailed'));
        },
      });
    };
    if ((window as unknown as { turnstile?: any }).turnstile) {
      renderWidget();
    } else {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = renderWidget;
      document.head.appendChild(script);
    }
    return () => {
      if (turnstileRef.current) turnstileRef.current.innerHTML = '';
    };
  }, [captchaOpen, modalMounted]);

  useEffect(() => {
    if (captchaOpen) {
      setModalMounted(true);
      document.body.style.overflow = 'hidden';
      const frame = requestAnimationFrame(() => setModalVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    if (!modalMounted) return;
    setModalVisible(false);
    const timer = window.setTimeout(() => {
      setModalMounted(false);
      document.body.style.overflow = '';
    }, 200);
    return () => window.clearTimeout(timer);
  }, [captchaOpen, modalMounted]);

  useEffect(() => () => {
    document.body.style.overflow = '';
  }, []);

  useEffect(() => {
    if (!modalMounted) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCaptchaOpen(false);
        setTurnstileToken('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalMounted]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const date = params.get('date');
    const time = params.get('time');
    const draft = $slotDraft.get();
    const settings = $settings.get();
    const today = todayIso(settings.timezone);
    const therapistUrl = params.get('handledBy') === 'therapist';
    const fromUrl =
      date &&
      time &&
      (therapistUrl || consultationSlotsOn(settings, date).includes(time)) &&
      isBookable(date, settings.closedDays, settings.holidays, settings.timezone) &&
      isWithinBookingWindow(date, today)
        ? { date, time }
        : null;
    const paramService = params.get('service') ?? draft?.serviceId ?? '';
    const paramMode = params.get('mode');
    if (paramMode === 'new' || paramMode === 'queue') {
      setMode(paramMode === 'new' ? 'new' : 'existing');
    }
    setServiceId(paramService);
    setSlot(
      fromUrl ??
        (draft &&
        isBookable(draft.date, settings.closedDays, settings.holidays, settings.timezone) &&
        isWithinBookingWindow(draft.date, today) &&
        (draft.handledBy === 'therapist'
          ? true
          : consultationSlotsOn(settings, draft.date).includes(draft.time))
          ? draft
          : null),
    );
    setReady(true);
    let cancelled = false;
    void fetchPublicServices()
      .then((list) => {
        if (cancelled) return;
        setServices(list);
        const found = list.find((service) => service.id === paramService) ?? null;
        if (found?.handledBy === 'doctor' && !fromUrl && !draft) {
          const currentSettings = $settings.get();
          const currentSlots = $slots.get();
          const currentBookings = $bookings.get();
          const todayIsoValue = todayIso(currentSettings.timezone);
          const nextDate =
            nextOpenDate(currentSlots, currentBookings, 7, currentSettings, 'Kulit') ??
            todayIsoValue;
          const times = availableSlotsOn(
            currentSlots,
            currentBookings,
            nextDate,
            currentSettings,
            'Kulit',
          );
          if (times.length > 0) setSlot({ date: nextDate, time: times[0] });
        }
      })
      .finally(() => {
        if (!cancelled) setServicesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedService = services.find((service) => service.id === serviceId) ?? null;
  const handledBy = selectedService?.handledBy ?? null;

  useEffect(() => {
    if (!servicesReady) return;
    if (handledBy !== 'doctor') return;
    if (slot) return;
    setSlot({ date: '', time: '' });
  }, [servicesReady, handledBy, slot]);
  const waPhone = (() => {
    let digits = String($settings.get().whatsapp ?? '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
    return digits ? `+${digits}` : '';
  })();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const patientTypeLabel =
    mode === 'new'
      ? handledBy === 'therapist'
        ? t('booking.modeNewMember')
        : t('booking.modeNewPatient')
      : handledBy === 'therapist'
        ? t('booking.modeExistingMember')
        : t('booking.modeExistingPatient');
  const waMessage = handledBy === 'doctor'
    ? t('booking.doctorBookingWaMessage', {
        clinic: CLINIC.name,
        service: selectedService?.name ?? '',
        patientType: patientTypeLabel,
        name: mode === 'existing' && matched ? matched.name : form.name,
        phone: mode === 'existing' && matched ? matched.phone : form.phone,
        concern: form.concern.trim() || '-',
      })
    : `${t('booking.waConfirmMessage', {
        clinic: CLINIC.name,
        service: selectedService?.name ?? '',
        name: mode === 'existing' && matched ? matched.name : form.name,
        phone: mode === 'existing' && matched ? matched.phone : form.phone,
      })}${origin ? `

${origin}/booking` : ''}`;
  const waUrl = waPhone ? buildWhatsAppTemplateUrl(waPhone, waMessage) : null;

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const resetLookup = () => {
    lookupSeq.current += 1;
    setIdentifier('');
    setPhoneValid(false);
    setDob('');
    setStep('idle');
    setMatched(null);
    setLookingUp(false);
    setNeedsRelookup(false);
  };

  const switchMode = (next: string) => {
    setMode(next === 'existing' ? 'existing' : 'new');
    setErrors({});
    resetLookup();
  };

  const lookupTypeOf = (value: string): PatientLookupType =>
    value === 'nik' ? 'nik' : value === 'rm' ? 'rm' : 'phone';

  const switchLookupType = (next: string) => {
    setLookupType(lookupTypeOf(next));
    resetLookup();
    setErrors({});
  };

  const identifierValid =
    lookupType === 'phone'
      ? phoneValid
      : lookupType === 'nik'
        ? /^\d{16}$/.test(identifier.trim())
        : /^RM-\d{6}-\d{3}$/.test(formatRmInput(identifier));

  const identifierError = () =>
    lookupType === 'phone'
      ? t('booking.lookupPhoneInvalid')
      : lookupType === 'nik'
        ? t('booking.lookupNikInvalid')
        : t('booking.lookupRmInvalid');

  const runLookup = async () => {
    setErrors((current) => ({ ...current, lookup: undefined, dob: undefined }));
    if (!identifierValid) {
      setErrors((current) => ({ ...current, lookup: identifierError() }));
      focusFirstInvalid(formRef.current);
      return;
    }
    if (dob && !isValidDob(dob)) {
      setErrors((current) => ({ ...current, dob: t('booking.lookupDobInvalid') }));
      focusFirstInvalid(formRef.current);
      return;
    }
    setLookingUp(true);
    const seq = lookupSeq.current + 1;
    lookupSeq.current = seq;
    try {
      const result = await lookupBookingPatient({
        identifierType: lookupType,
        identifier:
          lookupType === 'rm' ? formatRmInput(identifier) : identifier.trim(),
        dateOfBirth: dob || undefined,
      });
      
      if (lookupSeq.current !== seq) return;
      if (result && 'requiresDob' in result) {
        setMatched(null);
        setStep('dob');
        return;
      }
      if (result?.found && 'patient' in result && 'token' in result) {
        setMatched({ ...result.patient, token: result.token });
        setStep('verified');
        return;
      }
      setMatched(null);
      setStep('idle');
      setErrors((current) => ({
        ...current,
        lookup: result
          ? (result.message ?? t('booking.lookupFailed'))
          : t('booking.lookupUnavailable'),
      }));
    } catch {
      if (lookupSeq.current !== seq) return;
      setMatched(null);
      setStep('idle');
      setErrors((current) => ({ ...current, lookup: t('booking.lookupUnavailable') }));
    } finally {
      if (lookupSeq.current === seq) setLookingUp(false);
    }
  };

  const startLookup = () => {
    setNeedsRelookup(false);
    setErrors((current) => ({ ...current, lookup: undefined, dob: undefined, form: undefined }));
    if (!identifierValid) {
      setErrors((current) => ({ ...current, lookup: identifierError() }));
      focusFirstInvalid(formRef.current);
      return;
    }
    
    
    
    if (lookupType === 'rm' && !dob) {
      setStep('dob');
      return;
    }
    if (dob && !isValidDob(dob)) {
      setErrors((current) => ({ ...current, dob: t('booking.lookupDobInvalid') }));
      focusFirstInvalid(formRef.current);
      return;
    }
    void runLookup();
  };

  const validate = (): boolean => {
    const next: Errors = {};
    if (mode === 'new') {
      if (form.name.trim().length < 3) next.name = t('booking.errName');
      if (!phoneValidNew) next.phone = t('phone.invalid');
    } else if (!matched) {
      next.lookup = t('booking.lookupFailed');
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const doSubmit = async (captchaToken: string) => {
    if (!slot) return;
    if (!validate()) {
      focusFirstInvalid(formRef.current);
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'existing' && matched) {
        const remote = await createPublicBooking({
          name: '',
          phone: '',
          patientToken: matched.token,
          category: form.category,
          concern: form.concern,
          serviceId: selectedService?.id,
          serviceName: selectedService?.name,
          handledBy: handledBy ?? undefined,
          date: slot.date,
          time: slot.time,
          website,
          turnstileToken: captchaToken,
        });
        if (!remote || !remote.ok) {
          if (remote?.code === 'lookup_expired' || remote?.code === 'verification_required') {
            setMatched(null);
            setStep('idle');
            setDob('');
            setNeedsRelookup(true);
          }
          setErrors({
            form: remote?.message ?? t('booking.lookupUnavailable'),
          });
          return;
        }
        const booking = remote.booking;
        $bookings.set([...$bookings.get().filter((row) => row.code !== booking.code), booking]);
        $slotDraft.set(null);
        void navigate(`/booking/tiket/${encodeURIComponent(booking.publicId ?? booking.code)}`);
        return;
      }

      const input = {
        name: form.name,
        phone: form.phone,
        category: form.category,
        concern: form.concern,
        serviceId: selectedService?.id,
        serviceName: selectedService?.name,
        handledBy: handledBy ?? undefined,
        date: slot.date,
        time: slot.time,
        website,
        turnstileToken: captchaToken,
      };

      const remote = await createPublicBooking(input);
      if (remote && !remote.ok) {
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
          profileIncomplete: true,
        });
      }
      $slotDraft.set(null);
      void navigate(`/booking/tiket/${encodeURIComponent(booking.publicId ?? booking.code)}`);
    } catch {
      setErrors({ form: t('booking.errServer') });
    } finally {
      setSubmitting(false);
      const turnstile = (window as unknown as { turnstile?: any }).turnstile;
      if (turnstile && turnstileRef.current) {
        try {
          turnstile.reset(turnstileRef.current);
        } catch {
          
        }
      }
      setTurnstileToken('');
    }
  };

  const submit = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (!slot) return;
    if (!turnstileToken) {
      setTurnstileError('');
      setCaptchaOpen(true);
      return;
    }
    await doSubmit(turnstileToken);
  };

  if (!ready || !servicesReady) {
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
          className="btn btn-primary mt-5"
        >
          {t('booking.startOver')}
          <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </a>
      </div>
    );
  }

  const isLocked = Boolean(matched);
  const isQueue = handledBy === 'doctor';
  const showDobField = step === 'dob' || isLocked;
  const showBookingFields = mode === 'new' || Boolean(matched);
  const dobLabel = t('booking.dob');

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
          <BookingSteps current={3} />
        </div>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form
          ref={formRef}
          onSubmit={submit}
          className="anim-fade-up anim-delay-1 space-y-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5"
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
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.mode')}</span>
            <Segmented
              ariaLabel={t('booking.mode')}
              value={mode}
              onChange={switchMode}
              options={[
                {
                  value: 'new',
                  label:
                    handledBy === 'therapist'
                      ? t('booking.modeNewMember')
                      : t('booking.modeNewPatient'),
                },
                {
                  value: 'existing',
                  label:
                    handledBy === 'therapist'
                      ? t('booking.modeExistingMember')
                      : t('booking.modeExistingPatient'),
                },
              ]}
              className="!w-fit max-w-full"
            />
          </div>

          {mode === 'new' ? (
            <div key="new" className="anim-fade-up grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
              <label className="block" data-invalid={Boolean(errors.name) || undefined}>
                <span className="mb-1.5 block text-[13px] font-medium text-ink">
                  {t('booking.name')} <RequiredMark />
                </span>
                <input
                  value={form.name}
                  onChange={(event) => update('name', event.target.value)}
                  placeholder={t('booking.namePh')}
                  aria-invalid={Boolean(errors.name)}
                  className={inputClass}
                />
                {errors.name && <span className="mt-1 block text-[11px] text-danger-ink">{errors.name}</span>}
              </label>

              <PhoneInput
                name="booking-phone"
                label={t('booking.phone')}
                required
                value={form.phone || null}
                onChange={(value, meta) => {
                  setPhoneValidNew(meta.isValid);
                  update('phone', value ?? '');
                  setErrors((current) => ({ ...current, phone: undefined }));
                }}
                error={errors.phone}
              />
            </div>
          ) : (
            <div key="existing" className="anim-fade-up space-y-3 min-w-0">
              <div>
                <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('booking.lookupType')}</span>
                <Segmented
                  ariaLabel={t('booking.lookupType')}
                  value={lookupType}
                  onChange={switchLookupType}
                  options={[
                    { value: 'phone', label: t('booking.lookupPhoneOption') },
                    { value: 'nik', label: t('booking.lookupNikOption') },
                    { value: 'rm', label: t('booking.lookupRmOption') },
                  ]}
                  className="w-full"
                  disabled={isLocked || lookingUp}
                />
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  {t('booking.lookupNoPhoneHint')}
                </p>
              </div>

              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  {lookupType === 'phone' ? (
                    <div data-invalid={Boolean(errors.lookup) || undefined}>
                      <PhoneInput
                        name="booking-lookup-phone"
                        label={t('booking.lookupPhone')}
                        required
                        value={identifier || null}
                        disabled={lookingUp || isLocked}
                        onChange={(value, meta) => {
                          setIdentifier(value ?? '');
                          setPhoneValid(meta.isValid);
                          setStep('idle');
                          setMatched(null);
                          setErrors((current) => ({ ...current, lookup: undefined, dob: undefined }));
                        }}
                      />
                    </div>
                  ) : lookupType === 'nik' ? (
                    <label className="block min-w-0" data-invalid={Boolean(errors.lookup) || undefined}>
                      <span className="mb-1.5 block text-[13px] font-medium text-ink">
                        {t('booking.lookupNikOption')} <RequiredMark />
                      </span>
                      <input
                        value={identifier}
                        onChange={(event) => {
                          setIdentifier(event.target.value.replace(/\D/g, '').slice(0, 16));
                          setStep('idle');
                          setMatched(null);
                          setErrors((current) => ({ ...current, lookup: undefined, dob: undefined }));
                        }}
                        inputMode="numeric"
                        maxLength={16}
                        autoComplete="off"
                        aria-label={t('booking.lookupNikOption')}
                        aria-invalid={Boolean(errors.lookup)}
                        placeholder="16 digit NIK"
                        disabled={lookingUp || isLocked}
                        className={`${inputClass} font-mono tabular-nums disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-muted`}
                      />
                    </label>
                  ) : (
                    <label className="block min-w-0" data-invalid={Boolean(errors.lookup) || undefined}>
                      <span className="mb-1.5 block text-[13px] font-medium text-ink">
                        {t('booking.lookupRmOption')} <RequiredMark />
                      </span>
                      <input
                        value={identifier}
                        onChange={(event) => {
                          setIdentifier(formatRmInput(event.target.value));
                          setStep('idle');
                          setMatched(null);
                          setErrors((current) => ({ ...current, lookup: undefined, dob: undefined }));
                        }}
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={t('booking.lookupRmOption')}
                        aria-invalid={Boolean(errors.lookup)}
                        placeholder={t('booking.rmPh')}
                        disabled={lookingUp || isLocked}
                        className={`${inputClass} font-mono uppercase tabular-nums disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-muted`}
                      />
                    </label>
                  )}
                </div>
                {matched && (
                  <button
                    type="button"
                    onClick={resetLookup}
                    className="tap mt-[26px] inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <RotateCw size={13} strokeWidth={1.9} aria-hidden="true" />
                    {t('booking.lookupRetry')}
                  </button>
                )}
              </div>

              {showDobField && (
                <div data-invalid={Boolean(errors.dob) || undefined}>
                  <span className="mb-1.5 block text-[13px] font-medium text-ink">
                    {dobLabel}
                    <RequiredMark />
                  </span>
                  {mobilePicker ? (
                    <input
                      type="date"
                      value={dob}
                      min="1906-01-01"
                      max={todayIso()}
                      onChange={(event) => {
                        setDob(event.target.value);
                        setErrors((current) => ({ ...current, dob: undefined, lookup: undefined }));
                      }}
                      disabled={lookingUp || isLocked}
                      aria-label={dobLabel}
                      aria-invalid={Boolean(errors.dob)}
                      className={`${inputClass} font-mono tabular-nums disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-muted`}
                    />
                  ) : (
                    <DateField
                      value={dob || null}
                      min="1906-01-01"
                      max={todayIso()}
                      onChange={(value) => {
                        setDob(value ?? '');
                        setErrors((current) => ({ ...current, dob: undefined, lookup: undefined }));
                      }}
                      disabled={lookingUp || isLocked}
                      ariaLabel={dobLabel}
                      placeholder="DD-MM-YYYY"
                    />
                  )}
                  {errors.dob && <span className="mt-1 block text-[11px] text-danger-ink">{errors.dob}</span>}
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                {!matched && (
                  <button
                    type="button"
                    onClick={() => {
                      if (step === 'dob' && !dob) {
                        setErrors((current) => ({ ...current, dob: t('booking.lookupDobRequired') }));
                        focusFirstInvalid(formRef.current);
                        return;
                      }
                      startLookup();
                    }}
                    disabled={lookingUp || !identifier.trim()}
                    className={`${primaryButton} inline-flex w-full items-center justify-center gap-2 sm:w-auto sm:min-w-[120px]`}
                  >
                    {lookingUp ? (
                      <Spinner />
                    ) : step === 'dob' ? (
                      <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
                    ) : needsRelookup ? (
                      <RotateCw size={14} strokeWidth={1.9} aria-hidden="true" />
                    ) : (
                      <Search size={14} strokeWidth={1.9} aria-hidden="true" />
                    )}
                    {lookingUp
                      ? t('booking.lookupBusy')
                      : step === 'dob'
                        ? t('booking.lookupVerify')
                        : needsRelookup
                          ? t('booking.lookupRetry')
                          : t('booking.lookupFind')}
                  </button>
                )}
              </div>

              {errors.lookup && (
                <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
                  {errors.lookup}
                </p>
              )}

              {step === 'dob' && !matched && !errors.lookup && (
                <p className="rounded-sm bg-surface-alt px-3 py-2 text-[12px] text-muted">
                  {t('booking.lookupFoundContinue')}
                </p>
              )}

              {matched && (
                <div className="anim-fade-up rounded-md border border-border bg-surface-alt p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ok-ink">
                    <ShieldCheck size={13} strokeWidth={1.8} aria-hidden="true" />
                    {t('booking.rmFound')}
                  </p>
                  <dl className="mt-2 grid gap-2 text-[11px] sm:grid-cols-2">
                    <div>
                      <dt className="text-muted">{t('booking.rm')}</dt>
                      <dd className="font-mono tabular-nums text-ink">{matched.rm}</dd>
                    </div>
                    {matched.memberNo && (
                      <div>
                        <dt className="text-muted">{t('booking.lookupMember')}</dt>
                        <dd className="font-mono tabular-nums text-ink">{matched.memberNo}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-muted">{t('booking.name')}</dt>
                      <dd className="text-ink">{matched.name}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('booking.phone')}</dt>
                      <dd className="font-mono tabular-nums text-ink">{matched.phone}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">{t('booking.dob')}</dt>
                      <dd className="font-mono tabular-nums text-ink">{matched.birthDate}</dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          )}

          {isQueue && (
            <p className="rounded-sm border border-border bg-sand px-3 py-2 text-[12px] leading-relaxed text-sand-ink">
              {t('booking.doctorSchedulePending')}
            </p>
          )}

          {showBookingFields && errors.form && (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
              {errors.form}
            </p>
          )}

          <div className="mt-6 flex flex-col gap-3 border-t border-border pt-4">
            {showBookingFields && (
              <button
                type="submit"
                disabled={submitting}
                aria-busy={submitting}
                className="btn btn-primary inline-flex w-full items-center justify-center gap-2"
              >
                {submitting && <Spinner />}
                {t('booking.submit')}
                {!submitting && <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />}
              </button>
            )}
            <a
              href={`/booking?date=${slot.date}`}
              className="btn btn-secondary inline-flex w-full items-center justify-center gap-2"
            >
              <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" />
              {t('common.back')}
            </a>
          </div>
        </form>

        <aside className="anim-fade-up anim-delay-2 h-fit rounded-md border border-border bg-surface-alt p-4 lg:sticky lg:top-20">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('booking.summary')}</p>
          <p className="mt-1 text-[14px] font-medium text-ink">
            {selectedService?.name ?? '—'}
          </p>
          <p className="text-[12px] text-muted">
            {handledBy === 'therapist'
              ? t('booking.serviceTherapistBadge')
              : handledBy === 'doctor'
                ? t('booking.serviceDoctorBadge')
                : $settings.get().doctorName || DOCTOR.name}
          </p>

          <dl className="mt-3 space-y-2 border-t border-border pt-3 text-[12px]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.mode')}</dt>
              <dd className="text-right text-ink">
              {mode === 'new'
                ? handledBy === 'therapist'
                  ? t('booking.modeNewMember')
                  : t('booking.modeNewPatient')
                : handledBy === 'therapist'
                  ? t('booking.modeExistingMember')
                  : t('booking.modeExistingPatient')}
            </dd>
            </div>
            {mode === 'existing' && matched && (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">{t('booking.rm')}</dt>
                  <dd className="font-mono tabular-nums text-ink">{matched.rm}</dd>
                </div>
                {matched.memberNo && (
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">{t('booking.lookupMember')}</dt>
                    <dd className="font-mono tabular-nums text-ink">{matched.memberNo}</dd>
                  </div>
                )}
              </>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.date')}</dt>
              <dd className="text-right font-mono tabular-nums text-ink">
                {slot.date ? formatDateLong(slot.date, lang) : t('booking.schedulePending')}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{isQueue ? t('booking.queueNumber') : t('booking.time')}</dt>
              <dd className="font-mono tabular-nums text-ink">
                {isQueue
                  ? t('booking.queueAuto')
                  : `${formatTime(slot.time, lang)} WIB`}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">{t('booking.visitType')}</dt>
              <dd className="text-right text-ink">
                {isQueue
                  ? t(categoryKey(form.category) as TranslationKey)
                  : t('booking.serviceTherapistBadge')}
              </dd>
            </div>
          </dl>

          <p className="mt-3 flex items-start gap-2 rounded-sm border border-border bg-surface p-2.5 text-[11px] leading-relaxed text-muted">
            <ShieldCheck size={13} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
            {t('booking.privacyBody')}
          </p>

          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary mt-3 inline-flex w-full items-center justify-center gap-2"
            >
              <MessageCircle size={15} strokeWidth={1.9} aria-hidden="true" />
              {isQueue ? t('booking.sendViaWhatsApp') : t('booking.waConfirm')}
            </a>
          )}
        </aside>
      </div>

      {modalMounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px] transition-opacity duration-200 ${
              modalVisible ? 'opacity-100' : 'opacity-0'
            }`}
            role="dialog"
            aria-modal="true"
            aria-label={t('booking.confirmationTitle')}
            onClick={() => {
              setCaptchaOpen(false);
              setTurnstileToken('');
            }}
          >
            <div
              className={`w-full max-w-[420px] rounded-md border border-border bg-surface p-5 shadow-hairline transition-all duration-200 ${
                modalVisible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
              }`}
              onClick={(event) => event.stopPropagation()}
            >
              <p className="text-[13px] font-medium text-ink">{t('booking.confirmationTitle')}</p>
              <dl className="mt-3 space-y-2 text-[12px]">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">{t('booking.service')}</dt>
                  <dd className="text-right text-ink">{selectedService?.name ?? '—'}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">{t('booking.date')}</dt>
                  <dd className="text-right font-mono tabular-nums text-ink">
                    {isQueue
                      ? t('booking.doctorScheduleConfirmed')
                      : slot?.date
                        ? `${formatDateLong(slot.date, lang)}${slot.time ? ` · ${formatTime(slot.time, lang)}` : ''}`
                        : '—'}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">{t('booking.mode')}</dt>
                  <dd className="text-right text-ink">
                    {mode === 'new'
                      ? handledBy === 'therapist'
                        ? t('booking.modeNewMember')
                        : t('booking.modeNewPatient')
                      : handledBy === 'therapist'
                        ? t('booking.modeExistingMember')
                        : t('booking.modeExistingPatient')}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted">{t('booking.phone')}</dt>
                  <dd className="text-right font-mono tabular-nums text-ink">
                    {mode === 'existing' && matched ? matched.phone : form.phone || '—'}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-[11px] text-muted">{t('booking.turnstileRequired')}</p>
              <div ref={turnstileRef} className="mt-3 flex justify-center" />
              {turnstileError && (
                <p role="alert" className="mt-3 rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
                  {turnstileError}
                </p>
              )}
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={!turnstileToken || submitting}
                  onClick={() => {
                    if (!turnstileToken) return;
                    setCaptchaOpen(false);
                    void doSubmit(turnstileToken);
                  }}
                  className="btn btn-primary inline-flex w-full items-center justify-center gap-2 sm:flex-1"
                >
                  {submitting && <Spinner />}
                  {t('booking.submit')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCaptchaOpen(false);
                    setTurnstileToken('');
                  }}
                  className="btn btn-secondary inline-flex w-full items-center justify-center gap-2 sm:flex-1"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
