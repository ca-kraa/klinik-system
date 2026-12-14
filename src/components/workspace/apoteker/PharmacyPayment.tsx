import { useEffect, useState } from 'react';
import { navigate } from 'astro:transitions/client';
import { useStore } from '@nanostores/react';
import {
  Banknote,
  Check,
  CreditCard,
  FileDown,
  Layers3,
  Mail,
  Percent,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
} from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import { pushToast } from '../../ui/react/Toast';
import {
  $bookings,
  $invoices,
  $prescriptions,
  $services,
  addVisitService,
  invoiceSubtotal,
  payInvoice,
  updateBookingStatus,
  updatePrescription,
  updateVisitService,
} from '../../../stores/clinic';
import { CLINIC, DISCOUNT_RATE, PAYMENT_METHODS, type Invoice, type PaymentMethod } from '../../../stores/seed';
import { formatIDR } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { documentHead, escapeHtml, printDocument } from '../../../lib/print';
import { downloadBodyPdf } from '../../../lib/htmlPdf';
import { createDokuPayment } from '../../../lib/doku';

const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

const moneyDigits = (value: string): string => value.replace(/\D/g, '');
const moneyOf = (digits: string): string => (digits ? idr.format(Number(digits)) : '');

const METHOD_ICONS: Record<PaymentMethod, typeof Banknote> = {
  'Cash (Tunai)': Banknote,
  QRIS: QrCode,
  'Debit / Credit Card': CreditCard,
};

const receiptTotal = (invoice: Invoice) => invoice.total ?? invoiceSubtotal(invoice);

function ServiceLineInput({
  code,
  id,
  label,
  qty,
  unit,
  note,
}: {
  code: string;
  id: string;
  label: string;
  qty: number;
  unit: number;
  note?: string;
}) {
  const [price, setPrice] = useState(String(unit));
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className="text-[12px] text-ink">{label}</p>
        <p className="font-mono text-[10px] tabular-nums text-muted">
          {qty} × {formatIDR(Math.max(0, Number(price) || 0))}
        </p>
        {note && <p className="text-[10px] italic text-muted">{note}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <span className="text-[10px] text-muted">Rp</span>
        <input
          value={moneyOf(price)}
          inputMode="numeric"
          aria-label={`Harga satuan ${label}`}
          onChange={(event) => {
            const next = moneyDigits(event.target.value);
            setPrice(next);
            updateVisitService(code, id, { unit: Number(next) || 0 });
          }}
          className="h-8 w-[90px] rounded-sm border border-border bg-surface px-2 text-right font-mono text-[11px] tabular-nums text-ink focus:border-brand"
        />
      </div>
    </div>
  );
}

function ReceiptLine({ label, qty, unit }: { label: string; qty: number; unit: number }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className="text-[12px] text-ink">{label}</p>
        <p className="font-mono text-[10px] tabular-nums text-muted">
          {qty} × {formatIDR(unit)}
        </p>
      </div>
      <p className="shrink-0 font-mono text-[12px] tabular-nums text-ink">{formatIDR(qty * unit)}</p>
    </div>
  );
}

