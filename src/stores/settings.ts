import { persistentStore } from '../lib/store';
import { parseIso } from '../lib/date';
import { api, fetchPublicSettings } from '../lib/api';
import type { Lang } from '../lib/i18n';
import { DOCTOR } from '../lib/clinicConfig';

export interface ConsultationDay {
  active: boolean;
  start: string;
  end: string;
  /** Durasi slot konsultasi (menit); null = ikuti durasi praktik. */
  slotMinutes: number | null;
  /** Kuota pasien per slot; null = pakai kuota bawaan. */
  quota: number | null;
}

export interface ConsultationSettings {
  /** Kunci 0 (Minggu) sampai 6 (Sabtu). */
  days: Record<string, ConsultationDay>;
}

export interface ClinicSettings {
  openTime: string;
  closeTime: string;
  slotMinutes: number;
  closedDays: number[];
  /** Profil praktik yang tampil di halaman publik. */
  doctorName: string;
  doctorPhoto: string;
  whatsapp: string;
  /** Nomor Surat Izin Praktik (SIP) dokter; tampil di footer dan dokumen. */
  sip: string;
  /** Tanggal libur khusus (ISO), di luar hari tutup rutin. */
  holidays: string[];
  /** Zona waktu praktik (IANA), dipakai untuk menentukan "sekarang" di jadwal. */
  timezone: string;
  /** Jam konsultasi dokter, terpisah dari jam operasional praktik. */
  consultation: ConsultationSettings;
}

export const DEFAULT_SLOT_QUOTA = 4;
export const DEFAULT_DOCTOR_NAME = 'dr. Nadine Kusuma, Sp.DVE';
export const DEFAULT_DOCTOR_PHOTO = '/images/doctor.jpg';
export const DEFAULT_WHATSAPP = '+62 823-7883-1977';
export const DEFAULT_SIP = DOCTOR.sip;
export const CONSULTATION_MINUTES_OPTIONS = [15, 30, 45, 60];
export const CONSULTATION_SLOT_MIN = 5;
export const CONSULTATION_SLOT_MAX = 240;
export const CONSULTATION_QUOTA_MIN = 1;
export const CONSULTATION_QUOTA_MAX = 200;

const CLOCK_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const baseConsultationDays = (
  openTime: string,
  closeTime: string,
  closedDays: number[],
): Record<string, ConsultationDay> => {
  const days: Record<string, ConsultationDay> = {};
  for (let day = 0; day <= 6; day += 1) {
    days[String(day)] = {
      active: !closedDays.includes(day),
      start: openTime,
      end: closeTime,
      slotMinutes: null,
      quota: null,
    };
  }
  return days;
};

export const defaultConsultationFor = (
  settings: Pick<ClinicSettings, 'openTime' | 'closeTime' | 'closedDays'>,
): ConsultationSettings => ({
  days: baseConsultationDays(settings.openTime, settings.closeTime, settings.closedDays),
});

const normalizeConsultation = (
  raw: unknown,
  fallback: ConsultationSettings,
): ConsultationSettings => {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as { days?: unknown }).days
      : null;
  const days: Record<string, ConsultationDay> = {};
  for (let day = 0; day <= 6; day += 1) {
    const key = String(day);
    const base = fallback.days[key];
    const value =
      source && typeof source === 'object' && !Array.isArray(source)
        ? (source as Record<string, unknown>)[key]
        : undefined;
    const input =
      value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
    const start =
      typeof input.start === 'string' && CLOCK_PATTERN.test(input.start) ? input.start : base.start;
    const end =
      typeof input.end === 'string' && CLOCK_PATTERN.test(input.end) ? input.end : base.end;
    const startMinutes = minutesOf(start);
    const endMinutes = minutesOf(end);
    const validRange = startMinutes < endMinutes;
    const slotRaw = input.slotMinutes;
    const slotNumber = slotRaw === null || slotRaw === undefined || slotRaw === '' ? null : Number(slotRaw);
    const slotMinutes =
      slotNumber !== null &&
      Number.isInteger(slotNumber) &&
      slotNumber >= CONSULTATION_SLOT_MIN &&
      slotNumber <= CONSULTATION_SLOT_MAX
        ? slotNumber
        : null;
    const quotaRaw = input.quota;
    const quotaNumber = quotaRaw === null || quotaRaw === undefined || quotaRaw === '' ? null : Number(quotaRaw);
    const quota =
      quotaNumber !== null &&
      Number.isInteger(quotaNumber) &&
      quotaNumber >= CONSULTATION_QUOTA_MIN &&
      quotaNumber <= CONSULTATION_QUOTA_MAX
        ? quotaNumber
        : null;
    days[key] = {
      active: typeof input.active === 'boolean' ? input.active : base.active,
      start: validRange ? start : base.start,
      end: validRange ? end : base.end,
      slotMinutes,
      quota,
    };
  }
  return { days };
};

