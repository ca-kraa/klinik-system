import {
  downloadPdfDetailed,
  type PdfDownloadDetail,
  type PdfResult,
} from './pdfDownload.ts';

export type ReceiptPdfResult = PdfResult;
export type ReceiptPdfDetail = PdfDownloadDetail;
export { buildReceiptBody, buildReceiptDocumentHtml, receiptStyles, type ReceiptPdfData } from './receiptDoc.ts';


export const downloadReceiptPdfDetailed = (
  invoiceId: string,
  filename: string,
): Promise<ReceiptPdfDetail> =>
  downloadPdfDetailed(`/api/pdf/nota/${encodeURIComponent(invoiceId)}`, filename);


export const downloadReceiptPdf = async (
  invoiceId: string,
  filename: string,
): Promise<ReceiptPdfResult> => {
  const result = await downloadReceiptPdfDetailed(invoiceId, filename);
  return result.ok ? 'downloaded' : 'failed';
};