export default function PharmacyPayment({
  focusCode,
  embedded = false,
  canComplete = false,
}: {
  focusCode?: string;
  embedded?: boolean;
  canComplete?: boolean;
}) {
  const invoices = useStore($invoices);
  const prescriptions = useStore($prescriptions);
  const bookings = useStore($bookings);
  const services = useStore($services);
  const { t } = useI18n();
  const openInvoices = invoices.filter((invoice) => invoice.status === 'Open');
  const open = focusCode
    ? [
        ...openInvoices.filter((invoice) => invoice.code === focusCode),
        ...openInvoices.filter((invoice) => invoice.code !== focusCode),
      ]
    : openInvoices;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const invoice =
    open.find((item) => item.id === selectedId) ??
    (embedded && focusCode ? open.find((item) => item.code === focusCode) : undefined) ??
    open[0] ??
    null;

  const [discountInput, setDiscountInput] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('Cash (Tunai)');
  const [tendered, setTendered] = useState('');
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailError, setEmailError] = useState('');
  const [gatewayBusy, setGatewayBusy] = useState(false);
  const [gatewayError, setGatewayError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [serviceId, setServiceId] = useState('');
  const [itemLabel, setItemLabel] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemPrice, setItemPrice] = useState('');
  const [itemError, setItemError] = useState('');

  const resetItemForm = () => {
    setServiceId('');
    setItemLabel('');
    setItemQty('1');
    setItemPrice('');
    setItemError('');
    setAddOpen(false);
  };

  const subtotal = invoice ? invoiceSubtotal(invoice) : 0;
  const rawPercent = discountInput === '' ? 0 : Number(discountInput);
  const discountValid = Number.isFinite(rawPercent) && rawPercent >= 0 && rawPercent <= 100;
  const discountPercent = discountValid ? rawPercent : 0;
  const discountValue = Math.round((subtotal * discountPercent) / 100);
  const total = Math.max(0, subtotal - discountValue);
  const tenderedValue = Number(moneyDigits(tendered)) || 0;
  const change = tenderedValue - total;
  const canPay =
    invoice !== null &&
    discountValid &&
    (method !== 'Cash (Tunai)' || tenderedValue >= total);

  useEffect(() => {
    resetItemForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id]);

  const addServiceLine = () => {
    if (!invoice) return;
    const label = itemLabel.trim() || 'Layanan tambahan';
    const price = Number(moneyDigits(itemPrice));
    const qty = Math.max(1, Number(itemQty) || 1);
    if (!Number.isFinite(price) || price < 0) {
      setItemError('Harga layanan tidak valid.');
      return;
    }
    const updated = addVisitService({
      code: invoice.code,
      patient: invoice.patient,
      name: label,
      qty,
      unit: price,
      serviceId: serviceId || undefined,
    });
    if (!updated) {
      setItemError('Tagihan sudah dibayar dan tidak bisa diubah.');
      return;
    }
    pushToast(`${label} ditambahkan ke tagihan.`);
    resetItemForm();
  };

  const completeVisitAfterPayment = (paid: Invoice) => {
    if (!canComplete) {
      return;
    }
    updateBookingStatus(paid.code, 'Completed');
    prescriptions
      .filter((rx) => rx.code === paid.code && rx.status !== 'Completed')
      .forEach((rx) => updatePrescription(rx.id, { status: 'Completed' }));
  };

  const isGateway = method === 'QRIS' || method === 'Debit / Credit Card';

  const startGateway = async () => {
    if (!invoice || gatewayBusy) return;
    setGatewayBusy(true);
    setGatewayError('');
    const booking = bookings.find((row) => row.code === invoice.code);
    const result = await createDokuPayment({
      invoiceId: invoice.id,
      method: method === 'QRIS' ? 'qris' : 'card',
      amount: total,
      customer: {
        name: invoice.patient,
        phone: booking?.phone ?? '',
        email: 'customer@customer.com',
      },
    });
    setGatewayBusy(false);
    if (!result || !result.ok) {
      setGatewayError(result?.message ?? 'Pembayaran gagal dibuat.');
      return;
    }
    if (result.payment.method === 'card' && result.payment.paymentUrl) {
      window.open(result.payment.paymentUrl, '_blank', 'noopener,noreferrer');
    }
    void navigate(`/workspace/pembayaran?id=${encodeURIComponent(result.payment.id)}`);
  };

  const confirm = () => {
    if (!invoice || !canPay) return;
    if (isGateway) {
      void startGateway();
      return;
    }
    const paid = payInvoice(
      invoice.id,
      method,
      method === 'Cash (Tunai)' ? tenderedValue : total,
      total,
      discountPercent,
    );
    if (!paid) return;
    // Bayar sekaligus menyelesaikan kunjungan dan resep; tidak ada langkah
    // "Selesai" terpisah yang bisa terlewat.
    completeVisitAfterPayment(paid);
    setReceipt(paid);
    setSelectedId(null);
    setTendered('');
    setDiscountInput('');
    pushToast(
      canComplete
        ? `Pembayaran ${invoice.invoiceNo} berhasil · kunjungan selesai.`
        : `Pembayaran ${invoice.invoiceNo} berhasil.`,
    );
  };

  const stamp = receipt?.paidAt
    ? new Date(receipt.paidAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : '';

  const closeReceipt = () => {
    setReceipt(null);
    setEmailError('');
  };

  const printReceipt = () => {
    if (!receipt) return;
    const subtotalValue = invoiceSubtotal(receipt);
    const totalValue = receiptTotal(receipt);
    const discountValue = receipt.discountApplied ? subtotalValue - totalValue : 0;
    const changeValue =
      receipt.tendered !== undefined ? Math.max(0, receipt.tendered - totalValue) : undefined;
    const rows = receipt.items
      .map(
        (item) => `
          <tr>
            <td>${escapeHtml(item.label)}</td>
            <td class="num">${item.qty}</td>
            <td class="num">${escapeHtml(formatIDR(item.unit))}</td>
            <td class="num">${escapeHtml(formatIDR(item.qty * item.unit))}</td>
          </tr>`,
      )
      .join('');

    const body = `
      ${documentHead('Struk Pembayaran', receipt.invoiceNo, stamp)}
      <p class="watermark" aria-hidden="true">LUNAS</p>
      <div class="section">
        <table class="sheet">
          <thead>
            <tr><th colspan="2">Pasien</th><th colspan="2">Transaksi</th></tr>
          </thead>
          <tbody>
            <tr>
              <th class="label">Nama</th><td>${escapeHtml(receipt.patient)}</td>
              <th class="label">Kode antrean</th><td class="mono">${escapeHtml(receipt.code)}</td>
            </tr>
            <tr>
              <th class="label">Metode</th><td>${escapeHtml(receipt.method ?? '—')}</td>
              <th class="label">Status</th><td>Lunas</td>
            </tr>
            <tr>
              <th class="label">Waktu bayar</th><td colspan="3">${escapeHtml(stamp)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="section">
        <p class="section-title">Rincian layanan &amp; obat</p>
        <table class="sheet">
          <thead>
            <tr>
              <th>Layanan / Obat</th>
              <th class="num">Qty</th>
              <th class="num">Harga</th>
              <th class="num">Jumlah</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr>
              <td colspan="3">Subtotal</td>
              <td class="num">${escapeHtml(formatIDR(subtotalValue))}</td>
            </tr>
            ${discountValue > 0
              ? `<tr>
                  <td colspan="3">Diskon (${escapeHtml(String(receipt.discountPercent ?? 0))}%)</td>
                  <td class="num">− ${escapeHtml(formatIDR(discountValue))}</td>
                </tr>`
              : ''}
            <tr>
              <td colspan="3">Total dibayar</td>
              <td class="num">${escapeHtml(formatIDR(totalValue))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="section">
        <table class="sheet">
          <tbody>
            <tr><th class="label">Diterima</th><td class="mono">${escapeHtml(formatIDR(receipt.tendered ?? totalValue))}</td></tr>
            ${changeValue !== undefined ? `<tr><th class="label">Kembalian</th><td class="mono">${escapeHtml(formatIDR(changeValue))}</td></tr>` : ''}
            <tr><th class="label">Apoteker</th><td>Apoteker</td></tr>
          </tbody>
        </table>
      </div>
      <div class="sign">
        <div class="box">
          <p>Pasien / Keluarga</p>
          <p class="line">${escapeHtml(receipt.patient)}</p>
        </div>
        <div class="box">
          <p>Apoteker</p>
          <p class="line">Apoteker</p>
        </div>
      </div>
      <p class="foot">
        Terima kasih. Simpan struk ini sebagai bukti pembayaran yang sah.
        Data kunjungan dan rekam medis bersifat rahasia.
      </p>
    `;
    const opened = printDocument(`Struk — ${receipt.invoiceNo}`, body, '.watermark { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; transform: rotate(-18deg); font-size: 110pt; font-weight: 700; letter-spacing: 0.14em; color: rgba(63,98,77,0.10); pointer-events: none; z-index: 0; } .doc { position: relative; z-index: 1; }', closeReceipt);
    pushToast(
      opened ? 'Struk dikirim ke dialog cetak.' : 'Izinkan pop-up di browser ini untuk mencetak struk.',
      opened ? 'success' : 'warning',
    );
  };

  const downloadReceiptPdf = async () => {
    if (!receipt) return;
    const subtotalValue = invoiceSubtotal(receipt);
    const totalValue = receiptTotal(receipt);
    const discountValue = receipt.discountApplied ? subtotalValue - totalValue : 0;
    const rows = receipt.items
      .map(
        (item) => `
          <tr>
            <td>${escapeHtml(item.label)}</td>
            <td class="num">${item.qty}</td>
            <td class="num">${escapeHtml(formatIDR(item.unit))}</td>
            <td class="num">${escapeHtml(formatIDR(item.qty * item.unit))}</td>
          </tr>`,
      )
      .join('');
    const body = `
      ${documentHead('Nota Pembayaran', receipt.invoiceNo, stamp)}
      <div class="section">
        <table class="sheet">
          <tbody>
            <tr><th class="label">Pasien</th><td>${escapeHtml(receipt.patient)}</td><th class="label">Kode</th><td class="mono">${escapeHtml(receipt.code)}</td></tr>
            <tr><th class="label">Metode</th><td>${escapeHtml(receipt.method ?? '—')}</td><th class="label">Status</th><td><span class="badge">Lunas</span></td></tr>
            <tr><th class="label">Waktu bayar</th><td colspan="3">${escapeHtml(stamp)}</td></tr>
            <tr><th class="label">ID transaksi</th><td colspan="3" class="mono">${escapeHtml((receipt.transactionId ?? '—').toUpperCase())}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="section">
        <p class="section-title">Rincian layanan &amp; obat</p>
        <table class="sheet">
          <thead><tr><th>Layanan / Obat</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Jumlah</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr><td colspan="3">Subtotal</td><td class="num">${escapeHtml(formatIDR(subtotalValue))}</td></tr>
            ${discountValue > 0 ? `<tr><td colspan="3">Diskon (${escapeHtml(String(receipt.discountPercent ?? 0))}%)</td><td class="num">− ${escapeHtml(formatIDR(discountValue))}</td></tr>` : ''}
            <tr><td colspan="3">Total dibayar</td><td class="num">${escapeHtml(formatIDR(totalValue))}</td></tr>
          </tfoot>
        </table>
      </div>
      <div class="section">
        <table class="sheet">
          <tbody>
            <tr><th class="label">Diterima</th><td class="mono">${escapeHtml(formatIDR(receipt.tendered ?? totalValue))}</td></tr>
            <tr><th class="label">Kembalian</th><td class="mono">${escapeHtml(formatIDR(Math.max(0, (receipt.tendered ?? totalValue) - totalValue)))}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="foot">Terima kasih. Nota ini adalah bukti pembayaran yang sah. Data kunjungan bersifat rahasia.</p>
    `;
    const result = await downloadBodyPdf(
      `Nota ${receipt.invoiceNo}`,
      body,
      `Nota-${receipt.invoiceNo}.pdf`,
      { title: `Nota ${receipt.invoiceNo}`, footer: receipt.invoiceNo },
    );
    pushToast(
      result === 'downloaded' ? 'Nota PDF diunduh.' : 'Nota PDF gagal dibuat.',
      result === 'downloaded' ? 'success' : 'error',
    );
  };

  const emailReceipt = () => {
    if (!receipt) return;
    const email = emailTo.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError('Masukkan alamat email yang valid.');
      return;
    }
    const lines = [
      CLINIC.name,
      CLINIC.address,
      '',
      `Struk: ${receipt.invoiceNo}`,
      `Pasien: ${receipt.patient} (${receipt.code})`,
      `Tanggal: ${stamp}`,
      '',
      ...receipt.items.map(
        (item) => `${item.label} — ${item.qty} × ${formatIDR(item.unit)} = ${formatIDR(item.qty * item.unit)}`,
      ),
      '',
      `Subtotal: ${formatIDR(invoiceSubtotal(receipt))}`,
    ];
    if (receipt.discountApplied) {
      lines.push(
        `Diskon (${receipt.discountPercent ?? 0}%): -${formatIDR(invoiceSubtotal(receipt) - receiptTotal(receipt))}`,
      );
    }
    lines.push(
      `Total: ${formatIDR(receiptTotal(receipt))}`,
      `Metode: ${receipt.method ?? '—'}`,
      '',
      'Terima kasih. Simpan struk ini sebagai bukti pembayaran.',
    );
    const subject = `Struk ${receipt.invoiceNo} — ${CLINIC.name}`;
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
      lines.join('\n'),
    )}`;
    setEmailError('');
    pushToast(`Aplikasi email dibuka untuk ${email}.`);
  };

  return (
    <div className={embedded ? 'space-y-3' : 'grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]'}>
      {!embedded && (
      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="border-b border-border px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            {focusCode ? `Pembayaran ${focusCode}` : 'Pending checkout'}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <ReceiptText size={14} strokeWidth={1.8} aria-hidden="true" /> Siap Dibayar
          </p>
          <p className="font-mono text-[11px] tabular-nums text-muted">{open.length} transaksi terbuka</p>
        </div>
        {open.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-muted">Semua transaksi sudah lunas.</p>
        ) : (
          <ul>
            {open.map((item) => {
              const isSelected = invoice?.id === item.id;
              return (
                <li key={item.id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setDiscountInput('');
                      setTendered('');
                    }}
                    className={`w-full border-l-2 px-4 py-3 text-left transition-colors ${
                      isSelected ? 'border-brand bg-surface-alt' : 'border-transparent hover:bg-surface-alt'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-ink">{item.patient}</span>
                      <span className="font-mono text-[11px] tabular-nums text-muted">{item.code}</span>
                    </div>
                    <p className="mt-0.5 font-mono text-[10px] tabular-nums text-muted">{item.invoiceNo}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span
                        className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.05em] ${
                          item.stage === 'Ready' ? 'bg-ok-bg text-ok-ink' : 'bg-warn-bg text-warn-ink'
                        }`}
                      >
                        {item.stage === 'Ready' ? 'Farmasi siap' : 'Menunggu farmasi'}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-ink">
                        {formatIDR(invoiceSubtotal(item))}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {invoice ? (
        <section className="anim-fade-up anim-delay-1 space-y-4">
          <div className="rounded-md border border-border bg-surface p-6 shadow-hairline">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <ReceiptText size={11} strokeWidth={1.9} aria-hidden="true" /> Invoice
                </p>
                <p className="mt-0.5 font-mono text-[13px] tabular-nums text-ink">{invoice.invoiceNo}</p>
                <p className="mt-1 text-[13px] text-ink">{invoice.patient}</p>
                <p className="font-mono text-[11px] tabular-nums text-muted">{invoice.code}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Total</p>
                <p className="mt-0.5 font-mono text-[20px] font-semibold tabular-nums text-ink">
                  {formatIDR(total)}
                </p>
              </div>
            </div>

            <div className="divide-y divide-border">
              {invoice.items.map((item, index) =>
                item.visitService && item.id ? (
                  <ServiceLineInput
                    key={item.id}
                    code={invoice.code}
                    id={item.id}
                    label={item.label}
                    qty={item.qty}
                    unit={item.unit}
                    note={item.note}
                  />
                ) : (
                  <ReceiptLine
                    key={`${item.label}-${index}`}
                    label={item.label}
                    qty={item.qty}
                    unit={item.unit}
                  />
                ),
              )}
            </div>

            {invoice.status === 'Open' && (
              <div className="mt-3 border-t border-border pt-3">
                {!addOpen ? (
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="btn btn-secondary btn-sm"
                  >
                    <Plus size={13} strokeWidth={2} aria-hidden="true" /> Tambah layanan
                  </button>
                ) : (
                  <div className="rounded-sm border border-border bg-surface-alt p-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <Layers3 size={11} strokeWidth={1.9} aria-hidden="true" /> Tambah ke tagihan
                    </p>
                    <label className="mt-2 block">
                      <span className="mb-1 block text-[10px] font-medium text-muted">
                        Layanan dari katalog
                      </span>
                      <select
                        value={serviceId}
                        onChange={(event) => {
                          const nextId = event.target.value;
                          setServiceId(nextId);
                          const service = services.find((row) => row.id === nextId);
                          if (service) {
                            setItemLabel(service.name);
                            setItemPrice(String(service.price));
                            setItemQty('1');
                          } else {
                            setItemLabel('');
                            setItemPrice('');
                          }
                          setItemError('');
                        }}
                        className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        <option value="">Nominal / layanan bebas</option>
                        {[...new Set(services.filter((row) => row.active).map((row) => row.category))].map(
                          (category) => (
                            <optgroup key={category} label={category}>
                              {services
                                .filter((row) => row.active && row.category === category)
                                .map((row) => (
                                  <option key={row.id} value={row.id}>
                                    {row.name} — {formatIDR(row.price)}
                                  </option>
                                ))}
                            </optgroup>
                          ),
                        )}
                      </select>
                    </label>
                    <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_64px_130px]">
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium text-muted">Nama item</span>
                        <input
                          value={itemLabel}
                          onChange={(event) => {
                            setItemLabel(event.target.value);
                            setServiceId('');
                            setItemError('');
                          }}
                          placeholder="Nama layanan / nominal"
                          className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium text-muted">Qty</span>
                        <input
                          type="number"
                          min={1}
                          value={itemQty}
                          onChange={(event) => setItemQty(event.target.value)}
                          className="h-9 w-full rounded-sm border border-border bg-surface px-2.5 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium text-muted">Harga satuan</span>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted">
                            Rp
                          </span>
                          <input
                            value={moneyOf(moneyDigits(itemPrice))}
                            onChange={(event) => setItemPrice(moneyDigits(event.target.value))}
                            inputMode="numeric"
                            placeholder="0"
                            className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-2.5 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                          />
                        </div>
                      </label>
                    </div>
                    {itemError && <p className="mt-1.5 text-[11px] text-danger-ink">{itemError}</p>}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={addServiceLine} className="btn btn-primary btn-sm">
                        <Plus size={12} strokeWidth={2} aria-hidden="true" /> Tambahkan
                      </button>
                      <button
                        type="button"
                        onClick={resetItemForm}
                        className="btn btn-ghost btn-sm"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {(() => {
              const rx = prescriptions.filter((item) => item.code === invoice.code);
              if (rx.length === 0) return null;
              return (
                <div className="mt-3 rounded-sm border border-border bg-bg p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    Aturan pakai dari dokter (read-only)
                  </p>
                  <ul className="mt-1.5 space-y-1.5">
                    {rx.flatMap((prescription) =>
                      prescription.items.map((item) => (
                        <li key={`${prescription.id}-${item.name}`} className="text-[11px] leading-relaxed">
                          <span className="font-medium text-ink">{item.name}</span>
                          <span className="text-muted"> · {item.dosage}</span>
                          {item.application && (
                            <span className="mt-0.5 block text-[10px] text-muted">{item.application}</span>
                          )}
                        </li>
                      )),
                    )}
                  </ul>
                </div>
              );
            })()}

            <div className="mt-3 space-y-1.5 border-t border-border pt-3">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted">Subtotal Layanan</span>
                <span className="font-mono tabular-nums text-ink">
                  {formatIDR(
                    invoice.items
                      .filter((item) => item.visitService)
                      .reduce((sum, item) => sum + item.qty * item.unit, 0),
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted">Subtotal Obat</span>
                <span className="font-mono tabular-nums text-ink">
                  {formatIDR(
                    invoice.items
                      .filter((item) => !item.visitService)
                      .reduce((sum, item) => sum + item.qty * item.unit, 0),
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted">Subtotal</span>
                <span className="font-mono tabular-nums text-ink">{formatIDR(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted">Diskon (%)</span>
                <span className="font-mono tabular-nums text-ink">{discountPercent}%</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted">Nominal Diskon</span>
                <span className="font-mono tabular-nums text-danger-ink">
                  {discountValue > 0 ? `− ${formatIDR(discountValue)}` : formatIDR(0)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Total</span>
                <span className="font-mono text-[18px] font-semibold tabular-nums text-ink">{formatIDR(total)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface p-6 shadow-hairline">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <Percent size={11} strokeWidth={1.9} aria-hidden="true" /> Diskon
                </p>
                <p className="mt-0.5 text-[12px] text-muted">
                  Isi diskon dalam persen (0–100), nominal potongan dihitung otomatis.
                </p>
              </div>
              <div className="flex w-full items-end gap-2 sm:w-auto">
                <label className="block min-w-0 flex-1 sm:w-[180px]">
                  <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                    Diskon (%)
                  </span>
                  <div className="relative">
                    <input
                      value={discountInput}
                      onChange={(event) =>
                        setDiscountInput(event.target.value.replace(/\D/g, '').slice(0, 3))
                      }
                      inputMode="numeric"
                      placeholder="0"
                      maxLength={3}
                      aria-label="Diskon dalam persen"
                      aria-invalid={!discountValid}
                      className="h-10 w-full rounded-sm border border-border bg-surface px-3 pr-8 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                    />
                    <span
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted"
                      aria-hidden="true"
                    >
                      %
                    </span>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => setDiscountInput(String(Math.round(DISCOUNT_RATE * 100)))}
                  className="h-10 shrink-0 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  Diskon 10%
                </button>
              </div>
            </div>

            <p className="mt-5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              <CreditCard size={11} strokeWidth={1.9} aria-hidden="true" /> Metode Pembayaran
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((option) => {
                const active = method === option;
                const Icon = METHOD_ICONS[option];
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setMethod(option)}
                    aria-pressed={active}
                    className={`tap flex h-12 items-center justify-between gap-2 rounded-sm border px-3 text-left text-[12px] font-medium transition-colors ${
                      active ? 'border-brand bg-sand text-sand-ink' : 'border-border bg-surface text-ink hover:bg-surface-alt'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon size={14} strokeWidth={1.6} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">{option}</span>
                    </span>
                    {active && <Check size={13} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            {method === 'Cash (Tunai)' && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                    Uang Diterima
                  </span>
                  <input
                    value={moneyOf(moneyDigits(tendered))}
                    onChange={(event) => setTendered(moneyDigits(event.target.value))}
                    inputMode="numeric"
                    placeholder="0"
                    className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  />
                </label>
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">Kembalian</p>
                  <div className="flex h-10 items-center rounded-sm border border-border bg-surface-alt px-3">
                    <span
                      className={`font-mono text-[14px] tabular-nums ${
                        tenderedValue === 0 ? 'text-muted' : change < 0 ? 'text-danger-ink' : 'text-ink'
                      }`}
                    >
                      {formatIDR(Math.max(0, change))}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {isGateway && (
              <p className="mt-3 rounded-sm border border-border bg-surface-alt px-3 py-2 text-[11px] leading-relaxed text-muted">
                {method === 'QRIS'
                  ? 'QRIS dinamis berlaku 15 menit dan bisa dibuka ulang dari halaman pembayaran.'
                  : 'Kartu diproses di halaman checkout. Status lunas diperbarui otomatis.'}
              </p>
            )}
            {gatewayError && (
              <p role="alert" className="mt-2 rounded-sm bg-danger-bg px-3 py-2 text-[11px] text-danger-ink">
                {gatewayError}
              </p>
            )}
            <button
              type="button"
              onClick={confirm}
              disabled={!canPay || gatewayBusy}
              className="btn btn-primary mt-4 w-full"
            >
              {gatewayBusy ? (
                <RefreshCw size={14} strokeWidth={1.8} className="animate-spin" aria-hidden="true" />
              ) : method === 'QRIS' ? (
                <QrCode size={14} strokeWidth={1.8} aria-hidden="true" />
              ) : method === 'Debit / Credit Card' ? (
                <CreditCard size={14} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Banknote size={14} strokeWidth={1.8} aria-hidden="true" />
              )}
              {gatewayBusy
                ? 'Menyiapkan pembayaran…'
                : method === 'QRIS'
                  ? 'Buat QRIS & Buka Halaman'
                  : method === 'Debit / Credit Card'
                    ? 'Buka Checkout Kartu'
                    : 'Konfirmasi Pembayaran & Terbitkan Struk'}
            </button>
            {!discountValid && (
              <p className="mt-2 text-[11px] text-danger-ink">
                Diskon harus berupa angka 0 sampai 100 persen.
              </p>
            )}
            {discountValid && !canPay && (
              <p className="mt-2 text-[11px] text-danger-ink">
                Uang diterima kurang dari total tagihan ({formatIDR(total)}).
              </p>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-md border border-dashed border-border bg-surface px-6 py-10 text-center">
          <p className="text-sm font-medium text-ink">Tidak ada transaksi terbuka.</p>
          <p className="mt-1 text-[12px] text-muted">
            Tagihan diterbitkan front desk; minta mereka menyiapkan pembayaran pasien ini.
          </p>
        </section>
      )}

      <Drawer
        open={receipt !== null}
        onClose={closeReceipt}
        eyebrow="Pembayaran diterima"
        title="Struk Pembayaran"
        footer={
          <div className="space-y-2">
            {canComplete && (
              <p className="rounded-sm bg-ok-bg px-3 py-2 text-[11px] font-medium text-ok-ink">
                {t('pharmacy.completedOnPay')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={printReceipt}
                className="inline-flex h-10 min-w-[120px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand"
              >
                <Printer size={14} strokeWidth={1.7} aria-hidden="true" />
                Cetak Struk
              </button>
              <button
                type="button"
                onClick={() => void downloadReceiptPdf()}
                className="inline-flex h-10 min-w-[120px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand"
              >
                <FileDown size={14} strokeWidth={1.7} aria-hidden="true" />
                Unduh PDF
              </button>
              <button
                type="button"
                onClick={emailReceipt}
                className="inline-flex h-10 min-w-[100px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand"
              >
                <Mail size={14} strokeWidth={1.7} aria-hidden="true" />
                Email
              </button>
              <button
                type="button"
                onClick={closeReceipt}
                className="h-10 shrink-0 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
              >
                Tutup
              </button>
            </div>
          </div>
        }
      >
        {receipt && (
          <div className="relative overflow-hidden">
            <p
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 flex select-none items-center justify-center text-[72px] font-bold uppercase tracking-[0.18em] text-ok-ink/15"
              style={{ transform: 'rotate(-18deg)' }}
            >
              LUNAS
            </p>
            <div className="relative z-10">
            <div className="border-b border-border pb-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink">{CLINIC.name}</p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">{CLINIC.address}</p>
              <p className="font-mono text-[10px] tabular-nums text-muted">WhatsApp {CLINIC.whatsapp}</p>
            </div>

            <div className="mt-3 flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[11px] tabular-nums text-ink">{receipt.invoiceNo}</p>
                <p className="mt-0.5 text-[12px] text-ink">{receipt.patient}</p>
                <p className="font-mono text-[10px] tabular-nums text-muted">{receipt.code}</p>
              </div>
              <div className="text-right">
                <p className="font-mono text-[11px] tabular-nums text-muted">{stamp}</p>
              </div>
            </div>

            <div className="mt-3 divide-y divide-border border-y border-border">
              {receipt.items.map((item, index) => (
                <ReceiptLine
                  key={`${item.label}-${index}`}
                  label={item.label}
                  qty={item.qty}
                  unit={item.unit}
                />
              ))}
            </div>

            <div className="mt-3 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">Subtotal</span>
                <span className="font-mono tabular-nums text-ink">{formatIDR(invoiceSubtotal(receipt))}</span>
              </div>
              {receipt.discountApplied && (
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted">Diskon ({receipt.discountPercent ?? 0}%)</span>
                  <span className="font-mono tabular-nums text-ink">
                    − {formatIDR(invoiceSubtotal(receipt) - receiptTotal(receipt))}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">Total</span>
                <span className="font-mono text-[15px] font-semibold tabular-nums text-ink">
                  {formatIDR(receiptTotal(receipt))}
                </span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-[10px]">
              <div>
                <p className="uppercase tracking-[0.08em] text-muted">Metode</p>
                <p className="mt-0.5 text-[11px] text-ink">{receipt.method}</p>
              </div>
              <div>
                <p className="uppercase tracking-[0.08em] text-muted">Apoteker</p>
                <p className="mt-0.5 text-[11px] text-ink">Apoteker</p>
              </div>
              {receipt.tendered !== undefined && (
                <div>
                  <p className="uppercase tracking-[0.08em] text-muted">Diterima</p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink">{formatIDR(receipt.tendered)}</p>
                </div>
              )}
              {receipt.tendered !== undefined && (
                <div>
                  <p className="uppercase tracking-[0.08em] text-muted">Kembalian</p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink">
                    {formatIDR(Math.max(0, receipt.tendered - receiptTotal(receipt)))}
                  </p>
                </div>
              )}
            </div>

            <p className="mt-3 border-t border-border pt-3 text-[10px] leading-relaxed text-muted">
              Terima kasih. Simpan struk ini sebagai bukti pembayaran. Data kunjungan bersifat rahasia.
            </p>
            </div>
          </div>
        )}

        {receipt && (
          <div className="no-print mt-4 rounded-md border border-border bg-surface-alt p-3">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Kirim struk via email
              </span>
              <div className="mt-2 flex gap-2">
                <input
                  type="email"
                  value={emailTo}
                  onChange={(event) => {
                    setEmailTo(event.target.value);
                    setEmailError('');
                  }}
                  placeholder="nama@email.com"
                  aria-label="Email pasien"
                  className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <button
                  type="button"
                  onClick={emailReceipt}
                  className="h-10 shrink-0 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
                >
                  Kirim
                </button>
              </div>
            </label>
            {emailError && <p className="mt-1.5 text-[11px] text-danger-ink">{emailError}</p>}
            <p className="mt-1.5 text-[11px] text-muted">
              Membuka aplikasi email dengan struk sudah terisi otomatis.
            </p>
          </div>
        )}
      </Drawer>

    </div>
  );
}
