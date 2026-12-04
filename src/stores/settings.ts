import { persistentAtom } from '@nanostores/persistent';
import { parseIso } from '../lib/date';
import { api } from '../lib/api';
import type { Lang } from '../lib/i18n';

export interface ClinicSettings {
  /** Jam buka, format HH:MM (WIB). */
  openTime: string;
  /** Jam tutup, format HH:MM (WIB). */
  closeTime: string;
  /** Durasi satu sesi dalam menit. */
  slotMinutes: number;
  /** Hari tutup, 0 = Minggu. */
  closedDays: number[];
}

export const DEFAULT_SETTINGS: ClinicSettings = {
  openTime: '09:00',
  closeTime: '21:00',
  slotMinutes: 30,
  closedDays: [0],
};

export const $settings = persistentAtom<ClinicSettings>('dv_clinic:settings', DEFAULT_SETTINGS, {
  encode: JSON.stringify,
  decode: JSON.parse,
});

export const saveSettings = (next: ClinicSettings): void => {
  $settings.set(next);
  void api.saveSettings(next as unknown as Record<string, unknown>);
};

/** Kode akses layar panggilan. Layar panggilan tidak memakai login staf. */
export const DEFAULT_DISPLAY_CODE = '123456';

export const $displayCode = persistentAtom<string>('dv_clinic:display_code', DEFAULT_DISPLAY_CODE);

export const isValidDisplayCode = (code: string): boolean => /^\d{4,12}$/.test(code);

export const saveDisplayCode = (code: string): void => {
  $displayCode.set(code.trim());
  void api.saveDisplayCode(code.trim());
};

/** Kunci sesi layar panggilan per tab; hilang saat tab ditutup. */
export const DISPLAY_UNLOCK_KEY = 'dv_clinic:display_unlocked';

export const minutesOf = (time: string): number => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return hour * 60 + minute;
};

export const toTimeLabel = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Jam praktik per hari berdasarkan pengaturan, mis. 09:00–20:30 tiap 30 menit. */
export const timeSlotsOf = (settings: ClinicSettings): string[] => {
  const start = minutesOf(settings.openTime);
  const end = minutesOf(settings.closeTime);
  const step = settings.slotMinutes > 0 ? settings.slotMinutes : 30;
  const slots: string[] = [];
  for (let minute = start; minute + step <= end; minute += step) slots.push(toTimeLabel(minute));
  return slots.length > 0 ? slots : [toTimeLabel(start)];
};

export const isClosedOn = (settings: ClinicSettings, iso: string): boolean =>
  settings.closedDays.includes(parseIso(iso).getDay());

/** Pilihan jam 07:00–23:00 untuk form pengaturan. */
export const HOUR_OPTIONS = Array.from({ length: 17 }, (_, index) => toTimeLabel((7 + index) * 60));

export const SLOT_MINUTE_OPTIONS = [15, 30, 45, 60];

export const WEEKDAYS: { value: number; id: string; en: string }[] = [
  { value: 1, id: 'Senin', en: 'Monday' },
  { value: 2, id: 'Selasa', en: 'Tuesday' },
  { value: 3, id: 'Rabu', en: 'Wednesday' },
  { value: 4, id: 'Kamis', en: 'Thursday' },
  { value: 5, id: 'Jumat', en: 'Friday' },
  { value: 6, id: 'Sabtu', en: 'Saturday' },
  { value: 0, id: 'Minggu', en: 'Sunday' },
];

// 2026-11-30 adalah hari Senin.
const weekdayDate = (day: number): Date => new Date(2026, 10, 30 + ((day + 6) % 7));

export const openDaysLabel = (settings: ClinicSettings, lang: Lang): string => {
  const opened = WEEKDAYS.filter((day) => !settings.closedDays.includes(day.value));
  if (opened.length === 0) return lang === 'id' ? 'Tidak ada hari buka' : 'No open days';
  if (opened.length === 7) return lang === 'id' ? 'Setiap hari' : 'Every day';
  const format = new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-GB', { weekday: 'long' });
  return opened.map((day) => format.format(weekdayDate(day.value))).join(', ');
};
