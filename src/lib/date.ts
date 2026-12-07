import { localeOf, type Lang } from './i18n';

const pad = (value: number) => String(value).padStart(2, '0');

export const isoOf = (year: number, monthIndex: number, day: number): string =>
  `${year}-${pad(monthIndex + 1)}-${pad(day)}`;

export const parseIso = (iso: string): Date => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

export const WIB_OFFSET_MINUTES = 7 * 60;

export const nowWib = (): Date => {
  const now = new Date();
  return new Date(now.getTime() + (WIB_OFFSET_MINUTES + now.getTimezoneOffset()) * 60000);
};

export const deviceOffsetHours = (): number => -new Date().getTimezoneOffset() / 60;

export const deviceOffsetLabel = (): string => {
  const hours = deviceOffsetHours();
  const absolute = Math.abs(hours);
  const value = Number.isInteger(absolute) ? String(absolute) : absolute.toFixed(1);
  return `GMT${hours >= 0 ? '+' : '-'}${value}`;
};

export const isDeviceWib = (): boolean => new Date().getTimezoneOffset() === -WIB_OFFSET_MINUTES;

export const todayIso = (): string => {
  const now = nowWib();
  return isoOf(now.getFullYear(), now.getMonth(), now.getDate());
};

export const isHoliday = (iso: string, holidays: string[] = []): boolean => holidays.includes(iso);

export const isClosed = (
  iso: string,
  closedDays: number[] = [0],
  holidays: string[] = [],
): boolean => closedDays.includes(parseIso(iso).getDay()) || isHoliday(iso, holidays);

export const isPast = (iso: string): boolean => iso < todayIso();

export const isBookable = (
  iso: string,
  closedDays: number[] = [0],
  holidays: string[] = [],
): boolean => !isClosed(iso, closedDays, holidays) && !isPast(iso);

export const slotStart = (iso: string, time: string): Date => {
  const date = parseIso(iso);
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  date.setHours(hour, minute, 0, 0);
  return date;
};

export const isSlotPast = (iso: string, time: string, now: Date = nowWib()): boolean =>
  slotStart(iso, time).getTime() <= now.getTime();

export const startOfMonth = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), 1);

export const shiftMonth = (date: Date, delta: number): Date =>
  new Date(date.getFullYear(), date.getMonth() + delta, 1);

export interface MonthCell {
  iso: string | null;
  day: number | null;
}

export const monthCells = (month: Date): MonthCell[] => {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  const cells: MonthCell[] = Array.from({ length: offset }, () => ({ iso: null, day: null }));
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ iso: isoOf(year, monthIndex, day), day });
  }
  while (cells.length % 7 !== 0) cells.push({ iso: null, day: null });
  return cells;
};

export const formatMonthYear = (month: Date, lang: Lang): string =>
  new Intl.DateTimeFormat(localeOf(lang), { month: 'long', year: 'numeric' }).format(month);

export const weekdayShort = (iso: string, lang: Lang): string =>
  new Intl.DateTimeFormat(localeOf(lang), { weekday: 'short' }).format(parseIso(iso));

export const weekdayNarrow = (lang: Lang): string[] => {
  const format = new Intl.DateTimeFormat(localeOf(lang), { weekday: 'narrow' });
  return Array.from({ length: 7 }, (_, index) => format.format(new Date(2026, 10, 30 + index)));
};

export const formatDateShort = (iso: string, lang: Lang): string =>
  new Intl.DateTimeFormat(localeOf(lang), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parseIso(iso));

export const formatDateLong = (iso: string, lang: Lang): string =>
  new Intl.DateTimeFormat(localeOf(lang), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parseIso(iso));

export const formatDayMonth = (iso: string, lang: Lang): string =>
  new Intl.DateTimeFormat(localeOf(lang), { day: 'numeric', month: 'short' }).format(parseIso(iso));

export const upcomingOpenDates = (
  count: number,
  closedDays: number[] = [0],
  from: string = todayIso(),
  holidays: string[] = [],
): string[] => {
  const dates: string[] = [];
  const cursor = parseIso(from);
  for (let guard = 0; dates.length < count && guard < 90; guard += 1) {
    const iso = isoOf(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    if (isBookable(iso, closedDays, holidays)) dates.push(iso);
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
};

export const monthOfIso = (iso: string): Date => startOfMonth(parseIso(iso));

export const addDays = (iso: string, days: number): string => {
  const date = parseIso(iso);
  date.setDate(date.getDate() + days);
  return isoOf(date.getFullYear(), date.getMonth(), date.getDate());
};

export const BOOKING_WINDOW_DAYS = 7;

export const bookingWindowMax = (from: string = todayIso()): string =>
  addDays(from, BOOKING_WINDOW_DAYS - 1);

export const isWithinBookingWindow = (iso: string, from: string = todayIso()): boolean =>
  iso >= from && iso <= bookingWindowMax(from);

export const relativeDayLabel = (iso: string, lang: Lang): string | null => {
  const today = todayIso();
  if (iso === today) return lang === 'id' ? 'Hari ini' : 'Today';
  const tomorrowDate = parseIso(today);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = isoOf(tomorrowDate.getFullYear(), tomorrowDate.getMonth(), tomorrowDate.getDate());
  if (iso === tomorrow) return lang === 'id' ? 'Besok' : 'Tomorrow';
  return null;
};
