import { useEffect, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  History,
  MessageCircle,
  MoreHorizontal,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import Modal from '../../ui/react/Modal';
import Select from '../../ui/react/Select';
import DateField from '../../ui/react/DateField';
import ActionMenu from '../../ui/react/ActionMenu';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import PhoneInput from '../../forms/PhoneInput';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  $bookings,
  $catalog,
  $invoices,
  $patients,
  $prescriptions,
  $staff,
} from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import { CLINIC, DOCTOR, type InvoiceItem } from '../../../stores/seed';
import { addDays, formatDmy, todayIso } from '../../../lib/date';
import { formatIDR } from '../../../lib/format';
import { localeOf, useI18n } from '../../../lib/i18n';
import { isDesktopApp } from '../../../lib/platform';
import {
  buildTransactionPage,
  transactionMethodBucket,
  transactionSubtotal,
  type TransactionPage,
  type TransactionRecord,
} from '../../../lib/transactions';
import { fetchSignedReceiptLink, fetchTransactions } from '../../../lib/api';
import { downloadReceiptPdfDetailed } from '../../../lib/receiptPdf';
import { buildThermalReceiptBody } from '../../../lib/receiptThermal';
import { printReceipt } from '../../../lib/print';
import { buildWhatsAppTemplateUrl, isE164 } from '../../../lib/whatsapp';
import type { ReceiptPdfData } from '../../../lib/receiptDoc';
import { DEEP_LINK_EVENT, type DeepLinkIntent } from '../../../lib/deepLink';

type DatePreset = 'today' | '7d' | 'month' | 'custom';
type MethodFilter = '' | 'cash' | 'qris' | 'card';

const PAGE_SIZES = [25, 50];

const normalizePhone = (raw?: string): string => {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  const digits = value.replace(/\D/g, '');
  if (value.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('0')) return `+62${digits.slice(1)}`;
  if (digits.startsWith('62')) return `+${digits}`;
  return digits ? `+${digits}` : '';
};

const monthStartOf = (iso: string): string => `${iso.slice(0, 8)}01`;

