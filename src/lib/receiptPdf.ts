import {
  downloadPdfDetailed,
  type PdfDownloadDetail,
  type PdfResult,
} from './pdfDownload.ts';

export type ReceiptPdfResult = PdfResult;
export type ReceiptPdfDetail = PdfDownloadDetail;
export { buildReceiptBody, buildReceiptDocumentHtml, receiptStyles, type ReceiptPdfData } from './receiptDoc.ts';

/** Unduh nota beserta detail error (status, kode, pesan server) untuk debugging. */
export const downloadReceiptPdfDetailed = (
  invoiceId: string,
  filename: string,
): Promise<ReceiptPdfDetail> =>
  downloadPdfDetailed(`/api/pdf/nota/${encodeURIComponent(invoiceId)}`, filename);

/** Unduh nota pembayaran dari endpoint server (PDF vector + izin read-only). */
export const downloadReceiptPdf = async (
  invoiceId: string,
  filename: string,
): Promise<ReceiptPdfResult> => {
  const result = await downloadReceiptPdfDetailed(invoiceId, filename);
  return result.ok ? 'downloaded' : 'failed';
};
