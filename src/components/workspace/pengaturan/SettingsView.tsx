import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { CalendarDays, Clock3, ImageUp, KeyRound, Lock, Megaphone, Play, RotateCcw, Save, Settings2, ShieldCheck, Trash2, Volume2 } from 'lucide-react';
import { api } from '../../../lib/api';
import AvatarCropModal from '../../ui/react/AvatarCropModal';
import DateField from '../../ui/react/DateField';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import AccessDenied from '../AccessDenied';
import LocalLanCard from './LocalLanCard';
import UpdateCard from './UpdateCard';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { SLOT_CAPACITY } from '../../../stores/clinic';
import {
  CALL_LANGUAGES,
  announceCall,
  bestVoice,
  canSpeak,
  isFemaleVoice,
  isIndonesianVoice,
  listVoices,
  readCallPreferences,
  saveCallPreferences,
  type CallLanguage,
  type CallPreferences,
} from '../../../lib/announce';
import { formatDateLong, todayIso } from '../../../lib/date';
import { useI18n } from '../../../lib/i18n';
import {
  NOTIF_EVENTS,
  NOTIF_SOUND_PATHS,
  playNotifSound,
  playNotifFallbackChime,
  preloadNotifAudio,
  unlockNotifAudio,
  type NotifEvent,
} from '../../../lib/notifAudio';
import { focusFirstInvalid } from '../../../lib/formFocus';
import {
  $displayCode,
  $settings,
  CONSULTATION_MINUTES_OPTIONS,
  DEFAULT_DISPLAY_CODE,
  DEFAULT_SETTINGS,
  DEFAULT_SLOT_QUOTA,
  HOUR_OPTIONS,
  SLOT_MINUTE_OPTIONS,
  WEEKDAYS,
  consultationDayForWeekday,
  consultationSlotsForWeekday,
  isValidDisplayCode,
  minutesOf,
  openDaysLabel,
  saveDisplayCode,
  saveSettings,
  timeSlotsOf,
  validateConsultation,
  type ClinicSettings,
  type ConsultationDay,
  type ConsultationIssue,
} from '../../../stores/settings';
import type { TranslationKey } from '../../../lib/i18n';

const hourOptions = HOUR_OPTIONS.map((value) => ({ value, label: value }));

const sameSettings = (a: ClinicSettings, b: ClinicSettings): boolean =>
  a.openTime === b.openTime &&
  a.closeTime === b.closeTime &&
  a.slotMinutes === b.slotMinutes &&
  a.closedDays.length === b.closedDays.length &&
  [...a.closedDays].sort().every((day, index) => day === [...b.closedDays].sort()[index]) &&
  a.holidays.length === b.holidays.length &&
  [...a.holidays].sort().every((iso, index) => iso === [...b.holidays].sort()[index]) &&
  a.doctorName === b.doctorName &&
  a.doctorPhoto === b.doctorPhoto &&
  a.whatsapp === b.whatsapp &&
  a.sip === b.sip &&
  JSON.stringify(a.consultation) === JSON.stringify(b.consultation);

