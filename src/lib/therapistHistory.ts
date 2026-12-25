import type { Booking, Invoice, Patient } from '../stores/seed.ts';
import { apiFetch } from './api.ts';

export type TherapistHistoryStatus = 'paid' | 'waiting' | 'done' | 'in_progress';

export interface TherapistHistoryRow {
  code: string;
  serviceDate: string;
  serviceTime: string;
  memberName: string;
  memberId: string;
  mainService: string;
  addOns: string[];
  status: TherapistHistoryStatus;
  therapistId: string;
  therapistName: string;
  createdAt?: string;
}

export interface TherapistHistoryPage {
  items: TherapistHistoryRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  pageCount: number;
  therapists: { id: string; name: string }[];
}

export interface TherapistHistoryQuery {
  from?: string;
  to?: string;
  q?: string;
  therapistId?: string;
  page?: number;
  pageSize?: number;
}

export const fetchTherapistHistory = async (
  query: TherapistHistoryQuery,
): Promise<TherapistHistoryPage | null> => {
  try {
    const params = new URLSearchParams();
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.q) params.set('q', query.q);
    if (query.therapistId) params.set('therapistId', query.therapistId);
    if (query.page) params.set('page', String(query.page));
    if (query.pageSize) params.set('pageSize', String(query.pageSize));
    const response = await apiFetch(`/api/therapist-history?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as TherapistHistoryPage;
  } catch {
    return null;
  }
};

interface LocalHistoryInput {
  bookings: Booking[];
  invoices: Invoice[];
  patients: Patient[];
  from?: string;
  to?: string;
  q?: string;
  therapistId?: string;
  page?: number;
  pageSize?: number;
}

/** Fallback lokal saat backend tidak tersedia (mode localStorage). */
export const buildLocalTherapistHistory = ({
  bookings,
  invoices,
  patients,
  from,
  to,
  q,
  therapistId,
  page = 1,
  pageSize = 25,
}: LocalHistoryInput): TherapistHistoryPage => {
  const therapists = new Map<string, string>();
  const query = String(q ?? '').trim().toLowerCase();
  const rows: TherapistHistoryRow[] = bookings
    .filter((row) => row?.handledBy === 'therapist' && row.therapistId)
    .map((booking) => {
      therapists.set(booking.therapistId!, booking.therapistName || booking.therapistId!);
      const invoice =
        invoices.find((inv) => inv.code === booking.code && inv.status === 'Paid') ??
        invoices.find((inv) => inv.code === booking.code) ??
        null;
      const patient = patients.find(
        (p) => p.rm === booking.rm || (booking.memberNo && p.memberNo === booking.memberNo),
      );
      const memberId = booking.memberNo || patient?.memberNo || booking.rm || '—';
      const items = invoice?.items ?? [];
      const mainService =
        booking.serviceName?.trim() || items.find((item) => !item.visitService)?.label || '—';
      const addOns = items
        .filter((item) => item.visitService)
        .map((item) => (item.qty > 1 ? `${item.label} ×${item.qty}` : item.label));
      let status: TherapistHistoryStatus = 'in_progress';
      if (invoice?.status === 'Paid') status = 'paid';
      else if (booking.status === 'Completed') status = 'done';
      else if (booking.therapistCompletedAt || invoice?.stage === 'Ready') status = 'waiting';
      return {
        code: booking.code,
        serviceDate: booking.date || '',
        serviceTime: booking.time || '',
        memberName: booking.name || invoice?.patient || '—',
        memberId,
        mainService,
        addOns,
        status,
        therapistId: booking.therapistId!,
        therapistName: booking.therapistName || booking.therapistId!,
        createdAt: booking.therapistStartedAt || booking.createdAt || '',
      };
    })
    .filter((row) => {
      if (therapistId && row.therapistId !== therapistId) return false;
      if (from && (!row.serviceDate || row.serviceDate < from)) return false;
      if (to && (!row.serviceDate || row.serviceDate > to)) return false;
      if (query) {
        const hay = `${row.memberName} ${row.memberId} ${row.code} ${row.mainService}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const dateDiff = String(b.serviceDate).localeCompare(String(a.serviceDate));
      if (dateDiff !== 0) return dateDiff;
      const timeDiff = String(b.serviceTime).localeCompare(String(a.serviceTime));
      if (timeDiff !== 0) return timeDiff;
      return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
    });
  const size = Math.min(100, Math.max(1, pageSize || 25));
  const totalCount = rows.length;
  const pageCount = Math.max(1, Math.ceil(totalCount / size));
  const safePage = Math.min(pageCount, Math.max(1, page));
  const start = (safePage - 1) * size;
  return {
    items: rows.slice(start, start + size),
    totalCount,
    page: safePage,
    pageSize: size,
    pageCount,
    therapists: Array.from(therapists, ([id, name]) => ({ id, name })),
  };
};
