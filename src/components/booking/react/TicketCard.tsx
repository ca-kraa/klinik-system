import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArrowRight, CalendarClock, Check, Copy, Download, MessageCircle, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import BookingSteps from './BookingSteps';
import QrCode from './QrCode';
import { pushToast } from '../../ui/react/Toast';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import { $bookings } from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import { buildWhatsAppTemplateUrl } from '../../../lib/whatsapp';
import { CLINIC, DOCTOR, type Booking } from '../../../stores/seed';
import { formatDateLong } from '../../../lib/date';
import { categoryKey, useI18n } from '../../../lib/i18n';
import { ageDetail, formatTime } from '../../../lib/format';
import { printDocument } from '../../../lib/print';
import { buildTicketBody, ticketStyles } from '../../../lib/ticketDoc';
import { downloadPdfFromEndpoint } from '../../../lib/pdfDownload';

export default function TicketCard() {
  const { lang, t } = useI18n();
  const bookings = useStore($bookings);
  const settings = useStore($settings);
  const [code, setCode] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const segments = window.location.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    const pathToken = last && last !== 'tiket' ? decodeURIComponent(last) : null;
    setCode(pathToken ?? params.get('code'));
    if (params.get('rescheduled') === '1') pushToast(t('booking.rescheduleSuccess'), 'success');
    setReady(true);
  }, []);

  if (!ready) {
    return (
      <SkeletonScreen label={t('common.loading')}>
        <div className="space-y-6">
          <div className="space-y-3">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-2 w-full max-w-[320px]" />
          </div>
          <div className="mx-auto w-full max-w-xl space-y-3">
            <div className="space-y-3 rounded-md border border-border bg-surface p-5">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                <div className="space-y-2">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-7 w-32" />
                </div>
                <Skeleton className="h-5 w-24" />
              </div>
              {[0, 1, 2, 3, 4].map((item) => (
                <Skeleton key={item} className="h-4 w-full" />
              ))}
              <div className="flex items-center gap-4 border-t border-border pt-4">
                <Skeleton className="h-16 w-16" />
                <Skeleton className="h-12 flex-1" />
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
        </div>
      </SkeletonScreen>
    );
  }

  const rawTicket = code?.trim() ?? '';
  const ticketQuery = rawTicket.toUpperCase();
  const booking: Booking | undefined = ticketQuery
    ? (bookings.find((item) => item.publicId === rawTicket) ??
      bookings.find((item) => (item.publicId ?? '').toUpperCase() === ticketQuery) ??
      bookings.find((item) => item.code.toUpperCase() === ticketQuery))
    : undefined;

  if (!booking) {
    return (
      <div className="anim-fade-up rounded-md border border-border bg-surface p-6 shadow-hairline">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('booking.eyebrow')}</p>
        <h1 className="mt-2 text-[22px] font-semibold text-ink">{t('booking.missing')}</h1>
        <p className="mt-2 max-w-[440px] text-[13px] leading-relaxed text-muted">{t('booking.missingBody')}</p>
        <a
          href="/booking"
          className="tap mt-5 inline-flex h-11 items-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
        >
          {t('booking.startOver')}
          <ArrowRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </a>
      </div>
    );
  }

  const date = booking.date ?? '';
  const isPendingDoctor = booking.handledBy === 'doctor' && booking.status === 'pending_wa';
  const waPhone = (() => {
    let digits = String(settings.whatsapp ?? '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
    return digits ? `+${digits}` : '';
  })();
  const patientName = booking.name;
  const waMessage = isPendingDoctor
    ? t('booking.doctorBookingWaMessage', {
        clinic: CLINIC.name,
        service: booking.serviceName ?? '',
        patientType: t('booking.modeNewPatient'),
        name: patientName,
        phone: booking.phone,
        concern: booking.concern ?? '-',
      })
    : '';
  const waUrl = isPendingDoctor && waPhone ? buildWhatsAppTemplateUrl(waPhone, waMessage) : null;
  const alreadyRescheduled = (booking.rescheduleCount ?? 0) >= 1;
  const canReschedule = booking.status === 'Booked' && !alreadyRescheduled;

  const qrPayload = [
    `TVS|${CLINIC.name}`,
    `KODE|${booking.code}`,
    `RM|${booking.rm ?? '-'}`,
    `NAMA|${booking.name}`,
    `HP|${booking.phone}`,
    booking.handledBy === 'doctor' ? `ANTREAN|${booking.code}` : `JADWAL|${date} ${booking.time}`,
    `DOKTER|${DOCTOR.name}`,
  ].join('\n');

  const ticketQrSvg = () =>
    QRCode.toString(qrPayload, {
      type: 'svg',
      margin: 1,
      width: 420,
      errorCorrectionLevel: 'Q',
      color: { dark: '#1F1D1A', light: '#FFFFFF' },
    });

  const rescheduleUrl = `${window.location.origin}/booking/reschedule?ticket=${encodeURIComponent(
    booking.publicId ?? booking.code,
  )}`;

  const downloadPdf = async () => {
    if (downloading) return;
    setDownloading(true);
    setPdfError('');
    try {
      const result = await downloadPdfFromEndpoint(
        `/api/pdf/ticket/${encodeURIComponent(booking.publicId ?? booking.code)}`,
        `Tiket-${booking.publicId ?? booking.code}.pdf`,
      );
      if (result !== 'downloaded') setPdfError(t('booking.pdfError'));
    } catch {
      setPdfError(t('booking.pdfError'));
    } finally {
      setDownloading(false);
    }
  };

  const printTicket = async () => {
    try {
      const qrSvg = await ticketQrSvg();
      const opened = printDocument(
        `Tiket ${booking.code}`,
        buildTicketBody(booking, qrSvg, rescheduleUrl),
        ticketStyles,
      );
      if (!opened) pushToast(t('booking.pdfError'), 'warning');
    } catch {
      pushToast(t('booking.pdfError'), 'warning');
    }
  };

  const copyTicketId = async () => {
    const value = booking.publicId ?? booking.code;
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
    setCopied(true);
    pushToast(t('booking.idCopied'), 'success');
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="mx-auto w-full max-w-xl space-y-6">
      <a
        href="/"
        className="no-print inline-flex items-center gap-1.5 text-[12px] font-medium text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <ArrowRight size={13} strokeWidth={1.9} className="rotate-180" aria-hidden="true" />
        {t('common.backHome')}
      </a>
      <header className="anim-fade-up no-print">
        <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
          {t('booking.confirmed')}
        </p>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight text-ink sm:text-[34px]">
          {t('booking.ticketTitle', { code: booking.code })}
        </h1>
        <div className="mt-5 max-w-[520px]">
          <BookingSteps current={4} />
        </div>
      </header>

      <div className="space-y-3">
        <div className="anim-scale print-area rounded-md border border-border bg-surface p-5 shadow-hairline">
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('booking.ticketEyebrow')}</p>
              <p className="mt-1 font-mono text-[26px] font-semibold tabular-nums leading-none text-ink">{booking.code}</p>
              <p className="mt-1 flex items-center gap-1.5 break-all font-mono text-[10px] text-muted">
                ID tiket: {booking.publicId ?? booking.code}
                <button
                  type="button"
                  onClick={() => void copyTicketId()}
                  aria-label={t('booking.copyId')}
                  title={t('booking.copyId')}
                  className="tap inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-border bg-surface text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {copied ? (
                    <Check size={11} strokeWidth={2.2} className="text-ok-ink" aria-hidden="true" />
                  ) : (
                    <Copy size={11} strokeWidth={1.9} aria-hidden="true" />
                  )}
                </button>
              </p>
            </div>
            <span className="rounded-sm bg-ok-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-ok-ink">
              {t('booking.confirmed')}
            </span>
          </div>

          <dl className="mt-4 space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.date')}</dt>
              <dd className="text-right font-mono text-[12px] tabular-nums text-ink">
                {date ? formatDateLong(date, lang) : t('booking.schedulePending')}
              </dd>
            </div>
            {booking.handledBy === 'doctor' ? (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.queueNumber')}</dt>
                <dd className="text-right font-mono text-[12px] tabular-nums text-ink">
                  {isPendingDoctor ? '-' : booking.code}
                </dd>
              </div>
            ) : (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.time')}</dt>
                <dd className="font-mono text-[12px] tabular-nums text-ink">{formatTime(booking.time, lang)} WIB</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.doctor')}</dt>
              <dd className="text-right text-[12px] text-ink">{DOCTOR.name}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.visit')}</dt>
              <dd className="text-right text-[12px] text-ink">{t(categoryKey(booking.category))}</dd>
            </div>
            {booking.dob && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.age')}</dt>
                <dd className="text-right text-[12px] text-ink">{ageDetail(booking.dob, lang)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('status.patient')}</dt>
              <dd className="text-right text-[12px] text-ink">{booking.name}</dd>
            </div>
          </dl>

          <div className="mt-4 rounded-sm border border-border bg-bg p-3 sm:p-4">
            <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-start sm:text-left">
              <div className="shrink-0">
                <QrCode value={qrPayload} size={132} />
              </div>
              <div className="min-w-0 space-y-1.5">
                <p className="text-[11px] font-semibold leading-relaxed text-ink">{t('booking.bringProof')}</p>
                <p className="text-[10px] leading-relaxed text-muted">{t('booking.qrHint')}</p>
                <p className="text-[10px] leading-relaxed text-muted">{t('booking.ticketNote')}</p>
              </div>
            </div>

            {booking.category === 'Resep' ? (
              <p className="mt-3 border-t border-border pt-2.5 text-[10px] leading-relaxed text-warn-ink">
                {booking.prescriptionVerified ? t('rx.ticketVerified') : t('rx.ticketBring')}
              </p>
            ) : booking.profileIncomplete ? (
              <p className="mt-3 border-t border-border pt-2.5 text-[10px] leading-relaxed text-warn-ink">
                {t('booking.verifyFirst')}
              </p>
            ) : null}
          </div>
        </div>

        <aside className="anim-fade-up anim-delay-1 no-print space-y-2">
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary inline-flex w-full items-center justify-center gap-2"
            >
              <MessageCircle size={15} strokeWidth={1.9} aria-hidden="true" />
              {t('booking.sendViaWhatsApp')}
            </a>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={downloadPdf}
              disabled={downloading}
              className="tap flex h-11 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-2 text-[12px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-60 sm:text-[13px]"
            >
              <Download size={15} strokeWidth={1.8} aria-hidden="true" />
              {downloading ? t('booking.pdfBusy') : t('booking.downloadPdf')}
            </button>
            <button
              type="button"
              onClick={() => void printTicket()}
              className="tap flex h-11 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-2 text-[12px] font-medium text-ink hover:bg-sand sm:text-[13px]"
            >
              <Printer size={15} strokeWidth={1.8} aria-hidden="true" />
              {t('booking.print')}
            </button>
            {canReschedule ? (
              <a
                href={`/booking/reschedule?ticket=${encodeURIComponent(booking.publicId ?? booking.code)}`}
                className="tap flex h-11 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-2 text-[12px] font-medium text-ink hover:bg-sand sm:text-[13px]"
              >
                <CalendarClock size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.reschedule')}
              </a>
            ) : (
              <span
                title={alreadyRescheduled ? t('booking.rescheduleOnce') : undefined}
                className="flex h-11 cursor-not-allowed items-center justify-center gap-2 rounded-sm border border-border bg-surface-alt px-2 text-center text-[12px] font-medium text-muted sm:text-[13px]"
              >
                <CalendarClock size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.reschedule')}
              </span>
            )}
          </div>
          {pdfError && <p className="text-[11px] text-danger-ink">{pdfError}</p>}
          {alreadyRescheduled && (
            <p className="rounded-sm bg-warn-bg px-3 py-2 text-[11px] leading-relaxed text-warn-ink">
              {t('booking.rescheduleOnce')}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
