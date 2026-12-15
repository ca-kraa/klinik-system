import { downloadPdfFromEndpoint, type PdfResult } from './pdfDownload.ts';

export type ReceiptPdfResult = PdfResult;
export { buildReceiptBody, buildReceiptDocumentHtml, receiptStyles, type ReceiptPdfData } from './receiptDoc.ts';

/** Unduh nota pembayaran dari endpoint server (PDF vector + izin read-only). */
export const downloadReceiptPdf = async (
  invoiceId: string,
  filename: string,
): Promise<ReceiptPdfResult> =>
  downloadPdfFromEndpoint(
    `/api/pdf/nota/${encodeURIComponent(invoiceId)}`,
    filename,
  );
