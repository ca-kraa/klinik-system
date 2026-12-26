import { useEffect, useState } from 'react';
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
  MessageCircle,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
} from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import CurrencyInput from '../../ui/react/CurrencyInput';
import Select from '../../ui/react/Select';
import { pushToast } from '../../ui/react/Toast';
import { apiFetch } from '../../../lib/api';
import {
  $bookings,
  $invoices,
  $prescriptions,
  $services,
  addVisitService,
  currentStaff,
  invoiceSubtotal,
  payInvoice,
  updateBookingStatus,
  updatePrescription,
  updateVisitService,
} from '../../../stores/clinic';
import { CLINIC, DISCOUNT_RATE, DOCTOR, PAYMENT_METHODS, type Invoice, type PaymentMethod } from '../../../stores/seed';
import { $settings } from '../../../stores/settings';
import { formatIDR } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import { printHtmlWindow } from '../../../lib/print';
import {
  buildReceiptDocumentHtml,
  downloadReceiptPdfDetailed,
} from '../../../lib/receiptPdf';
import { buildWhatsAppTemplateUrl } from '../../../lib/whatsapp';
import { isDesktopApp } from '../../../lib/platform';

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
  const [price, setPrice] = useState<number | null>(unit);
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className="text-[12px] text-ink">{label}</p>
        <p className="font-mono text-[10px] tabular-nums text-muted">
          {qty} × {formatIDR(Math.max(0, price ?? 0))}
        </p>
        {note && <p className="text-[10px] italic text-muted">{note}</p>}
      </div>
      <div className="w-[120px] shrink-0">
        <CurrencyInput
          value={price}
          ariaLabel={`Harga satuan ${label}`}
          onChange={(next) => {
            setPrice(next);
            updateVisitService(code, id, { unit: next ?? 0 });
          }}
          className="h-8 w-[120px] rounded-sm border border-border bg-surface pl-7 pr-2 text-right font-mono text-[11px] tabular-nums text-ink focus:border-brand"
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
  const openInvoices = invoices.filter((invoice) => invoice.status === 'Open');
  const open = focusCode
    ? [
        ...openInvoices.filter((invoice) => invoice.code === focusCode),
        ...openInvoices.filter((invoice) => invoice.code !== focusCode),
      ]
    : openInvoices;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { lang, t } = useI18n();
  const localeTag = lang === 'en' ? 'en-GB' : 'id-ID';
  const invoice =
    open.find((item) => item.id === selectedId) ??
    (embedded && focusCode ? open.find((item) => item.code === focusCode) : undefined) ??
    open[0] ??
    null;

  const [discountMode, setDiscountMode] = useState<'percent' | 'nominal'>('percent');
  const [discountPercentText, setDiscountPercentText] = useState('');
  const [discountNominal, setDiscountNominal] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('Cash (Tunai)');
  const [tendered, setTendered] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<Invoice | null>(null);
  const [receiptLink, setReceiptLink] = useState('');
  const [emailTo, setEmailTo] = useState('');
  const [emailError, setEmailError] = useState('');
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState('');
  const [edcReference, setEdcReference] = useState('');
  const [edcError, setEdcError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [serviceId, setServiceId] = useState('');
  const [itemLabel, setItemLabel] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemPrice, setItemPrice] = useState<number | null>(null);
  const [itemError, setItemError] = useState('');

  const resetItemForm = () => {
    setServiceId('');
    setItemLabel('');
    setItemQty('1');
    setItemPrice(null);
    setItemError('');
    setAddOpen(false);
  };

  const subtotal = invoice ? invoiceSubtotal(invoice) : 0;
  const rawPercent = discountPercentText === '' ? 0 : Number(discountPercentText);
  const percentValid =
    Number.isFinite(rawPercent) && rawPercent >= 0 && rawPercent <= 100;
  const rawNominal = discountNominal ?? 0;
  const nominalValid =
    Number.isFinite(rawNominal) && rawNominal >= 0 && rawNominal <= subtotal;
  const discountValid = discountMode === 'percent' ? percentValid : nominalValid;
  const discountPercent = percentValid ? rawPercent : 0;
  const discountValue = !discountValid
    ? 0
    : discountMode === 'percent'
      ? Math.round((subtotal * discountPercent) / 100)
      : Math.round(rawNominal);
  const nominalEquivalent = discountValue;
  const percentEquivalent =
    subtotal > 0 ? Math.round((discountValue / subtotal) * 10000) / 100 : 0;
  const total = Math.max(0, subtotal - discountValue);
  const tenderedValue = tendered ?? 0;
  const change = tenderedValue - total;
  const isNonCash = method !== 'Cash (Tunai)';
  const edcValid = !isNonCash || edcReference.trim().length >= 4;
  const canPay =
    invoice !== null &&
    discountValid &&
    edcValid &&
    !payBusy &&
    (method !== 'Cash (Tunai)' || tenderedValue >= total);

  const changeDiscountMode = (next: 'percent' | 'nominal') => {
    if (next === discountMode) return;
    if (next === 'nominal') {
      const amount = discountValid ? Math.round(discountValue) : 0;
      setDiscountNominal(amount > 0 ? amount : null);
      setDiscountPercentText('');
      pushToast(
        t('payment.discountConverted', { mode: t('payment.discountNominal') }),
        'info',
      );
    } else {
      const nextPercent = discountValid
        ? Math.min(100, Math.max(0, Math.round(percentEquivalent * 100) / 100))
        : 0;
      setDiscountPercentText(nextPercent > 0 ? String(nextPercent) : '');
      setDiscountNominal(null);
      pushToast(
        t('payment.discountConverted', { mode: t('payment.discountPercent') }),
        'info',
      );
    }
    setDiscountMode(next);
  };

  useEffect(() => {
    resetItemForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id]);

  const buildSignedReceiptLink = async (invoiceId: string): Promise<string> => {
    try {
      const response = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/receipt-link`, {
        method: 'POST',
      });
      if (!response.ok) return '';
      const data = (await response.json()) as { url?: string };
      if (typeof data.url !== 'string' || !data.url) return '';
      const origin = typeof window !== 'undefined' ? window.location.origin.replace(/\/$/, '') : '';
      return `${origin}${data.url}`;
    } catch {
      return '';
    }
  };

  useEffect(() => {
    setReceiptLink('');
    if (!receipt?.id) return;
    let cancelled = false;
    void buildSignedReceiptLink(receipt.id).then((url) => {
      if (!cancelled && url) setReceiptLink(url);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt?.id]);

  const addServiceLine = () => {
    if (!invoice) return;
    const label = itemLabel.trim() || 'Layanan tambahan';
    const price = itemPrice ?? 0;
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

  const confirm = async () => {
    if (!invoice || !canPay) return;
    if (!canComplete) {
      setPayError(t('payment.payFailed'));
      return;
    }
    if (isNonCash && edcReference.trim().length < 4) {
      setEdcError(t('payment.edcRequired'));
      return;
    }
    setEdcError('');
    setPayError('');
    setPayBusy(true);
    const booking = bookings.find((row) => row.code === invoice.code);
    const hasMedicine =
      booking?.needsPrescription === true ||
      prescriptions.some((rx) => rx.code === invoice.code && rx.items.length > 0);
    const paid = payInvoice(
      invoice.id,
      method,
      method === 'Cash (Tunai)' ? tenderedValue : total,
      {
        type: discountMode,
        value: discountMode === 'percent' ? discountPercent : rawNominal,
      },
      isNonCash ? edcReference.trim() : undefined,
    );
    if (!paid) {
      setPayBusy(false);
      setPayError(t('payment.payFailed'));
      return;
    }
    if (canComplete) {
      if (hasMedicine) {
        updateBookingStatus(paid.code, 'Waiting Medicine');
        pushToast(t('payment.paidWaitingMedicine', { invoice: invoice.invoiceNo }));
      } else {
        updateBookingStatus(paid.code, 'Completed');
        prescriptions
          .filter((rx) => rx.code === paid.code && rx.status !== 'Completed')
          .forEach((rx) => updatePrescription(rx.id, { status: 'Completed' }));
        pushToast(t('payment.paidCompleted', { invoice: invoice.invoiceNo }));
      }
    } else {
      pushToast(t('payment.paidGeneric', { invoice: invoice.invoiceNo }));
    }
    const signedLink = await buildSignedReceiptLink(paid.id);
    setReceiptLink(signedLink);
    setReceipt(paid);
    setPayBusy(false);
    setSelectedId(null);
    setTendered(null);
    setDiscountPercentText('');
    setDiscountNominal(null);
    setDiscountMode('percent');
    setEdcReference('');
  };

  const normalizedPhone = (raw?: string) => {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    const digits = value.replace(/\D/g, '');
    if (value.startsWith('+')) return `+${digits}`;
    if (digits.startsWith('0')) return `+62${digits.slice(1)}`;
    if (digits.startsWith('62')) return `+${digits}`;
    return `+${digits}`;
  };

  const sendReceiptWhatsApp = () => {
    if (!receipt) return;
    const booking = bookings.find((row) => row.code === receipt.code);
    const phone = normalizedPhone(booking?.phone);
    const lines = [
      `*${CLINIC.name}*`,
      t('payment.waReceiptTitle'),
      '',
      `${t('payment.waInvoice')}: *${receipt.invoiceNo}*`,
      `${t('payment.waPatient')}: ${receipt.patient}`,
      `${t('payment.waCode')}: ${receipt.code}`,
      ...receipt.items.map(
        (item) => `${item.label} — ${item.qty} × ${formatIDR(item.unit)} = ${formatIDR(item.qty * item.unit)}`,
      ),
      '',
      `${t('payment.waTotal')}: *${formatIDR(receiptTotal(receipt))}*`,
      `${t('payment.waMethod')}: ${receipt.method ?? '—'}`,
      receipt.edcReference ? `${t('payment.waEdc')}: ${receipt.edcReference}` : '',
      receiptLink ? `${t('payment.waReceiptLink')}: ${receiptLink}` : '',
      '',
      t('payment.waReceiptThanks'),
    ].filter(Boolean);
    const url = buildWhatsAppTemplateUrl(phone, lines.join('\n'));
    if (!url) {
      pushToast(t('whatsapp.invalid'), 'warning');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    pushToast(t('whatsapp.opening'), 'success');
  };

  const stamp = receipt?.paidAt
    ? new Date(receipt.paidAt).toLocaleString(localeTag, { dateStyle: 'medium', timeStyle: 'short' })
    : '';

  const closeReceipt = () => {
    setReceipt(null);
    setEmailError('');
  };

  const receiptDocumentData = (invoice: Invoice) => {
    const subtotalValue = invoiceSubtotal(invoice);
    const totalValue = receiptTotal(invoice);
    const discountAmount = invoice.discountApplied ? subtotalValue - totalValue : 0;
    const booking = bookings.find((row) => row.code === invoice.code);
    const discountType = invoice.discountType ?? 'percent';
    return {
      invoiceNo: invoice.invoiceNo,
      ref: invoice.invoiceNo,
      patient: invoice.patient,
      rm: booking?.rm,
      doctor: DOCTOR.name,
      code: invoice.code,
      method: invoice.method ?? '—',
      paidAt: invoice.paidAt,
      items: invoice.items,
      subtotal: subtotalValue,
      discount: discountAmount,
      discountType,
      discountValue:
        invoice.discountValue ??
        (discountType === 'nominal' ? discountAmount : invoice.discountPercent ?? 0),
      discountAmount,
      total: totalValue,
      tendered: invoice.tendered,
      cashier: invoice.cashier ?? 'Kasir',
      sip: $settings.get().sip,
    };
  };

  const printReceipt = () => {
    if (!receipt) return;
    const opened = printHtmlWindow(
      `Nota ${receipt.invoiceNo}`,
      buildReceiptDocumentHtml(receiptDocumentData(receipt)),
      'width=900,height=820',
      closeReceipt,
    );
    pushToast(
      opened ? t('payment.printOpened') : t('payment.printBlocked'),
      opened ? 'success' : 'warning',
    );
  };

  const downloadReceiptPdf = async () => {
    if (!receipt || pdfBusy) return;
    setPdfBusy(true);
    try {
      const result = await downloadReceiptPdfDetailed(
        receipt.id,
        `Nota-${receipt.invoiceNo}.pdf`,
      );
      if (result.ok) {
        pushToast(t('payment.receiptPdfSuccess'), 'success');
        return;
      }
      console.error('[nota-pdf] gagal mengunduh nota', {
        invoiceId: receipt.id,
        invoiceNo: receipt.invoiceNo,
        ...result,
      });
      const detail = result.message || result.code;
      pushToast(
        detail ? `${t('payment.receiptPdfFailed')} (${detail})` : t('payment.receiptPdfFailed'),
        'error',
      );
    } catch (error) {
      console.error('[nota-pdf] error tak terduga', error);
      pushToast(t('payment.receiptPdfFailed'), 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const emailReceipt = () => {
    if (!receipt) return;
    const email = emailTo.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError(t('payment.emailInvalid'));
      return;
    }
    const lines = [
      CLINIC.name,
      CLINIC.address,
      '',
      `${t('payment.waReceipt')}: ${receipt.invoiceNo}`,
      `${t('payment.waPatient')}: ${receipt.patient} (${receipt.code})`,
      `${t('payment.waDate')}: ${stamp}`,
      '',
      ...receipt.items.map(
        (item) => `${item.label} — ${item.qty} × ${formatIDR(item.unit)} = ${formatIDR(item.qty * item.unit)}`,
      ),
      '',
      `${t('payment.subtotal')}: ${formatIDR(invoiceSubtotal(receipt))}`,
    ];
    if (receipt.discountApplied) {
      const modeLabel =
        receipt.discountType === 'nominal'
          ? 'Rp'
          : `${receipt.discountValue ?? receipt.discountPercent ?? 0}%`;
      lines.push(
        `${t('payment.discount')} (${modeLabel}): -${formatIDR(invoiceSubtotal(receipt) - receiptTotal(receipt))}`,
      );
    }
    lines.push(
      `${t('payment.waTotal')}: ${formatIDR(receiptTotal(receipt))}`,
      `${t('payment.waMethod')}: ${receipt.method ?? '—'}`,
      '',
      t('payment.emailThanks'),
    );
    const subject = `${t('payment.waReceipt')} ${receipt.invoiceNo} — ${CLINIC.name}`;
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
      lines.join('\n'),
    )}`;
    setEmailError('');
    pushToast(t('payment.emailOpened', { email }));
  };

  return (
    <div className={embedded ? 'space-y-3' : 'grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]'}>
      {!embedded && (
      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="border-b border-border px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            {focusCode ? t('payment.pendingFor', { code: focusCode }) : t('payment.pendingCheckout')}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <ReceiptText size={14} strokeWidth={1.8} aria-hidden="true" /> {t('payment.readyTitle')}
          </p>
          <p className="font-mono text-[11px] tabular-nums text-muted">{t('payment.openCount', { count: open.length })}</p>
        </div>
        {open.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-muted">{t('payment.allPaid')}</p>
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
                      setDiscountMode('percent');
                      setDiscountPercentText('');
                      setDiscountNominal(null);
                      setTendered(null);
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
                        {item.stage === 'Ready' ? t('payment.stageReady') : t('payment.stageWaiting')}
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
                    <Plus size={13} strokeWidth={2} aria-hidden="true" /> {t('services.add')}
                  </button>
                ) : (
                  <div className="rounded-sm border border-border bg-surface-alt p-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      <Layers3 size={11} strokeWidth={1.9} aria-hidden="true" /> Tambah ke tagihan
                    </p>
                    <div className="mt-2">
                      <span className="mb-1 block text-[10px] font-medium text-muted">
                        Layanan dari katalog
                      </span>
                      <Select
                        value={serviceId}
                        ariaLabel="Layanan dari katalog"
                        size="xs"
                        placeholder="Nominal / layanan bebas"
                        options={[
                          { value: '', label: 'Nominal / layanan bebas' },
                          ...services
                            .filter((row) => row.active)
                            .map((row) => ({
                              value: row.id,
                              label: `${row.category} · ${row.name} — ${formatIDR(row.price)}`,
                            })),
                        ]}
                        onChange={(nextId) => {
                          setServiceId(nextId);
                          const service = services.find((row) => row.id === nextId);
                          if (service) {
                            setItemLabel(service.name);
                            setItemPrice(service.price);
                            setItemQty('1');
                          } else {
                            setItemLabel('');
                            setItemPrice(null);
                          }
                          setItemError('');
                        }}
                      />
                    </div>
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
                        <CurrencyInput
                          value={itemPrice}
                          onChange={(next) => setItemPrice(next)}
                          placeholder="0"
                          className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-2.5 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                        />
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
                <span className="text-muted">{t('payment.subtotal')}</span>
                <span className="font-mono tabular-nums text-ink">{formatIDR(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted">
                  {t('payment.discount')} (
                  {discountMode === 'percent'
                    ? t('payment.percentValue', { value: discountValid ? discountPercent : 0 })
                    : t('payment.nominalValue')})
                </span>
                <span className="font-mono tabular-nums text-danger-ink">
                  {discountValue > 0 ? `− ${formatIDR(discountValue)}` : formatIDR(0)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">
                  {t('payment.totalFinal')}
                </span>
                <span className="font-mono text-[18px] font-semibold tabular-nums text-ink">
                  {formatIDR(total)}
                </span>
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
                  {t('payment.discountHelp')}
                </p>
              </div>
              <div className="w-full space-y-2 sm:w-auto">
                <div
                  role="group"
                  aria-label={t('payment.discountMode')}
                  className="flex flex-wrap items-center gap-1"
                >
                  <button
                    type="button"
                    aria-pressed={discountMode === 'percent'}
                    onClick={() => changeDiscountMode('percent')}
                    className={`h-8 rounded-sm border px-2.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand ${
                      discountMode === 'percent'
                        ? 'border-brand bg-sand text-sand-ink'
                        : 'border-border bg-surface text-ink hover:bg-surface-alt'
                    }`}
                  >
                    {t('payment.discountPercent')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={discountMode === 'nominal'}
                    onClick={() => changeDiscountMode('nominal')}
                    className={`h-8 rounded-sm border px-2.5 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand ${
                      discountMode === 'nominal'
                        ? 'border-brand bg-sand text-sand-ink'
                        : 'border-border bg-surface text-ink hover:bg-surface-alt'
                    }`}
                  >
                    {t('payment.discountNominal')}
                  </button>
                </div>
                <div className="flex w-full items-start gap-2 sm:w-auto">
                  <div className="min-w-0 flex-1 sm:w-[180px]">
                    {discountMode === 'percent' ? (
                      <div className="relative">
                        <input
                          value={discountPercentText}
                          onChange={(event) => {
                            const raw = event.target.value.replace(/[^\d.]/g, '');
                            const [whole, ...rest] = raw.split('.');
                            const next = rest.length
                              ? `${whole.slice(0, 3)}.${rest.join('').slice(0, 2)}`
                              : whole.slice(0, 3);
                            setDiscountPercentText(next);
                          }}
                          inputMode="decimal"
                          placeholder="0"
                          maxLength={6}
                          aria-label={t('payment.discountPercent')}
                          aria-invalid={!percentValid}
                          className="h-10 w-full rounded-sm border border-border bg-surface px-3 pr-8 font-mono text-sm tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                        />
                        <span
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-muted"
                          aria-hidden="true"
                        >
                          %
                        </span>
                      </div>
                    ) : (
                      <CurrencyInput
                        value={discountNominal}
                        onChange={(next) => setDiscountNominal(next)}
                        max={subtotal}
                        placeholder="0"
                        ariaLabel={t('payment.discountNominal')}
                      />
                    )}
                  </div>
                  {discountMode === 'percent' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountMode('percent');
                        setDiscountNominal(null);
                        setDiscountPercentText(String(Math.round(DISCOUNT_RATE * 100)));
                      }}
                      className="h-10 shrink-0 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                    >
                      {t('payment.discountTen')}
                    </button>
                  )}
                </div>
                {discountValid && discountValue > 0 && (
                  <p className="text-[11px] text-muted">
                    {discountMode === 'percent'
                      ? t('payment.discountEquivalent', { value: formatIDR(nominalEquivalent) })
                      : t('payment.discountEquivalent', {
                          value: t('payment.percentValue', { value: percentEquivalent }),
                        })}
                  </p>
                )}
              </div>
            </div>

            <p className="mt-5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              <CreditCard size={11} strokeWidth={1.9} aria-hidden="true" /> {t('payment.method')}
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
                  <CurrencyInput
                    value={tendered}
                    onChange={(next) => setTendered(next)}
                    placeholder="0"
                  />
                </label>
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                    {change < 0 ? t('payment.shortfall') : t('payment.change')}
                  </p>
                  <div
                    className={`flex h-10 items-center rounded-sm border px-3 ${
                      change < 0
                        ? 'border-danger-ink bg-danger-bg'
                        : 'border-border bg-surface-alt'
                    }`}
                  >
                    <span
                      className={`font-mono text-[14px] tabular-nums ${
                        tenderedValue === 0 ? 'text-muted' : change < 0 ? 'text-danger-ink' : 'text-ink'
                      }`}
                    >
                      {change < 0 ? `-${formatIDR(-change)}` : formatIDR(Math.max(0, change))}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {isNonCash && (
              <label className="mt-4 block">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('payment.edcLabel')}
                </span>
                <input
                  value={edcReference}
                  onChange={(event) => {
                    setEdcReference(event.target.value);
                    setEdcError('');
                  }}
                  placeholder={t('payment.edcPlaceholder')}
                  aria-invalid={Boolean(edcError)}
                  required
                  minLength={4}
                  className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-sm tabular-nums text-ink uppercase placeholder:normal-case placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <span className="mt-1 block text-[11px] text-muted">{t('payment.edcHint')}</span>
                {edcError && (
                  <span role="alert" className="mt-1 block text-[11px] text-danger-ink">
                    {edcError}
                  </span>
                )}
              </label>
            )}
            {payError && (
              <p role="alert" className="mt-2 rounded-sm bg-danger-bg px-3 py-2 text-[11px] text-danger-ink">
                {payError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!canPay}
              className="btn btn-primary mt-4 w-full"
            >
              {payBusy ? (
                <RefreshCw size={14} strokeWidth={1.8} className="animate-spin" aria-hidden="true" />
              ) : method === 'QRIS' ? (
                <QrCode size={14} strokeWidth={1.8} aria-hidden="true" />
              ) : method === 'Debit / Credit Card' ? (
                <CreditCard size={14} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Banknote size={14} strokeWidth={1.8} aria-hidden="true" />
              )}
              {payBusy ? t('payment.processing') : t('payment.confirm')}
            </button>
            {isNonCash && !edcValid && (
              <p className="mt-2 text-[11px] text-danger-ink">{t('payment.edcRequired')}</p>
            )}
            {!discountValid && (
              <p className="mt-2 text-[11px] text-danger-ink">
                {discountMode === 'percent'
                  ? t('payment.discountInvalidPercent')
                  : t('payment.discountInvalidNominal')}
              </p>
            )}
            {discountValid && !canPay && (
              <p className="mt-2 text-[11px] text-danger-ink">
                {t('payment.cashShort', { total: formatIDR(total) })}
              </p>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-md border border-dashed border-border bg-surface px-6 py-10 text-center">
          <p className="text-sm font-medium text-ink">{t('payment.noOpen')}</p>
          <p className="mt-1 text-[12px] text-muted">
            {t('payment.noOpenBody')}
          </p>
        </section>
      )}

      <Drawer
        open={receipt !== null}
        onClose={closeReceipt}
        eyebrow={t('payment.receivedEyebrow')}
        title={t('payment.receiptTitle')}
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
                {t('payment.printNota')}
              </button>
              <button
                type="button"
                onClick={sendReceiptWhatsApp}
                className="inline-flex h-10 min-w-[120px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand"
              >
                <MessageCircle size={14} strokeWidth={1.7} aria-hidden="true" />
                {t('payment.sendWhatsApp')}
              </button>
              {typeof window !== 'undefined' && isDesktopApp() && (
                <button
                  type="button"
                  onClick={() => void downloadReceiptPdf()}
                  disabled={pdfBusy}
                  aria-busy={pdfBusy}
                  className="inline-flex h-10 min-w-[120px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pdfBusy ? (
                    <RefreshCw size={14} strokeWidth={1.7} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <FileDown size={14} strokeWidth={1.7} aria-hidden="true" />
                  )}
                  {pdfBusy ? t('payment.preparingPdf') : 'Unduh PDF'}
                </button>
              )}
              <button
                type="button"
                onClick={emailReceipt}
                className="inline-flex h-10 min-w-[100px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand"
              >
                <Mail size={14} strokeWidth={1.7} aria-hidden="true" />
                {t('payment.email')}
              </button>
              <button
                type="button"
                onClick={closeReceipt}
                className="h-10 shrink-0 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
              >
                {t('common.close')}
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
              {t('payment.paidStamp')}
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
                  <span className="text-muted">
                    {t('payment.discount')} (
                    {receipt.discountType === 'nominal'
                      ? t('payment.nominalValue')
                      : t('payment.percentValue', {
                          value: receipt.discountValue ?? receipt.discountPercent ?? 0,
                        })})
                  </span>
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
                <p className="uppercase tracking-[0.08em] text-muted">{t('payment.method')}</p>
                <p className="mt-0.5 text-[11px] text-ink">{receipt.method}</p>
              </div>
              <div>
                <p className="uppercase tracking-[0.08em] text-muted">{t('payment.pharmacist')}</p>
                <p className="mt-0.5 text-[11px] text-ink">
                  {receipt.cashier ?? currentStaff()?.name ?? 'Apoteker'}
                </p>
              </div>
              {receipt.tendered !== undefined && (
                <div>
                  <p className="uppercase tracking-[0.08em] text-muted">{t('payment.tendered')}</p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink">{formatIDR(receipt.tendered)}</p>
                </div>
              )}
              {receipt.tendered !== undefined && (
                <div>
                  <p className="uppercase tracking-[0.08em] text-muted">{t('payment.change')}</p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink">
                    {formatIDR(Math.max(0, receipt.tendered - receiptTotal(receipt)))}
                  </p>
                </div>
              )}
              {receipt.edcReference && (
                <div>
                  <p className="uppercase tracking-[0.08em] text-muted">{t('payment.edcShort')}</p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink">
                    {receipt.edcReference}
                  </p>
                </div>
              )}
            </div>

            <p className="mt-3 border-t border-border pt-3 text-[10px] leading-relaxed text-muted">
              {t('payment.receiptFooter')}
            </p>
            </div>
          </div>
        )}

        {receipt && (
          <div className="no-print mt-4 rounded-md border border-border bg-surface-alt p-3">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('payment.emailReceiptTitle')}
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
                  aria-label={t('payment.emailPatientAria')}
                  className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
                <button
                  type="button"
                  onClick={emailReceipt}
                  className="h-10 shrink-0 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
                >
                  {t('payment.send')}
                </button>
              </div>
            </label>
            {emailError && <p className="mt-1.5 text-[11px] text-danger-ink">{emailError}</p>}
            <p className="mt-1.5 text-[11px] text-muted">
              {t('payment.emailReceiptHint')}
            </p>
          </div>
        )}
      </Drawer>

    </div>
  );
}
