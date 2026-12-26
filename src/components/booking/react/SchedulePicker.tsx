import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  MessageCircle,
  Pill,
  RotateCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import Calendar, { type CalendarMarker } from '../../ui/react/Calendar';
import BookingSteps from './BookingSteps';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import {
  $bookings,
  $slotDraft,
  $slots,
  availableSlotsOn,
  nextOpenDate,
  quotaFor,
  seatsLeft,
} from '../../../stores/clinic';
import { CLINIC, DATE_BY_DAY, DOCTOR, dateOfBooking } from '../../../stores/seed';
import {
  $settings,
  WEEKDAYS,
  consultationDayForWeekday,
  consultationSlotsOn,
  syncPublicSettings,
} from '../../../stores/settings';
import {
  bookingWindowMax,
  deviceOffsetLabel,
  formatDateLong,
  isBookable,
  isDeviceWib,
  isSlotPast,
  isWithinBookingWindow,
  monthOfIso,
  parseIso,
  todayIso,
} from '../../../lib/date';
import { translateNow, useI18n } from '../../../lib/i18n';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { useHydrated, useHydratedStore } from '../../../lib/useHydrated';
import { formatTime } from '../../../lib/format';
import {
  fetchPublicAvailability,
  fetchPublicServices,
  type PublicAvailability,
  type PublicService,
} from '../../../lib/api';
import { formatIDR } from '../../../lib/format';

const primary =
  'flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

// Satu grid untuk semua sesi (pagi/siang/sore) agar tombol jam selalu simetris.
const SLOT_GRID = 'grid grid-cols-3 gap-2.5 sm:grid-cols-4';

function ScheduleError({
  title,
  body,
  retryLabel,
  onRetry,
}: {
  title: string;
  body: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="anim-fade-up rounded-md border border-border bg-surface p-6 shadow-hairline">
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-[440px] text-[12px] leading-relaxed text-muted">{body}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
      >
        <RotateCw size={14} strokeWidth={1.9} aria-hidden="true" />
        {retryLabel}
      </button>
    </div>
  );
}

