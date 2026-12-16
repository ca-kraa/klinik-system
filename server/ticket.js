import { randomBytes } from 'node:crypto';

const TICKET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** ID tiket publik pendek (6 karakter) yang tidak mudah tertukar. */
export const newTicketId = () =>
  Array.from(randomBytes(6), (byte) => TICKET_ALPHABET[byte % TICKET_ALPHABET.length]).join('');

export const uniqueTicketId = (bookings = []) => {
  const used = new Set(bookings.map((booking) => String(booking.publicId ?? '').toUpperCase()));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = newTicketId();
    if (!used.has(candidate)) return candidate;
  }
  return newTicketId();
};
