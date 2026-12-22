import { downloadPdfDetailed, type PdfResult } from './pdfDownload.ts';

export const kartuStokFilename = (name: string, isoDate: string): string => {
  const clean = String(name ?? '')
    .replace(/[\\/:*?"<>|]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'Obat';
  const stamp = String(isoDate ?? '').replace(/\D/g, '').slice(0, 8);
  return `Kartu-Stok-${clean}-${stamp}.pdf`;
};

export const downloadKartuStokPdf = async (
  name: string,
  filename: string,
  range?: { from?: string; to?: string },
  lang: 'id' | 'en' = 'id',
): Promise<PdfResult> => {
  const params = new URLSearchParams();
  if (range?.from) params.set('from', range.from);
  if (range?.to) params.set('to', range.to);
  if (lang === 'en') params.set('lang', 'en');
  const query = params.toString();
  const result = await downloadPdfDetailed(
    `/api/pdf/kartu-stok/${encodeURIComponent(name)}${query ? `?${query}` : ''}`,
    filename,
  );
  return result.ok ? 'downloaded' : 'failed';
};
