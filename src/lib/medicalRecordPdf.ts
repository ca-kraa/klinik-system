import { downloadPdfFromEndpoint, type PdfResult } from './pdfDownload.ts';
import { recordPdfFilename } from './pdfFilename.ts';
import type { MedicalRecord } from '../stores/clinic.ts';
import type { Booking, PastVisit } from '../stores/seed.ts';
import type { PdfOptions } from './print.ts';

export type { PdfResult };
export { recordPdfFilename };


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