export default function SchedulePicker() {
  const { lang, t } = useI18n();
  // Tanggal, jam praktik, dan kursi bergantung pada perangkat (localStorage &
  // zona waktu), jadi UI-nya baru dirender setelah hidrasi. HTML server berisi
  // skeleton agar tidak ada nilai dinamis yang ikut diprerender.
  const hydrated = useHydrated();
  const bookings = useHydratedStore($bookings);
  const slots = useHydratedStore($slots);
  const settings = useHydratedStore($settings);
  // Jam dinding praktik hanya diambil ulang tiap menit; daftar slot yang lewat
  // ikut menyusut tanpa perlu re-render terus-menerus.
  const [clockTick, setClockTick] = useState(0);

  const [month, setMonth] = useState<Date | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [availability, setAvailability] = useState<PublicAvailability | null>(null);
  const availabilityCache = useRef(new Map<string, PublicAvailability>());
  const [settingsSynced, setSettingsSynced] = useState(false);
  const [settingsError, setSettingsError] = useState(false);
  const [settingsAttempt, setSettingsAttempt] = useState(0);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [availabilityAttempt, setAvailabilityAttempt] = useState(0);
  const [services, setServices] = useState<PublicService[]>([]);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [serviceId, setServiceId] = useState('');
  const [serviceQuery, setServiceQuery] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [handlerFilter, setHandlerFilter] = useState<'all' | 'doctor' | 'therapist'>('all');
  const [panelServiceId, setPanelServiceId] = useState('');
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const selectedService = services.find((service) => service.id === serviceId) ?? null;
  const handledBy = selectedService?.handledBy ?? null;
  const visibleServices = useMemo(() => {
    const term = serviceSearch.trim().toLowerCase();
    return services.filter((service) => {
      if (handlerFilter !== 'all' && (service.handledBy ?? 'doctor') !== handlerFilter) return false;
      if (term && !service.name.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [services, serviceSearch, handlerFilter]);
  const groupedServices = useMemo(() => {
    const groups = new Map<string, PublicService[]>();
    visibleServices.forEach((service) => {
      const category = service.category?.trim() || t('booking.chooseService');
      const list = groups.get(category) ?? [];
      list.push(service);
      groups.set(category, list);
    });
    return Array.from(groups.entries());
  }, [visibleServices, t]);
  const categoryMinPrice = useMemo(() => {
    const result = new Map<string, number>();
    services.forEach((service) => {
      const category = service.category?.trim() || t('booking.chooseService');
      const price = Number(service.price) || 0;
      if (price <= 0) return;
      const current = result.get(category);
      if (current === undefined || price < current) result.set(category, price);
    });
    return result;
  }, [services, t]);
  const filterActive = serviceSearch.trim() !== '' || handlerFilter !== 'all';
  const categoryKey = useMemo(
    () => groupedServices.map(([category]) => category).join('\u0001'),
    [groupedServices],
  );
  const panelService = services.find((service) => service.id === panelServiceId) ?? null;
  const doctorPanelOpen = Boolean(
    selectedService && selectedService.id === panelServiceId && selectedService.handledBy !== 'therapist',
  );
  const step = selectedService ? 2 : 1;
  const prevStepRef = useRef(step);
  const [stepDir, setStepDir] = useState<'forward' | 'backward' | 'idle'>('idle');

  // Debounce pencarian agar transisi hasil tidak berkedip saat mengetik cepat.
  useEffect(() => {
    const timer = window.setTimeout(() => setServiceSearch(serviceQuery), 220);
    return () => window.clearTimeout(timer);
  }, [serviceQuery]);

  // Setiap pencarian/filter/kategori berubah, kembalikan ke keadaan default:
  // saat filter aktif semua kategori cocok terbuka; tanpa filter hanya kategori pertama.
  useEffect(() => {
    setOpenOverride({});
  }, [filterActive, categoryKey]);

  useEffect(() => {
    if (prevStepRef.current === step) return;
    setStepDir(step > prevStepRef.current ? 'forward' : 'backward');
    prevStepRef.current = step;
  }, [step]);

  // Layanan terapis: transisi otomatis ke langkah 2 dengan gulir halus ke atas.
  useEffect(() => {
    if (!selectedService || selectedService.handledBy !== 'therapist') return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    }, 60);
    return () => window.clearTimeout(timer);
    // selectedService.id cukup: layanan terpilih baru memicu transisi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedService?.id]);

  // Layanan dokter: gulir ke panel konfirmasi WhatsApp di dalam kartu layanan.
  useEffect(() => {
    if (!panelServiceId) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      document.getElementById('booking-doctor-panel')?.scrollIntoView({
        behavior: reduce ? 'auto' : 'smooth',
        block: 'center',
      });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [panelServiceId]);

  useEffect(() => {
    let cancelled = false;
    setServicesLoading(true);
    void fetchPublicServices()
      .then((list) => {
        if (cancelled) return;
        setServices(list);
        const param = new URLSearchParams(window.location.search).get('service');
        const matched = param ? list.find((service) => service.id === param) : undefined;
        if (matched) {
          setServiceId(matched.id);
          if ((matched.handledBy ?? 'doctor') !== 'therapist') setPanelServiceId(matched.id);
        }
      })
      .finally(() => {
        if (!cancelled) setServicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [settingsAttempt]);

  const slotTimes = useMemo(() => {
    if (!date) return [];
    if (availability?.date === date) return availability.slots.map((slot) => slot.time);
    if (handledBy === 'therapist') {
      const [oh] = settings.openTime.split(':').map(Number);
      const [ch] = settings.closeTime.split(':').map(Number);
      const times: string[] = [];
      for (let hour = oh; hour < ch; hour += 1) {
        times.push(`${String(hour).padStart(2, '0')}:00`);
      }
      return times;
    }
    return consultationSlotsOn(settings, date);
  }, [availability, settings, date, handledBy]);

  // Sinkronisasi pengaturan publik dibatasi waktu di api.ts. Status loading
  // selalu ditutup di finally; kegagalan/timeout menampilkan error + Coba Lagi.
  useEffect(() => {
    let cancelled = false;
    setSettingsSynced(false);
    setSettingsError(false);
    void syncPublicSettings(settingsAttempt > 0)
      .then((result) => {
        if (!cancelled && !result) setSettingsError(true);
      })
      .catch(() => {
        if (!cancelled) setSettingsError(true);
      })
      .finally(() => {
        if (!cancelled) setSettingsSynced(true);
      });
    return () => {
      cancelled = true;
    };
  }, [settingsAttempt]);
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!settingsSynced || settingsError) return;
    const currentSettings = $settings.get();
    const currentSlots = $slots.get();
    const currentBookings = $bookings.get();
    const today = todayIso(currentSettings.timezone);
    const maxDate = bookingWindowMax(today);
    let next =
      availableSlotsOn(currentSlots, currentBookings, today, currentSettings).length > 0
        ? today
        : (nextOpenDate(currentSlots, currentBookings, 14, currentSettings) ?? DATE_BY_DAY.tomorrow.iso);

    const params = new URLSearchParams(window.location.search);
    const paramDate = params.get('date');
    const paramTime = params.get('time');
    const paramValid =
      Boolean(paramDate) &&
      isBookable(
        paramDate as string,
        currentSettings.closedDays,
        currentSettings.holidays,
        currentSettings.timezone,
      ) &&
      consultationDayForWeekday(currentSettings, parseIso(paramDate as string).getDay()).active &&
      isWithinBookingWindow(paramDate as string, today);
    if (paramValid && paramDate) next = paramDate;
    if (next > maxDate) next = maxDate;

    setDate(next);
    setMonth(monthOfIso(next));
    if (
      paramValid &&
      paramTime &&
      consultationSlotsOn(currentSettings, next).includes(paramTime)
    ) {
      setTime(paramTime);
      $slotDraft.set({ date: next, time: paramTime });
    }
  }, [settingsSynced, settingsError]);

  // Root cause skeleton macet: status loading dulu dihitung dari
  // `availability?.date !== date`, sehingga respons gagal (null) dianggap
  // masih memuat selamanya. Sekarang loading/error dikelola state eksplisit
  // dan selalu ditutup di finally; retry hanya terjadi saat tombol diklik.
  useEffect(() => {
    if (!date || !handledBy) {
      setAvailability(null);
      setAvailabilityLoading(false);
      setAvailabilityError(false);
      return;
    }
    const cacheKey = `${date}:${handledBy}`;
    const cached = availabilityCache.current.get(cacheKey);
    if (cached) {
      setAvailability(cached);
      setAvailabilityLoading(false);
      setAvailabilityError(false);
      return;
    }
    // Skeleton slot hanya muncul sebentar; minimal 280 ms mencegah kedip, dan
    // AbortController membatalkan permintaan bila tanggal diganti lagi.
    const controller = new AbortController();
    let active = true;
    const load = async () => {
      setAvailability(null);
      setAvailabilityLoading(true);
      setAvailabilityError(false);
      try {
        const startedAt = performance.now();
        const data = await fetchPublicAvailability(date, {
          signal: controller.signal,
          handledBy: handledBy === 'therapist' ? 'therapist' : undefined,
        });
        const wait = Math.max(0, 280 - (performance.now() - startedAt));
        if (wait > 0) await new Promise((resolve) => window.setTimeout(resolve, wait));
        if (!active) return;
        if (data) {
          availabilityCache.current.set(cacheKey, data);
          setAvailability(data);
        } else {
          setAvailabilityError(true);
        }
      } catch {
        if (active) setAvailabilityError(true);
      } finally {
        if (active) setAvailabilityLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [date, availabilityAttempt, handledBy]);

  const today = todayIso(settings.timezone);
  const maxDate = bookingWindowMax(today);
  const available = date ? availableSlotsOn(slots, bookings, date, settings) : [];
  const remoteSlots = date && availability?.date === date ? availability.slots : null;
  const closed = Boolean(date && availability?.date === date && availability.closed);
  const consultationClosed = Boolean(
    date && availability?.date === date && availability.consultationClosed,
  );
  const availableCount = remoteSlots
    ? remoteSlots.filter((slot) => slot.state === 'available').length
    : available.length;
  const loadingAvailability = Boolean(date) && availabilityLoading;
  const availabilityFailed = Boolean(date) && availabilityError && !availabilityLoading;
  const dayQuota = date ? (remoteSlots ? availability?.capacity : quotaFor(settings, date)) : 4;
  const dayStep = date
    ? (consultationDayForWeekday(settings, parseIso(date).getDay()).slotMinutes ??
      settings.slotMinutes)
    : settings.slotMinutes;
  const calendarClosedDays = useMemo(() => {
    const inactive = WEEKDAYS.filter(
      (day) => !consultationDayForWeekday(settings, day.value).active,
    ).map((day) => day.value);
    return Array.from(new Set([...settings.closedDays, ...inactive]));
  }, [settings]);

  // Kelompokkan jam praktik agar daftar tetap terbaca di layar sempit. Slot
  // yang sudah lewat (zona waktu praktik + buffer) disembunyikan, bukan sekadar
  // dinonaktifkan; sumber data `slotTimes` tidak diubah.
  const sessions = useMemo(() => {
    if (!date) return [];
    const visible = slotTimes.filter((slot) => {
      if (isSlotPast(date, slot, settings.timezone)) return false;
      const remote = remoteSlots?.find((row) => row.time === slot);
      return remote ? remote.state !== 'past' : true;
    });
    return [
      { id: 'morning', label: t('slots.sessionMorning'), from: 0, to: 12 },
      { id: 'noon', label: t('slots.sessionNoon'), from: 12, to: 15 },
      { id: 'afternoon', label: t('slots.sessionAfternoon'), from: 15, to: 24 },
    ]
      .map((session) => ({
        ...session,
        slots: visible.filter((slot) => {
          const hour = Number.parseInt(slot.slice(0, 2), 10);
          return hour >= session.from && hour < session.to;
        }),
      }))
      .filter((session) => session.slots.length > 0);
    // clockTick memaksa filter dihitung ulang tiap menit.
  }, [date, slotTimes, remoteSlots, settings.timezone, clockTick, lang]);
  const visibleCount = sessions.reduce((total, session) => total + session.slots.length, 0);
  const filled = visibleCount - availableCount;

  // Slot pilihan bisa hilang karena lewat waktu atau diambil pasien lain:
  // bersihkan pilihan dan beri tahu, jangan biarkan tombol Book mengarah ke
  // slot yang sudah tidak tersedia.
  useEffect(() => {
    if (!time || !date || loadingAvailability || availabilityFailed) return;
    const remote = remoteSlots?.find((row) => row.time === time);
    const unavailable =
      closed ||
      isSlotPast(date, time, settings.timezone) ||
      (remote
        ? remote.state !== 'available'
        : !slotTimes.includes(time) ||
          seatsLeft(slots, bookings, date, time, quotaFor(settings, date)) === 0);
    if (!unavailable) return;
    setTime(null);
    $slotDraft.set(null);
    pushToast(translateNow('slots.taken'), 'warning');
  }, [time, date, remoteSlots, loadingAvailability, availabilityFailed, settings.timezone, slots, bookings, closed, slotTimes]);

  const markers = useMemo(() => {
    const result: Record<string, CalendarMarker> = {};
    bookings.forEach((booking) => {
      const iso = dateOfBooking(booking);
      const current = result[iso]?.count ?? 0;
      result[iso] = { count: current + 1, label: `${current + 1}` };
    });
    return result;
  }, [bookings]);

  const pickDate = (iso: string) => {
    setDate(iso);
    setTime(null);
  };

  const header = (
      <header className="anim-fade-up">
        <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
          {t('booking.eyebrow')}
        </p>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight text-ink sm:text-[34px]">{t('booking.title')}</h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-muted">{t('booking.pickLead')}</p>
        <div className="mt-4 flex flex-col gap-3 rounded-md border border-border bg-surface p-3 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink">
              <Pill size={15} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-ink">{t('rx.entryQuestion')}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t('rx.entryBody')}</p>
            </div>
          </div>
          <a
            href="/booking/resep"
            className="tap inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-sm border border-brand bg-surface px-4 text-[12px] font-medium text-brand hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:h-9"
          >
            {t('rx.entryCta')}
          </a>
        </div>
        <div className="mt-5 max-w-[640px]">
          <BookingSteps
            current={selectedService ? 2 : 1}
            doctorOnly={selectedService?.handledBy === 'doctor'}
          />
        </div>
      </header>
  );

  if (!hydrated || servicesLoading || (!settingsError && (date === null || month === null))) {
    return (
      <div className="space-y-6">
        {header}
        <SkeletonScreen label={t('common.loading')}>
          <div className="grid items-start gap-4 lg:grid-cols-[272px_minmax(0,1fr)_288px]">
            <Skeleton className="h-[330px] w-full" />
            <Skeleton className="h-[460px] w-full" />
            <Skeleton className="h-[260px] w-full" />
          </div>
        </SkeletonScreen>
      </div>
    );
  }

  if (settingsError || date === null || month === null) {
    return (
      <div className="space-y-6">
        {header}
        <ScheduleError
          title={t('booking.loadErrorTitle')}
          body={t('booking.loadErrorBody')}
          retryLabel={t('common.tryAgain')}
          onRetry={() => setSettingsAttempt((attempt) => attempt + 1)}
        />
      </div>
    );
  }

  const bookHref =
    time && date <= maxDate && !isSlotPast(date, time, settings.timezone)
      ? `/booking/data?date=${date}&time=${time}&service=${encodeURIComponent(selectedService?.id ?? '')}&handledBy=${handledBy ?? 'doctor'}`
      : undefined;
  const doctorWaRaw = (settings.whatsapp ?? '').trim();
  const doctorWaDigits = (doctorWaRaw || '6282378831977').replace(/\D/g, '');
  const doctorWaValid = /^[0-9]{8,15}$/.test(doctorWaDigits);
  const doctorWaMessage = selectedService
    ? t('booking.doctorWaMessageFull', {
        clinic: CLINIC.name,
        service: selectedService.name,
        category: selectedService.category?.trim() || t('booking.doctorCategoryFallback'),
      })
    : t('booking.doctorWaGenericMessage', { clinic: CLINIC.name });
  const doctorWaHref = doctorWaValid
    ? `https://wa.me/${doctorWaDigits}?text=${encodeURIComponent(doctorWaMessage)}`
    : '';
  const pickService = (id: string) => {
    const service = services.find((row) => row.id === id);
    const nextId = serviceId === id ? '' : id;
    setServiceId(nextId);
    setPanelServiceId(
      service && (service.handledBy ?? 'doctor') !== 'therapist' && nextId ? service.id : '',
    );
    setTime(null);
    setAvailability(null);
  };
  const clearService = () => {
    setServiceId('');
    setPanelServiceId('');
    setTime(null);
    setAvailability(null);
  };
  const toggleCategory = (category: string, index: number) => {
    setOpenOverride((prev) => ({
      ...prev,
      [category]: !(prev[category] ?? (filterActive || index === 0)),
    }));
  };

  return (
    <div className="space-y-6 pb-24 lg:pb-0">
      <ToastHost />
      {header}

      {selectedService?.handledBy !== 'therapist' && (
      <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              {t('booking.chooseService')}
            </p>
            <p className="mt-1 text-[12px] text-muted">{t('booking.serviceHint')}</p>
          </div>
        </div>
        {services.length === 0 ? (
          <p className="mt-3 rounded-sm border border-border bg-surface-alt px-3 py-2 text-[12px] text-muted">
            {t('booking.serviceEmpty')}
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-[320px]">
                <Search
                  size={14}
                  strokeWidth={1.7}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  value={serviceQuery}
                  onChange={(event) => setServiceQuery(event.target.value)}
                  placeholder={t('booking.serviceSearchPlaceholder')}
                  aria-label={t('booking.serviceSearchAria')}
                  className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted transition-colors duration-150 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none"
                />
              </div>
              <div
                role="group"
                aria-label={t('booking.filterAll')}
                className="flex flex-wrap items-center gap-1"
              >
                {(['all', 'doctor', 'therapist'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={handlerFilter === key}
                    onClick={() => setHandlerFilter(key)}
                    className={`h-8 rounded-sm border px-2.5 text-[11px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none ${
                      handlerFilter === key
                        ? 'border-brand bg-sand text-sand-ink'
                        : 'border-border bg-surface text-ink hover:bg-surface-alt'
                    }`}
                  >
                    {key === 'all'
                      ? t('booking.filterAll')
                      : key === 'doctor'
                        ? t('booking.filterDoctor')
                        : t('booking.filterTherapist')}
                  </button>
                ))}
              </div>
            </div>
            {groupedServices.length === 0 ? (
              <p className="card-fade-in rounded-sm border border-border bg-surface-alt px-3 py-2 text-[12px] text-muted">
                {t('booking.serviceNoMatch')}
              </p>
            ) : (
              <div key={`${serviceSearch.trim().toLowerCase()}|${handlerFilter}`} className="card-fade-in space-y-2">
                {groupedServices.map(([category, list], index) => {
                  const open = openOverride[category] ?? (filterActive || index === 0);
                  const panelHere = Boolean(
                    panelService && list.some((service) => service.id === panelService.id),
                  );
                  return (
                    <div key={category} className="rounded-md border border-border bg-surface">
                      <button
                        type="button"
                        onClick={() => toggleCategory(category, index)}
                        aria-expanded={open}
                        className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2.5 text-left transition-colors duration-150 hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none"
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink">
                            {category}
                          </span>
                          <span className="shrink-0 rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted">
                            ({list.length})
                          </span>
                          <span className="text-[10px] font-medium text-muted">
                            ·{' '}
                            {categoryMinPrice.get(category) !== undefined
                              ? t('booking.priceFrom', {
                                  price: formatIDR(categoryMinPrice.get(category) as number),
                                })
                              : t('booking.contactAdmin')}
                          </span>
                        </span>
                        <ChevronDown
                          size={14}
                          strokeWidth={2}
                          aria-hidden="true"
                          className={`shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none ${
                            open ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      <div
                        className={`grid transition-[grid-template-rows,opacity] duration-[250ms] ease-out motion-reduce:transition-none ${
                          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                        }`}
                        aria-hidden={!open}
                        inert={!open}
                      >
                        <div className="min-h-0 overflow-hidden">
                          <div className="grid grid-cols-1 gap-3 px-3 pb-3 md:grid-cols-2">
                            {list.map((service) => {
                              const selected = serviceId === service.id;
                              return (
                                <button
                                  key={service.id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => pickService(service.id)}
                                  className={`flex h-full flex-col items-start gap-1 rounded-sm border p-3 text-left transition-all duration-150 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-brand motion-reduce:transition-none motion-reduce:active:scale-100 ${
                                    selected
                                      ? 'border-brand bg-sand shadow-hairline'
                                      : 'border-border bg-surface hover:border-brand hover:bg-sand'
                                  }`}
                                >
                                  <span className="flex w-full items-start justify-between gap-2">
                                    <span className="text-[13px] font-medium leading-snug text-ink">
                                      {service.name}
                                    </span>
                                    {selected && (
                                      <Check
                                        size={13}
                                        strokeWidth={2.4}
                                        className="mt-0.5 shrink-0 text-brand"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </span>
                                  <span className="mt-auto flex w-full items-center justify-end gap-2 pt-2">
                                    <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-muted">
                                      {service.handledBy === 'therapist'
                                        ? t('booking.serviceTherapistBadge')
                                        : t('booking.serviceDoctorBadge')}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {panelHere && panelService && (
                            <div
                              className={`grid transition-[grid-template-rows,opacity] duration-[250ms] ease-out motion-reduce:transition-none ${
                                doctorPanelOpen
                                  ? 'grid-rows-[1fr] opacity-100'
                                  : 'grid-rows-[0fr] opacity-0'
                              }`}
                              aria-hidden={!doctorPanelOpen}
                              inert={!doctorPanelOpen}
                            >
                              <div className="min-h-0 overflow-hidden">
                                <div
                                  id="booking-doctor-panel"
                                  className={`mx-3 mb-3 rounded-md border border-brand bg-surface p-4 shadow-hairline transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none ${
                                    doctorPanelOpen ? 'translate-y-0' : 'translate-y-2'
                                  }`}
                                >
                                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                                    {t('booking.doctorTitle')}
                                  </p>
                                  <p className="mt-1 text-[13px] font-medium text-ink">{panelService.name}</p>
                                  <p className="mt-0.5 text-[11px] text-muted">
                                    {panelService.category?.trim() || t('booking.doctorCategoryFallback')}
                                  </p>
                                  <p className="mt-1 max-w-[560px] text-[12px] leading-relaxed text-muted">
                                    {t('booking.doctorBody')}
                                  </p>
                                  <div className="mt-3 flex flex-col gap-1">
                                    {doctorWaHref ? (
                                      <a
                                        href={doctorWaHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={t('booking.doctorWaCta')}
                                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:w-auto sm:self-start"
                                      >
                                        <MessageCircle size={15} strokeWidth={1.9} aria-hidden="true" />
                                        {t('booking.doctorWaCta')}
                                      </a>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled
                                        title={t('booking.doctorWaNoNumber')}
                                        aria-label={t('booking.doctorWaCta')}
                                        className="inline-flex h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white opacity-60 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:w-auto sm:self-start"
                                      >
                                        <MessageCircle size={15} strokeWidth={1.9} aria-hidden="true" />
                                        {t('booking.doctorWaCta')}
                                      </button>
                                    )}
                                    {!doctorWaValid && (
                                      <p className="text-[11px] text-danger-ink" role="status">
                                        {t('booking.doctorWaNoNumber')}
                                      </p>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => pickService(panelService.id)}
                                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand sm:w-auto sm:self-start"
                                    >
                                      <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" />
                                      {t('common.cancel')}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {!selectedService && services.length > 0 && (
          <p className="mt-3 text-[11px] text-muted">{t('booking.servicePickHint')}</p>
        )}
      </section>
      )}

      {selectedService?.handledBy === 'therapist' && (
      <div
        key={`step-${step}`}
        id="booking-step-2"
        className={`scroll-mt-24 space-y-4 ${stepDir === 'forward' ? 'anim-slide-right' : stepDir === 'backward' ? 'anim-slide-left' : ''}`}
      >
        <div className="anim-fade-up flex flex-wrap items-center justify-between gap-3 rounded-md border border-brand bg-surface p-3 shadow-hairline">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              {t('booking.selectedService')}
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              {selectedService.category?.trim() || t('booking.service')}
            </p>
            <p className="text-[13px] font-medium text-ink">{selectedService.name}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">
              {formatIDR(selectedService.price)}
            </span>
            <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-muted">
              {t('booking.serviceTherapistBadge')}
            </span>
            <button
              type="button"
              onClick={clearService}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ArrowLeft size={14} strokeWidth={1.9} aria-hidden="true" />
              {t('booking.changeService')}
            </button>
          </div>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[272px_minmax(0,1fr)_288px]">
        <div className="anim-fade-up anim-delay-1 lg:sticky lg:top-6">
          <Calendar
            month={month}
            onMonthChange={setMonth}
            selected={date}
            onSelect={pickDate}
            markers={markers}
            closedDays={calendarClosedDays}
            holidays={settings.holidays}
            timezone={settings.timezone}
            minDate={today}
            maxDate={maxDate}
          />
        </div>

        <div className="min-w-0">
          <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <CalendarDays size={11} strokeWidth={1.9} aria-hidden="true" />
                  {t('booking.date')}
                </p>
                <p className="mt-1 text-[14px] font-medium capitalize text-ink">{formatDateLong(date, lang)}</p>
              </div>
              <span className="font-mono text-[11px] tabular-nums text-muted">
                {availableCount} / {visibleCount} · {dayQuota} {t('slots.perSlot')} · {dayStep}{' '}
                {t('common.minutes')}
              </span>
            </div>

            <div key={date} className="anim-fade mt-3 space-y-3" aria-busy={loadingAvailability}>
              {loadingAvailability ? (
                <div className={SLOT_GRID} aria-label={t('common.loading')}>
                  {Array.from({ length: 6 }).map((_, index) => (
                    <span key={index} className="skeleton h-11 w-full rounded-sm" aria-hidden="true" />
                  ))}
                </div>
              ) : availabilityFailed ? (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-sm border border-border bg-surface-alt px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <p className="text-[12px] leading-relaxed text-muted">
                    {t('booking.availabilityError')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setAvailabilityAttempt((attempt) => attempt + 1)}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                  >
                    <RotateCw size={13} strokeWidth={1.9} aria-hidden="true" />
                    {t('common.tryAgain')}
                  </button>
                </div>
              ) : (
                sessions.map((session) => (
                  <div key={session.id}>
                    <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-muted">
                      {session.label}
                    </p>
                    <div className={SLOT_GRID}>
                      {session.slots.map((slot) => {
                        const remote = remoteSlots?.find((row) => row.time === slot);
                        const seats = remote
                          ? remote.seatsLeft
                          : seatsLeft(slots, bookings, date, slot, quotaFor(settings, date));
                        const booked = remote ? remote.state === 'booked' : seats === 0;
                        const disabled = Boolean(closed) || booked;
                        const selected = time === slot;
                        return (
                          <button
                            key={slot}
                            type="button"
                            disabled={disabled}
                            aria-pressed={selected}
                            onClick={() => {
                              setTime(slot);
                              $slotDraft.set({
                                date,
                                time: slot,
                                serviceId: selectedService?.id,
                                serviceName: selectedService?.name,
                                handledBy: handledBy ?? undefined,
                              });
                            }}
                            className={`tap relative flex h-12 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-sm border px-1.5 py-2 text-center focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                              disabled
                                ? 'cursor-not-allowed border-border bg-surface-alt text-muted'
                                : selected
                                  ? 'border-brand bg-brand text-white'
                                  : 'border-border bg-surface text-ink hover:bg-sand'
                            }`}
                          >
                            {selected && (
                              <Check
                                size={12}
                                strokeWidth={2.4}
                                className="absolute right-1.5 top-1.5 text-white"
                                aria-hidden="true"
                              />
                            )}
                            <span
                              className={`font-mono text-[13px] font-medium leading-none tabular-nums ${
                                booked ? 'line-through' : ''
                              }`}
                            >
                              {formatTime(slot, lang)}
                            </span>
                            {booked && (
                              <span className="text-[9px] font-semibold uppercase leading-none tracking-[0.06em] text-muted">
                                {t('common.booked')}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
              {!loadingAvailability && !availabilityFailed && availableCount === 0 && (
                <p className="rounded-sm border border-border bg-surface-alt px-3 py-2 text-[11px] text-muted">
                  {consultationClosed
                    ? t('slots.consultationClosed')
                    : date === today
                      ? t('slots.emptyToday')
                      : t('slots.empty')}
                </p>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-border pt-3 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm border border-border bg-surface" aria-hidden="true" />
                {t('common.available')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm border border-border bg-surface-alt" aria-hidden="true" />
                {t('common.booked')} ({filled})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-brand" aria-hidden="true" />
                {t('common.selected')}
              </span>
            </div>
          </section>
        </div>

        <section className="anim-fade-up anim-delay-2 min-w-0 rounded-md border border-border bg-surface-alt p-4 lg:sticky lg:top-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('booking.summary')}</p>
              <p className="mt-1 text-[14px] font-medium text-ink">
                {settings.doctorName || DOCTOR.name}
              </p>
              <p className="text-[12px] text-muted">{selectedService?.name ?? DOCTOR.title}</p>
            </div>
            <span className="rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
              {t('time.wib')}
            </span>
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-3">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{t('booking.date')}</dt>
              <dd className="mt-0.5 font-mono text-[12px] tabular-nums text-ink">{formatDateLong(date, lang)}</dd>
            </div>
            <div>
              <dt className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <Clock size={10} strokeWidth={2} aria-hidden="true" /> {t('booking.time')}
              </dt>
              <dd className="mt-0.5 font-mono text-[12px] tabular-nums text-ink">
                {time ? `${formatTime(time, lang)} ${t('time.wib')}` : '—'}
              </dd>
            </div>
          </dl>

          <p className="mt-2 text-[10px] leading-relaxed text-muted">
            {t('time.wibNote')}
            {!isDeviceWib() && ` ${t('time.localNote', { offset: deviceOffsetLabel() })}`}
          </p>

          <p className="mt-3 flex items-start gap-2 rounded-sm border border-border bg-surface p-2.5 text-[11px] leading-relaxed text-muted">
            <ShieldCheck size={13} strokeWidth={1.8} className="mt-0.5 shrink-0 text-ok-ink" aria-hidden="true" />
            {t('booking.privacyBody')}
          </p>

          {bookHref ? (
            <a href={bookHref} className={`${primary} mt-4 hidden lg:flex`}>
              {t('common.book')} · {formatTime(time as string, lang)}
              <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
            </a>
          ) : (
            <button type="button" disabled className={`${primary} mt-4 hidden cursor-not-allowed opacity-45 lg:flex`}>
              {t('common.book')}
              <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
          {!time && (
            <p className="mt-2 hidden text-center text-[11px] text-muted lg:block">{t('booking.noSlotHint')}</p>
          )}
        </section>
        </div>
      </div>
      )}

      {bookHref && (
        <div
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-hairline lg:hidden"
        >
          <a
            href={bookHref}
            className="tap flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
          >
            {t('common.next')} · {formatTime(time as string, lang)}
            <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
          </a>
        </div>
      )}
    </div>
  );
}
