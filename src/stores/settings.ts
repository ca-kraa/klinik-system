import { persistentStore } from '../lib/store';
import { parseIso } from '../lib/date';
import { api } from '../lib/api';
import type { Lang } from '../lib/i18n';

export interface ClinicSettings {
  openTime: string;
  closeTime: string;
  slotMinutes: number;
  closedDays: number[];
  /** Tanggal libur khusus (ISO), di luar hari tutup rutin. */
  holidays: string[];
  /** Zona waktu klinik (IANA), dipakai untuk menentukan "sekarang" di jadwal. */
  timezone: string;
  /**
   * Sertakan watermark RAHASIA saat mencetak rekam medis. PDF Lihat/unduh
   * selalu diberi watermark; hanya jalur cetak yang bisa dimatikan.
   */
  confidentialPrint: boolean;
}

export const DEFAULT_SETTINGS: ClinicSettings = {
  openTime: '09:00',
  closeTime: '21:00',
  slotMinutes: 30,
  closedDays: [0],
  holidays: [],
  timezone: 'Asia/Jakarta',
  confidentialPrint: true,
};

export const $settings = persistentStore<ClinicSettings>('dv_clinic:settings', DEFAULT_SETTINGS, {
  encode: JSON.stringify,
  // State server lama bisa berisi `settings: null`; selalu lengkapi dengan default.
  decode: (value) => {
    const parsed = (JSON.parse(value) as Partial<ClinicSettings> | null) ?? {};
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      closedDays: Array.isArray(parsed.closedDays) ? parsed.closedDays : DEFAULT_SETTINGS.closedDays,
      holidays: Array.isArray(parsed.holidays) ? parsed.holidays : [],
      timezone:
        typeof parsed.timezone === 'string' && parsed.timezone.trim()
          ? parsed.timezone.trim()
          : DEFAULT_SETTINGS.timezone,
      confidentialPrint:
        typeof parsed.confidentialPrint === 'boolean'
          ? parsed.confidentialPrint
          : DEFAULT_SETTINGS.confidentialPrint,
    };
  },
});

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

export const minutesOf = (time: string): number => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return hour * 60 + minute;
};

export const toTimeLabel = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export const timeSlotsOf = (settings: ClinicSettings): string[] => {
  const start = minutesOf(settings.openTime);
  const end = minutesOf(settings.closeTime);
  const step = settings.slotMinutes > 0 ? settings.slotMinutes : 30;
  const slots: string[] = [];
  for (let minute = start; minute + step <= end; minute += step) slots.push(toTimeLabel(minute));
  return slots.length > 0 ? slots : [toTimeLabel(start)];
};

export const isClosedOn = (settings: ClinicSettings, iso: string): boolean =>
  settings.closedDays.includes(parseIso(iso).getDay()) ||
  (settings.holidays ?? []).includes(iso);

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
