import { useEffect, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Banknote,
  Check,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  History,
  MessageCircle,
  Printer,
  QrCode,
  RefreshCw,
  Timer,
  X,
} from 'lucide-react';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import ConfirmDialog from '../../ui/react/ConfirmDialog';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import RefreshButton from '../../ui/react/RefreshButton';
import Modal from '../../ui/react/Modal';
import { useI18n } from '../../../lib/i18n';
import { formatIDR } from '../../../lib/format';
import { buildWhatsAppTemplateUrl } from '../../../lib/whatsapp';
import PhoneInput from '../../forms/PhoneInput';
import { CLINIC, type Invoice } from '../../../stores/seed';
import { $invoices, invoiceSubtotal } from '../../../stores/clinic';
import { escapeHtml, printReceipt } from '../../../lib/print';
import { downloadReceiptPdfDetailed } from '../../../lib/receiptPdf';
import {
  cancelDokuPayment,
  createDokuPayment,
  getDokuPayment,
  getPublicPaymentLink,
  simulateDokuPayment,
  switchDokuPaymentToCash,
  syncDokuPayment,
  type DokuPayment,
  type DokuMethod,
} from '../../../lib/doku';

const copyText = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
};

const remainingOf = (expiresAt?: string): number => {
  const time = Date.parse(expiresAt ?? '');
  if (!Number.isFinite(time)) return 0;
  return Math.max(0, time - Date.now());
};

