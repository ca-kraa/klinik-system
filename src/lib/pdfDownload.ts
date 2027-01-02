import { apiFetch } from './api.ts';
import { isDesktopApp } from './platform.ts';

export type PdfResult = 'downloaded' | 'failed';

export interface PdfDownloadDetail {
  ok: boolean;
  status?: number;
  code?: string;
  message?: string;
  path?: string;
}

const filenameFromDisposition = (header: string | null): string | null => {
  if (!header) return null;
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8) {
    try {
      return decodeURIComponent(utf8);
    } catch {
      
    }
  }
  const plain = header.match(/filename="?([^";]+)"?/i)?.[1];
  return plain ? plain.trim() : null;
};

const parseErrorBody = async (
  response: Response,
): Promise<{ code?: string; message?: string }> => {
  try {
    const raw = await response.text();
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      const error = parsed?.error ?? parsed;
      return {
        code: typeof error?.code === 'string' ? error.code : undefined,
        message: typeof error?.message === 'string' ? error.message : undefined,
      };
    } catch {
      return { message: raw.slice(0, 200) };
    }
  } catch {
    return {};
  }
};


export const downloadPdfDetailed = async (
  url: string,
  fallbackFilename: string,
): Promise<PdfDownloadDetail> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, code: 'no_dom', message: 'Unduhan hanya tersedia di browser.' };
  }
  try {
    const response = await apiFetch(url, { headers: { Accept: 'application/pdf' } });
    if (!response.ok) {
      const detail = await parseErrorBody(response);
      const code = detail.code || `http_${response.status}`;
      const message =
        detail.message || response.statusText || `Server mengembalikan HTTP ${response.status}.`;
      console.error('[pdf] unduhan gagal', {
        url,
        status: response.status,
        code,
        message,
      });
      return { ok: false, status: response.status, code, message };
    }
    const blob = await response.blob();
    if (!blob.size) {
      console.error('[pdf] respons PDF kosong', { url, status: response.status });
      return { ok: false, status: response.status, code: 'empty_file', message: 'File PDF kosong.' };
    }
    const filename =
      filenameFromDisposition(response.headers.get('Content-Disposition')) || fallbackFilename;
    const finalFilename = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;

    // Di aplikasi desktop Tauri, simpan lewat dialog sistem agar WebView2 tidak memblokir unduhan.
    if (isDesktopApp()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
        const savedPath = await invoke<string | null>('save_pdf_file', {
          suggestedName: finalFilename,
          bytes,
        });
        if (!savedPath) {
          return { ok: false, status: response.status, code: 'cancelled', message: 'Penyimpanan dibatalkan.' };
        }
        console.info('[pdf] tersimpan', { url, path: savedPath });
        return { ok: true, status: response.status, path: savedPath };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error ?? '');
        console.error('[pdf] gagal menyimpan di desktop', { url, message, error });
        return { ok: false, status: response.status, code: 'desktop_save_failed', message };
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = finalFilename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5_000);
    return { ok: true, status: response.status };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? '');
    console.error('[pdf] error saat mengunduh', { url, message, error });
    return { ok: false, code: 'network_error', message };
  }
};


export const downloadPdfFromEndpoint = async (
  url: string,
  fallbackFilename: string,
): Promise<PdfResult> => {
  const result = await downloadPdfDetailed(url, fallbackFilename);
  return result.ok ? 'downloaded' : 'failed';
};
