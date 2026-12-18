import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Check,
  Clock3,
  CreditCard,
  Download,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Timer,
  X,
} from 'lucide-react';
import { CLINIC } from '../../stores/seed';
import { formatIDR } from '../../lib/format';
import { localeOf, useI18n } from '../../lib/i18n';
import ToastHost, { pushToast } from '../ui/react/Toast';
import {
  getLegacyPublicDokuPayment,
  getPublicDokuPayment,
  type PublicDokuPayment,
} from '../../lib/doku';

const remainingOf = (expiresAt?: string): number => {
  const time = Date.parse(expiresAt ?? '');
  if (!Number.isFinite(time)) return 0;
  return Math.max(0, time - Date.now());
};

const clockOf = (ms: number): string => {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
};

const formatDateTime = (iso?: string | null, locale = 'id-ID'): string =>
  iso
    ? new Date(iso).toLocaleString(locale, {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta',
      })
    : '—';

export default function PublicPayment() {
  const { lang, t } = useI18n();
  const dateLocale = localeOf(lang);
  const methodLabel = (method: PublicDokuPayment['method']): string =>
    method === 'qris'
      ? 'QRIS'
      : method === 'card'
        ? t('payment.methodCard')
        : t('payment.methodCash');
  const [selector, setSelector] = useState('');
  const [legacy, setLegacy] = useState<{ id: string; token: string } | null>(null);
  const [payment, setPayment] = useState<PublicDokuPayment | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [qrImage, setQrImage] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [statusRefreshing, setStatusRefreshing] = useState(false);
  const pollBusy = useRef(false);
  const statusSyncRef = useRef<Promise<void> | null>(null);
  const paymentRef = useRef<PublicDokuPayment | null>(null);

  useEffect(() => {
    paymentRef.current = payment;
  }, [payment]);

  useEffect(() => {
    const segments = window.location.pathname.split('/').filter(Boolean);
    const index = segments.indexOf('bayar');
    const fromPath = index >= 0 ? segments[index + 1] : '';
    const params = new URLSearchParams(window.location.search);
    const queryToken = params.get('token') ?? '';
    // Format baru: /bayar/<token opaque>. Format lama: /bayar/<trxId>?token=<hmac>.
    if (queryToken) {
      const legacySelector = decodeURIComponent(fromPath || params.get('id') || '');
      setLegacy({ id: legacySelector, token: queryToken });
      setSelector(legacySelector);
    } else {
      setLegacy(null);
      setSelector(decodeURIComponent(fromPath || params.get('id') || ''));
    }
  }, []);

  useEffect(() => {
    setLoading(Boolean(selector));
    if (!selector) setLoading(false);
  }, [selector]);

  const fetchPayment = (mode: 'new' | 'legacy') => {
    if (!selector) return Promise.resolve(null);
    if (mode === 'legacy' && legacy) return getLegacyPublicDokuPayment(legacy.id, legacy.token);
    return getPublicDokuPayment(selector);
  };
  const mode = legacy ? 'legacy' : 'new';

  const load = async (silent = false) => {
    if (!selector) return;
    if (!silent) setLoading(true);
    const result = await fetchPayment(mode);
    if (result?.ok) {
      setPayment(result.payment);
      setError('');
    } else if (!silent) {
      setError(result && !result.ok ? result.message : t('payment.publicNotFoundTitle'));
    }
    if (!silent) setLoading(false);
  };

  const refreshStatus = async (): Promise<void> => {
    if (!selector) return;
    if (statusSyncRef.current) return statusSyncRef.current;
    setStatusRefreshing(true);
    const task = (async () => {
      try {
        const result = await fetchPayment(mode);
        if (result?.ok) {
          const previous = paymentRef.current;
          setPayment(result.payment);
          if (result.payment.status === 'paid' && previous?.status !== 'paid') {
            pushToast(t('payment.paidToast'), 'success');
          }
        }
      } finally {
        setStatusRefreshing(false);
        statusSyncRef.current = null;
      }
    })();
    statusSyncRef.current = task;
    return task;
  };

  useEffect(() => {
    if (!selector) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selector, legacy?.id, legacy?.token]);

  // Poll status agar perubahan dari webhook pembayaran tampil otomatis sebagai LUNAS.
  useEffect(() => {
    if (!selector) return;
    const timer = window.setInterval(async () => {
      if (pollBusy.current || statusSyncRef.current) return;
      pollBusy.current = true;
      try {
        const result = await fetchPayment(mode);
        if (result?.ok) {
          const previous = paymentRef.current;
          setPayment(result.payment);
          if (result.payment.status === 'paid' && previous?.status !== 'paid') {
            pushToast(t('payment.paidToast'), 'success');
          }
        }
      } finally {
        pollBusy.current = false;
      }
    }, 3000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selector, legacy?.id, legacy?.token, t]);

  // Tab utama menerima sinyal dari halaman kembali pembayaran (popup).
  useEffect(() => {
    if (!selector) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; id?: string } | null;
      if (!data || data.type !== 'PAYMENT_CHECKOUT_RETURN') return;
      const messageId = String(data.id ?? '');
      if (messageId !== selector && messageId !== paymentRef.current?.id) return;
      void refreshStatus();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selector, mode, legacy?.id, legacy?.token, t]);

  useEffect(() => {
    if (!payment) return;
    setRemaining(remainingOf(payment.expiresAt));
    const timer = window.setInterval(() => {
      setRemaining(remainingOf(payment.expiresAt));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [payment?.expiresAt]);

  useEffect(() => {
    if (!payment?.qrContent) {
      setQrImage('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(payment.qrContent, {
      margin: 1,
      width: 520,
      errorCorrectionLevel: 'M',
      color: { dark: '#1F1D1A', light: '#FFFFFF' },
    })
      .then((value) => {
        if (!cancelled) setQrImage(value);
      })
      .catch(() => {
        if (!cancelled) setQrImage('');
      });
    return () => {
      cancelled = true;
    };
  }, [payment?.qrContent]);

  const openCheckout = () => {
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

  const refresh = async () => {
    setBusy(true);
    await load(true);
    setBusy(false);
  };

  const downloadReceiptPdf = async () => {
    if (!selector || pdfBusy) return;
    setPdfBusy(true);
    try {
      const url = legacy
        ? `/api/pdf/nota/public/${encodeURIComponent(legacy.id)}?token=${encodeURIComponent(legacy.token)}`
        : `/api/pdf/nota/public/${encodeURIComponent(selector)}`;
      const response = await fetch(url, { credentials: 'omit', cache: 'no-store' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        pushToast(
          data.error?.message
            ? `${t('payment.publicReceiptFailed')} (${data.error.message})`
            : t('payment.publicReceiptFailed'),
          'error',
        );
        return;
      }
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') ?? '';
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const filename = match?.[1]
        ? decodeURIComponent(match[1])
        : `Struk-${payment?.invoiceNo ?? 'pembayaran'}.pdf`;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      pushToast(t('payment.publicReceiptSuccess'), 'success');
    } catch {
      pushToast(t('payment.publicReceiptFailed'), 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const downloadQr = async () => {
    if (!payment || !qrImage) return;
    const image = new Image();
    image.src = qrImage;
    try {
      await image.decode();
    } catch {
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
    context.fillText(t('payment.publicQrImageTitle'), canvas.width / 2, 70);
    context.fillStyle = '#1F1D1A';
    context.font = '600 20px "Segoe UI", sans-serif';
    context.fillText(payment.invoiceNo, canvas.width / 2, 142);
    context.font = '700 34px "Segoe UI", sans-serif';
    context.fillText(formatIDR(payment.amount), canvas.width / 2, 188);
    context.drawImage(image, 150, 222, 420, 420);
    context.fillStyle = '#6E6A63';
    context.font = '400 15px "Segoe UI", sans-serif';
    context.fillText(t('payment.publicValidUntil'), canvas.width / 2, 692);
    context.fillStyle = '#1F1D1A';
    context.font = '600 18px "Segoe UI", sans-serif';
    context.fillText(formatDateTime(payment.expiresAt, dateLocale), canvas.width / 2, 718);
    context.fillStyle = '#6E6A63';
    context.font = '400 14px "Segoe UI", sans-serif';
    context.fillText(`${t('payment.publicRef')} ${payment.ref}`, canvas.width / 2, 760);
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

  const status = payment?.status;
  const paid = status === 'paid';
  const pending = status === 'pending';
  const closed = status === 'expired' || status === 'cancelled' || status === 'failed';

  return (
    <div className="mx-auto w-full max-w-[640px] space-y-4">
      <a
        href="/"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowLeft size={13} strokeWidth={1.9} aria-hidden="true" />
        {t('payment.publicBackHome')}
      </a>

      {loading ? (
        <section className="rounded-md border border-border bg-surface p-6 shadow-hairline">
          <p className="text-[12px] text-muted">{t('payment.publicLoading')}</p>
        </section>
      ) : !payment ? (
        <section className="rounded-md border border-border bg-surface p-6 shadow-hairline">
          <p className="text-[15px] font-semibold text-ink">{t('payment.publicNotFoundTitle')}</p>
          <p className="mt-1 text-[12px] text-muted">
            {error || t('payment.publicNotFoundBody')}
          </p>
        </section>
      ) : (
        <>
          <section className="anim-fade-up rounded-md border border-border bg-surface p-5 shadow-hairline sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {CLINIC.name}
                </p>
                <p className="mt-1 text-[13px] text-ink">{payment.patient}</p>
                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
                  {payment.invoiceNo} · {payment.code}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span
                  className={`rounded-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] ${
                    paid
                      ? 'bg-ok-bg text-ok-ink'
                      : pending
                        ? 'bg-warn-bg text-warn-ink'
                        : 'bg-danger-bg text-danger-ink'
                  }`}
                >
                  {paid
                    ? t('payment.publicPaidBadge')
                    : pending
                      ? t('payment.publicPendingBadge')
                      : status === 'expired'
                        ? t('payment.expired')
                        : status === 'cancelled'
                          ? t('payment.cancelled')
                          : t('payment.failed')}
                </span>
                {statusRefreshing && (
                  <span role="status" className="inline-flex items-center gap-1 text-[10px] text-muted">
                    <RefreshCw size={10} strokeWidth={1.8} className="animate-spin" aria-hidden="true" />
                    {t('payment.statusChecking')}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  {t('payment.total')}
                </p>
                <p className="mt-1 font-mono text-[28px] font-semibold leading-none tabular-nums text-ink">
                  {formatIDR(payment.amount)}
                </p>
              </div>
              <p className="text-right text-[11px] text-muted">
                {t('payment.method')}:{' '}
                <span className="font-medium text-ink">{methodLabel(payment.method)}</span>
                <br />
                {t('payment.publicPayBefore')}:{' '}
                <span className="font-mono tabular-nums text-ink">
                  {formatDateTime(payment.expiresAt, dateLocale)}
                </span>
              </p>
            </div>

            {pending && (
              <div className="mt-4 rounded-sm border border-border bg-surface-alt px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                    <Timer size={13} strokeWidth={1.8} aria-hidden="true" />
                    {t('payment.publicTimeLeft')}
                  </span>
                  <span
                    className={`font-mono text-[18px] font-semibold tabular-nums ${
                      remaining <= 120_000 ? 'text-danger-ink' : 'text-ink'
                    }`}
                  >
                    {clockOf(remaining)}
                  </span>
                </div>
              </div>
            )}

            {paid && (
              <>
                <div className="mt-4 rounded-sm border border-ok-ink/30 bg-ok-bg px-3 py-2.5 text-[12px] text-ok-ink">
                  <p className="flex items-center gap-2 font-semibold">
                    <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                    {t('payment.publicPaidTitle')}
                  </p>
                  <p className="mt-1">
                    {t('payment.publicPaidAt', { date: formatDateTime(payment.paidAt, dateLocale) })}
                  </p>
                </div>
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => void downloadReceiptPdf()}
                    disabled={pdfBusy}
                    className="btn btn-primary btn-sm inline-flex disabled:opacity-60"
                  >
                    <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                    {pdfBusy ? t('payment.preparingPdf') : t('payment.publicDownloadReceipt')}
                  </button>
                </div>
              </>
            )}

            {closed && (
              <div className="mt-4 rounded-sm border border-danger-ink/30 bg-danger-bg px-3 py-2.5 text-[12px] text-danger-ink">
                <p className="flex items-center gap-2 font-semibold">
                  <X size={15} strokeWidth={2.2} aria-hidden="true" />
                  {t('payment.publicInactiveTitle')}
                </p>
                <p className="mt-1">{t('payment.publicInactiveBody')}</p>
              </div>
            )}

            {pending && payment.method === 'qris' && (
              <div className="mt-5 rounded-sm border border-border bg-bg p-4 text-center">
                <p className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <QrCode size={12} strokeWidth={1.9} aria-hidden="true" />
                  {t('payment.publicScanQris')}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  {t('payment.publicQrValidUntil', {
                    date: formatDateTime(payment.expiresAt, dateLocale),
                  })}
                </p>
                {qrImage ? (
                  <img
                    src={qrImage}
                    alt={t('payment.publicQrAlt')}
                    className="mx-auto mt-4 aspect-square w-full max-w-[260px] rounded-sm border border-border bg-white p-2"
                  />
                ) : (
                  <p className="mt-6 text-[12px] text-danger-ink">{t('payment.publicQrFailed')}</p>
                )}
                <button
                  type="button"
                  onClick={() => void downloadQr()}
                  disabled={!qrImage}
                  className="btn btn-secondary btn-sm mt-4 disabled:opacity-50"
                >
                  <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                  {t('payment.publicDownloadQr')}
                </button>
              </div>
            )}

            {pending && payment.method === 'card' && (
              <div className="mt-5 rounded-sm border border-border bg-bg p-4">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                  <CreditCard size={12} strokeWidth={1.9} aria-hidden="true" />
                  {t('payment.publicCardTitle')}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">
                  {t('payment.publicCardBody')}
                </p>
                <div className="mt-3 rounded-sm border border-warn-ink/30 bg-warn-bg p-3 text-[11px] leading-relaxed text-warn-ink">
                  <p className="font-semibold">{t('payment.securityTitle')}</p>
                  <p className="mt-1">{t('payment.publicSecurityBody', { clinic: CLINIC.name })}</p>
                </div>
                {payment.paymentUrl ? (
                  <button
                    type="button"
                    onClick={openCheckout}
                    className="btn btn-primary mt-3 inline-flex"
                  >
                    <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
                    {t('payment.publicPayNow')}
                  </button>
                ) : (
                  <p className="mt-2 text-[12px] text-danger-ink">{t('payment.publicUnavailable')}</p>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-muted">
                <ShieldCheck size={12} strokeWidth={1.8} aria-hidden="true" />
                {t('payment.publicRef')} {payment.ref}
              </p>
              {pending && (
                <button
                  type="button"
                  onClick={() => void refresh()}
                  disabled={busy}
                  className="btn btn-ghost btn-sm"
                >
                  <RefreshCw size={12} strokeWidth={1.8} aria-hidden="true" />
                  {busy ? t('payment.publicChecking') : t('payment.publicCheckStatus')}
                </button>
              )}
            </div>
          </section>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted">
            <Clock3 size={12} strokeWidth={1.8} aria-hidden="true" />
            {t('payment.publicFooterNote')}
          </p>
        </>
      )}
      <ToastHost />
    </div>
  );
}