export default function LogTransaksiView() {
  const { lang, t } = useI18n();
  const invoices = useStore($invoices);
  const bookings = useStore($bookings);
  const patients = useStore($patients);
  const staff = useStore($staff);
  const catalog = useStore($catalog);
  const prescriptions = useStore($prescriptions);
  const settings = useStore($settings);

  const { mounted, me, allowed } = useWorkspaceAccess(['register', 'superadmin']);

  const today = todayIso(settings.timezone);
  const localeTag = localeOf(lang);

  const [urlReady, setUrlReady] = useState(false);
  const [preset, setPreset] = useState<DatePreset>('today');
  const [customFrom, setCustomFrom] = useState<string>(today);
  const [customTo, setCustomTo] = useState<string>(today);
  const [method, setMethod] = useState<MethodFilter>('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<TransactionPage | null>(null);
  const [loading, setLoading] = useState(true);

  const [detailTrx, setDetailTrx] = useState<TransactionRecord | null>(null);
  const [deepInvoice, setDeepInvoice] = useState<string | null>(null);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);

  const [waTrx, setWaTrx] = useState<TransactionRecord | null>(null);
  const [waOther, setWaOther] = useState(false);
  const [waPhone, setWaPhone] = useState('');
  const [waPhoneValid, setWaPhoneValid] = useState(false);
  const [waPhoneTouched, setWaPhoneTouched] = useState(false);
  const [waLink, setWaLink] = useState('');
  const [waLinkLoading, setWaLinkLoading] = useState(false);
  const [waLinkFailed, setWaLinkFailed] = useState(false);

  const printRef = useRef<HTMLDivElement | null>(null);

  // Baca filter awal dari URL setelah mount agar hidrasi tetap cocok.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const presetParam = params.get('preset');
    if (presetParam === 'today' || presetParam === '7d' || presetParam === 'month' || presetParam === 'custom') {
      setPreset(presetParam);
    }
    const fromParam = params.get('from');
    const toParam = params.get('to');
    if (fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam)) setCustomFrom(fromParam);
    if (toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam)) setCustomTo(toParam);
    const methodParam = params.get('method');
    if (methodParam === 'cash' || methodParam === 'qris' || methodParam === 'card') {
      setMethod(methodParam);
    }
    const qParam = params.get('q');
    if (qParam) {
      setQuery(qParam);
      setDebouncedQuery(qParam);
    }
    const pageParam = Number(params.get('page'));
    if (Number.isFinite(pageParam) && pageParam >= 1) setPage(Math.trunc(pageParam));
    const sizeParam = Number(params.get('pageSize'));
    if (PAGE_SIZES.includes(sizeParam)) setPageSize(sizeParam);
    setUrlReady(true);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!urlReady || typeof window === 'undefined') return;
    const params = new URLSearchParams();
    params.set('preset', preset);
    params.set('from', rangeFrom(preset, today, customFrom, customTo));
    params.set('to', rangeTo(preset, today, customFrom, customTo));
    if (method) params.set('method', method);
    if (debouncedQuery) params.set('q', debouncedQuery);
    params.set('page', String(page));
    params.set('pageSize', String(pageSize));
    const next = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', next);
  }, [urlReady, preset, customFrom, customTo, method, debouncedQuery, page, pageSize, today]);

  useEffect(() => {
    document.title = `${t('logTx.title')} — ${CLINIC.name} Workspace`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const from = rangeFrom(preset, today, customFrom, customTo);
  const to = rangeTo(preset, today, customFrom, customTo);

  useEffect(() => {
    if (!mounted || !allowed || !urlReady) return;
    let cancelled = false;
    setLoading(true);
    void fetchTransactions({
      from,
      to,
      method,
      q: debouncedQuery,
      page,
      pageSize,
    }).then((result) => {
      if (cancelled) return;
      if (result) {
        setData(result);
        setLoading(false);
        return;
      }
      const local = buildTransactionPage({
        invoices,
        bookings,
        patients,
        staff,
        catalog,
        prescriptions,
        from,
        to,
        method,
        q: debouncedQuery,
        page,
        pageSize,
        timezone: settings.timezone,
      });
      setData(local);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    mounted,
    allowed,
    urlReady,
    from,
    to,
    method,
    debouncedQuery,
    page,
    pageSize,
    invoices,
    bookings,
    patients,
    staff,
    catalog,
    prescriptions,
    settings.timezone,
  ]);

  // Esc menutup drawer detail (tidak ada input yang belum disimpan).
  useEffect(() => {
    if (!detailTrx) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDetailTrx(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [detailTrx]);

  // Deep link `download-pdf`: cari nota berdasarkan nomor invoice lalu unduh.
  useEffect(() => {
    const handler = (event: Event) => {
      const intent = (event as CustomEvent<DeepLinkIntent>).detail;
      if (intent?.action === 'download-pdf' && intent.params.invoice) {
        setDeepInvoice(intent.params.invoice);
      }
    };
    window.addEventListener(DEEP_LINK_EVENT, handler);
    return () => window.removeEventListener(DEEP_LINK_EVENT, handler);
  }, []);

  useEffect(() => {
    if (!deepInvoice) return;
    const match = invoices.find(
      (invoice) => invoice.invoiceNo === deepInvoice || invoice.code === deepInvoice,
    );
    if (!match) {
      if (invoices.length > 0) {
        pushToast(t('deepLink.notFound'), 'error');
        setDeepInvoice(null);
      }
      return;
    }
    setDeepInvoice(null);
    setPdfBusyId(match.id);
    void downloadReceiptPdfDetailed(match.id, `Nota-${match.invoiceNo}.pdf`)
      .then((result) => {
        pushToast(
          result.ok ? t('logTx.pdfSuccess') : t('logTx.pdfFailed'),
          result.ok ? 'success' : 'error',
        );
      })
      .catch(() => pushToast(t('logTx.pdfFailed'), 'error'))
      .finally(() => setPdfBusyId(null));
  }, [deepInvoice, invoices, t]);

  const formatDateTime = (iso?: string): string => {
    if (!iso) return '—';
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat(localeTag, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: settings.timezone,
      }).format(date);
    } catch {
      return date.toLocaleString(localeTag);
    }
  };

  const methodLabel = (value?: string): string => {
    const bucket = transactionMethodBucket(value);
    if (bucket === 'cash') return t('logTx.cash');
    if (bucket === 'qris') return t('logTx.qris');
    if (bucket === 'card') return t('logTx.card');
    return value || '—';
  };

  const discountText = (trx: TransactionRecord): string => {
    if (!trx.discountApplied) return '';
    const subtotal = transactionSubtotal(trx);
    const total = trx.total ?? subtotal;
    const amount = Math.max(0, Number(trx.discountAmount ?? subtotal - total));
    const type = trx.discountType ?? 'percent';
    const value = trx.discountValue ?? (type === 'nominal' ? amount : trx.discountPercent ?? 0);
    const label =
      type === 'nominal'
        ? t('logTx.discountNominalLabel')
        : t('logTx.discountPercentLabel', { value });
    return `${label} · ${formatIDR(amount)}`;
  };

  const receiptDataOf = (trx: TransactionRecord): ReceiptPdfData => {
    const subtotal = transactionSubtotal(trx);
    const total = Number.isFinite(Number(trx.total)) ? Number(trx.total) : subtotal;
    const discountAmount = trx.discountApplied
      ? Math.max(0, Number(trx.discountAmount ?? subtotal - total))
      : 0;
    const discountType = trx.discountType ?? 'percent';
    const discountValue =
      trx.discountValue ??
      (discountType === 'nominal' ? discountAmount : trx.discountPercent ?? 0);
    const items = (trx.items ?? []).map((item) => ({
      label: item.label,
      qty: Number(item.qty) || 0,
      unit: Number(item.unit) || 0,
    }));
    return {
      invoiceNo: trx.invoiceNo,
      ref: trx.transactionId || trx.invoiceNo,
      patient: trx.patient,
      rm: trx.rm,
      identifierLabel:
        trx.identifierType === 'member' ? t('logTx.identifierMember') : t('logTx.identifierRm'),
      identifier: trx.identifier,
      doctor: DOCTOR.name,
      code: trx.code,
      method: trx.method ?? '—',
      paidAt: trx.paidAt,
      items,
      subtotal,
      discount: discountAmount,
      discountType,
      discountValue,
      discountAmount,
      total,
      tendered: trx.tendered,
      cashier: trx.cashierName || trx.cashier || 'Kasir',
      edcReference: trx.edcReference,
      sip: $settings.get().sip,
    };
  };

  const printThermal = (trx: TransactionRecord): void => {
    const opened = printReceipt(
      `Struk ${trx.invoiceNo}`,
      buildThermalReceiptBody(receiptDataOf(trx)),
    );
    pushToast(
      opened ? t('logTx.printOpened') : t('logTx.printBlocked'),
      opened ? 'success' : 'warning',
    );
  };

  const downloadPdf = async (trx: TransactionRecord): Promise<void> => {
    if (pdfBusyId) return;
    setPdfBusyId(trx.id);
    try {
      const result = await downloadReceiptPdfDetailed(
        trx.id,
        `Nota-${trx.invoiceNo}.pdf`,
      );
      if (result.ok) {
        pushToast(t('logTx.pdfSuccess'), 'success');
        return;
      }
      const detail = result.message || result.code;
      pushToast(detail ? `${t('logTx.pdfFailed')} (${detail})` : t('logTx.pdfFailed'), 'error');
    } catch {
      pushToast(t('logTx.pdfFailed'), 'error');
    } finally {
      setPdfBusyId(null);
    }
  };

  const openWhatsApp = (trx: TransactionRecord): void => {
    const phone = normalizePhone(trx.phone);
    const hasPhone = isE164(phone);
    setWaTrx(trx);
    setWaOther(!hasPhone);
    setWaPhone(hasPhone ? phone : '');
    setWaPhoneValid(hasPhone);
    setWaPhoneTouched(false);
    setWaLink('');
    setWaLinkFailed(false);
    setWaLinkLoading(true);
    void fetchSignedReceiptLink(trx.id).then((url) => {
      setWaLink(url);
      setWaLinkLoading(false);
      setWaLinkFailed(!url);
    });
  };

  const closeWhatsApp = (): void => {
    setWaTrx(null);
    setWaLink('');
    setWaLinkFailed(false);
    setWaLinkLoading(false);
  };

  const sendWhatsApp = async (): Promise<void> => {
    if (!waTrx) return;
    const trx = waTrx;
    const patientPhone = normalizePhone(trx.phone);
    const targetPhone = waOther ? waPhone : patientPhone;
    const targetValid = waOther ? waPhoneValid : isE164(patientPhone);
    setWaPhoneTouched(true);
    if (!targetValid || !isE164(targetPhone)) {
      pushToast(t('logTx.waPhoneRequired'), 'warning');
      return;
    }
    let link = waLink;
    if (!link) {
      setWaLinkLoading(true);
      link = await fetchSignedReceiptLink(trx.id);
      setWaLink(link);
      setWaLinkLoading(false);
      setWaLinkFailed(!link);
    }
    if (!link) {
      pushToast(t('logTx.waLinkFailed'), 'error');
      return;
    }
    const subtotal = transactionSubtotal(trx);
    const total = Number.isFinite(Number(trx.total)) ? Number(trx.total) : subtotal;
    const lines = [
      `*${CLINIC.name}*`,
      t('logTx.waBodyTitle'),
      '',
      `${t('logTx.waInvoice')}: *${trx.invoiceNo}*`,
      `${t('logTx.waTotal')}: *${formatIDR(total)}*`,
      `${t('logTx.waMethod')}: ${methodLabel(trx.method)}`,
      `${t('logTx.waDate')}: ${formatDateTime(trx.paidAt)}`,
      `${t('logTx.waLinkLabel')}: ${link}`,
      '',
      t('logTx.waThanks', { clinic: CLINIC.name }),
    ];
    const url = buildWhatsAppTemplateUrl(targetPhone, lines.join('\n'));
    if (!url) {
      pushToast(t('whatsapp.invalid'), 'warning');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    pushToast(t('whatsapp.opening'), 'success');
    closeWhatsApp();
  };

  const resetFilters = (): void => {
    setPreset('today');
    setCustomFrom(today);
    setCustomTo(today);
    setMethod('');
    setQuery('');
    setDebouncedQuery('');
    setPage(1);
    setPageSize(25);
  };

  const items = data?.items ?? [];
  const summary = data?.summary ?? {
    count: 0,
    totalIncome: 0,
    byMethod: { cash: 0, qris: 0, card: 0 },
  };
  const totalCount = data?.totalCount ?? 0;
  const pageCount = data?.pageCount ?? 1;
  const currentPage = data?.page ?? page;
  const start = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const end = Math.min(totalCount, currentPage * pageSize);
  const hasActiveFilters =
    preset !== 'today' || method !== '' || debouncedQuery !== '';

  const datePresetLabel =
    preset === 'today'
      ? t('logTx.today')
      : preset === '7d'
        ? t('logTx.last7')
        : preset === 'month'
          ? t('logTx.thisMonth')
          : `${formatDmy(from)} – ${formatDmy(to)}`;

  const actionItems = (trx: TransactionRecord) => [
    {
      key: 'detail',
      label: t('logTx.viewDetail'),
      icon: <ReceiptText size={13} strokeWidth={1.7} aria-hidden="true" />,
      onSelect: () => setDetailTrx(trx),
    },
    {
      key: 'thermal',
      label: t('logTx.printThermal'),
      icon: <Printer size={13} strokeWidth={1.7} aria-hidden="true" />,
      onSelect: () => printThermal(trx),
    },
    ...(typeof window !== 'undefined' && isDesktopApp()
      ? [
          {
            key: 'pdf',
            label: pdfBusyId === trx.id ? t('logTx.preparingPdf') : t('logTx.downloadPdf'),
            icon: <FileDown size={13} strokeWidth={1.7} aria-hidden="true" />,
            disabled: pdfBusyId === trx.id,
            onSelect: () => void downloadPdf(trx),
          },
        ]
      : []),
    {
      key: 'wa',
      label: t('logTx.sendWhatsApp'),
      icon: <MessageCircle size={13} strokeWidth={1.7} aria-hidden="true" />,
      onSelect: () => openWhatsApp(trx),
    },
  ];

  const itemGroups = (trx: TransactionRecord) => {
    const groups: { key: string; label: string; items: InvoiceItem[] }[] = [
      {
        key: 'service',
        label: t('logTx.itemsService'),
        items: trx.items.filter((item) => !item.kind || item.kind === 'service'),
      },
      {
        key: 'addon',
        label: t('logTx.itemsAddon'),
        items: trx.items.filter((item) => item.kind === 'addon'),
      },
      {
        key: 'medicine',
        label: t('logTx.itemsMedicine'),
        items: trx.items.filter((item) => item.kind === 'medicine'),
      },
    ];
    return groups.filter((group) => group.items.length > 0);
  };

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const detailSubtotal = detailTrx ? transactionSubtotal(detailTrx) : 0;
  const detailTotal = detailTrx
    ? Number.isFinite(Number(detailTrx.total))
      ? Number(detailTrx.total)
      : detailSubtotal
    : 0;

  return (
    <div className="space-y-4" ref={printRef}>
      <div className="anim-fade-up flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-hairline sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
            aria-hidden="true"
          >
            <History size={16} strokeWidth={1.7} />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold text-ink">{t('logTx.title')}</h2>
            <p className="mt-0.5 text-[12px] text-muted">{t('logTx.subtitle')}</p>
          </div>
        </div>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-sm border border-border bg-surface-alt px-2.5 py-1 font-mono text-[11px] tabular-nums text-muted">
          <ReceiptText size={12} strokeWidth={1.8} aria-hidden="true" />
          {t('logTx.totalCount', { count: totalCount })}
        </span>
      </div>

      <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex flex-col gap-3">
          <div className="relative w-full">
            <Search
              size={15}
              strokeWidth={1.7}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder={t('logTx.searchPlaceholder')}
              aria-label={t('logTx.searchAria')}
              className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto]">
            <div>
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('logTx.filterDate')}
              </span>
              <Select
                value={preset}
                ariaLabel={t('logTx.filterDate')}
                options={[
                  { value: 'today', label: t('logTx.today') },
                  { value: '7d', label: t('logTx.last7') },
                  { value: 'month', label: t('logTx.thisMonth') },
                  { value: 'custom', label: t('logTx.custom') },
                ]}
                onChange={(next) => {
                  setPreset(next as DatePreset);
                  setPage(1);
                }}
              />
            </div>
            <div>
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('logTx.filterMethod')}
              </span>
              <Select
                value={method}
                ariaLabel={t('logTx.filterMethod')}
                options={[
                  { value: '', label: t('logTx.all') },
                  { value: 'cash', label: t('logTx.cash') },
                  { value: 'qris', label: t('logTx.qris') },
                  { value: 'card', label: t('logTx.card') },
                ]}
                onChange={(next) => {
                  setMethod(next as MethodFilter);
                  setPage(1);
                }}
              />
            </div>
            <div>
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('logTx.colTotal')}
              </span>
              <Select
                value={String(pageSize)}
                ariaLabel={t('logTx.perPage', { count: pageSize })}
                className="sm:w-[130px]"
                options={PAGE_SIZES.map((size) => ({
                  value: String(size),
                  label: t('logTx.perPage', { count: size }),
                }))}
                onChange={(next) => {
                  setPageSize(Number(next) || 25);
                  setPage(1);
                }}
              />
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="tap flex h-10 items-center justify-center gap-1.5 self-end rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
              {t('logTx.reset')}
            </button>
          </div>

          {preset === 'custom' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('logTx.from')}
                </span>
                <DateField
                  value={customFrom || null}
                  min="2000-01-01"
                  max={customTo || today}
                  ariaLabel={t('logTx.from')}
                  onChange={(iso) => {
                    setCustomFrom(iso ?? today);
                    setPage(1);
                  }}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('logTx.to')}
                </span>
                <DateField
                  value={customTo || null}
                  min={customFrom || '2000-01-01'}
                  max={today}
                  ariaLabel={t('logTx.to')}
                  onChange={(iso) => {
                    setCustomTo(iso ?? today);
                    setPage(1);
                  }}
                />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted">
            <span className="font-semibold uppercase tracking-[0.08em]">
              {t('logTx.activeFilters')}:
            </span>
            <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-ink">
              {datePresetLabel}
            </span>
            <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-ink">
              {method ? methodLabel(method) : t('logTx.all')}
            </span>
            {debouncedQuery && (
              <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-ink">
                {t('logTx.filterSearch', { query: debouncedQuery })}
              </span>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="tap rounded-sm px-1 text-[10.5px] font-medium text-brand hover:underline focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t('logTx.reset')}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="anim-fade-up grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: t('logTx.summaryCount'), value: String(summary.count), mono: true },
          { label: t('logTx.summaryIncome'), value: formatIDR(summary.totalIncome), mono: true },
          { label: t('logTx.summaryCash'), value: formatIDR(summary.byMethod.cash), mono: true },
          { label: t('logTx.summaryQris'), value: formatIDR(summary.byMethod.qris), mono: true },
          { label: t('logTx.summaryCard'), value: formatIDR(summary.byMethod.card), mono: true },
        ].map((card, index) => (
          <div
            key={card.label}
            className={`rounded-md border border-border bg-surface p-3 shadow-hairline ${
              index === 0 ? 'sm:col-span-1' : ''
            }`}
          >
            <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
              {card.label}
            </p>
            <p
              className={`mt-1 text-[15px] font-semibold text-ink ${
                card.mono ? 'font-mono tabular-nums' : ''
              }`}
            >
              {card.value}
            </p>
          </div>
        ))}
      </section>

      <section className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
        {loading && !data ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">{t('logTx.loading')}</p>
        ) : items.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-[13px] font-medium text-ink">
              {debouncedQuery ? t('logTx.empty') : t('logTx.emptyAll')}
            </p>
          </div>
        ) : (
          <>
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      {t('logTx.colInvoice')}
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      {t('logTx.colPaidAt')}
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      {t('logTx.colPatient')}
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      {t('logTx.colMethod')}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      {t('logTx.colTotal')}
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-semibold lg:table-cell">
                      {t('logTx.colCashier')}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      {t('logTx.colActions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((trx) => {
                    const discount = discountText(trx);
                    const subtotal = transactionSubtotal(trx);
                    const total = Number.isFinite(Number(trx.total)) ? Number(trx.total) : subtotal;
                    return (
                      <tr
                        key={trx.id}
                        className="border-b border-border last:border-b-0 hover:bg-surface-alt"
                      >
                        <td className="px-4 py-2.5 align-top">
                          <p className="font-mono text-[11.5px] font-medium tabular-nums text-ink">
                            {trx.invoiceNo}
                          </p>
                          {trx.transactionId && (
                            <p className="mt-0.5 font-mono text-[10px] tabular-nums text-muted">
                              {trx.transactionId}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 align-top font-mono text-[11px] tabular-nums text-muted">
                          {formatDateTime(trx.paidAt)}
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <p className="text-[12px] font-medium text-ink">{trx.patient}</p>
                          <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                            {trx.identifierType === 'member'
                              ? t('logTx.identifierMember')
                              : t('logTx.identifierRm')}
                            : {trx.identifier}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <p className="text-[12px] text-ink">{methodLabel(trx.method)}</p>
                          {trx.edcReference && (
                            <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                              EDC: {trx.edcReference}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right align-top">
                          {discount && (
                            <p className="text-[10.5px] text-muted">{discount}</p>
                          )}
                          <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                            {formatIDR(total)}
                          </p>
                        </td>
                        <td className="hidden px-4 py-2.5 align-top text-[12px] text-ink lg:table-cell">
                          {trx.cashierName || trx.cashier || '—'}
                        </td>
                        <td className="px-4 py-2.5 align-top">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailTrx(trx)}
                              aria-label={`${t('logTx.viewDetail')} ${trx.invoiceNo}`}
                              className="tap inline-flex h-8 items-center justify-center rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              {t('logTx.viewDetail')}
                            </button>
                            <ActionMenu
                              label={t('logTx.actionsFor', { invoice: trx.invoiceNo })}
                              items={actionItems(trx)}
                              trigger={<MoreHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {items.map((trx) => {
                const discount = discountText(trx);
                const subtotal = transactionSubtotal(trx);
                const total = Number.isFinite(Number(trx.total)) ? Number(trx.total) : subtotal;
                return (
                  <li key={trx.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                          {trx.invoiceNo}
                        </p>
                        <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                          {formatDateTime(trx.paidAt)}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 rounded-sm border border-ok-ink/30 bg-ok-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-ok-ink">
                        {t('logTx.paid')}
                      </span>
                    </div>
                    <div>
                      <p className="text-[12px] font-medium text-ink">{trx.patient}</p>
                      <p className="font-mono text-[10.5px] tabular-nums text-muted">
                        {trx.identifierType === 'member'
                          ? t('logTx.identifierMember')
                          : t('logTx.identifierRm')}
                        : {trx.identifier}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.08em] text-muted">
                          {t('logTx.colMethod')}
                        </p>
                        <p className="mt-0.5 text-ink">{methodLabel(trx.method)}</p>
                        {trx.edcReference && (
                          <p className="font-mono text-[10px] tabular-nums text-muted">
                            EDC: {trx.edcReference}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-[0.08em] text-muted">
                          {t('logTx.colTotal')}
                        </p>
                        {discount && <p className="text-[10px] text-muted">{discount}</p>}
                        <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                          {formatIDR(total)}
                        </p>
                      </div>
                    </div>
                    <p className="text-[11px] text-muted">
                      {t('logTx.colCashier')}: {trx.cashierName || trx.cashier || '—'}
                    </p>
                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setDetailTrx(trx)}
                        aria-label={`${t('logTx.viewDetail')} ${trx.invoiceNo}`}
                        className="tap inline-flex h-9 flex-1 items-center justify-center rounded-sm border border-border bg-surface px-2.5 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        {t('logTx.viewDetail')}
                      </button>
                      <ActionMenu
                        label={t('logTx.actionsFor', { invoice: trx.invoiceNo })}
                        items={actionItems(trx)}
                        trigger={<MoreHorizontal size={16} strokeWidth={1.8} aria-hidden="true" />}
                        triggerClassName="tap inline-flex h-9 w-10 items-center justify-center rounded-sm border border-border bg-surface text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5">
          <p className="font-mono text-[11px] tabular-nums text-ink">
            {t('logTx.pageInfo', { from: start, to: end, total: totalCount })}
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={currentPage <= 1}
              aria-label={t('logTx.prev')}
              className="tap inline-flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft size={12} strokeWidth={2} aria-hidden="true" />
              {t('logTx.prev')}
            </button>
            <span className="font-mono text-[11px] tabular-nums text-ink">
              {currentPage}/{pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
              disabled={currentPage >= pageCount}
              aria-label={t('logTx.next')}
              className="tap inline-flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t('logTx.next')}
              <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <Drawer
        open={detailTrx !== null}
        onClose={() => setDetailTrx(null)}
        eyebrow={t('logTx.detailEyebrow')}
        title={t('logTx.detailTitle')}
        widthClass="sm:w-[560px]"
        closeLabel={t('logTx.close')}
        footer={
          detailTrx ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => printThermal(detailTrx)}
                className="inline-flex h-10 min-w-[130px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
              >
                <Printer size={14} strokeWidth={1.7} aria-hidden="true" />
                {t('logTx.printThermalLong')}
              </button>
              <button
                type="button"
                onClick={() => void downloadPdf(detailTrx)}
                disabled={pdfBusyId === detailTrx.id}
                aria-busy={pdfBusyId === detailTrx.id}
                className="inline-flex h-10 min-w-[130px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60"
              >
                {pdfBusyId === detailTrx.id ? (
                  <RefreshCw size={14} strokeWidth={1.7} className="animate-spin" aria-hidden="true" />
                ) : (
                  <FileDown size={14} strokeWidth={1.7} aria-hidden="true" />
                )}
                {pdfBusyId === detailTrx.id ? t('logTx.preparingPdf') : t('logTx.downloadPdf')}
              </button>
              <button
                type="button"
                onClick={() => openWhatsApp(detailTrx)}
                className="inline-flex h-10 min-w-[130px] flex-1 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
              >
                <MessageCircle size={14} strokeWidth={1.7} aria-hidden="true" />
                {t('logTx.sendWhatsApp')}
              </button>
              <button
                type="button"
                onClick={() => setDetailTrx(null)}
                className="h-10 shrink-0 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t('logTx.close')}
              </button>
            </div>
          ) : undefined
        }
      >
        {detailTrx && (
          <div className="relative overflow-hidden">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div>
                  <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                    {detailTrx.invoiceNo}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
                    {formatDateTime(detailTrx.paidAt)}
                  </p>
                </div>
                <span className="inline-flex shrink-0 rounded-sm border border-ok-ink/30 bg-ok-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-ok-ink">
                  {t('logTx.paid')}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-[11px]">
                <div>
                  <dt className="uppercase tracking-[0.08em] text-muted">{t('logTx.patient')}</dt>
                  <dd className="mt-0.5 text-[12px] font-medium text-ink">{detailTrx.patient}</dd>
                  <dd className="font-mono text-[10.5px] tabular-nums text-muted">
                    {detailTrx.identifierType === 'member'
                      ? t('logTx.identifierMember')
                      : t('logTx.identifierRm')}
                    : {detailTrx.identifier}
                  </dd>
                </div>
                <div>
                  <dt className="uppercase tracking-[0.08em] text-muted">{t('logTx.cashier')}</dt>
                  <dd className="mt-0.5 text-[12px] text-ink">
                    {detailTrx.cashierName || detailTrx.cashier || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="uppercase tracking-[0.08em] text-muted">{t('logTx.colMethod')}</dt>
                  <dd className="mt-0.5 text-[12px] text-ink">{methodLabel(detailTrx.method)}</dd>
                </div>
                {detailTrx.edcReference && (
                  <div>
                    <dt className="uppercase tracking-[0.08em] text-muted">{t('logTx.edcRef')}</dt>
                    <dd className="mt-0.5 font-mono text-[11px] tabular-nums text-ink">
                      {detailTrx.edcReference}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="border-t border-border pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('logTx.items')}
                </p>
                {detailTrx.items.length === 0 ? (
                  <p className="mt-2 text-[11px] text-muted">{t('logTx.noItems')}</p>
                ) : (
                  <div className="mt-2 space-y-3">
                    {itemGroups(detailTrx).map((group) => (
                      <div key={group.key}>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                          {group.label}
                        </p>
                        <div className="mt-1 divide-y divide-border">
                          {group.items.map((item, index) => (
                            <div
                              key={`${group.key}-${item.id ?? item.label}-${index}`}
                              className="flex items-start justify-between gap-3 py-1.5"
                            >
                              <div className="min-w-0">
                                <p className="text-[12px] text-ink">{item.label}</p>
                                <p className="font-mono text-[10px] tabular-nums text-muted">
                                  {item.qty} × {formatIDR(item.unit)}
                                </p>
                              </div>
                              <p className="shrink-0 font-mono text-[12px] tabular-nums text-ink">
                                {formatIDR(item.qty * item.unit)}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1 border-t border-border pt-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-muted">{t('logTx.subtotal')}</span>
                  <span className="font-mono tabular-nums text-ink">
                    {formatIDR(detailSubtotal)}
                  </span>
                </div>
                {detailTrx.discountApplied && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted">{discountText(detailTrx)}</span>
                    <span className="font-mono tabular-nums text-ink">
                      − {formatIDR(Math.max(0, detailSubtotal - detailTotal))}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="font-semibold text-ink">{t('logTx.total')}</span>
                  <span className="font-mono text-[15px] font-semibold tabular-nums text-ink">
                    {formatIDR(detailTotal)}
                  </span>
                </div>
                {detailTrx.tendered !== undefined && detailTrx.tendered !== null && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-muted">{t('logTx.tendered')}</span>
                      <span className="font-mono tabular-nums text-ink">
                        {formatIDR(Number(detailTrx.tendered))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted">{t('logTx.change')}</span>
                      <span className="font-mono tabular-nums text-ink">
                        {formatIDR(Math.max(0, Number(detailTrx.tendered) - detailTotal))}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        open={waTrx !== null}
        onClose={closeWhatsApp}
        labelledBy="logtx-wa-title"
        zClass="z-[80]"
        closeOnEscape
        closeOnBackdrop={false}
        panelClassName="flex max-h-[calc(100dvh-2rem)] w-full max-w-[520px] flex-col overflow-y-auto rounded-md border border-border bg-surface p-5 shadow-hairline"
      >
        {waTrx && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="logtx-wa-title" className="text-[17px] font-semibold text-ink">
                  {t('logTx.waTitle')}
                </h2>
                <p className="mt-0.5 text-[12px] text-muted">{t('logTx.waSubtitle')}</p>
                <p className="mt-1 truncate font-mono text-[11px] tabular-nums text-muted">
                  {waTrx.invoiceNo} · {waTrx.patient}
                </p>
              </div>
              <button
                type="button"
                onClick={closeWhatsApp}
                aria-label={t('logTx.close')}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
              >
                ×
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!isE164(normalizePhone(waTrx.phone))) return;
                  setWaOther(false);
                  setWaPhoneTouched(false);
                }}
                disabled={!isE164(normalizePhone(waTrx.phone))}
                aria-pressed={!waOther}
                className={`h-10 rounded-sm border px-3 text-left text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
                  !waOther
                    ? 'border-brand bg-sand text-sand-ink'
                    : 'border-border bg-surface text-ink hover:bg-surface-alt'
                }`}
              >
                <span className="block text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('logTx.waPatientNumber')}
                </span>
                <span className="block truncate font-mono tabular-nums">
                  {normalizePhone(waTrx.phone) || '—'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWaOther(true);
                  setWaPhoneTouched(false);
                }}
                aria-pressed={waOther}
                className={`h-10 rounded-sm border px-3 text-left text-[12px] font-medium ${
                  waOther
                    ? 'border-brand bg-sand text-sand-ink'
                    : 'border-border bg-surface text-ink hover:bg-surface-alt'
                }`}
              >
                <span className="block text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('logTx.waOtherNumber')}
                </span>
                <span className="block truncate">
                  {waOther ? t('logTx.waPhoneLabel') : '—'}
                </span>
              </button>
            </div>

            {!isE164(normalizePhone(waTrx.phone)) && (
              <p className="mt-2 rounded-sm bg-warn-bg px-3 py-2 text-[11px] text-warn-ink">
                {t('logTx.waPatientNoPhone')}
              </p>
            )}

            {waOther && (
              <div className="mt-3">
                <PhoneInput
                  name="logtx-wa-phone"
                  label={t('logTx.waPhoneLabel')}
                  value={waPhone || null}
                  required
                  compact
                  error={
                    waPhoneTouched && !waPhoneValid ? t('logTx.waPhoneRequired') : undefined
                  }
                  onChange={(next, meta) => {
                    setWaPhone(next ?? '');
                    setWaPhoneValid(meta.isValid);
                  }}
                />
              </div>
            )}

            {waLinkLoading && (
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted">
                <RefreshCw size={12} strokeWidth={1.7} className="animate-spin" aria-hidden="true" />
                {t('logTx.waPreparing')}
              </p>
            )}
            {!waLinkLoading && waLinkFailed && (
              <p role="alert" className="mt-3 rounded-sm bg-danger-bg px-3 py-2 text-[11px] text-danger-ink">
                {t('logTx.waLinkFailed')}
              </p>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeWhatsApp}
                className="h-10 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t('logTx.close')}
              </button>
              <button
                type="button"
                onClick={() => void sendWhatsApp()}
                disabled={waLinkLoading}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60"
              >
                <MessageCircle size={14} strokeWidth={1.8} aria-hidden="true" />
                {t('logTx.waSend')}
              </button>
            </div>
          </>
        )}
      </Modal>

      <ToastHost />
    </div>
  );
}

function rangeFrom(preset: DatePreset, today: string, customFrom: string, customTo: string): string {
  if (preset === 'today') return today;
  if (preset === '7d') return addDays(today, -6);
  if (preset === 'month') return monthStartOf(today);
  const from = customFrom || today;
  const to = customTo || today;
  return from > to ? to : from;
}

function rangeTo(preset: DatePreset, today: string, customFrom: string, customTo: string): string {
  if (preset === 'today' || preset === '7d' || preset === 'month') return today;
  const from = customFrom || today;
  const to = customTo || today;
  return from > to ? from : to;
}
