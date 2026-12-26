import { Download, Printer, X } from 'lucide-react';
import Modal from '../../ui/react/Modal';
import { pushToast } from '../../ui/react/Toast';
import {
  $medicalRecords,
  findPatientByRm,
  type MedicalRecord,
} from '../../../stores/clinic';
import type { Booking, PastVisit } from '../../../stores/seed';
import { buildMedicalRecordDocumentHtml } from '../../../lib/medicalRecordDoc';
import { printMedicalRecord } from '../../../lib/medicalRecordPrint';
import { downloadMedicalRecordPdf, recordPdfFilename } from '../../../lib/medicalRecordPdf';
import { useStore } from '@nanostores/react';
import { useI18n } from '../../../lib/i18n';
import RecordPreviewFrame from './RecordPreviewFrame';
import { clinicalPhotoItems } from '../../../lib/clinicalPhotos';
import { isDesktopApp } from '../../../lib/platform';

interface Props {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  visit: PastVisit;
  record?: MedicalRecord;
  canPrint?: boolean;
}

/**
 * Pratinjau rekam medis read-only dengan tata letak yang sama seperti halaman
 * dokter: dokumen HTML/CSS yang sama untuk pratinjau, cetak, dan Unduh PDF.
 */
export default function RecordDocumentModal({
  open,
  onClose,
  booking,
  visit,
  record,
  canPrint = true,
}: Props) {
  const { t } = useI18n();
  const medicalRecords = useStore($medicalRecords);
  const liveRecord = record ?? (visit.code ? medicalRecords[visit.code] : undefined);
  if (!open) return null;
  const title = `${booking.name} - ${t('record.docTitle')}`;
  const html = buildMedicalRecordDocumentHtml(booking, visit, liveRecord, {
    patient: booking.rm ? findPatientByRm(booking.rm) : undefined,
    title,
  });

  const print = async () => {
    const ok = await printMedicalRecord(booking, visit, liveRecord, {
      footer: booking.rm ?? booking.code,
      footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
    });
    pushToast(
      ok
        ? t('record.sentPrint')
        : t('record.allowPopup'),
      ok ? 'success' : 'warning',
    );
  };

  const download = async () => {
    pushToast(t('record.preparingPdf'), 'info');
    const result = await downloadMedicalRecordPdf(
      booking,
      visit,
      liveRecord,
      recordPdfFilename(booking.rm ?? booking.code, booking.name),
      {
        footer: booking.rm ?? booking.code,
        footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
      },
    );
    pushToast(
      result === 'downloaded'
        ? t('record.pdfDownloaded')
        : t('record.pdfFailed'),
      result === 'failed' ? 'error' : 'success',
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="record-viewer-title"
      zClass="z-[85]"
      panelClassName="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-[900px] flex-col overflow-hidden rounded-md border border-border bg-surface shadow-hairline"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            {visit.date || booking.date || t('record.fallback')}
          </p>
          <h2 id="record-viewer-title" className="mt-0.5 text-[14px] font-semibold text-ink">
            {t('record.viewTitle')} · {booking.name}
          </h2>
          <p className="mt-0.5 break-words text-[11px] text-muted">
            {visit.diagnosis || t('record.visitSummary')} · {booking.rm ?? booking.code}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canPrint ? (
            <>
              <button type="button" onClick={() => void print()} className="btn btn-secondary btn-sm">
                <Printer size={13} strokeWidth={1.8} aria-hidden="true" />
                {t('record.print')}
              </button>
              {typeof window !== 'undefined' && isDesktopApp() && (
                <button type="button" onClick={() => void download()} className="btn btn-primary btn-sm">
                  <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                  {t('record.downloadPdf')}
                </button>
              )}
            </>
          ) : (
            <span className="rounded-sm border border-border bg-surface-alt px-2 py-1 text-[10.5px] text-muted">
              {t('pharmacy.recordReadOnly')}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('record.closePreview')}
            className="flex h-8 w-8 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink"
          >
            <X size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="scroll-slim flex-1 overflow-auto bg-bg p-3 sm:p-4">
        <RecordPreviewFrame
          title={t('record.previewTitle')}
          html={html}
          photos={clinicalPhotoItems(liveRecord)}
          className="mx-auto block w-full max-w-[794px] rounded-sm border border-border bg-white"
          style={{ aspectRatio: '210 / 297', minHeight: 480 }}
        />
      </div>
    </Modal>
  );
}
