import type { Booking, Invoice, InvoiceItem, Patient, StaffMember } from '../stores/seed.ts';

export type TransactionMethodFilter = '' | 'cash' | 'qris' | 'card';
export type TransactionIdentifierType = 'rm' | 'member';
export type TransactionItemKind = 'service' | 'addon' | 'medicine';

export interface TransactionItem extends InvoiceItem {
  kind?: TransactionItemKind;
}

export interface TransactionRecord extends Omit<Invoice, 'items'> {
  items: TransactionItem[];
  rm?: string;
  memberNo?: string;
  handledBy?: 'doctor' | 'therapist';
  identifier: string;
  identifierType: TransactionIdentifierType;
  phone?: string;
  cashierName?: string;
}

export interface TransactionSummary {
  count: number;
  totalIncome: number;
  byMethod: { cash: number; qris: number; card: number };
}

export interface TransactionPage {
  items: TransactionRecord[];
  totalCount: number;
  page: number;
  pageSize: number;
  pageCount: number;
  summary: TransactionSummary;
}

interface BuildTransactionPageInput {
  invoices: Invoice[];
  bookings?: Booking[];
  patients?: Patient[];
  staff?: StaffMember[];
  catalog?: { name?: string }[];
  prescriptions?: { code?: string; items?: { name?: string }[] }[];
  from?: string;
  to?: string;
  method?: string;
  q?: string;
  page?: number;
  pageSize?: number;
  timezone?: string;
}

const normalize = (value: unknown): string => String(value ?? '').trim().toLowerCase();

export const transactionMethodBucket = (
  method: unknown,
): 'cash' | 'qris' | 'card' | 'other' => {
  const value = normalize(method);
  if (!value) return 'other';
  if (value === 'cash' || value.includes('tunai') || value.includes('cash')) return 'cash';
  if (value === 'qris' || value.includes('qris')) return 'qris';
  if (
    value === 'card' ||
    value.includes('kartu') ||
    value.includes('debit') ||
    value.includes('credit') ||
    value.includes('kredit')
  ) {
    return 'card';
  }
  return 'other';
};

export const clinicDayKey = (value: string | undefined, timezone = 'Asia/Jakarta'): string => {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
};

export const transactionSubtotal = (invoice: Pick<Invoice, 'items'>): number =>
  (invoice.items ?? []).reduce(
    (sum, item) => sum + Number(item.qty ?? 0) * Number(item.unit ?? 0),
    0,
  );

export const buildTransactionPage = ({
  invoices,
  bookings = [],
  patients = [],
  staff = [],
  catalog = [],
  prescriptions = [],
  from,
  to,
  method,
  q,
  page = 1,
  pageSize = 25,
  timezone = 'Asia/Jakarta',
}: BuildTransactionPageInput): TransactionPage => {
  const methodFilter = normalize(method);
  const query = normalize(q);
  const fromKey = String(from ?? '').trim();
  const toKey = String(to ?? '').trim();

  const paid = (invoices ?? [])
    .filter((invoice) => invoice && invoice.status === 'Paid')
    .slice()
    .sort((a, b) => String(b.paidAt ?? '').localeCompare(String(a.paidAt ?? '')));

  const bookingByCode = new Map<string, Booking>();
  for (const booking of bookings) {
    if (booking?.code) bookingByCode.set(booking.code, booking);
  }
  const patientByRm = new Map<string, Patient>();
  for (const patient of patients) {
    if (patient?.rm) patientByRm.set(patient.rm, patient);
  }
  const staffByName = new Map<string, StaffMember>();
  for (const member of staff) {
    if (member?.name) staffByName.set(normalize(member.name), member);
  }
  const medicineNames = new Set<string>();
  for (const drug of catalog) {
    if (drug?.name) medicineNames.add(normalize(drug.name));
  }
  for (const rx of prescriptions) {
    for (const item of rx?.items ?? []) {
      if (item?.name) medicineNames.add(normalize(item.name));
    }
  }

  const enriched: TransactionRecord[] = paid.map((invoice) => {
    const booking = bookingByCode.get(invoice.code);
    const patient = booking?.rm ? patientByRm.get(booking.rm) : undefined;
    const handledBy = booking?.handledBy === 'therapist' ? 'therapist' : 'doctor';
    const rm = booking?.rm ?? patient?.rm;
    const memberNo = patient?.memberNo ?? booking?.memberNo;
    const identifierType: TransactionIdentifierType = handledBy === 'therapist' ? 'member' : 'rm';
    const identifier =
      identifierType === 'member' ? (memberNo || rm || '—') : (rm || memberNo || '—');
    const items: TransactionItem[] = (invoice.items ?? []).map((item) => {
      const kind: TransactionItemKind = item.visitService
        ? 'addon'
        : medicineNames.has(normalize(item.label))
          ? 'medicine'
          : 'service';
      return { ...item, kind };
    });
    const cashierName =
      String(invoice.cashier ?? '').trim() ||
      staffByName.get(normalize(invoice.cashier))?.name ||
      '';
    return {
      ...invoice,
      items,
      rm,
      memberNo,
      handledBy,
      identifier,
      identifierType,
      phone: patient?.phone || booking?.phone,
      cashierName: cashierName || undefined,
    };
  });

  const filtered = enriched.filter((invoice) => {
    if (methodFilter && methodFilter !== 'all' && methodFilter !== 'semua') {
      if (transactionMethodBucket(invoice.method) !== transactionMethodBucket(methodFilter)) {
        return false;
      }
    }
    if (fromKey || toKey) {
      const day = clinicDayKey(invoice.paidAt, timezone);
      if (!day) return false;
      if (fromKey && day < fromKey) return false;
      if (toKey && day > toKey) return false;
    }
    if (query) {
      const haystack = [
        invoice.invoiceNo,
        invoice.transactionId,
        invoice.code,
        invoice.patient,
        invoice.edcReference,
        invoice.rm,
        invoice.memberNo,
        invoice.identifier,
      ]
        .map(normalize)
        .join(' ');
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  const summary: TransactionSummary = {
    count: filtered.length,
    totalIncome: 0,
    byMethod: { cash: 0, qris: 0, card: 0 },
  };
  for (const invoice of filtered) {
    const amount = Number.isFinite(Number(invoice.total))
      ? Number(invoice.total)
      : transactionSubtotal(invoice);
    summary.totalIncome += amount;
    const bucket = transactionMethodBucket(invoice.method);
    if (bucket !== 'other') summary.byMethod[bucket] += amount;
  }

  const safeSize = Math.min(100, Math.max(1, Math.trunc(Number(pageSize) || 25)));
  const totalCount = filtered.length;
  const pageCount = Math.max(1, Math.ceil(totalCount / safeSize));
  const safePage = Math.min(pageCount, Math.max(1, Math.trunc(Number(page) || 1)));
  const start = (safePage - 1) * safeSize;

  return {
    items: filtered.slice(start, start + safeSize),
    totalCount,
    page: safePage,
    pageSize: safeSize,
    pageCount,
    summary,
  };
};
