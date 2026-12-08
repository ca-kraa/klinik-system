import { Fragment, useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { Eye, Lock, Printer, X } from 'lucide-react';
import { confidentialPrint, printDocument } from '../../../lib/print';
import { $settings } from '../../../stores/settings';
import { openBodyPdf } from '../../../lib/htmlPdf';
import { pushToast } from '../../ui/react/Toast';
import {
  buildVisitRecordBody,
  visitSections,
  type RecordSection,
} from '../../../lib/medicalRecordDoc';
import type { MedicalRecord } from '../../../stores/clinic';
import { DOCTOR, type Booking, type PastVisit } from '../../../stores/seed';

interface VisitRecordModalProps {
  open: boolean;
  onClose: () => void;
  booking: Booking;
  visit: PastVisit;
  record?: MedicalRecord;
}

function RecordsTable({ sections }: { sections: RecordSection[] }) {
  return (
    <table className="w-full border-collapse text-left text-[12px]">
      <tbody>
        {sections.map((section) => (
          <Fragment key={section.title}>
            <tr>
              <th
                colSpan={2}
                className="border border-border bg-surface-alt px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted"
              >
                {section.title}
              </th>
            </tr>
            {section.rows.map(([label, value]) => (
              <tr key={`${section.title}-${label}`} className="align-top">
                <th className="w-[130px] border border-border bg-surface px-2.5 py-2 text-[11px] font-medium text-muted">
                  {label}
                </th>
                <td className="border border-border px-2.5 py-2 text-[12px] leading-relaxed text-ink">{value}</td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

export default function VisitRecordModal({ open, onClose, booking, visit, record }: VisitRecordModalProps) {
  const settings = useStore($settings);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  const sections: RecordSection[] = visitSections(record, visit);

  const buildBody = () => buildVisitRecordBody(booking, visit, record);

  const print = () => {
    const { styles, mark } = confidentialPrint(settings.confidentialPrint !== false);
    const ok = printDocument(
      `${booking.name} - Rekam Medis`,
      `${buildBody()}${mark}`,
      styles,
      onClose,
    );
    pushToast(
      ok
        ? 'Rekam medis dikirim ke dialog cetak. Jendela cetak menutup otomatis setelah selesai.'
        : 'Izinkan pop-up di browser ini untuk mencetak rekam medis.',
      ok ? 'success' : 'warning',
    );
  };

  const view = async () => {
    pushToast('Menyiapkan PDF rekam medis…', 'info');
    const result = await openBodyPdf(
      `${booking.name} - Rekam Medis`,
      buildBody(),
      `${booking.name}-Rekam-Medis-${booking.rm ?? booking.code}`,
    );
    pushToast(
      result === 'opened'
        ? 'PDF rekam medis dibuka di tab baru (read-only + watermark RAHASIA).'
        : result === 'downloaded'
          ? 'Pop-up diblokir. PDF rekam medis (read-only + RAHASIA) diunduh.'
          : 'PDF rekam medis gagal dibuat. Coba lagi.',
      result === 'failed' ? 'error' : result === 'downloaded' ? 'warning' : 'info',
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="anim-fade absolute inset-0 bg-ink/30" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Rekam medis kunjungan"
        className="anim-scale relative flex max-h-[88vh] w-full max-w-[720px] flex-col rounded-md border border-border bg-surface shadow-hairline"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Rekam medis kunjungan
              <span
                className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9px] tracking-[0.08em] text-brand"
                title="Dokumen RAHASIA dan read-only: tidak bisa diedit, dianotasi, atau diisi."
              >
                <Lock size={9} strokeWidth={2} aria-hidden="true" />
                RAHASIA · READ-ONLY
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

          {record ? (
            <div className="mt-3">
              <RecordsTable sections={sections} />
            </div>
          ) : (
            <div className="mt-3">
              <RecordsTable sections={sections} />
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Arsip ini berasal dari data kunjungan lama; formulir rekam medis lengkap belum tersimpan.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-4">
          <p className="flex items-center gap-1.5 text-[10px] leading-relaxed text-muted">
            <Lock size={10} strokeWidth={2} aria-hidden="true" className="shrink-0" />
            PDF read-only + watermark RAHASIA. Tidak bisa diedit atau dianotasi.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={view}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Eye size={13} strokeWidth={1.8} aria-hidden="true" />
              Lihat
            </button>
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
      </div>
    </div>
  );
}
