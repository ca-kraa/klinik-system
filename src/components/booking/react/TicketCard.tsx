import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArrowRight, CalendarClock, Check, Copy, Download, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import BookingSteps from './BookingSteps';
import QrCode from './QrCode';
import { pushToast } from '../../ui/react/Toast';
import Skeleton, { SkeletonScreen } from '../../ui/react/Skeleton';
import { $bookings } from '../../../stores/clinic';
import { CLINIC, DOCTOR, type Booking } from '../../../stores/seed';
import { formatDateLong } from '../../../lib/date';
import { categoryKey, useI18n } from '../../../lib/i18n';
import { ageDetail, formatTime } from '../../../lib/format';
import { escapeHtml, printDocument } from '../../../lib/print';
import { downloadBodyPdf } from '../../../lib/htmlPdf';

const ticketStyles = `
.tk-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 6mm; border-bottom: 0.7mm solid #6B4C35; padding-bottom: 3mm; }
.tk-clinic { display: flex; gap: 3mm; align-items: flex-start; }
.tk-mark { width: 13mm; height: 13mm; border-radius: 2mm; background: #6B4C35; color: #FAF7F2; display: flex; align-items: center; justify-content: center; font-size: 13pt; font-weight: 700; flex-shrink: 0; }
.tk-name { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #4A3423; }
.tk-meta { margin: 0.6mm 0 0; font-size: 8pt; color: #6E5D4F; }
.tk-title { margin: 0; font-size: 13pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #4A3423; text-align: right; }
.tk-sub { margin: 0.8mm 0 0; font-size: 8pt; color: #6E5D4F; text-align: right; }
.tk-card { margin-top: 5mm; border: 0.25mm solid #D8D2C6; border-radius: 2mm; padding: 5mm; background: #FBF8F4; }
.tk-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 4mm; border-bottom: 0.25mm solid #E2D7C9; padding-bottom: 3mm; }
.tk-eyebrow { margin: 0; font-size: 7pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #6E5D4F; }
.tk-code { margin: 1mm 0 0; font-family: Consolas, ui-monospace, monospace; font-size: 28pt; font-weight: 700; line-height: 1; color: #1F1D1A; }
.tk-public { margin: 1.2mm 0 0; font-family: Consolas, ui-monospace, monospace; font-size: 7.6pt; color: #6E5D4F; }
.tk-badge { display: inline-block; border: 0.25mm solid #3F624D; border-radius: 1mm; background: #EBF2EE; color: #3F624D; padding: 0.6mm 2mm; font-size: 7pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.tk-rows { width: 100%; border-collapse: collapse; margin-top: 3mm; }
.tk-rows th, .tk-rows td { padding: 1.6mm 0; border-bottom: 0.2mm solid #EDE6DB; font-size: 9pt; vertical-align: top; }
.tk-rows th { text-align: left; font-size: 8pt; font-weight: 500; color: #6E5D4F; width: 42%; }
.tk-rows td { text-align: right; font-weight: 600; color: #1F1D1A; }
.tk-rows tr:last-child th, .tk-rows tr:last-child td { border-bottom: 0; }
.tk-qr { margin-top: 3.5mm; display: flex; gap: 5mm; align-items: flex-start; border: 0.25mm solid #E2D7C9; border-radius: 2mm; padding: 4mm; background: #fff; }
.tk-qr img { width: 36mm; height: 36mm; flex-shrink: 0; }
.tk-qr strong { display: block; font-size: 9pt; color: #1F1D1A; margin-bottom: 1.5mm; }
.tk-qr p { margin: 0 0 1.5mm; font-size: 8pt; line-height: 1.45; color: #6E5D4F; }
.tk-note { margin: 3mm 0 0; font-size: 8pt; color: #8A5A19; }
.tk-url { margin: 3mm 0 0; font-size: 7.6pt; color: #6E5D4F; overflow-wrap: anywhere; }
.tk-foot { margin-top: 5mm; border-top: 0.2mm solid #E6DDD0; padding-top: 2mm; text-align: center; font-size: 7.4pt; color: #6E5D4F; }
`;