export default function SettingsView() {
  const settings = useStore($settings);
  const { lang, t } = useI18n();
  const minuteOptions = SLOT_MINUTE_OPTIONS.map((value) => ({ value: String(value), label: t('settings.minutes', { count: value }) }));
  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'dokter', 'superadmin']);

  const [draft, setDraft] = useState<ClinicSettings>(settings);
  const [tab, setTab] = useState<'operational' | 'consultation'>('operational');
  const [consultIssues, setConsultIssues] = useState<ConsultationIssue[]>([]);
  const [holidayDraft, setHolidayDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'closeTime' | 'closedDays' | null>(null);
  const [callPrefs, setCallPrefs] = useState<CallPreferences>(() => readCallPreferences());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const displayCode = useStore($displayCode);
  const [codeDraft, setCodeDraft] = useState(displayCode);
  const [codeError, setCodeError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [audioStatus, setAudioStatus] = useState<Record<string, 'checking' | 'ok' | 'missing'>>({});

  useEffect(() => {
    if (tab !== 'operational') return;
    let cancelled = false;
    const targets: NotifEvent[] = [...NOTIF_EVENTS, 'default'];
    preloadNotifAudio();
    targets.forEach((event) => {
      const path = NOTIF_SOUND_PATHS[event];
      void fetch(path, { method: 'HEAD' })
        .then((res) => {
          if (!cancelled) {
            setAudioStatus((current) => ({
              ...current,
              [event]: res.ok ? 'ok' : 'missing',
            }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setAudioStatus((current) => ({ ...current, [event]: 'missing' }));
          }
        });
    });
    return () => {
      cancelled = true;
    };
  }, [tab]);

  useEffect(() => {
    setCodeDraft(displayCode);
  }, [displayCode]);

  useEffect(() => {
    if (!canSpeak()) return;
    const load = () => {
      const sorted = [...listVoices()].sort((a, b) => {
        const aId = isIndonesianVoice(a) ? 1 : 0;
        const bId = isIndonesianVoice(b) ? 1 : 0;
        if (bId !== aId) return bId - aId;
        return a.name.localeCompare(b.name);
      });
      setVoices(sorted);
    };
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);

  const callLanguageVoices = useMemo(() => {
    if (callPrefs.lang === 'id') {
      return voices.filter(isIndonesianVoice);
    }
    return voices.filter(
      (voice) => voice.lang.toLowerCase().startsWith('en') && isFemaleVoice(voice),
    );
  }, [voices, callPrefs.lang]);
  const autoCallVoice = bestVoice(callPrefs.lang, voices);
  const callVoiceOptions = useMemo(
    () => [
      {
        value: 'auto',
        label: autoCallVoice
          ? `${t('settings.voiceAuto')} (${autoCallVoice.name})`
          : t('settings.voiceAutoFallback'),
      },
      ...callLanguageVoices.map((voice) => ({ value: voice.voiceURI, label: voice.name })),
    ],
    [autoCallVoice, callLanguageVoices],
  );

  const changeCallLanguage = (lang: CallLanguage) => {
    const next = { ...callPrefs, lang, voiceURI: 'auto' };
    setCallPrefs(next);
    saveCallPreferences({ lang, voiceURI: 'auto' });
  };

  const changeCallRate = (rate: number) => {
    setCallPrefs((current) => ({ ...current, rate }));
    saveCallPreferences({ rate });
  };

  const changeCallVoice = (voiceURI: string) => {
    setCallPrefs((current) => ({ ...current, voiceURI }));
    saveCallPreferences({ voiceURI });
  };

  const testCall = () => {
    const spoken = announceCall('dokter', 'DV-001', {
      lang: callPrefs.lang,
      voiceURI: callPrefs.voiceURI,
      rate: callPrefs.rate,
    });
    pushToast(
      spoken ? t('settings.callPlaying') : t('settings.callUnsupported'),
    );
  };

  const saveCode = () => {
    const next = codeDraft.trim();
    if (!isValidDisplayCode(next)) {
      setCodeError(t('settings.codeInvalid'));
      return;
    }
    saveDisplayCode(next);
    setCodeError('');
    pushToast(t('settings.codeUpdated'));
  };

  const slots = useMemo(() => timeSlotsOf(draft), [draft]);
  const openMinutes = minutesOf(draft.openTime);
  const closeMinutes = minutesOf(draft.closeTime);
  const dirty = !sameSettings(draft, settings);
  const activeConsultDays = WEEKDAYS.filter(
    (day) => consultationDayForWeekday(draft, day.value).active,
  ).length;

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const update = (patch: Partial<ClinicSettings>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError('');
    setInvalidField(null);
  };

  const toggleDay = (day: number) => {
    const opening = draft.closedDays.includes(day);
    const closedDays = opening
      ? draft.closedDays.filter((value) => value !== day)
      : [...draft.closedDays, day];
    
    
    setDraft((current) => ({
      ...current,
      closedDays,
      consultation: {
        days: {
          ...current.consultation.days,
          [String(day)]: {
            ...consultationDayForWeekday(current, day),
            active: opening,
          },
        },
      },
    }));
    setError('');
    setInvalidField(null);
  };

  const addHoliday = () => {
    if (!holidayDraft) return;
    if (holidayDraft < todayIso()) {
      setError(t('settings.holidayPast'));
      return;
    }
    if (draft.holidays.includes(holidayDraft)) {
      setError(t('settings.holidayExists'));
      return;
    }
    update({ holidays: [...draft.holidays, holidayDraft].sort() });
    setHolidayDraft(null);
  };

  const removeHoliday = (iso: string) => {
    update({ holidays: draft.holidays.filter((value) => value !== iso) });
  };

  const updateConsultDay = (weekday: number, patch: Partial<ConsultationDay>) => {
    setDraft((current) => {
      const closedDays =
        patch.active === true
          ? current.closedDays.filter((value) => value !== weekday)
          : current.closedDays;
      return {
        ...current,
        closedDays,
        consultation: {
          days: {
            ...current.consultation.days,
            [String(weekday)]: {
              ...consultationDayForWeekday(current, weekday),
              ...patch,
            },
          },
        },
      };
    });
    setError('');
    setInvalidField(null);
    setConsultIssues((current) => current.filter((issue) => issue.weekday !== weekday));
  };

  const submit = () => {
    if (closeMinutes <= openMinutes) {
      setError(t('settings.closeAfterOpen'));
      setInvalidField('closeTime');
      setTab('operational');
      focusFirstInvalid();
      return;
    }
    if (draft.sip.trim().length < 5 || draft.sip.trim().length > 80) {
      setProfileError(t('settings.errSip'));
      setError('');
      setInvalidField(null);
      setTab('operational');
      return;
    }
    if (draft.doctorName.trim().length < 3) {
      setProfileError(t('settings.errDoctorName'));
      setError('');
      setInvalidField(null);
      setTab('operational');
      return;
    }
    const waDigits = draft.whatsapp.trim().replace(/[\s()-]/g, '');
    if (!/^(\+62|62|0)8[1-9][0-9]{6,11}$/.test(waDigits)) {
      setProfileError(t('settings.errWhatsapp'));
      setError('');
      setInvalidField(null);
      setTab('operational');
      return;
    }
    if (draft.closedDays.length === 7) {
      setError(t('settings.minOneOpen'));
      setInvalidField('closedDays');
      setTab('operational');
      focusFirstInvalid();
      return;
    }
    const issues = validateConsultation(draft);
    if (issues.length > 0) {
      setError('');
      setInvalidField(null);
      setConsultIssues(issues);
      setTab('consultation');
      focusFirstInvalid();
      return;
    }
    setError('');
    setProfileError('');
    setInvalidField(null);
    setConsultIssues([]);
    saveSettings({
      ...draft,
      doctorName: draft.doctorName.trim(),
      whatsapp: draft.whatsapp.trim(),
      sip: draft.sip.trim(),
    });
    pushToast(t('consult.saved'));
  };

  const reset = () => {
    setDraft(DEFAULT_SETTINGS);
    setError('');
    setInvalidField(null);
    setConsultIssues([]);
    pushToast(t('settings.resetToast'));
  };

  return (
    <div className="space-y-4">
      <div className="anim-fade-up flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Settings2 size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
              Jam &amp; Hari Buka
              <ShieldCheck size={13} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
            </h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Perubahan langsung dipakai halaman publik, pemilihan jadwal, dan status buka praktik.
            </p>
          </div>
        </div>
        <span className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-muted">
          WIB (UTC+7)
        </span>
      </div>

      <div
        role="tablist"
        aria-label={t('consult.ariaTab')}
        className="anim-fade-up flex flex-wrap gap-2"
      >
        {(['operational', 'consultation'] as const).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`tap inline-flex h-9 items-center gap-1.5 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
              tab === key
                ? 'border-brand bg-brand text-white hover:bg-brand-hover'
                : 'border-border bg-surface text-ink hover:bg-sand'
            }`}
          >
            {key === 'operational' ? (
              <Clock3 size={13} strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <CalendarDays size={13} strokeWidth={1.8} aria-hidden="true" />
            )}
            {key === 'operational' ? t('consult.tabOperational') : t('consult.tabConsultation')}
          </button>
        ))}
      </div>

      {tab === 'operational' && (
        <>
      <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
          {t('settings.profileTitle')}
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-[96px_minmax(0,1fr)_minmax(0,1fr)] sm:items-start">
          <div className="space-y-2">
            <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-sm border border-border bg-surface-alt">
              {draft.doctorPhoto ? (
                <img src={draft.doctorPhoto} alt={draft.doctorName} className="h-full w-full object-cover" />
              ) : (
                <ImageUp size={22} strokeWidth={1.7} className="text-muted" aria-hidden="true" />
              )}
            </div>
            <label className="btn btn-secondary btn-sm inline-flex cursor-pointer items-center justify-center">
              {photoUploading ? t('common.loading') : t('settings.changePhoto')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="hidden"
                disabled={photoUploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  setProfileError('');
                  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
                  if (!allowed.includes(file.type.toLowerCase())) {
                    setProfileError(t('settings.photoFormat'));
                    return;
                  }
                  if (file.size > 5 * 1024 * 1024) {
                    setProfileError(t('settings.photoSize'));
                    return;
                  }
                  setCropFile(file);
                }}
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('settings.doctorName')} <span className="text-danger-ink">*</span>
            </span>
            <input
              value={draft.doctorName}
              onChange={(event) => {
                update({ doctorName: event.target.value });
                setProfileError('');
              }}
              placeholder={t('settings.doctorNamePh')}
              maxLength={120}
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
            <span className="mt-1 block text-[11px] text-muted">{t('settings.doctorNameHint')}</span>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('settings.whatsapp')} <span className="text-danger-ink">*</span>
            </span>
            <input
              value={draft.whatsapp}
              onChange={(event) => {
                update({ whatsapp: event.target.value });
                setProfileError('');
              }}
              placeholder="+62 823-7883-1977"
              inputMode="tel"
              maxLength={22}
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
            <span className="mt-1 block text-[11px] text-muted">{t('settings.whatsappHint')}</span>
          </label>
        </div>
        <label className="mt-4 block max-w-[420px]">
          <span className="mb-1.5 block text-[13px] font-medium text-ink">
            {t('settings.sip')} <span className="text-danger-ink">*</span>
          </span>
          <input
            value={draft.sip}
            onChange={(event) => {
              update({ sip: event.target.value });
              setProfileError('');
            }}
            placeholder={t('settings.sipPh')}
            maxLength={80}
            className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          />
          <span className="mt-1 block text-[11px] text-muted">{t('settings.sipHint')}</span>
        </label>
        {profileError && (
          <p role="alert" className="mt-3 rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">
            {profileError}
          </p>
        )}
      </section>

      <section className="anim-fade-up anim-delay-1 grid gap-4 rounded-md border border-border bg-surface p-4 shadow-hairline sm:grid-cols-3">
        <div>
          <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Clock3 size={12} strokeWidth={1.8} className="text-muted" aria-hidden="true" /> {t('settings.open')}
          </span>
          <Select
            value={draft.openTime}
            ariaLabel={t('settings.openTime')}
            options={hourOptions}
            onChange={(value) => update({ openTime: value })}
          />
        </div>
        <div data-invalid={invalidField === 'closeTime' || undefined}>
          <span className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Clock3 size={12} strokeWidth={1.8} className="text-muted" aria-hidden="true" /> {t('settings.close')}
          </span>
          <Select
            value={draft.closeTime}
            ariaLabel={t('settings.closeTime')}
            options={hourOptions}
            onChange={(value) => update({ closeTime: value })}
          />
          {error && invalidField === 'closeTime' && (
            <p role="alert" className="mt-1 text-[11px] text-danger-ink">
              {error}
            </p>
          )}
        </div>
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('settings.sessionDuration')}</span>
          <Select
            value={String(draft.slotMinutes)}
            ariaLabel={t('settings.sessionDuration')}
            options={minuteOptions}
            onChange={(value) => update({ slotMinutes: Number(value) })}
          />
        </div>
      </section>

      <section
        data-invalid={invalidField === 'closedDays' || undefined}
        className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">{t('settings.openDays')}</p>
        <p className="mt-1 text-[12px] text-muted">
          {t('settings.openDaysHint')}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {WEEKDAYS.map((day) => {
            const closed = draft.closedDays.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={!closed}
                onClick={() => toggleDay(day.value)}
                className={`tap h-9 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                  closed
                    ? 'border-border bg-surface text-muted hover:bg-sand'
                    : 'border-brand bg-brand text-white hover:bg-brand-hover'
                }`}
              >
                {day.id}
              </button>
            );
          })}
        </div>
        <p className="mt-2 font-mono text-[11px] tabular-nums text-muted">
          Buka: {openDaysLabel(draft, 'id')}
        </p>
        {error && invalidField === 'closedDays' && (
          <p role="alert" className="mt-2 text-[11px] text-danger-ink">
            {error}
          </p>
        )}
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <CalendarDays size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Tanggal libur / cuti dokter
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Tanggal ini ditutup khusus dan tidak muncul di kalender booking, meski bukan hari
              tutup rutin.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="w-full max-w-[240px]">
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('settings.addDate')}</span>
            <DateField
              value={holidayDraft}
              onChange={(iso) => setHolidayDraft(iso ?? null)}
              min={todayIso()}
              placeholder={t('settings.pickHoliday')}
              ariaLabel={t('settings.holidayDateAria')}
            />
          </div>
          <button
            type="button"
            onClick={addHoliday}
            disabled={!holidayDraft}
            className="tap inline-flex h-10 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CalendarDays size={13} strokeWidth={1.8} aria-hidden="true" />
            Tambah
          </button>
        </div>

        {draft.holidays.length === 0 ? (
          <p className="mt-3 rounded-sm border border-dashed border-border px-3 py-2 text-[11px] text-muted">
            Belum ada tanggal libur khusus.
          </p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {[...draft.holidays].sort().map((iso) => (
              <li
                key={iso}
                className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface-alt px-2.5 py-1.5 text-[11px] text-ink"
              >
                <span className="font-mono tabular-nums">{formatDateLong(iso, 'id')}</span>
                <button
                  type="button"
                  onClick={() => removeHoliday(iso)}
                  aria-label={`Hapus libur ${formatDateLong(iso, 'id')}`}
                  className="tap flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-danger-bg hover:text-danger-ink"
                >
                  <Trash2 size={12} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
            Pratinjau jam praktik
          </p>
          <span className="font-mono text-[11px] tabular-nums text-muted">
            {slots.length} sesi/hari · {slots.length * SLOT_CAPACITY} pasien/hari
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {slots.map((time) => (
            <span
              key={time}
              className="rounded-sm border border-border bg-surface-alt px-2 py-1 font-mono text-[11px] tabular-nums text-ink"
            >
              {time}
            </span>
          ))}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          Kapasitas {SLOT_CAPACITY} pasien per jam. Jam yang sudah lewat otomatis dilewati pada hari
          berjalan.
        </p>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Volume2 size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('settings.audioTitle')}
            </p>
            <p className="mt-1 text-[12px] text-muted">{t('settings.audioDesc')}</p>
          </div>
        </div>
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {([...NOTIF_EVENTS, 'default'] as NotifEvent[]).map((event) => {
            const status = audioStatus[event] ?? 'checking';
            const missing = status === 'missing';
            return (
              <li key={event} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-ink">
                    {t(`settings.audio.${event}` as TranslationKey)}
                  </p>
                  <p className="font-mono text-[10.5px] text-muted">{NOTIF_SOUND_PATHS[event]}</p>
                  {missing && event !== 'default' && (
                    <p className="mt-0.5 text-[10.5px] text-warn-ink">
                      {t('settings.audioMissing', { fallback: NOTIF_SOUND_PATHS.default })}
                    </p>
                  )}
                  {missing && event === 'default' && (
                    <p className="mt-0.5 text-[10.5px] text-warn-ink">{t('settings.audioDefaultMissing')}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    unlockNotifAudio();
                    if (audioStatus[event] === 'missing') {
                      pushToast(
                        t('settings.audioFileMissing', { path: NOTIF_SOUND_PATHS[event] }),
                      );
                      playNotifFallbackChime();
                    } else {
                      playNotifSound(event);
                    }
                  }}
                  className="tap inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <Play size={12} strokeWidth={1.9} aria-hidden="true" />
                  {t('settings.testSound')}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <LocalLanCard />
      {me?.role === 'superadmin' && <UpdateCard canManage />}
        </>
      )}

      {tab === 'consultation' && (
        <>
          <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
            <div className="flex items-start gap-3">
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
                aria-hidden="true"
              >
                <CalendarDays size={16} strokeWidth={1.7} />
              </span>
              <div>
                <h2 className="text-[15px] font-semibold text-ink">{t('consult.heading')}</h2>
                <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{t('consult.body')}</p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-sm border border-border bg-surface-alt p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('consult.clinicSummary')}
                </p>
                <p className="mt-1 font-mono text-[13px] tabular-nums text-ink">
                  {t('consult.clinicRange', {
                    open: settings.openTime,
                    close: settings.closeTime,
                  })}
                </p>
                <p className="mt-1 text-[11px] text-muted">{openDaysLabel(settings, lang)}</p>
              </div>
              <div className="rounded-sm border border-border bg-sand p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('consult.doctorSummary')}
                </p>
                <p className="mt-1 font-mono text-[13px] tabular-nums text-ink">
                  {t('consult.activeDays', { count: activeConsultDays })}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  {t('consult.patients')} · {draft.slotMinutes} {t('common.minutes')}
                </p>
              </div>
            </div>
            <p className="mt-3 rounded-sm border border-border bg-surface-alt px-3 py-2 text-[11px] leading-relaxed text-muted">
              {t('consult.compareHint')}
            </p>
          </section>

          <section className="anim-fade-up anim-delay-1 space-y-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
            {WEEKDAYS.map((day) => {
              const config = consultationDayForWeekday(draft, day.value);
              const dayLabel = t(`weekday.${day.value}` as TranslationKey);
              const timeError = consultIssues.some(
                (issue) => issue.weekday === day.value && issue.field === 'time',
              );
              const durationError = consultIssues.some(
                (issue) => issue.weekday === day.value && issue.field === 'duration',
              );
              const quotaError = consultIssues.some(
                (issue) => issue.weekday === day.value && issue.field === 'quota',
              );
              const preview = consultationSlotsForWeekday(draft, day.value);
              const step = config.slotMinutes ?? draft.slotMinutes;
              const quota = config.quota ?? DEFAULT_SLOT_QUOTA;
              return (
                <div
                  key={day.value}
                  data-invalid={timeError || durationError || quotaError || undefined}
                  className="rounded-sm border border-border bg-bg p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[13px] font-medium text-ink">{dayLabel}</p>
                    <div className="flex gap-1.5" role="group" aria-label={t('consult.ariaDay', { day: dayLabel })}>
                      <button
                        type="button"
                        aria-pressed={config.active}
                        onClick={() => updateConsultDay(day.value, { active: true })}
                        className={`tap h-8 rounded-sm border px-3 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                          config.active
                            ? 'border-brand bg-brand text-white hover:bg-brand-hover'
                            : 'border-border bg-surface text-muted hover:bg-sand'
                        }`}
                      >
                        {t('consult.active')}
                      </button>
                      <button
                        type="button"
                        aria-pressed={!config.active}
                        onClick={() => updateConsultDay(day.value, { active: false })}
                        className={`tap h-8 rounded-sm border px-3 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${
                          !config.active
                            ? 'border-brand bg-brand text-white hover:bg-brand-hover'
                            : 'border-border bg-surface text-muted hover:bg-sand'
                        }`}
                      >
                        {t('consult.closed')}
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div data-invalid={timeError || undefined}>
                      <span className="mb-1 block text-[11px] font-medium text-muted">
                        {t('consult.start')}
                      </span>
                      <Select
                        value={config.start}
                        ariaLabel={`${t('consult.start')} ${dayLabel}`}
                        options={hourOptions}
                        onChange={(value) => updateConsultDay(day.value, { start: value })}
                      />
                    </div>
                    <div data-invalid={timeError || undefined}>
                      <span className="mb-1 block text-[11px] font-medium text-muted">
                        {t('consult.end')}
                      </span>
                      <Select
                        value={config.end}
                        ariaLabel={`${t('consult.end')} ${dayLabel}`}
                        options={hourOptions}
                        onChange={(value) => updateConsultDay(day.value, { end: value })}
                      />
                      {timeError && (
                        <p role="alert" className="mt-1 text-[11px] text-danger-ink">
                          {t('consult.errTime')}
                        </p>
                      )}
                    </div>
                    <div data-invalid={durationError || undefined}>
                      <span className="mb-1 block text-[11px] font-medium text-muted">
                        {t('consult.slotDuration')}
                      </span>
                      <Select
                        value={config.slotMinutes === null ? '' : String(config.slotMinutes)}
                        ariaLabel={`${t('consult.slotDuration')} ${dayLabel}`}
                        options={[
                          {
                            value: '',
                            label: t('consult.followClinic', { minutes: draft.slotMinutes }),
                          },
                          ...CONSULTATION_MINUTES_OPTIONS.map((value) => ({
                            value: String(value),
                            label: `${value} ${t('common.minutes')}`,
                          })),
                        ]}
                        onChange={(value) =>
                          updateConsultDay(day.value, {
                            slotMinutes: value === '' ? null : Number(value),
                          })
                        }
                      />
                      {durationError && (
                        <p role="alert" className="mt-1 text-[11px] text-danger-ink">
                          {t('consult.errDuration')}
                        </p>
                      )}
                    </div>
                    <div data-invalid={quotaError || undefined}>
                      <span className="mb-1 block text-[11px] font-medium text-muted">
                        {t('consult.quota')}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        step={1}
                        inputMode="numeric"
                        value={config.quota ?? ''}
                        placeholder={t('consult.defaultQuota', { quota: DEFAULT_SLOT_QUOTA })}
                        aria-label={`${t('consult.quota')} ${dayLabel}`}
                        onChange={(event) => {
                          const raw = event.target.value.trim();
                          updateConsultDay(day.value, {
                            quota: raw === '' ? null : Number(raw),
                          });
                        }}
                        className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[13px] tabular-nums text-ink placeholder:text-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                      />
                      {quotaError && (
                        <p role="alert" className="mt-1 text-[11px] text-danger-ink">
                          {t('consult.errQuota')}
                        </p>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 font-mono text-[11px] leading-relaxed tabular-nums text-muted">
                    {config.active && preview.length > 0
                      ? `${preview.slice(0, 8).join(' · ')}${
                          preview.length > 8 ? ` … (+${preview.length - 8})` : ''
                        } · ${step} ${t('common.minutes')} · ${quota} ${t('consult.patients')}`
                      : config.active
                        ? t('consult.errTime')
                        : t('consult.dayOff')}
                  </p>
                </div>
              );
            })}
          </section>
        </>
      )}

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Megaphone size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('settings.callVoiceTitle')}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              {t('settings.callVoiceDesc')}
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('settings.callLanguage')}</span>
            <Select
              value={callPrefs.lang}
              ariaLabel={t('settings.callLanguageAria')}
              options={[
                { value: 'id', label: CALL_LANGUAGES.id.label },
                { value: 'en', label: CALL_LANGUAGES.en.label },
              ]}
              onChange={(value) => changeCallLanguage(value as CallLanguage)}
            />
          </div>
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('settings.callRate')}</span>
            <Select
              value={String(callPrefs.rate)}
              ariaLabel={t('settings.callRateAria')}
              options={[
                { value: '0.8', label: t('settings.rateSlow') },
                { value: '1', label: t('settings.rateNormal') },
                { value: '1.2', label: t('settings.rateFast') },
              ]}
              onChange={(value) => changeCallRate(Number(value))}
            />
          </div>
          <div>
            <span className="mb-1.5 block text-[13px] font-medium text-ink">{t('settings.callVoice')}</span>
            <Select
              value={callPrefs.voiceURI}
              ariaLabel={t('settings.callVoiceAria')}
              options={callVoiceOptions}
              onChange={changeCallVoice}
            />
          </div>
        </div>

        {canSpeak() &&
          (callPrefs.lang === 'id'
            ? !voices.some((voice) => isIndonesianVoice(voice) && isFemaleVoice(voice))
            : !voices.some((voice) => voice.lang.toLowerCase().startsWith('en') && isFemaleVoice(voice))) && (
            <p className="mt-3 rounded-sm bg-sand px-3 py-2 text-[11px] leading-relaxed text-sand-ink">
              {callPrefs.lang === 'id' ? t('settings.voiceFallbackId') : t('settings.voiceFallbackEn')}
            </p>
          )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={testCall}
            className="tap inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Megaphone size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('settings.testVoice')}
          </button>
          <span className="text-[11px] text-muted">
            {t('settings.voiceCount', { count: callLanguageVoices.length, lang: CALL_LANGUAGES[callPrefs.lang].label })}
            {' · '}
            {autoCallVoice ? autoCallVoice.name : t('settings.voiceNone')}
          </span>
        </div>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <KeyRound size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('settings.displayCodeTitle')}
            </p>
            <p className="mt-1 text-[12px] text-muted">
              {t('settings.displayCodeDesc')}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2">
          <div className="w-full max-w-[220px]">
            <label htmlFor="display-code-setting" className="mb-1.5 block text-[13px] font-medium text-ink">
              {t('settings.accessCode')}
            </label>
            <input
              id="display-code-setting"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={codeDraft}
              onChange={(event) => {
                setCodeDraft(event.target.value.replace(/\D/g, '').slice(0, 12));
                setCodeError('');
              }}
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[14px] tabular-nums tracking-[0.2em] text-ink focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </div>
          <button
            type="button"
            onClick={saveCode}
            disabled={codeDraft.trim() === displayCode}
            className="tap inline-flex h-10 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Save size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('settings.saveCode')}
          </button>
          <button
            type="button"
            onClick={() => {
              setCodeDraft(DEFAULT_DISPLAY_CODE);
              setCodeError('');
            }}
            className="tap inline-flex h-10 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('settings.defaultCode')}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          Default {DEFAULT_DISPLAY_CODE} · 4–12 angka. Layar yang sudah terbuka tetap terbuka sampai
          tab ditutup.
        </p>
        {codeError && <p className="mt-2 text-[11px] text-danger-ink">{codeError}</p>}
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <Lock size={16} strokeWidth={1.7} />
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              {t('settings.docHeading')}
            </p>
            <p className="mt-1 text-[12px] text-muted">{t('settings.docBody')}</p>
          </div>
        </div>

      </section>

      {error && invalidField === null && (
        <p className="rounded-sm bg-danger-bg px-3 py-2 text-[12px] text-danger-ink">{error}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={!dirty}
          className="tap inline-flex h-10 items-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Save size={14} strokeWidth={1.8} aria-hidden="true" />
          Simpan Pengaturan
        </button>
        <button
          type="button"
          onClick={reset}
          className="tap inline-flex h-10 items-center gap-1.5 rounded-sm border border-border bg-surface px-4 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          <RotateCcw size={14} strokeWidth={1.8} aria-hidden="true" />
          Kembalikan default
        </button>
        {dirty && <span className="text-[11px] text-muted">Ada perubahan belum disimpan.</span>}
      </div>

      <ToastHost />
      <AvatarCropModal
        file={cropFile}
        busy={photoUploading}
        onCancel={() => {
          if (!photoUploading) setCropFile(null);
        }}
        onConfirm={async (cropped) => {
          setPhotoUploading(true);
          setProfileError('');
          const uploaded = await api.uploadAvatar(cropped);
          setPhotoUploading(false);
          setCropFile(null);
          if (!uploaded.ok) {
            setProfileError(uploaded.message);
            return;
          }
          update({ doctorPhoto: uploaded.url });
        }}
      />
    </div>
  );
}
