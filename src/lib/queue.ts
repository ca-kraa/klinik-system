import { DATE_BY_DAY, type Booking, type Patient, type VisitCategory } from '../stores/seed';
import { todayIso } from './date';

const RANDOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomSuffix = (length = 5): string =>
  Array.from(
    { length },
    () => RANDOM_CHARS[Math.floor(Math.random() * RANDOM_CHARS.length)],
  ).join('');

export const nextMemberNo = (patients: Patient[], extraTaken: string[] = []): string => {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate(),
  ).padStart(2, '0')}`;
  const prefix = `MB-${ymd}-`;
  const taken = new Set(
    [...patients.map((patient) => patient.memberNo), ...extraTaken].filter(
      (value): value is string => Boolean(value),
    ),
  );
  let highest = 0;
  taken.forEach((value) => {
    if (!value.startsWith(prefix)) return;
    const parsed = Number.parseInt(value.slice(prefix.length), 10);
    if (!Number.isNaN(parsed)) highest = Math.max(highest, parsed);
  });
  let sequence = highest + 1;
  let candidate = `${prefix}${String(sequence).padStart(3, '0')}`;
  while (taken.has(candidate)) {
    sequence += 1;
    candidate = `${prefix}${String(sequence).padStart(3, '0')}`;
  }
  return candidate;
};

export const newTransactionId = (): string =>
  `DRV-${Math.floor(Date.now() / 1000)}-${randomSuffix()}`.toUpperCase();



const TICKET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TICKET_LENGTH = 6;

export const newTicketId = (): string => {
  const pick = (byte: number) => TICKET_ALPHABET[byte % TICKET_ALPHABET.length];
  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(TICKET_LENGTH);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, pick).join('');
  }
  return Array.from(
    { length: TICKET_LENGTH },
    () => pick(Math.floor(Math.random() * 256)),
  ).join('');
};

export const prefixOf = (category: VisitCategory): string =>
  category === 'Estetika' ? 'ES' : category === 'Resep' ? 'RX' : 'DV';

export const generateQueueCode = (
  bookings: Booking[],
  category: VisitCategory,
  date?: string,
): string => {
  const prefix = prefixOf(category);
  const targetDate = String(date ?? '').trim();
  const scoped = (bookings ?? []).filter((booking) => {
    if ((booking as { deletedAt?: string })?.deletedAt) return false;
    if (String(booking?.status ?? '') === 'Cancelled') return false;
    if (targetDate && String(booking?.date ?? '') !== targetDate) return false;
    return String(booking?.code ?? '').startsWith(`${prefix}-`);
  });
  const taken = new Set(scoped.map((booking) => String(booking?.code ?? '').trim()));
  let highest = scoped.reduce((max, booking) => {
    const value = Number.parseInt(String(booking.code).slice(prefix.length + 1), 10);
    return Number.isNaN(value) ? max : Math.max(max, value);
  }, 0);
  let candidate = `${prefix}-${String(highest + 1).padStart(3, '0')}`;
  while (taken.has(candidate)) {
    highest += 1;
    candidate = `${prefix}-${String(highest + 1).padStart(3, '0')}`;
  }
  return candidate;
};

export const queueOf = (bookings: Booking[], day: Booking['day']): Booking[] => {
  const iso = day === 'today' ? todayIso() : DATE_BY_DAY[day]?.iso;
  return bookings
    .filter((booking) => (booking.date ?? DATE_BY_DAY[booking.day]?.iso) === iso)
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time));
};

export const positionOf = (bookings: Booking[], code: string): number => {
  const queue = queueOf(bookings, 'today').filter((booking) => booking.status !== 'Completed');
  const index = queue.findIndex((booking) => booking.code === code);
  return index === -1 ? 0 : index + 1;
};

export const walkInsLeft = (slots: Record<string, 'available' | 'booked'>): number =>
  Object.values(slots).filter((state) => state === 'available').length;
