import { buildMedicalRecordDocumentHtml } from './medicalRecordDoc.ts';
import { findPatientByRm, type MedicalRecord } from '../stores/clinic.ts';
import type { Booking, PastVisit } from '../stores/seed.ts';
import { closeAfterPrint, type PdfOptions } from './print.ts';

const waitForImages = async (doc: Document): Promise<void> => {
  await Promise.all(
    Array.from(doc.images).map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }
          image.addEventListener('load', () => resolve(), { once: true });
          image.addEventListener('error', () => resolve(), { once: true });
        }),
    ),
  );
  await Promise.all(
    Array.from(doc.images).map(async (image) => {
      try {
        await image.decode?.();
      } catch {
        // Gambar gagal didekode; cetak sisanya.
      }
    }),
  );
};

/**
 * Cetak rekam medis memakai dokumen HTML/CSS yang sama dengan PDF vector
 * server, sehingga urutan header, tabel, peta lesi SVG, dan tanda tangan sama.
 */
export const printMedicalRecord = async (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  options: PdfOptions = {},
): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  const html = buildMedicalRecordDocumentHtml(booking, visit, record, {
    patient: booking.rm ? findPatientByRm(booking.rm) : undefined,
    title: options.title ?? `${booking.name} - Rekam Medis`,
    footer: options.footer,
    footerNote: options.footerNote,
  });

  const win = window.open('', '_blank', 'width=900,height=820');
  if (!win) return false;
  win.document.title = options.title ?? `${booking.name} - Rekam Medis`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  closeAfterPrint(win);
  try {
    await win.document.fonts?.ready;
  } catch {
    // Lanjutkan dengan font yang tersedia.
  }
  await waitForImages(win.document);
  await new Promise((resolve) => win.setTimeout(resolve, 250));
  try {
    win.print();
  } catch {
    return false;
  }
  return true;
};
