import { downloadPdfDetailed, downloadPdfFromEndpoint, type PdfResult, type PdfDownloadDetail } from './pdfDownload.ts';
import { recordPdfFilename } from './pdfFilename.ts';
import type { MedicalRecord } from '../stores/clinic.ts';
import type { Booking, PastVisit } from '../stores/seed.ts';
import type { PdfOptions } from './print.ts';

export type { PdfResult };
export { recordPdfFilename };

export const medicalRecordPdfUrl = (visit: PastVisit, booking: Booking): string =>
  `/api/pdf/medical-record/${encodeURIComponent(visit?.code ?? booking.code)}`;

export const downloadMedicalRecordPdf = async (
  booking: Booking,
  visit: PastVisit,
  _record: MedicalRecord | undefined,
  filename?: string,
  _options: PdfOptions = {},
): Promise<PdfResult> => {
  const id = visit?.code ?? booking.code;
  const name = filename ?? recordPdfFilename(booking.rm ?? booking.code, booking.name);
  return downloadPdfFromEndpoint(`/api/pdf/medical-record/${encodeURIComponent(id)}`, name);
};

export const downloadMedicalRecordPdfDetailed = async (
  booking: Booking,
  visit: PastVisit,
  _record: MedicalRecord | undefined,
  filename?: string,
  _options: PdfOptions = {},
): Promise<PdfDownloadDetail> => {
  const id = visit?.code ?? booking.code;
  const name = filename ?? recordPdfFilename(booking.rm ?? booking.code, booking.name);
  return downloadPdfDetailed(`/api/pdf/medical-record/${encodeURIComponent(id)}`, name);
};