export default function TicketCard() {
  const { lang, t } = useI18n();
  const bookings = useStore($bookings);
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
  const alreadyRescheduled = (booking.rescheduleCount ?? 0) >= 1;
  const canReschedule = booking.status === 'Booked' && !alreadyRescheduled;

  const qrPayload = [
    `TVS|${CLINIC.name}`,
    `KODE|${booking.code}`,
    `RM|${booking.rm ?? '-'}`,
    `NAMA|${booking.name}`,
    `HP|${booking.phone}`,
    `JADWAL|${date} ${booking.time}`,
    `DOKTER|${DOCTOR.name}`,
  ].join('\n');

  const ticketQr = () =>
    QRCode.toDataURL(qrPayload, {
      margin: 1,
      width: 420,
      errorCorrectionLevel: 'Q',
      color: { dark: '#1F1D1A', light: '#FFFFFF' },
    });

  const buildTicketBody = (qrDataUrl: string): string => {
    const rescheduleUrl = `${window.location.origin}/booking/reschedule?ticket=${encodeURIComponent(
      booking.publicId ?? booking.code,
    )}`;
    const rows: Array<[string, string]> = [
      [t('booking.date'), formatDateLong(date, lang)],
      [t('booking.time'), `${formatTime(booking.time, lang)} WIB`],
      [t('booking.doctor'), DOCTOR.name],
      [t('booking.visit'), t(categoryKey(booking.category))],
      [t('status.patient'), booking.name],
      [t('booking.rm'), booking.rm ?? '—'],
    ];
    const rowHtml = rows
      .map(
        ([label, value]) =>
          `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
      )
      .join('');
    return `
      <header class="tk-head">
        <div class="tk-clinic">
          <div class="tk-mark" aria-hidden="true">${escapeHtml(DOCTOR.initials || 'NK')}</div>
          <div>
            <p class="tk-name">${escapeHtml(CLINIC.name)}</p>
            <p class="tk-meta">${escapeHtml(CLINIC.address)}</p>
            <p class="tk-meta">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(CLINIC.hours)} WIB</p>
          </div>
        </div>
        <div>
          <p class="tk-title">${escapeHtml(t('booking.ticketEyebrow'))}</p>
          <p class="tk-sub">${escapeHtml(CLINIC.name)}</p>
        </div>
      </header>
      <section class="tk-card">
        <div class="tk-top">
          <div>
            <p class="tk-eyebrow">${escapeHtml(t('booking.ticketEyebrow'))}</p>
            <p class="tk-code">${escapeHtml(booking.code)}</p>
            <p class="tk-public">ID tiket: ${escapeHtml(booking.publicId ?? booking.code)}</p>
          </div>
          <span class="tk-badge">${escapeHtml(t('booking.confirmed'))}</span>
        </div>
        <table class="tk-rows"><tbody>${rowHtml}</tbody></table>
        <div class="tk-qr">
          <img src="${qrDataUrl}" alt="QR tiket" />
          <div>
            <strong>${escapeHtml(t('booking.bringProof'))}</strong>
            <p>${escapeHtml(t('booking.qrHint'))}</p>
            <p>${escapeHtml(t('booking.ticketNote'))}</p>
          </div>
        </div>
        ${
          booking.category === 'Resep'
            ? `<p class="tk-note">${escapeHtml(
                booking.prescriptionVerified ? t('rx.ticketVerified') : t('rx.ticketBring'),
              )}</p>`
            : booking.profileIncomplete
              ? `<p class="tk-note">${escapeHtml(t('booking.verifyFirst'))}</p>`
              : ''
        }
        <p class="tk-url">Ubah jadwal: ${escapeHtml(rescheduleUrl)}</p>
      </section>
      <p class="tk-foot">Tunjukkan tiket ini di resepsionis. Simpan sebagai bukti booking yang sah.</p>
    `;
  };

  const downloadPdf = async () => {
    if (downloading) return;
    setDownloading(true);
    setPdfError('');
    try {
      const qrData = await ticketQr();
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      const result = await downloadBodyPdf(
        `Tiket ${booking.code}`,
        buildTicketBody(qrData),
        `Tiket_${booking.publicId ?? booking.code}_${stamp}.pdf`,
        { title: `Tiket ${booking.code}`, footerNote: 'Tiket read-only', extraStyles: ticketStyles },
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
      const qrData = await ticketQr();
      const opened = printDocument(
        `Tiket ${booking.code}`,
        buildTicketBody(qrData),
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
          <BookingSteps current={3} />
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
              <dd className="text-right font-mono text-[12px] tabular-nums text-ink">{formatDateLong(date, lang)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{t('booking.time')}</dt>
              <dd className="font-mono text-[12px] tabular-nums text-ink">{formatTime(booking.time, lang)} WIB</dd>
            </div>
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
                <dd className="text-right text-[12px] text-ink">{ageDetail(booking.dob)}</dd>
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
