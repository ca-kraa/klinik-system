import { buildVisitRecordBody } from './medicalRecordDoc';
import { downloadBodyPdf, recordPdfFilename, type PdfOptions, type PdfResult } from './htmlPdf';
import type { MedicalRecord } from '../stores/clinic';
import type { Booking, PastVisit } from '../stores/seed';

export type { PdfResult };
export { recordPdfFilename };

/**
 * Unduh rekam medis sebagai PDF. Sumber layout tunggal adalah template HTML
 * yang juga dipakai untuk pratinjau dan cetak (`buildVisitRecordBody`), lalu
 * html2canvas + jsPDF memotret render tersebut. Tidak ada template PDF kedua.
 */
export const downloadMedicalRecordPdf = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  filename: string,
  options: PdfOptions = {},
): Promise<PdfResult> =>
  downloadBodyPdf(
    `${booking.name} - Rekam Medis`,
    buildVisitRecordBody(booking, visit, record),
    filename,
    options,
  );