const clockOf = (ms: number): string => {
  const total = Math.floor(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** Ubah nomor lama/tersimpan menjadi E.164 tanpa mengubah nomor yang sudah internasional. */
const toE164 = (phone: string): string => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return `+${digits}`;
  if (digits.startsWith('0')) return `+62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `+62${digits}`;
  return `+${digits}`;
};

const paidTotalOf = (invoice: Invoice | undefined, payment: DokuPayment): number => {
  const total = invoice?.total ?? (invoice ? invoiceSubtotal(invoice) : Number(payment.amount));
  return Number.isFinite(total) ? total : 0;
};

const receiptLines = (invoice: Invoice | undefined, payment: DokuPayment) => {
  const items = Array.isArray(invoice?.items) ? invoice.items.filter(Boolean) : [];
  const amount = Number(payment.amount);
  return items.length
    ? items
    : [{ label: `Pembayaran ${payment.invoiceNo}`, qty: 1, unit: Number.isFinite(amount) ? amount : 0 }];
};

const stampText = (iso: string | null): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' });
};

export default function PaymentView() {
  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);
  const { t } = useI18n();
  const [id, setId] = useState('');
  const [payment, setPayment] = useState<DokuPayment | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [qrImage, setQrImage] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [confirmAction, setConfirmAction] = useState<'simulate' | 'cancel' | null>(null);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchBusy, setSwitchBusy] = useState<DokuMethod | 'cash' | null>(null);
  const [receiptBusy, setReceiptBusy] = useState<'thermal' | 'pdf' | null>(null);
  const [waOpen, setWaOpen] = useState(false);
  const [waMode, setWaMode] = useState<'bill' | 'receipt'>('bill');
  const [waTarget, setWaTarget] = useState<'registered' | 'other'>('registered');
  const [waManual, setWaManual] = useState('');
  const [waManualValid, setWaManualValid] = useState(false);
  const [waTouched, setWaTouched] = useState(false);
  const [waError, setWaError] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [statusChecking, setStatusChecking] = useState(false);
  const invoices = useStore($invoices);
  const pollBusy = useRef(false);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const paymentRef = useRef<DokuPayment | null>(null);
  const invoice = payment ? invoices.find((row) => row.id === payment.invoiceId) : undefined;

  useEffect(() => {
    paymentRef.current = payment;
  }, [payment]);

  const load = async () => {
    if (!id) return;
    const result = await getDokuPayment(id);
    if (result?.ok) {
      setPayment(result.payment);
      setRemaining(remainingOf(result.payment.expiresAt));
      setError('');
    } else {
      setError(result && !result.ok ? result.message : 'Pembayaran tidak ditemukan.');
    }
    setLoading(false);
  };

  useEffect(() => {
    // Path bersih: /workspace/pembayaran/DV-TRX-... (fallback ?id= untuk tautan lama).
    const segments = window.location.pathname.split('/').filter(Boolean);
    const index = segments.indexOf('pembayaran');
    const fromPath = index >= 0 ? segments[index + 1] : '';
    const params = new URLSearchParams(window.location.search);
    const nextId = decodeURIComponent(fromPath || params.get('id') || '');
    setId(nextId);
    setLoading(Boolean(nextId));
  }, []);

  useEffect(() => {
    if (!id) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const syncPaymentStatus = async (notify = false): Promise<void> => {
    const current = paymentRef.current;
    if (!current) return;
    if (syncInFlightRef.current) return syncInFlightRef.current;
    setStatusChecking(true);
    const task = (async () => {
      try {
        const result = await syncDokuPayment(current.id);
        if (result?.ok) {
          const latest = paymentRef.current;
          const becamePaid = result.payment.status === 'paid' && latest?.status !== 'paid';
          setPayment(result.payment);
          setRemaining(remainingOf(result.payment.expiresAt));
          if (becamePaid) pushToast(t('payment.paidToast'), 'success');
          else if (notify) pushToast(t('payment.statusRefreshed'), 'success');
        } else if (notify) {
          pushToast(result && !result.ok ? result.message : t('payment.statusFailed'), 'warning');
        }
      } finally {
        setStatusChecking(false);
        syncInFlightRef.current = null;
      }
    })();
    syncInFlightRef.current = task;
    return task;
  };

  // Tab utama menerima sinyal dari halaman kembali pembayaran (popup).
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; id?: string } | null;
      if (!data || data.type !== 'PAYMENT_CHECKOUT_RETURN') return;
      const current = paymentRef.current;
      if (!current) return;
      const messageId = String(data.id ?? '');
      if (
        messageId !== current.id &&
        messageId !== id &&
        (!current.publicToken || messageId !== current.publicToken)
      ) {
        return;
      }
      void syncPaymentStatus(false);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, t]);

  useEffect(() => {
    if (!payment) return;
    setRemaining(remainingOf(payment.expiresAt));
    const timer = window.setInterval(() => {
      const next = remainingOf(payment.expiresAt);
      setRemaining(next);
      if (next === 0 && payment.status === 'pending') void load();
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.expiresAt, payment?.status]);

  useEffect(() => {
    if (!payment || payment.status !== 'pending') return;
    // Tanya status ke penyedia pembayaran tiap 10 detik; kasir tetap bisa cek manual.
    const poll = async () => {
      if (pollBusy.current || syncInFlightRef.current) return;
      pollBusy.current = true;
      try {
        await syncPaymentStatus(false);
      } finally {
        pollBusy.current = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 10_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.id, payment?.status, t]);

  useEffect(() => {
    if (!payment?.qrContent) {
      setQrImage('');
      return;
    }
    void QRCode.toDataURL(payment.qrContent, {
      margin: 1,
      width: 420,
      errorCorrectionLevel: 'M',
      color: { dark: '#1F1D1A', light: '#FFFFFF' },
    })
      .then(setQrImage)
      .catch(() => setQrImage(''));
  }, [payment?.qrContent]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const methodLabel = (method: DokuPayment['method']): string =>
    method === 'qris' ? 'QRIS' : method === 'card' ? 'Kartu' : 'Tunai';

  const switchMethod = async (method: DokuMethod | 'cash') => {
    if (!payment || switchBusy) return;
    setSwitchBusy(method);
    if (method === 'cash') {
      const result = await switchDokuPaymentToCash(payment.id);
      setSwitchBusy(null);
      if (result?.ok) {
        setPayment(result.payment);
        setSwitchOpen(false);
        pushToast('Metode diganti ke tunai dan tagihan dilunasi.');
      } else {
        pushToast(result && !result.ok ? result.message : 'Gagal mengganti metode.', 'warning');
      }
      return;
    }
    const result = await createDokuPayment({
      invoiceId: payment.invoiceId,
      method,
      amount: payment.amount,
      customer: {
        name: payment.customer.name,
        phone: payment.customer.phone,
        email: payment.customer.email || 'customer@customer.com',
      },
    });
    setSwitchBusy(null);
    if (!result?.ok) {
      pushToast(result && !result.ok ? result.message : 'Gagal mengganti metode.', 'warning');
      return;
    }
    setSwitchOpen(false);
    pushToast(`Metode pembayaran diganti ke ${method === 'qris' ? 'QRIS' : 'kartu'}.`);
    window.location.href = `/workspace/pembayaran/${encodeURIComponent(result.payment.id)}`;
  };

  const downloadQrCard = async () => {
    if (!payment || !qrImage) return;
    const image = new Image();
    image.src = qrImage;
    try {
      await image.decode();
    } catch {
      pushToast('QR belum siap diunduh.', 'warning');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 1060;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#6B4C35';
    context.fillRect(0, 0, canvas.width, 92);
    context.fillStyle = '#FFFFFF';
    context.textAlign = 'center';
    context.font = '700 28px "Segoe UI", sans-serif';
    context.fillText(CLINIC.name.toUpperCase(), canvas.width / 2, 44);
    context.font = '400 15px "Segoe UI", sans-serif';
    context.fillText('Pembayaran QRIS', canvas.width / 2, 70);
    context.fillStyle = '#1F1D1A';
    context.font = '600 20px "Segoe UI", sans-serif';
    context.fillText(payment.invoiceNo, canvas.width / 2, 142);
    context.font = '700 34px "Segoe UI", sans-serif';
    context.fillText(formatIDR(payment.amount), canvas.width / 2, 188);
    context.drawImage(image, 150, 222, 420, 420);
    context.fillStyle = '#6E6A63';
    context.font = '400 15px "Segoe UI", sans-serif';
    context.fillText('Berlaku sampai', canvas.width / 2, 692);
    context.fillStyle = '#1F1D1A';
    context.font = '600 18px "Segoe UI", sans-serif';
    context.fillText(
      new Date(payment.expiresAt).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
      canvas.width / 2,
      718,
    );
    context.fillStyle = '#6E6A63';
    context.font = '400 14px "Segoe UI", sans-serif';
    context.fillText(`Ref ${payment.gatewayInvoiceNo ?? payment.referenceNo ?? payment.id}`, canvas.width / 2, 760);
    context.fillText(CLINIC.address, canvas.width / 2, 1008);
    context.fillText(`WhatsApp ${CLINIC.whatsapp}`, canvas.width / 2, 1032);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((value) => resolve(value), 'image/png'),
    );
    if (!blob) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `QRIS-${payment.invoiceNo}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };

  const openWaDialog = (mode: 'bill' | 'receipt' = 'bill') => {
    setWaMode(mode);
    setWaTarget('registered');
    setWaManual('');
    setWaManualValid(false);
    setWaTouched(false);
    setWaError('');
    setWaOpen(true);
  };

  const sendWa = async () => {
    if (!payment) return;
    let phone = '';
    if (waTarget === 'other') {
      if (!waManualValid || !waManual) {
        setWaTouched(true);
        return;
      }
      phone = waManual;
    } else {
      phone = toE164(payment.customer?.phone ?? '');
      if (!phone) {
        setWaError(t('payment.waNoPhone'));
        return;
      }
    }
    setWaError('');
    setWaBusy(true);
    let message = '';
    if (waMode === 'bill') {
      const link = await getPublicPaymentLink(payment.id);
      setWaBusy(false);
      if (!link?.ok) {
        setWaError(link && !link.ok ? link.message : 'Tautan pembayaran gagal dibuat.');
        return;
      }
      // Host tautan selalu mengikuti origin aktif (localhost, tunnel, atau produksi).
      let paymentLink = link.url;
      try {
        const parsed = new URL(link.url, window.location.origin);
        paymentLink = `${window.location.origin}${parsed.pathname}${parsed.search}`;
      } catch {
        // Biarkan URL dari server bila parsing gagal.
      }
      const expires = new Date(payment.expiresAt);
      const expiredDate = expires.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      });
      const expiredTime = expires.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta',
      });
      message = [
        `Halo *${payment.patient}*,`,
        '',
        `Berikut rincian tagihan kunjungan Anda di *${CLINIC.name}*:`,
        `• *No. Invoice:* ${payment.invoiceNo}`,
        `• *Total Tagihan:* ${formatIDR(payment.amount)}`,
        `• *Metode:* ${methodLabel(payment.method)}`,
        `• *Batas Bayar:* ${expiredDate} pukul ${expiredTime} WIB`,
        '',
        'Silakan selesaikan pembayaran melalui tautan berikut:',
        paymentLink,
        '',
        'Jika tautan tidak bisa diklik, silakan balas pesan ini dengan apa saja agar tim kami dapat membantu. Terima kasih.',
      ].join('\n');
    } else {
      const total = paidTotalOf(invoice, payment);
      message = [
        `${CLINIC.name} — Struk ${payment.invoiceNo}`,
        `Pasien: ${payment.patient}`,
        `Tanggal: ${stampText(payment.paidAt)}`,
        `Metode: ${methodLabel(payment.method)}`,
        `Total: ${formatIDR(total)}`,
        'Status: LUNAS',
        '',
        ...receiptLines(invoice, payment).map(
          (item) => `${item.label} — ${item.qty} × ${formatIDR(item.unit)} = ${formatIDR(item.qty * item.unit)}`,
        ),
        '',
        'Terima kasih. Simpan pesan ini sebagai bukti pembayaran.',
      ].join('\n');
      setWaBusy(false);
    }
    const url = buildWhatsAppTemplateUrl(phone, message);
    if (!url) {
      setWaError(t('payment.waInvalid'));
      return;
    }
    setWaOpen(false);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const printThermal = () => {
    if (!payment) return;
    setReceiptBusy('thermal');
    const rows = receiptLines(invoice, payment)
      .map(
        (item) => `<div class="row"><span>${escapeHtml(item.label)}<br><span class="sub">${item.qty} × ${escapeHtml(formatIDR(item.unit))}</span></span><span class="value">${escapeHtml(formatIDR(item.qty * item.unit))}</span></div>`,
      )
      .join('');
    const body = `
      <div class="center"><p class="clinic">${escapeHtml(CLINIC.name)}</p><p class="sub">${escapeHtml(CLINIC.address)}</p><p class="sub">WhatsApp ${escapeHtml(CLINIC.whatsapp)}</p></div>
      <div class="rule"></div>
      <div class="row"><span class="label">Invoice</span><span class="value mono">${escapeHtml(payment.invoiceNo)}</span></div>
      <div class="row"><span class="label">Pasien</span><span class="value">${escapeHtml(payment.patient)}</span></div>
      <div class="row"><span class="label">Tanggal</span><span class="value">${escapeHtml(stampText(payment.paidAt))}</span></div>
      <div class="row"><span class="label">Metode</span><span class="value">${escapeHtml(methodLabel(payment.method))}</span></div>
      <div class="rule"></div>
      ${rows}
      <div class="rule"></div>
      <div class="row"><span class="label">TOTAL</span><span class="value" style="font-size:11pt">${escapeHtml(formatIDR(paidTotalOf(invoice, payment)))}</span></div>
      <div class="row"><span class="label">Status</span><span class="value">LUNAS</span></div>
      <div class="rule"></div>
      <p class="foot">Terima kasih. Struk ini bukti pembayaran yang sah.</p>
    `;
    const opened = printReceipt(`Struk ${payment.invoiceNo}`, body);
    setReceiptBusy(null);
    if (!opened) pushToast('Izinkan pop-up untuk mencetak struk.', 'warning');
  };

  const downloadReceiptPdf = async () => {
    if (!payment || receiptBusy !== null) return;
    setReceiptBusy('pdf');
    try {
      const result = await downloadReceiptPdfDetailed(
        payment.id,
        `Nota-${payment.invoiceNo}.pdf`,
      );
      if (result.ok) {
        pushToast(t('payment.receiptPdfSuccess'), 'success');
      } else {
        console.error('[nota-pdf] gagal mengunduh nota', {
          paymentId: payment.id,
          invoiceNo: payment.invoiceNo,
          ...result,
        });
        const detail = result.message || result.code;
        pushToast(
          detail ? `${t('payment.receiptPdfFailed')} (${detail})` : t('payment.receiptPdfFailed'),
          'error',
        );
      }
    } catch (error) {
      console.error('[nota-pdf] error tak terduga', error);
      pushToast(t('payment.receiptPdfFailed'), 'error');
    } finally {
      setReceiptBusy(null);
    }
  };

  const openPaymentCheckout = () => {
    const url = payment?.paymentUrl;
    if (!url) return;
    const isMobile = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
    if (isMobile) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    const popup = window.open(
      url,
      'payment_checkout',
      'width=480,height=720,scrollbars=yes,resizable=yes',
    );
    if (!popup) window.open(url, '_blank', 'noopener,noreferrer');
  };

  const paymentWindow = payment
    ? Math.max(1, Date.parse(payment.expiresAt) - Date.parse(payment.createdAt))
    : 1;
  const paymentPercent = payment ? (remaining / paymentWindow) * 100 : 0;

  const statusTone =
    payment?.status === 'paid'
      ? 'bg-ok-bg text-ok-ink'
      : payment?.status === 'pending'
        ? 'bg-warn-bg text-warn-ink'
        : 'bg-danger-bg text-danger-ink';

  const phoneError =
    waTarget === 'other' && waTouched && !waManualValid
      ? waManual
        ? t('payment.waInvalid')
        : t('payment.waRequired')
      : '';

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-4">
      <a
        href="/workspace/apoteker"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
        {t('payment.back')}
      </a>

      {loading ? (
        <section className="rounded-md border border-border bg-surface p-6 text-[12px] text-muted shadow-hairline">
          {t('payment.loading')}
        </section>
      ) : !payment ? (
        <section className="rounded-md border border-border bg-surface p-6 shadow-hairline">
          <p className="text-[14px] font-semibold text-ink">Pembayaran tidak ditemukan</p>
          <p className="mt-1 text-[12px] text-muted">{error || 'ID transaksi tidak valid.'}</p>
        </section>
      ) : (
        <>
          <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {payment.method === 'qris' ? (
                    <QrCode size={12} strokeWidth={1.9} aria-hidden="true" />
                  ) : payment.method === 'card' ? (
                    <CreditCard size={12} strokeWidth={1.9} aria-hidden="true" />
                  ) : (
                    <Banknote size={12} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  Pembayaran {methodLabel(payment.method)}
                </p>
                <p className="mt-1 font-mono text-[19px] font-semibold tabular-nums text-ink">
                  {formatIDR(payment.amount)}
                </p>
                <p className="mt-0.5 text-[12px] text-ink">{payment.patient}</p>
                <p className="font-mono text-[11px] tabular-nums text-muted">
                  {payment.invoiceNo} · {payment.code}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span
                  className={`rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ${statusTone}`}
                >
                  {payment.status === 'paid'
                    ? t('payment.paid')
                    : payment.status === 'pending'
                      ? t('payment.pending')
                      : payment.status === 'expired'
                        ? t('payment.expired')
                        : payment.status === 'cancelled'
                          ? t('payment.cancelled')
                          : t('payment.failed')}
                </span>
                {statusChecking && (
                  <span role="status" className="inline-flex items-center gap-1 text-[10px] text-muted">
                    <RefreshCw size={10} strokeWidth={1.8} className="animate-spin" aria-hidden="true" />
                    {t('payment.statusChecking')}
                  </span>
                )}
              </div>
            </div>

            <dl className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
              <div>
                <dt className="text-muted">No. Invoice / Ref. Pembayaran</dt>
                <dd className="flex items-center gap-1.5 font-mono tabular-nums text-ink">
                  {payment.gatewayInvoiceNo ?? payment.invoiceNo}
                  <button
                    type="button"
                    onClick={() => {
                      void copyText(payment.gatewayInvoiceNo ?? payment.invoiceNo);
                      pushToast('Ref. Pembayaran disalin.');
                    }}
                    aria-label="Salin referensi pembayaran"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border text-ink hover:bg-sand"
                  >
                    <Copy size={10} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </dd>
              </div>
              <div>
                <dt className="text-muted">ID transaksi</dt>
                <dd className="flex items-center gap-1.5 font-mono tabular-nums text-ink">
                  {payment.id.toUpperCase()}
                  <button
                    type="button"
                    onClick={() => {
                      void copyText(payment.id.toUpperCase());
                      pushToast('ID transaksi disalin.');
                    }}
                    aria-label="Salin ID transaksi"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-border text-ink hover:bg-sand"
                  >
                    <Copy size={10} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Batas bayar</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {new Date(payment.expiresAt).toLocaleString('id-ID', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Nama customer</dt>
                <dd className="text-ink">{payment.customer.name}</dd>
              </div>
              <div>
                <dt className="text-muted">No. WhatsApp pasien</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {payment.customer.phone || '—'}
                </dd>
              </div>
            </dl>

            {payment.status === 'pending' && (
              <div className="mt-4 rounded-sm border border-border bg-surface-alt px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                    <Timer size={13} strokeWidth={1.8} aria-hidden="true" />
                    Sisa waktu pembayaran
                  </span>
                  <span
                    className={`font-mono text-[17px] font-semibold tabular-nums ${
                      remaining <= 120_000 ? 'text-danger-ink' : 'text-ink'
                    }`}
                  >
                    {clockOf(remaining)}
                  </span>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-border">
                  <div
                    className={`h-full transition-[width] duration-1000 ${
                      remaining <= 120_000 ? 'bg-danger-ink' : 'bg-brand'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, paymentPercent))}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          {payment.status === 'pending' && payment.method === 'qris' && (
            <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-5 text-center shadow-hairline">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Pindai QRIS
              </p>
              <p className="mt-1 text-[12px] text-muted">
                QR dinamis berlaku 15 menit. Halaman ini bisa dimuat ulang tanpa membuat QR baru.
              </p>
              {qrImage ? (
                <img
                  src={qrImage}
                  alt="QRIS pembayaran"
                  className="mx-auto mt-4 h-[260px] w-[260px] rounded-sm border border-border bg-white p-2"
                />
              ) : (
                <p className="mt-6 text-[12px] text-danger-ink">QR gagal dirender.</p>
              )}
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void downloadQrCard()}
                  disabled={!qrImage}
                  className="btn btn-secondary btn-sm disabled:opacity-50"
                >
                  <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                  Download QR (PNG)
                </button>
                <button type="button" onClick={() => openWaDialog('bill')} className="btn btn-secondary btn-sm">
                  <MessageCircle size={13} strokeWidth={1.8} aria-hidden="true" />
                  {t('payment.sendBillWa')}
                </button>
              </div>
            </section>
          )}

          {payment.status === 'pending' && payment.method === 'card' && (
            <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-5 shadow-hairline">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('payment.cardCheckout')}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                {t('payment.cardCheckoutBody')}
              </p>
              {payment.paymentUrl ? (
                <button
                  type="button"
                  onClick={openPaymentCheckout}
                  className="btn btn-primary mt-3 inline-flex"
                >
                  <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
                  {t('payment.openCheckout')}
                </button>
              ) : (
                <p className="mt-2 text-[12px] text-danger-ink">
                  Halaman pembayaran tidak tersedia.
                </p>
              )}
              <div className="mt-3">
                <button type="button" onClick={() => openWaDialog('bill')} className="btn btn-secondary btn-sm">
                  <MessageCircle size={13} strokeWidth={1.8} aria-hidden="true" />
                  {t('payment.sendWa')}
                </button>
              </div>
            </section>
          )}

          {payment.status === 'paid' && (
            <>
              <section className="anim-fade-up rounded-md border border-ok-ink/30 bg-ok-bg p-5 text-[13px] text-ok-ink shadow-hairline">
                <p className="flex items-center gap-2 font-semibold">
                  <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                  {t('payment.paid')}
                </p>
                <p className="mt-1 text-[12px]">
                  Dibayar {payment.paidAt ? new Date(payment.paidAt).toLocaleString('id-ID') : '—'} ·
                  invoice ditandai lunas dan kunjungan diselesaikan.
                </p>
              </section>
              <section className="anim-fade-up flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={printThermal}
                  disabled={receiptBusy !== null}
                  className="btn btn-secondary btn-sm"
                >
                  <Printer size={13} strokeWidth={1.8} aria-hidden="true" />
                  Cetak Struk (Thermal)
                </button>
                <button
                  type="button"
                  onClick={() => void downloadReceiptPdf()}
                  disabled={receiptBusy !== null}
                  aria-busy={receiptBusy === 'pdf'}
                  className="btn btn-secondary btn-sm"
                >
                  {receiptBusy === 'pdf' ? (
                    <RefreshCw size={13} strokeWidth={1.8} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                  )}
                  {receiptBusy === 'pdf' ? t('payment.preparingPdf') : 'Unduh Nota PDF'}
                </button>
                <button type="button" onClick={() => openWaDialog('receipt')} className="btn btn-secondary btn-sm">
                  <MessageCircle size={13} strokeWidth={1.8} aria-hidden="true" />
                  Kirim Struk ke WhatsApp
                </button>
              </section>
            </>
          )}

          {payment.events && payment.events.length > 0 && (
            <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <History size={11} strokeWidth={1.9} aria-hidden="true" /> Riwayat transaksi
              </p>
              <ol className="mt-2 space-y-1.5">
                {payment.events.map((event, index) => (
                  <li
                    key={`${event.at}-${index}`}
                    className="flex items-center justify-between gap-3 border-b border-border pb-1.5 text-[11px] last:border-b-0 last:pb-0"
                  >
                    <span className="text-ink">
                      {event.status === 'paid'
                        ? t('payment.paid')
                        : event.status === 'pending'
                          ? t('payment.pending')
                          : event.status === 'expired'
                            ? t('payment.expired')
                            : event.status === 'cancelled'
                              ? t('payment.cancelled')
                              : t('payment.failed')}
                      <span className="ml-1.5 text-muted">· {event.source ?? 'sistem'}</span>
                      {event.note && (
                        <span className="mt-0.5 block text-[10px] text-muted">{event.note}</span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                      {new Date(event.at).toLocaleString('id-ID', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="flex flex-wrap items-center gap-2">
            {payment.status === 'pending' && (
              <>
                <button
                  type="button"
                  onClick={() => void syncPaymentStatus(true)}
                  disabled={statusChecking}
                  className="btn btn-secondary btn-sm disabled:opacity-60"
                >
                  <RefreshCw
                    size={13}
                    strokeWidth={1.8}
                    className={statusChecking ? 'animate-spin' : ''}
                    aria-hidden="true"
                  />
                  Cek status
                </button>
                <RefreshButton />
                <button
                  type="button"
                  onClick={() => setSwitchOpen(true)}
                  className="btn btn-secondary btn-sm"
                >
                  <CreditCard size={13} strokeWidth={1.8} aria-hidden="true" />
                  Ganti Metode
                </button>
                {payment.mode === 'sandbox' && (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('simulate')}
                    className="btn btn-secondary btn-sm"
                  >
                    Simulasikan lunas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmAction('cancel')}
                  className="btn btn-ghost btn-sm"
                >
                  <X size={13} strokeWidth={1.9} aria-hidden="true" />
                  Batalkan
                </button>
              </>
            )}

          </section>
        </>
      )}

      {switchOpen && payment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4"
          role="presentation"
          onClick={() => (switchBusy ? undefined : setSwitchOpen(false))}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Ganti metode pembayaran"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-[380px] rounded-md border border-border bg-surface p-4 shadow-hairline"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  Ganti metode
                </p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">Pilih metode pembayaran</p>
                <p className="mt-1 text-[11px] text-muted">
                  Invoice tetap terbuka. Pembayaran lama tidak lagi dipakai.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwitchOpen(false)}
                aria-label="Tutup"
                className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-sand"
              >
                <X size={14} strokeWidth={1.9} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {(['qris', 'card', 'cash'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => void switchMethod(option)}
                  disabled={switchBusy !== null || payment.method === option}
                  className="flex w-full items-center justify-between gap-3 rounded-sm border border-border bg-surface px-3 py-2.5 text-left text-[12px] font-medium text-ink hover:bg-sand disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    {option === 'qris' ? (
                      <QrCode size={14} strokeWidth={1.8} aria-hidden="true" />
                    ) : option === 'card' ? (
                      <CreditCard size={14} strokeWidth={1.8} aria-hidden="true" />
                    ) : (
                      <Check size={14} strokeWidth={1.8} aria-hidden="true" />
                    )}
                    {option === 'qris' ? 'QRIS' : option === 'card' ? 'Kartu debit / kredit' : 'Tunai'}
                  </span>
                  <span className="text-[10px] text-muted">
                    {switchBusy === option
                      ? 'Memproses…'
                      : payment.method === option
                        ? 'Aktif'
                        : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <Modal
        open={waOpen}
        onClose={() => setWaOpen(false)}
        labelledBy="wa-bill-title"
        closeOnBackdrop={false}
        panelClassName="w-full max-w-[420px] overflow-visible rounded-md border border-border bg-surface p-5 shadow-hairline"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="wa-bill-title" className="text-[15px] font-semibold text-ink">
              {waMode === 'receipt' ? t('payment.waReceiptTitle') : t('payment.waTitle')}
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              {waMode === 'receipt' ? t('payment.waReceiptSubtitle') : t('payment.waSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setWaOpen(false)}
            aria-label={t('payment.close')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-sand"
          >
            <X size={14} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4 space-y-2">
          <label className={`flex cursor-pointer items-start gap-2.5 rounded-sm border p-3 text-[12px] ${waTarget === 'registered' ? 'border-brand bg-sand/50' : 'border-border bg-surface'}`}>
            <input
              type="radio"
              name="wa-target"
              checked={waTarget === 'registered'}
              onChange={() => {
                setWaTarget('registered');
                setWaError('');
              }}
              className="mt-0.5 accent-[var(--color-brand)]"
            />
            <span className="min-w-0">
              <span className="block font-medium text-ink">{t('payment.waRegistered')}</span>
              <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-muted">
                {payment?.customer?.phone
                  ? toE164(payment.customer.phone)
                  : t('payment.waNoPhone')}
              </span>
            </span>
          </label>
          <div className={`rounded-sm border p-3 text-[12px] ${waTarget === 'other' ? 'border-brand bg-sand/50' : 'border-border bg-surface'}`}>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="radio"
                name="wa-target"
                checked={waTarget === 'other'}
                onChange={() => {
                  setWaTarget('other');
                  setWaError('');
                  setWaTouched(false);
                }}
                className="mt-0.5 accent-[var(--color-brand)]"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">{t('payment.waOther')}</span>
              </span>
            </label>
            {waTarget === 'other' && (
              <div
                className="mt-2 min-w-0"
                onBlur={() => setWaTouched(true)}
              >
                <PhoneInput
                  name="wa-manual-phone"
                  label={t('payment.waLabel')}
                  value={waManual || null}
                  onChange={(value, meta) => {
                    setWaManual(value ?? '');
                    setWaManualValid(Boolean(value && meta.isValid));
                    if (value || meta.nationalNumber) setWaTouched(true);
                    setWaError('');
                  }}
                  defaultCountry="id"
                  error={phoneError}
                  autoComplete="tel"
                />
              </div>
            )}
          </div>
          {waError && (
            <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-[11px] text-danger-ink">
              {waError}
            </p>
          )}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setWaOpen(false)} className="btn btn-secondary btn-sm">
            {t('payment.cancel')}
          </button>
          <button
            type="button"
            onClick={() => void sendWa()}
            disabled={waBusy || (waTarget === 'other' && !waManualValid)}
            className="btn btn-primary btn-sm disabled:opacity-60"
          >
            {waBusy ? t('payment.waPreparing') : t('payment.waOpen')}
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction === 'simulate' ? 'Simulasikan pembayaran lunas?' : 'Batalkan pembayaran?'}
        body={
          confirmAction === 'simulate'
            ? 'Invoice akan ditandai lunas dan kunjungan diselesaikan.'
            : 'QR/checkout tidak bisa dipakai lagi. Invoice tetap terbuka dan bisa dibuat pembayaran baru.'
        }
        confirmLabel={confirmAction === 'simulate' ? 'Ya, Lunasi' : 'Ya, Batalkan'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          const action = confirmAction;
          setConfirmAction(null);
          if (!payment) return;
          const result =
            action === 'simulate'
              ? await simulateDokuPayment(payment.id)
              : await cancelDokuPayment(payment.id);
          if (result?.ok) {
            setPayment(result.payment);
            pushToast(action === 'simulate' ? 'Pembayaran ditandai lunas.' : 'Pembayaran dibatalkan.');
          } else {
            pushToast(result && !result.ok ? result.message : 'Aksi gagal.', 'warning');
          }
        }}
      />
      <ToastHost />
    </div>
  );
}