const normalizeSettingsValue = (value: unknown): ClinicSettings => {
  const parsed = (
    value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  ) as Partial<ClinicSettings>;
  const openTime =
    typeof parsed.openTime === 'string' && CLOCK_PATTERN.test(parsed.openTime)
      ? parsed.openTime
      : '09:00';
  const closeTime =
    typeof parsed.closeTime === 'string' && CLOCK_PATTERN.test(parsed.closeTime)
      ? parsed.closeTime
      : '17:00';
  const closedDays = Array.isArray(parsed.closedDays)
    ? parsed.closedDays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    : [0];
  const base: ClinicSettings = {
    openTime,
    closeTime,
    slotMinutes:
      typeof parsed.slotMinutes === 'number' && parsed.slotMinutes > 0
        ? parsed.slotMinutes
        : 30,
    closedDays,
    holidays: Array.isArray(parsed.holidays) ? parsed.holidays : [],
    doctorName:
      typeof parsed.doctorName === 'string' && parsed.doctorName.trim()
        ? parsed.doctorName.trim()
        : DEFAULT_DOCTOR_NAME,
    doctorPhoto:
      typeof parsed.doctorPhoto === 'string' && parsed.doctorPhoto.trim()
        ? parsed.doctorPhoto.trim()
        : DEFAULT_DOCTOR_PHOTO,
    whatsapp:
      typeof parsed.whatsapp === 'string' && parsed.whatsapp.trim()
        ? parsed.whatsapp.trim()
        : DEFAULT_WHATSAPP,
    sip:
      typeof parsed.sip === 'string' && parsed.sip.trim()
        ? parsed.sip.trim()
        : DEFAULT_SIP,
    timezone:
      typeof parsed.timezone === 'string' && parsed.timezone.trim()
        ? parsed.timezone.trim()
        : 'Asia/Jakarta',
    consultation: defaultConsultationFor({ openTime, closeTime, closedDays }),
  };
  // Pertahankan field tambahan dari server (mis. confidentialPrint).
  const merged = { ...parsed, ...base } as ClinicSettings;
  const fallback = defaultConsultationFor(base);
  merged.consultation = parsed.consultation
    ? normalizeConsultation(parsed.consultation, fallback)
    : fallback;
  return merged;
};

export const normalizeClinicSettings = (value: unknown): ClinicSettings =>
  normalizeSettingsValue(value);

export const DEFAULT_SETTINGS: ClinicSettings = normalizeSettingsValue({
  openTime: '09:00',
  closeTime: '17:00',
  slotMinutes: 30,
  closedDays: [0],
  holidays: [],
  doctorName: DEFAULT_DOCTOR_NAME,
  doctorPhoto: DEFAULT_DOCTOR_PHOTO,
  whatsapp: DEFAULT_WHATSAPP,
  sip: DEFAULT_SIP,
  timezone: 'Asia/Jakarta',
});

export const $settings = persistentStore<ClinicSettings>('dv_clinic:settings', DEFAULT_SETTINGS, {
  encode: JSON.stringify,
  // State server lama bisa berisi `settings: null`; selalu lengkapi dengan default.
  decode: (value) => normalizeSettingsValue(JSON.parse(value) as Partial<ClinicSettings> | null),
});

let publicSettingsSync: Promise<ClinicSettings | null> | null = null;
let publicSettingsSyncedAt = 0;
const PUBLIC_SETTINGS_TTL_MS = 30_000;

/** Ambil pengaturan publik dari server agar kalender/jam praktik tidak memakai localStorage basi. */
export const syncPublicSettings = (force = false): Promise<ClinicSettings | null> => {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!force && Date.now() - publicSettingsSyncedAt < PUBLIC_SETTINGS_TTL_MS) {
    return Promise.resolve($settings.get());
  }
  if (publicSettingsSync) return publicSettingsSync;
  publicSettingsSync = fetchPublicSettings()
    .then((remote) => {
      if (!remote) return null;
      const next = normalizeClinicSettings(remote);
      const current = $settings.get();
      if (JSON.stringify(current) !== JSON.stringify(next)) $settings.set(next);
      publicSettingsSyncedAt = Date.now();
      return next;
    })
    .finally(() => {
      publicSettingsSync = null;
    });
  return publicSettingsSync;
};

export const saveSettings = (next: ClinicSettings): void => {
  $settings.set(next);
  void api.saveSettings(next as unknown as Record<string, unknown>);
};

export const DEFAULT_DISPLAY_CODE = '123456';

export const $displayCode = persistentStore<string>('dv_clinic:display_code', DEFAULT_DISPLAY_CODE);

export const isValidDisplayCode = (code: string): boolean => /^\d{4,12}$/.test(code);

export const saveDisplayCode = (code: string): void => {
  $displayCode.set(code.trim());
  void api.saveDisplayCode(code.trim());
};

export const DISPLAY_UNLOCK_KEY = 'dv_clinic:display_unlocked';

