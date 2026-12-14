import { DATE_BY_DAY, type Booking, type Patient, type VisitCategory } from '../stores/seed';
import { todayIso } from './date';

const RANDOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomSuffix = (length = 5): string =>
  Array.from(
    { length },
    () => RANDOM_CHARS[Math.floor(Math.random() * RANDOM_CHARS.length)],
  ).join('');

export const nextMemberNo = (patients: Patient[]): string => {
  const taken = new Set(
    patients.map((patient) => patient.memberNo).filter((value): value is string => Boolean(value)),
  );
  const stamp = Date.now();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = `MB-${stamp}-${randomSuffix(5)}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `MB-${stamp}-${randomSuffix(8)}`;
};

export const newTransactionId = (): string =>
  `DRV-${Math.floor(Date.now() / 1000)}-${randomSuffix()}`.toUpperCase();

// ID tiket publik: 6 karakter acak tanpa huruf/angka yang mudah tertukar
// (O/0, I/1). Pendek agar mudah dibaca ulang dari tiket cetak.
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
  date: string,
): string => {
  const prefix = prefixOf(category);
  const queueToday = bookings.filter(
    (booking) => (booking.date ?? DATE_BY_DAY[booking.day]?.iso) === date,
  );
  const highest = queueToday
    .filter((booking) => booking.code.startsWith(`${prefix}-`))
    .reduce((max, booking) => {
      const value = Number.parseInt(booking.code.slice(prefix.length + 1), 10);
      return Number.isNaN(value) ? max : Math.max(max, value);
    }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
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
