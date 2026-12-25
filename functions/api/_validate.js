// Helper validasi bersama Pages Functions — paritas dengan server/api.js.
export const BOOKING_STATUSES = new Set(['Booked', 'Checked-In', 'In Room', 'Completed']);
export const SLOT_STATES = new Set(['available', 'booked']);
export const MAX_CONCERN_CHARS = 500;
export const MAX_RX_NOTE_CHARS = 1000;
export const MAX_RX_NAME_CHARS = 120;
export const MAX_PHOTO_DATA_URL_CHARS = 1_500_000;
export const MAX_INVOICE_ITEMS = 100;
export const STAFF_ROLES = ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'];

const MAX_ITEM_QTY = 999;
const MAX_ITEM_PRICE = 100_000_000;

export const normalizeInvoiceItems = (value) => {
  if (!Array.isArray(value) || value.length > MAX_INVOICE_ITEMS) return null;
  const items = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const label = String(raw.label ?? '').trim();
    if (!label || label.length > 160) return null;
    const qty = Number(raw.qty);
    const unit = Number(raw.unit);
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_ITEM_QTY) return null;
    if (!Number.isFinite(unit) || unit < 0 || unit > MAX_ITEM_PRICE) return null;
    items.push({ ...raw, label, qty, unit });
  }
  return items;
};

export const normalizeStockCount = (value) => {
  if (value === null) return { ok: true, value: null };
  if (value === undefined || value === '') return { ok: true, value: null };
  const count = Number(value);
  if (!Number.isFinite(count) || count < 0 || !Number.isInteger(count)) return { ok: false };
  return { ok: true, value: count };
};

export const isTherapistBookingValid = (booking, staffList) => {
  const assigned = (staffList ?? []).find(
    (member) => member.id === booking.therapistId && member.role === 'terapis' && member.active !== false,
  );
  return assigned ?? null;
};
