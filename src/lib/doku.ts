import { apiFetch } from './api';

export type DokuMethod = 'qris' | 'card';
export type DokuPaymentMethod = DokuMethod | 'cash';
export type DokuStatus = 'pending' | 'paid' | 'expired' | 'cancelled' | 'failed';

export interface DokuPayment {
  id: string;
  invoiceId: string;
  invoiceNo: string;
  /** Nomor order yang dikirim ke DOKU (unik per percobaan bayar). */
  gatewayInvoiceNo?: string | null;
  code: string;
  patient: string;
  method: DokuPaymentMethod;
  amount: number;
  status: DokuStatus;
  provider: 'doku';
  mode: 'sandbox' | 'production';
  customer: { name: string; phone: string; email: string };
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  paymentUrl: string | null;
  tokenId: string | null;
  qrContent: string | null;
  referenceNo: string | null;
  partnerReferenceNo: string | null;
  cashier: string | null;
  /** Token opaque tautan publik; dipakai untuk mencocokkan sinyal kembali checkout. */
  publicToken?: string | null;
  events?: { status: DokuStatus; at: string; source?: string; note?: string }[];
  configured: boolean;
}

interface Failure {
  ok: false;
  code?: string;
  message: string;
}

type PaymentResult = { ok: true; payment: DokuPayment; warning?: string } | Failure;

const parseError = async (response: Response): Promise<Failure> => {
  const data = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  };
  return {
    ok: false,
    code: data.error?.code,
    message: data.error?.message ?? 'Permintaan pembayaran gagal.',
  };
};

const request = async (
  path: string,
  init: RequestInit = {},
): Promise<PaymentResult | null> => {
  try {
    const response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    });
    if (!response.ok) return parseError(response);
    const data = (await response.json()) as { payment?: DokuPayment; warning?: string };
    if (!data.payment) return { ok: false, message: 'Respons pembayaran tidak valid.' };
    return { ok: true, payment: data.payment, warning: data.warning };
  } catch {
    return null;
  }
};

export const createDokuPayment = async (input: {
  invoiceId: string;
  method: DokuMethod;
  amount: number;
  customer: { name: string; phone: string; email: string };
}): Promise<PaymentResult | null> =>
  request('/payments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

export const getDokuPayment = (id: string): Promise<PaymentResult | null> =>
  request(`/payments/${encodeURIComponent(id)}`);

/** Tautan publik bertanda tangan; dibuat ulang saat tagihan dikirim ke pasien. */
export const getPublicPaymentLink = async (
  id: string,
): Promise<{ ok: true; url: string; expiresAt: string } | Failure | null> => {
  try {
    const response = await apiFetch(`/api/payments/${encodeURIComponent(id)}/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!response.ok) return parseError(response);
    const data = (await response.json()) as { url?: string; expiresAt?: string };
    if (!data.url) return { ok: false, message: 'Tautan pembayaran gagal dibuat.' };
    return { ok: true, url: data.url, expiresAt: data.expiresAt ?? '' };
  } catch {
    return null;
  }
};

export const syncDokuPayment = (id: string): Promise<PaymentResult | null> =>
  request(`/payments/${encodeURIComponent(id)}/sync`, { method: 'POST' });

export const simulateDokuPayment = (id: string): Promise<PaymentResult | null> =>
  request(`/payments/${encodeURIComponent(id)}/simulate`, { method: 'POST' });

export const cancelDokuPayment = (id: string): Promise<PaymentResult | null> =>
  request(`/payments/${encodeURIComponent(id)}/cancel`, { method: 'POST' });

export const switchDokuPaymentToCash = (id: string): Promise<PaymentResult | null> =>
  request(`/payments/${encodeURIComponent(id)}/switch-cash`, { method: 'POST' });

export interface PublicDokuPayment {
  id: string;
  invoiceNo: string;
  ref: string;
  code: string;
  patient: string;
  method: DokuPaymentMethod;
  amount: number;
  status: DokuStatus;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  paymentUrl: string | null;
  qrContent: string | null;
  mode: 'sandbox' | 'production';
}

/** Status pembayaran publik untuk halaman /bayar/<token> (tanpa sesi staf). */
export const getPublicDokuPayment = async (
  token: string,
): Promise<{ ok: true; payment: PublicDokuPayment } | Failure | null> => {
  try {
    const response = await fetch(`/api/payments/public/${encodeURIComponent(token)}`, {
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!response.ok) return parseError(response);
    const data = (await response.json()) as { payment?: PublicDokuPayment };
    if (!data.payment) return { ok: false, message: 'Respons pembayaran tidak valid.' };
    return { ok: true, payment: data.payment };
  } catch {
    return null;
  }
};

/** Kompatibilitas tautan lama: /bayar/<trxId>?token=<hmac>. */
export const getLegacyPublicDokuPayment = async (
  id: string,
  token: string,
): Promise<{ ok: true; payment: PublicDokuPayment } | Failure | null> => {
  try {
    const response = await fetch(
      `/api/payments/public/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`,
      { credentials: 'omit', cache: 'no-store' },
    );
    if (!response.ok) return parseError(response);
    const data = (await response.json()) as { payment?: PublicDokuPayment };
    if (!data.payment) return { ok: false, message: 'Respons pembayaran tidak valid.' };
    return { ok: true, payment: data.payment };
  } catch {
    return null;
  }
};
