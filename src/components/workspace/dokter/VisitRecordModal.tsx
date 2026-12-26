import { Eye, Lock, Printer, X } from 'lucide-react';
import Modal from '../../ui/react/Modal';
import { printMedicalRecord } from '../../../lib/medicalRecordPrint';
import { useI18n } from '../../../lib/i18n';
import { downloadMedicalRecordPdf, recordPdfFilename } from '../../../lib/medicalRecordPdf';
import { pushToast } from '../../ui/react/Toast';
import { buildMedicalRecordDocumentHtml } from '../../../lib/medicalRecordDoc';
import { findPatientByRm, type MedicalRecord } from '../../../stores/clinic';
import { DOCTOR, type Booking, type PastVisit } from '../../../stores/seed';
import RecordPreviewFrame from './RecordPreviewFrame';
import { clinicalPhotoItems } from '../../../lib/clinicalPhotos';
import { isDesktopApp } from '../../../lib/platform';

interface VisitRecordModalProps {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  visit: PastVisit;
  record?: MedicalRecord;
}

export default function VisitRecordModal({ open, onClose, booking, visit, record }: VisitRecordModalProps) {
  const { t } = useI18n();

  const previewHtml = buildMedicalRecordDocumentHtml(booking, visit, record, {
    patient: booking.rm ? findPatientByRm(booking.rm) : undefined,
    title: `${booking.name} - Rekam Medis`,
  });

  const print = async () => {
    const ok = await printMedicalRecord(booking, visit, record, {
      footer: booking.rm ?? booking.code,
      footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
    });
    pushToast(
      ok
        ? 'Rekam medis dikirim ke dialog cetak. Jendela cetak menutup otomatis setelah selesai.'
        : 'Izinkan pop-up di browser ini untuk mencetak rekam medis.',
      ok ? 'success' : 'warning',
    );
    if (ok) onClose();
  };

  const view = async () => {
    pushToast('Menyiapkan PDF rekam medis…', 'info');
    const result = await downloadMedicalRecordPdf(
      booking,
      visit,
      record,
      recordPdfFilename(booking.rm ?? booking.code, booking.name),
      {
        footer: booking.rm ?? booking.code,
        footerNote: 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
      },
    );
    pushToast(
      result === 'downloaded' ? t('rm.pdfDownloaded') : t('rm.pdfFailed'),
      result === 'failed' ? 'error' : 'success',
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      label="Rekam medis kunjungan"
      zClass="z-[60]"
      panelClassName="flex max-h-[88vh] w-full max-w-[720px] flex-col rounded-md border border-border bg-surface shadow-hairline"
    >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Rekam medis kunjungan
              <span
                className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9px] tracking-[0.08em] text-brand"
                title={t('rm.readonlyNote')}
              >
                <Lock size={9} strokeWidth={2} aria-hidden="true" />
                {t('rm.readonly')}
              </span>
            </p>
            <h2 className="mt-0.5 text-[16px] font-semibold text-ink">{booking.name}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted">
              <span>{visit.code ?? booking.code}</span>
              <span aria-hidden="true">·</span>
              <span>{booking.rm ?? '—'}</span>
              <span aria-hidden="true">·</span>
              <span>{visit.date}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={print}
            aria-label="Cetak rekam medis"
            title="Cetak rekam medis"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <Printer size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rekam medis"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted hover:bg-surface-alt hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <X size={14} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        <div className="scroll-slim flex-1 overflow-y-auto px-5 py-4">
          <div className="grid gap-x-4 gap-y-1 rounded-sm border border-border bg-surface-alt p-3 text-[11px] sm:grid-cols-2">
            <p className="text-muted">
              Pasien <span className="text-ink">{booking.name}</span>
            </p>
            <p className="text-muted">
              No. RM <span className="font-mono tabular-nums text-ink">{booking.rm ?? '—'}</span>
            </p>
            <p className="text-muted">
              No. HP <span className="font-mono tabular-nums text-ink">{booking.phone}</span>
            </p>
            <p className="text-muted">
              Dokter <span className="text-ink">{DOCTOR.name}</span>
            </p>
          </div>

          <RecordPreviewFrame
            title="Pratinjau rekam medis"
            html={previewHtml}
            photos={clinicalPhotoItems(record)}
            className="mt-3 h-[60vh] w-full rounded-sm border border-border bg-white"
          />
          {!record && (
            <p className="mt-2 text-[11px] leading-relaxed text-muted">
              Arsip ini berasal dari data kunjungan lama; formulir rekam medis lengkap belum tersimpan.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-4">
          <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-muted">
            <Lock size={10} strokeWidth={2} aria-hidden="true" className="shrink-0" />
            {t('rm.readonlyNote')}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              Tutup
            </button>
            {typeof window !== 'undefined' && isDesktopApp() && (
              <button
                type="button"
                onClick={view}
                className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                <Eye size={13} strokeWidth={1.8} aria-hidden="true" />
                Lihat
              </button>
            )}
            <button
              type="button"
              onClick={print}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Printer size={13} strokeWidth={1.8} aria-hidden="true" />
              Cetak Rekam Medis
            </button>
          </div>
        </div>
    </Modal>
  );
}
