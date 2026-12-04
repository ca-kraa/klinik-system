import type { Booking, Invoice, Patient, VisitCategory } from '../stores/seed';

/** Tanggal WIB (UTC+7) sebagai dasar penomoran harian. */
const wibNow = (): Date => new Date(Date.now() + 7 * 60 * 60 * 1000);

const dailyPrefix = (prefix: string): string => {
  const now = wibNow();
  return `${prefix}-${String(now.getUTCDate()).padStart(2, '0')}${String(now.getUTCMonth() + 1).padStart(
    2,
    '0',
  )}${String(now.getUTCFullYear()).slice(-2)}`;
};

/**
 * No. Member kecantikan berjalan berdampingan dengan No. RM: satu pasien tetap
 * punya satu rekam medis, dan member mendapat nomor program `MB-DDMMYY-NNN`.
 */
export const nextMemberNo = (patients: Patient[]): string => {
  const prefix = dailyPrefix('MB');
  const highest = patients.reduce((max, patient) => {
    const value = String(patient.memberNo ?? '');
    if (!value.startsWith(`${prefix}-`)) return max;
    const parsed = Number.parseInt(value.slice(prefix.length + 1), 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
};

/** ID transaksi kasir apotek: `TRX-YYMMDD-NNN`, urut per hari. */
export const nextTransactionId = (invoices: Invoice[]): string => {
  const now = wibNow();
  const prefix = `TRX-${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(
    2,
    '0',
  )}${String(now.getUTCDate()).padStart(2, '0')}`;
  const highest = invoices.reduce((max, invoice) => {
    const value = String(invoice.transactionId ?? '');
    if (!value.startsWith(`${prefix}-`)) return max;
    const parsed = Number.parseInt(value.slice(prefix.length + 1), 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
};

export const prefixOf = (category: VisitCategory): string =>
  category === 'Estetika' ? 'ES' : category === 'Resep' ? 'RX' : 'DV';

export const generateQueueCode = (bookings: Booking[], category: VisitCategory): string => {
  const prefix = prefixOf(category);
  const highest = bookings
    .filter((booking) => booking.code.startsWith(`${prefix}-`))
    .reduce((max, booking) => {
      const value = Number.parseInt(booking.code.slice(prefix.length + 1), 10);
      return Number.isNaN(value) ? max : Math.max(max, value);
    }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
};

export const queueOf = (bookings: Booking[], day: Booking['day']): Booking[] =>
  bookings
    .filter((booking) => booking.day === day)
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time));

export const positionOf = (bookings: Booking[], code: string): number => {
  const queue = queueOf(bookings, 'today').filter((booking) => booking.status !== 'Completed');
  const index = queue.findIndex((booking) => booking.code === code);
  return index === -1 ? 0 : index + 1;
};

export const walkInsLeft = (slots: Record<string, 'available' | 'booked'>): number =>
  Object.values(slots).filter((state) => state === 'available').length;
