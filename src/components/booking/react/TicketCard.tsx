import { useEffect, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArrowRight, CalendarClock, CheckCircle2, Download, Printer } from 'lucide-react';
import { jsPDF } from 'jspdf';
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

export default function TicketCard() {
  const { lang, t } = useI18n();
  const bookings = useStore($bookings);
  const [code, setCode] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [screenshotDone, setScreenshotDone] = useState(false);
  const [downloadDone, setDownloadDone] = useState(false);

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
          <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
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
            <div className="space-y-2">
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

  const downloadPdf = async () => {
    if (downloading) return;
    setDownloading(true);
    setPdfError('');
    try {
      // Kompresi wajib: tanpa ini QR PNG membuat file >500 KB dan viewer
      // lambat merender teks saat di-zoom. Izin hanya cetak: dokumen tidak bisa
      // diubah, dianotasi, atau ditambahi teks.
      const doc = new jsPDF({
        unit: 'mm',
        format: 'a5',
        compress: true,
        encryption: {
          userPassword: '',
          ownerPassword: `owner-${booking.code}-${Date.now()}`,
          userPermissions: ['print'],
        },
      });
      const width = doc.internal.pageSize.getWidth();
      const margin = 14;
      let y = 18;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor('#6B4C35');
      doc.text(CLINIC.name.toUpperCase(), margin, y);
      y += 6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor('#4A453B');
      doc.text(doc.splitTextToSize(CLINIC.address, width - margin * 2), margin, y);
      y += 10;

      doc.setDrawColor('#D6D1C6');
      doc.line(margin, y, width - margin, y);
      y += 7;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor('#1F1D1A');
      doc.text(t('booking.ticketEyebrow'), margin, y);
      y += 8;
      doc.setFont('courier', 'bold');
      doc.setFontSize(20);
      doc.text(booking.code, margin, y);
      y += 9;

      const rows: Array<[string, string]> = [
        [t('booking.date'), formatDateLong(date, lang)],
        [t('booking.time'), `${formatTime(booking.time, lang)} WIB`],
        [t('booking.doctor'), DOCTOR.name],
        [t('booking.visit'), t(categoryKey(booking.category))],
        [t('status.patient'), booking.name],
        [t('booking.rm'), booking.rm ?? '—'],
      ];
      doc.setFontSize(9.5);
      rows.forEach(([label, value]) => {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor('#6E6A63');
        doc.text(label, margin, y);
        doc.setTextColor('#1F1D1A');
        const lines = doc.splitTextToSize(value, width - margin - 48);
        doc.text(lines, width - margin, y, { align: 'right' });
        y += 6 + (lines.length - 1) * 4.5;
      });

      y += 3;
      doc.setDrawColor('#D6D1C6');
      doc.line(margin, y, width - margin, y);
      y += 6;

      const qrData = await QRCode.toDataURL(qrPayload, {
        margin: 1,
        width: 420,
        errorCorrectionLevel: 'Q',
        color: { dark: '#1F1D1A', light: '#FFFFFF' },
      });
      doc.addImage(qrData, 'PNG', margin, y, 36, 36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor('#1F1D1A');
      doc.text(t('booking.bringProof'), margin + 42, y + 6, {
        maxWidth: width - margin * 2 - 42,
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor('#6E6A63');
      doc.text(t('booking.ticketNote'), margin + 42, y + 22, {
        maxWidth: width - margin * 2 - 42,
      });

      const rescheduleUrl = `${window.location.origin}/booking/reschedule?ticket=${encodeURIComponent(
        booking.publicId ?? booking.code,
      )}`;
      doc.setFontSize(7.5);
      doc.setTextColor('#6E6A63');
      doc.text(doc.splitTextToSize(`Ubah jadwal: ${rescheduleUrl}`, width - margin * 2), margin, y + 42);

      doc.save(`Derma_VE - Tiket ${booking.code}.pdf`);
      setDownloadDone(true);
    } catch {
      setPdfError(t('booking.pdfError'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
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

      <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="anim-scale print-area rounded-md border border-border bg-surface p-5 shadow-hairline">
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{t('booking.ticketEyebrow')}</p>
              <p className="mt-1 font-mono text-[26px] font-semibold tabular-nums leading-none text-ink">{booking.code}</p>
              <p className="mt-1 break-all font-mono text-[10px] text-muted">
                ID tiket: {booking.publicId ?? booking.code}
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
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={finishing}
              onClick={() => {
                setScreenshotDone(false);
                setDownloadDone(false);
                setFinishOpen(true);
              }}
              className="tap flex h-12 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CheckCircle2 size={17} strokeWidth={2} aria-hidden="true" />
              {finishing ? t('booking.finishing') : t('booking.finishVisit')}
            </button>
            <button
              type="button"
              onClick={downloadPdf}
              disabled={downloading || finishing}
              className="tap flex h-12 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Download size={17} strokeWidth={1.8} aria-hidden="true" />
              {downloading ? t('booking.pdfBusy') : t('booking.downloadPdf')}
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={finishing}
              className="tap flex h-11 items-center justify-center gap-2 rounded-sm border border-border bg-surface text-sm font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Printer size={15} strokeWidth={1.8} aria-hidden="true" />
              {t('booking.print')}
            </button>
            {canReschedule ? (
              <a
                href={`/booking/reschedule?ticket=${encodeURIComponent(booking.publicId ?? booking.code)}`}
                className="tap flex h-11 items-center justify-center gap-2 rounded-sm border border-border bg-surface text-sm font-medium text-ink hover:bg-sand"
              >
                <CalendarClock size={15} strokeWidth={1.8} aria-hidden="true" />
                {t('booking.reschedule')}
              </a>
            ) : (
              <span
                title={alreadyRescheduled ? t('booking.rescheduleOnce') : undefined}
                className="flex h-11 cursor-not-allowed items-center justify-center gap-2 rounded-sm border border-border bg-surface-alt px-3 text-center text-[12px] font-medium text-muted"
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

      {finishOpen && (
        <div className="no-print fixed inset-0 z-[65] flex items-center justify-center p-4">
          <div
            className="anim-fade absolute inset-0 bg-ink/25"
            onClick={() => setFinishOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="finish-title"
            className="anim-scale relative max-h-[calc(100dvh-2rem)] w-full max-w-[420px] overflow-y-auto rounded-md border border-border bg-surface p-5 shadow-hairline"
          >
            <h2 id="finish-title" className="text-[17px] font-semibold text-ink">
              {t('booking.finishTitle')}
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">{t('booking.finishHint')}</p>

            <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-sm border border-border p-3 text-[12px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={screenshotDone}
                onChange={(event) => setScreenshotDone(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
              />
              {t('booking.finishScreenshot')}
            </label>
            <label className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-sm border border-border p-3 text-[12px] leading-relaxed text-ink">
              <input
                type="checkbox"
                checked={downloadDone}
                onChange={(event) => setDownloadDone(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
              />
              {t('booking.finishDownloaded')}
            </label>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setFinishOpen(false)}
                className="tap h-11 flex-1 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand"
              >
                {t('booking.cancel')}
              </button>
              <button
                type="button"
                onClick={downloadPdf}
                disabled={downloading}
                className="tap h-11 flex-1 rounded-sm border border-border bg-surface px-3 text-sm font-medium text-ink hover:bg-sand disabled:opacity-60"
              >
                {downloading ? t('booking.pdfBusy') : t('booking.downloadPdf')}
              </button>
              <button
                type="button"
                disabled={!screenshotDone || !downloadDone}
                onClick={() => {
                  setFinishing(true);
                  window.setTimeout(() => {
                    window.location.href = '/';
                  }, 350);
                }}
                className="tap h-11 flex-1 rounded-sm border border-brand bg-brand px-3 text-sm font-medium text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {finishing ? t('booking.finishing') : t('booking.finishConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