// Fungsi (bukan const) agar hoisted: normalizeConsultation memanggil ini saat
// persistentStore menjalankan decode di inisialisasi modul. Sebelumnya const ini
// berada di bawah store sehingga memicu TDZ ReferenceError saat localStorage berisi
// pengaturan tersimpan, dan semua island yang mengimpor settings gagal hidrasi.
export function minutesOf(time: string): number {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export const toTimeLabel = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const slotsBetween = (start: string, end: string, stepMinutes: number): string[] => {
  const startMinute = minutesOf(start);
  const endMinute = minutesOf(end);
  const step = stepMinutes > 0 ? stepMinutes : 30;
  const slots: string[] = [];
  for (let minute = startMinute; minute + step <= endMinute; minute += step) {
    slots.push(toTimeLabel(minute));
  }
  return slots;
};

/** Slot jam operasional praktik (dipakai untuk layanan resep / non-konsultasi). */
export const timeSlotsOf = (settings: ClinicSettings): string[] => {
  const slots = slotsBetween(settings.openTime, settings.closeTime, settings.slotMinutes);
  return slots.length > 0 ? slots : [toTimeLabel(minutesOf(settings.openTime))];
};

export const isClosedOn = (settings: ClinicSettings, iso: string): boolean =>
  settings.closedDays.includes(parseIso(iso).getDay()) ||
  (settings.holidays ?? []).includes(iso);

export const consultationDayForWeekday = (
  settings: ClinicSettings,
  weekday: number,
): ConsultationDay => {
  const fallback = defaultConsultationFor(settings).days[String(weekday)];
  const day = settings.consultation?.days?.[String(weekday)];
  return day ? { ...fallback, ...day } : fallback;
};

/** Jam konsultasi dokter untuk satu tanggal (ISO). Kosong bila praktik tutup atau hari Libur. */
export const consultationSlotsOn = (settings: ClinicSettings, iso: string): string[] => {
  if (isClosedOn(settings, iso)) return [];
  const day = consultationDayForWeekday(settings, parseIso(iso).getDay());
  if (!day.active) return [];
  return slotsBetween(day.start, day.end, day.slotMinutes ?? settings.slotMinutes);
};

export const consultationSlotsForWeekday = (
  settings: ClinicSettings,
  weekday: number,
): string[] => {
  const day = consultationDayForWeekday(settings, weekday);
  if (!day.active) return [];
  return slotsBetween(day.start, day.end, day.slotMinutes ?? settings.slotMinutes);
};

export const consultationQuotaOn = (settings: ClinicSettings, iso: string): number => {
  const day = consultationDayForWeekday(settings, parseIso(iso).getDay());
  return day.quota ?? DEFAULT_SLOT_QUOTA;
};

export const consultationQuotaForWeekday = (settings: ClinicSettings, weekday: number): number => {
  const day = consultationDayForWeekday(settings, weekday);
  return day.quota ?? DEFAULT_SLOT_QUOTA;
};

export interface ConsultationIssue {
  weekday: number;
  field: 'time' | 'duration' | 'quota';
}

/** Validasi pengaturan jam konsultasi; mengembalikan daftar isian tidak sah. */
export const validateConsultation = (settings: ClinicSettings): ConsultationIssue[] => {
  const issues: ConsultationIssue[] = [];
  for (let weekday = 0; weekday <= 6; weekday += 1) {
    const day = consultationDayForWeekday(settings, weekday);
    if (!CLOCK_PATTERN.test(day.start) || !CLOCK_PATTERN.test(day.end)) {
      issues.push({ weekday, field: 'time' });
    } else if (minutesOf(day.start) >= minutesOf(day.end)) {
      issues.push({ weekday, field: 'time' });
    }
    if (day.active) {
      if (
        day.slotMinutes !== null &&
        (!Number.isInteger(day.slotMinutes) ||
          day.slotMinutes < CONSULTATION_SLOT_MIN ||
          day.slotMinutes > CONSULTATION_SLOT_MAX)
      ) {
        issues.push({ weekday, field: 'duration' });
      }
      if (
        day.quota !== null &&
        (!Number.isInteger(day.quota) ||
          day.quota < CONSULTATION_QUOTA_MIN ||
          day.quota > CONSULTATION_QUOTA_MAX)
      ) {
        issues.push({ weekday, field: 'quota' });
      }
    }
  }
  return issues;
};

export const HOUR_OPTIONS = Array.from({ length: 17 }, (_, index) => toTimeLabel((7 + index) * 60));

export const SLOT_MINUTE_OPTIONS = [15, 30, 45, 60];

export const WEEKDAYS: { value: number; id: string }[] = [
  { value: 1, id: 'Senin' },
  { value: 2, id: 'Selasa' },
  { value: 3, id: 'Rabu' },
  { value: 4, id: 'Kamis' },
  { value: 5, id: 'Jumat' },
  { value: 6, id: 'Sabtu' },
  { value: 0, id: 'Minggu' },
];

const weekdayDate = (day: number): Date => new Date(2026, 10, 30 + ((day + 6) % 7));

export const openDaysLabel = (settings: ClinicSettings, _lang: Lang = 'id'): string => {
  const opened = WEEKDAYS.filter((day) => !settings.closedDays.includes(day.value));
  if (opened.length === 0) return 'Tidak ada hari buka';
  if (opened.length === 7) return 'Setiap hari';
  const format = new Intl.DateTimeFormat('id-ID', { weekday: 'long' });
  return opened.map((day) => format.format(weekdayDate(day.value))).join(', ');
};
