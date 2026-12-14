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
import { formatIDR } from '../../../lib/format';
import { CLINIC, type Invoice } from '../../../stores/seed';
import { $invoices, invoiceSubtotal } from '../../../stores/clinic';
import { documentHead, escapeHtml, printReceipt } from '../../../lib/print';
import { downloadBodyPdf } from '../../../lib/htmlPdf';
import {
  cancelDokuPayment,
  createDokuPayment,
  getDokuPayment,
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

const waPhone = (phone: string): string => {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
};

const waLink = (phone: string, message: string): string => {
  const target = waPhone(phone);
  return target
    ? `https://wa.me/${target}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
};

const paidTotalOf = (invoice: Invoice | undefined, payment: DokuPayment): number =>
  invoice?.total ?? (invoice ? invoiceSubtotal(invoice) : payment.amount);

const receiptLines = (invoice: Invoice | undefined, payment: DokuPayment) =>
  invoice?.items.length
    ? invoice.items
    : [{ label: `Pembayaran ${payment.invoiceNo}`, qty: 1, unit: payment.amount }];

const stampText = (iso: string | null): string =>
  iso
    ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })
    : '—';

export default function PaymentView() {
  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);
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
  const invoices = useStore($invoices);
  const pollBusy = useRef(false);
  const invoice = payment ? invoices.find((row) => row.id === payment.invoiceId) : undefined;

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
    const params = new URLSearchParams(window.location.search);
    setId(params.get('id') ?? '');
    setLoading(Boolean(params.get('id')));
  }, []);

  useEffect(() => {
    if (!id) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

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
    // Tanya status ke DOKU tiap 10 detik; kasir tetap bisa cek manual.
    const poll = async () => {
      if (pollBusy.current) return;
      pollBusy.current = true;
      try {
        const result = await syncDokuPayment(payment.id);
        if (result?.ok) setPayment(result.payment);
      } finally {
        pollBusy.current = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 10_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.id, payment?.status]);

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
    window.location.href = `/workspace/pembayaran?id=${encodeURIComponent(result.payment.id)}`;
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

  const sendBillWa = () => {
    if (!payment) return;
    const message = [
      `${CLINIC.name} — Tagihan ${payment.invoiceNo}`,
      `Pasien: ${payment.patient}`,
      `Total: ${formatIDR(payment.amount)}`,
      `Batas bayar: ${new Date(payment.expiresAt).toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })}`,
      `Metode: ${methodLabel(payment.method)}`,
      payment.paymentUrl
        ? `Link pembayaran: ${payment.paymentUrl}`
        : 'Silakan tunjukkan pesan ini di kasir untuk memindai QRIS.',
      '',
      'Terima kasih.',
    ].join('\n');
    window.open(waLink(payment.customer.phone, message), '_blank', 'noopener,noreferrer');
  };

  const receiptBody = (): string => {
    if (!payment) return '';
    const rows = receiptLines(invoice, payment)
      .map(
        (item) => `<tr><td>${escapeHtml(item.label)}</td><td class="num">${item.qty}</td><td class="num">${escapeHtml(formatIDR(item.unit))}</td><td class="num">${escapeHtml(formatIDR(item.qty * item.unit))}</td></tr>`,
      )
      .join('');
    const total = paidTotalOf(invoice, payment);
    const subtotal = invoice ? invoiceSubtotal(invoice) : total;
    const discount = Math.max(0, subtotal - total);
    return `
      ${documentHead('Nota Pembayaran', payment.invoiceNo, stampText(payment.paidAt))}
      <div class="section">
        <table class="sheet"><tbody>
          <tr><th class="label">Pasien</th><td>${escapeHtml(payment.patient)}</td><th class="label">Kode</th><td class="mono">${escapeHtml(payment.code)}</td></tr>
          <tr><th class="label">Metode</th><td>${escapeHtml(methodLabel(payment.method))}</td><th class="label">Status</th><td><span class="badge">Lunas</span></td></tr>
          <tr><th class="label">Ref DOKU</th><td class="mono">${escapeHtml(payment.gatewayInvoiceNo ?? payment.referenceNo ?? payment.id)}</td><th class="label">ID transaksi</th><td class="mono">${escapeHtml(payment.id.toUpperCase())}</td></tr>
        </tbody></table>
      </div>
      <div class="section">
        <p class="section-title">Rincian layanan &amp; obat</p>
        <table class="sheet"><thead><tr><th>Layanan / Obat</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr><td colspan="3">Subtotal</td><td class="num">${escapeHtml(formatIDR(subtotal))}</td></tr>
            ${discount > 0 ? `<tr><td colspan="3">Diskon</td><td class="num">− ${escapeHtml(formatIDR(discount))}</td></tr>` : ''}
            <tr><td colspan="3">Total dibayar</td><td class="num">${escapeHtml(formatIDR(total))}</td></tr>
          </tfoot>
        </table>
      </div>
      <p class="foot">Lunas pada ${escapeHtml(stampText(payment.paidAt))}. Simpan nota ini sebagai bukti pembayaran yang sah.</p>
    `;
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
    if (!payment) return;
    setReceiptBusy('pdf');
    const result = await downloadBodyPdf(
      `Nota ${payment.invoiceNo}`,
      receiptBody(),
      `Nota-${payment.invoiceNo}.pdf`,
      {
        title: `Nota ${payment.invoiceNo}`,
        footer: payment.invoiceNo,
        footerNote: 'Bukti pembayaran sah — simpan untuk keperluan klaim.',
      },
    );
    setReceiptBusy(null);
    pushToast(
      result === 'downloaded' ? 'Nota PDF diunduh.' : 'Nota PDF gagal dibuat.',
      result === 'downloaded' ? 'success' : 'error',
    );
  };

  const sendReceiptWa = () => {
    if (!payment) return;
    const total = paidTotalOf(invoice, payment);
    const message = [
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
    window.open(waLink(payment.customer.phone, message), '_blank', 'noopener,noreferrer');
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

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-4">
      <a
        href="/workspace/apoteker"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
        Kembali ke apoteker
      </a>

      {loading ? (
        <section className="rounded-md border border-border bg-surface p-6 text-[12px] text-muted shadow-hairline">
          Memuat pembayaran…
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
              <span
                className={`rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ${statusTone}`}
              >
                {payment.status === 'paid'
                  ? 'Lunas'
                  : payment.status === 'pending'
                    ? 'Menunggu'
                    : payment.status === 'expired'
                      ? 'Kedaluwarsa'
                      : payment.status === 'cancelled'
                        ? 'Dibatalkan'
                        : 'Gagal'}
              </span>
            </div>

            <dl className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
              <div>
                <dt className="text-muted">No. Invoice / Ref DOKU</dt>
                <dd className="flex items-center gap-1.5 font-mono tabular-nums text-ink">
                  {payment.gatewayInvoiceNo ?? payment.invoiceNo}
                  <button
                    type="button"
                    onClick={() => {
                      void copyText(payment.gatewayInvoiceNo ?? payment.invoiceNo);
                      pushToast('Ref DOKU disalin.');
                    }}
                    aria-label="Salin ref DOKU"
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
                <button type="button" onClick={sendBillWa} className="btn btn-secondary btn-sm">
                  <MessageCircle size={13} strokeWidth={1.8} aria-hidden="true" />
                  Kirim Tagihan ke WhatsApp
                </button>
              </div>
            </section>
          )}

          {payment.status === 'pending' && payment.method === 'card' && (
            <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-5 shadow-hairline">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                Halaman checkout kartu
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Lanjutkan di halaman checkout. Status diperbarui otomatis.
              </p>
              {payment.paymentUrl ? (
                <a
                  href={payment.paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary mt-3 inline-flex"
                >
                  <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
                  Buka halaman pembayaran
                </a>
              ) : (
                <p className="mt-2 text-[12px] text-danger-ink">
                  Halaman pembayaran tidak tersedia.
                </p>
              )}
            </section>
          )}

          {payment.status === 'paid' && (
            <>
              <section className="anim-fade-up rounded-md border border-ok-ink/30 bg-ok-bg p-5 text-[13px] text-ok-ink shadow-hairline">
                <p className="flex items-center gap-2 font-semibold">
                  <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                  Pembayaran lunas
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
                  className="btn btn-secondary btn-sm"
                >
                  <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                  Unduh Nota PDF
                </button>
                <button type="button" onClick={sendReceiptWa} className="btn btn-secondary btn-sm">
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
                        ? 'Lunas'
                        : event.status === 'pending'
                          ? 'Menunggu pembayaran'
                          : event.status === 'expired'
                            ? 'Kedaluwarsa'
                            : event.status === 'cancelled'
                              ? 'Dibatalkan'
                              : 'Gagal'}
                      <span className="ml-1.5 text-muted">· {event.source ?? 'sistem'}</span>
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
                  onClick={async () => {
                    const result = await syncDokuPayment(payment.id);
                    if (result?.ok) {
                      setPayment(result.payment);
                      pushToast('Status pembayaran diperbarui.');
                    } else {
                      pushToast(result && !result.ok ? result.message : 'Gagal cek status.', 'warning');
                    }
                  }}
                  className="btn btn-secondary btn-sm"
                >
                  <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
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
