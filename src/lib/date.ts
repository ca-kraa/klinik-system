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

/** Zona waktu praktik bila pengaturan belum menyediakan nilainya. */
export const CLINIC_TIMEZONE = 'Asia/Jakarta';

/**
 * Slot yang mulai kurang dari 15 menit lagi dianggap lewat agar pasien tidak
 * memesan jam yang sudah hampir habis.
 */
export const SLOT_PAST_BUFFER_MINUTES = 15;

export interface ClinicClock {
  iso: string;
  /** Menit sejak tengah malam waktu praktik. */
  minutes: number;
}

/**
 * Jam dinding "sekarang" di zona waktu praktik. Memakai Intl, bukan
 * `getHours()`, supaya hasilnya sama di perangkat dengan zona waktu apa pun.
 */
export const clinicClock = (
  timeZone: string = CLINIC_TIMEZONE,
  now: Date = new Date(),
): ClinicClock => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const part = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((item) => item.type === type)?.value ?? '00';
    return {
      iso: `${part('year')}-${part('month')}-${part('day')}`,
      minutes: Number(part('hour')) * 60 + Number(part('minute')),
    };
  } catch {
    // Nama zona waktu tidak valid di pengaturan lama: kembali ke WIB.
    const wib = nowWib();
    return {
      iso: isoOf(wib.getFullYear(), wib.getMonth(), wib.getDate()),
      minutes: wib.getHours() * 60 + wib.getMinutes(),
    };
  }
};

const minutesOfTime = (time: string): number => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  return hour * 60 + minute;
};

export const deviceOffsetHours = (): number => -new Date().getTimezoneOffset() / 60;

export const deviceOffsetLabel = (): string => {
  const hours = deviceOffsetHours();
  const absolute = Math.abs(hours);
  const value = Number.isInteger(absolute) ? String(absolute) : absolute.toFixed(1);
  return `GMT${hours >= 0 ? '+' : '-'}${value}`;
};

export const isDeviceWib = (): boolean => new Date().getTimezoneOffset() === -WIB_OFFSET_MINUTES;

export const todayIso = (timeZone: string = CLINIC_TIMEZONE): string => clinicClock(timeZone).iso;

export const isHoliday = (iso: string, holidays: string[] = []): boolean => holidays.includes(iso);

export const isClosed = (
  iso: string,
  closedDays: number[] = [],
  holidays: string[] = [],
): boolean => closedDays.includes(parseIso(iso).getDay()) || isHoliday(iso, holidays);

export const isPast = (iso: string, timeZone: string = CLINIC_TIMEZONE): boolean =>
  iso < todayIso(timeZone);

export const isBookable = (
  iso: string,
  closedDays: number[] = [],
  holidays: string[] = [],
  timeZone: string = CLINIC_TIMEZONE,
): boolean => !isClosed(iso, closedDays, holidays) && !isPast(iso, timeZone);

export const slotStart = (iso: string, time: string): Date => {
  const date = parseIso(iso);
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  date.setHours(hour, minute, 0, 0);
  return date;
};

export const isSlotPast = (
  iso: string,
  time: string,
  timeZone: string = CLINIC_TIMEZONE,
): boolean => {
  const clock = clinicClock(timeZone);
  if (iso !== clock.iso) return iso < clock.iso;
  return minutesOfTime(time) < clock.minutes + SLOT_PAST_BUFFER_MINUTES;
};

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

/** Nama hari lengkap, mis. "Sabtu". */
export const weekdayLong = (iso: string, lang: Lang): string =>
  new Intl.DateTimeFormat(localeOf(lang), { weekday: 'long' }).format(parseIso(iso));

export const weekdayNarrow = (lang: Lang): string[] => {
  // Tiga huruf agar tidak ambigu (Sen/Sel/Rab…), bukan satu huruf.
  const format = new Intl.DateTimeFormat(localeOf(lang), { weekday: 'short' });
  return Array.from({ length: 7 }, (_, index) =>
    format.format(new Date(2026, 10, 30 + index)).replace(/\.$/, ''),
  );
};

/** Format tanggal baku aplikasi: DD-MM-YYYY. */
export const formatDmy = (iso: string): string =>
  `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

export const formatDateShort = (iso: string, _lang: Lang = 'id'): string => formatDmy(iso);

// Seluruh tampilan tanggal memakai DD-MM-YYYY sesuai standar aplikasi.
export const formatDateLong = (iso: string, _lang: Lang = 'id'): string => formatDmy(iso);

export const formatDayMonth = (iso: string, _lang: Lang = 'id'): string => formatDmy(iso);

/** Tanggal panjang bernomor, mis. "17 Desember 2026". */
export const formatDateNatural = (iso: string, lang: Lang = 'id'): string =>
  new Intl.DateTimeFormat(localeOf(lang), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parseIso(iso));

export const upcomingOpenDates = (
  count: number,
  closedDays: number[] = [],
  from: string = todayIso(),
  holidays: string[] = [],
  timeZone: string = CLINIC_TIMEZONE,
): string[] => {
  const dates: string[] = [];
  const cursor = parseIso(from);
  for (let guard = 0; dates.length < count && guard < 90; guard += 1) {
    const iso = isoOf(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
    if (isBookable(iso, closedDays, holidays, timeZone)) dates.push(iso);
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
