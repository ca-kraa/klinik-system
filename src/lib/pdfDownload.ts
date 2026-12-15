import { apiFetch } from './api.ts';

export type PdfResult = 'downloaded' | 'failed';

const filenameFromDisposition = (header: string | null): string | null => {
  if (!header) return null;
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8) {
    try {
      return decodeURIComponent(utf8);
    } catch {
      // Pakai fallback berikutnya.
    }
  }
  const plain = header.match(/filename="?([^";]+)"?/i)?.[1];
  return plain ? plain.trim() : null;
};

/** Ambil PDF dari endpoint server dan simpan sebagai file unduhan. */
export const downloadPdfFromEndpoint = async (
  url: string,
  fallbackFilename: string,
): Promise<PdfResult> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'failed';
  try {
    const response = await apiFetch(url, { headers: { Accept: 'application/pdf' } });
    if (!response.ok) return 'failed';
    const blob = await response.blob();
    if (!blob.size) return 'failed';
    const filename =
      filenameFromDisposition(response.headers.get('Content-Disposition')) || fallbackFilename;
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
};
