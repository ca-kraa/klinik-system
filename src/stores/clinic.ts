import { atom } from 'nanostores';
import { persistentAtom } from '@nanostores/persistent';
import {
  SEED_BOOKINGS,
  SEED_INVOICES,
  SEED_PRESCRIPTIONS,
  SEED_SLOTS,
  SEED_UI,
  DOCTOR,
  type Booking,
  type BookingStatus,
  type DayKey,
  type Invoice,
  type Prescription,
  type RxItem,
  type SlotMap,
  type SlotState,
  type UiState,
  type VisitCategory,
} from './seed';
import { formatClock } from '../lib/format';
import { generateQueueCode } from '../lib/queue';

const codec = {
  encode: JSON.stringify,
  decode: JSON.parse,
};

export const $bookings = persistentAtom<Booking[]>('dv_clinic:bookings', SEED_BOOKINGS, codec);
export const $slots = persistentAtom<SlotMap>('dv_clinic:slots', SEED_SLOTS, codec);
export const $prescriptions = persistentAtom<Prescription[]>('dv_clinic:prescriptions', SEED_PRESCRIPTIONS, codec);
export const $invoices = persistentAtom<Invoice[]>('dv_clinic:invoices', SEED_INVOICES, codec);
export const $soap = persistentAtom<Record<string, Soap>>('dv_clinic:soap', {}, codec);
export const $rxDrafts = persistentAtom<Record<string, RxItem[]>>('dv_clinic:rx-drafts', {}, codec);
export const $ui = persistentAtom<UiState>('dv_clinic:ui', SEED_UI, codec);

export const $selectedSlot = atom<{ day: DayKey; time: string } | null>(null);
export const $activePatient = atom<string | null>(null);

export interface Soap {
  s: string;
  o: string;
  a: string;
  p: string;
}

export const EMPTY_SOAP: Soap = { s: '', o: '', a: '', p: '' };

export interface NewBookingInput {
  name: string;
  phone: string;
  dob?: string;
  nik?: string;
  category: VisitCategory;
  concern?: string;
  day: DayKey;
  time: string;
  online: boolean;
}

const relabelInvoice = (stage: Invoice['stage']): Invoice['stage'] => stage;

export const setDay = (day: DayKey): void => {
  $ui.set({ ...$ui.get(), day });
};

export const setSlotState = (day: DayKey, time: string, state: SlotState): void => {
  const slots = $slots.get();
  $slots.set({
    ...slots,
    [day]: {
      ...(slots[day] ?? {}),
      [time]: state,
    },
  });
};

export const createBooking = (input: NewBookingInput): Booking => {
  const bookings = $bookings.get();
  const booking: Booking = {
    code: generateQueueCode(bookings, input.category),
    name: input.name.trim(),
    phone: input.phone.trim(),
    category: input.category,
    time: input.time,
    status: 'Booked',
    day: input.day,
    online: input.online,
    dob: input.dob?.trim() || undefined,
    nik: input.nik?.trim() || undefined,
    concern: input.concern?.trim() || undefined,
    allergies: [],
  };
  $bookings.set([...bookings, booking]);
  setSlotState(input.day, input.time, 'booked');
  return booking;
};

export const updateBookingStatus = (code: string, status: BookingStatus): void => {
  $bookings.set($bookings.get().map((booking) => (booking.code === code ? { ...booking, status } : booking)));
};

export const cancelBooking = (code: string): void => {
  const booking = $bookings.get().find((item) => item.code === code);
  if (!booking) return;
  $bookings.set($bookings.get().filter((item) => item.code !== code));
  setSlotState(booking.day, booking.time, 'available');
};

export const findBooking = (code: string): Booking | undefined =>
  $bookings.get().find((booking) => booking.code.toUpperCase() === code.trim().toUpperCase());

export const saveSoap = (code: string, soap: Soap): void => {
  $soap.set({ ...$soap.get(), [code]: soap });
};

export const ensureSoap = (code: string): Soap => {
  const existing = $soap.get()[code];
  if (existing) return existing;
  const booking = $bookings.get().find((item) => item.code === code);
  const draft: Soap = {
    s: booking?.concern ?? '',
    o: '',
    a: '',
    p: '',
  };
  saveSoap(code, draft);
  return draft;
};

export const getRxDraft = (code: string): RxItem[] => $rxDrafts.get()[code] ?? [];

export const setRxDraft = (code: string, items: RxItem[]): void => {
  $rxDrafts.set({ ...$rxDrafts.get(), [code]: items });
};

export const completeConsultation = (code: string, items: RxItem[]): Prescription | null => {
  updateBookingStatus(code, 'Completed');
  const booking = $bookings.get().find((item) => item.code === code);
  setRxDraft(code, []);
  if (!booking || items.length === 0) return null;

  const prescription: Prescription = {
    id: `Rx-${String($prescriptions.get().length + 1).padStart(2, '0')}`,
    code: booking.code,
    patient: booking.name,
    doctor: DOCTOR.name,
    items,
    status: 'Pending',
    type: items.some((item) => item.route === 'oral') ? 'Obat Oral' : 'Topikal / Krim Racikan',
    arrival: formatClock(new Date()),
  };
  $prescriptions.set([prescription, ...$prescriptions.get()]);
  return prescription;
};

export const advancePrescription = (id: string, status: Prescription['status']): void => {
  const prescriptions = $prescriptions.get();
  const target = prescriptions.find((item) => item.id === id);
  if (!target) return;

  $prescriptions.set(prescriptions.map((item) => (item.id === id ? { ...item, status } : item)));

  if (status === 'Ready for Pickup') {
    $invoices.set(
      $invoices
        .get()
        .map((invoice) =>
          invoice.code === target.code && invoice.status === 'Open'
            ? { ...invoice, stage: relabelInvoice('Ready') }
            : invoice,
        ),
    );
  }
};

export const toggleRxCheck = (id: string, itemName: string): void => {
  $prescriptions.set(
    $prescriptions.get().map((rx) => {
      if (rx.id !== id) return rx;
      const checked = rx.checked ?? [];
      return {
        ...rx,
        checked: checked.includes(itemName) ? checked.filter((name) => name !== itemName) : [...checked, itemName],
      };
    }),
  );
};

export const updatePrescription = (id: string, patch: Partial<Prescription>): void => {
  $prescriptions.set($prescriptions.get().map((rx) => (rx.id === id ? { ...rx, ...patch } : rx)));
};

export const payInvoice = (
  id: string,
  method: string,
  tendered: number,
  total: number,
  discountApplied: boolean,
): Invoice | null => {
  const invoice = $invoices.get().find((item) => item.id === id);
  if (!invoice) return null;
  const paid: Invoice = {
    ...invoice,
    status: 'Paid',
    method,
    tendered,
    total,
    discountApplied,
    paidAt: new Date().toISOString(),
  };
  $invoices.set($invoices.get().map((item) => (item.id === id ? paid : item)));
  return paid;
};

export const invoiceTotal = (invoice: Invoice, discount: boolean): number => {
  const base = invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);
  return discount ? Math.round(base * 0.9) : base;
};

export const invoiceSubtotal = (invoice: Invoice): number =>
  invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);

export const resetDemoData = (): void => {
  $bookings.set(SEED_BOOKINGS);
  $slots.set(SEED_SLOTS);
  $prescriptions.set(SEED_PRESCRIPTIONS);
  $invoices.set(SEED_INVOICES);
  $soap.set({});
  $rxDrafts.set({});
  $ui.set(SEED_UI);
  $selectedSlot.set(null);
  $activePatient.set(null);
};
