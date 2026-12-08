import { buildDocumentHtml } from './print';

export type PdfResult = 'opened' | 'downloaded' | 'failed';

/** Teks penanda dokumen rahasia yang dicetak ke setiap halaman PDF. */
export const CONFIDENTIAL_MARK = 'RAHASIA';

const A4_RATIO = 297 / 210;
const RENDER_WIDTH_PX = 794; // 210 mm pada 96 dpi
const PDF_WIDTH_MM = 210;
// 1,5x ≈ 144 dpi: teks tetap tajam untuk A4, tapi ukuran file jauh lebih
// kecil daripada render 2x. JPEG 0,8 menghindari file membengkak tanpa
// membuat teks kecil pecah.
const RENDER_SCALE = 1.5;
const JPEG_QUALITY = 0.8;

const safeName = (value: string): string =>
  value.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'dokumen';

const download = (url: string, filename: string): void => {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
};

/**
 * Watermark RAHASIA digambar langsung ke piksel halaman sebelum di-encode,
 * sehingga menjadi bagian dari gambar JPEG — bukan layer/annotation yang bisa
 * dihapus atau diedit di PDF. Tidak ada teks PDF yang bisa dipilih.
 */
const drawConfidentialMark = (
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string,
): void => {
  context.save();
  context.fillStyle = 'rgba(107, 76, 53, 0.13)';
  context.font = '700 44px "Segoe UI", system-ui, -apple-system, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const columns = 2;
  const rows = 4;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = (width / columns) * (column + 0.5);
      const y = (height / rows) * (row + 0.5);
      context.save();
      context.translate(x, y);
      context.rotate((-30 * Math.PI) / 180);
      context.fillText(text, 0, 0);
      context.restore();
    }
  }
  context.restore();
};

const ownerPassword = (): string => {
  const bytes = new Uint8Array(24);
  const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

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
};

export interface PdfOptions {
  /**
   * PDF rekam medis selalu berupa gambar (raster) + terenkripsi dengan izin
   * hanya cetak: tidak ada teks yang bisa dipilih, form field, komentar, atau
   * anotasi untuk diedit di Acrobat/browser.
   */
  confidential?: boolean;
  /** Judul untuk metadata PDF (opsional). */
  title?: string;
}

/**
 * Konversi dokumen HTML (template print yang sudah ada) menjadi PDF A4.
 * HTML dirender di iframe tersembunyi agar CSS-nya terisolasi dari aplikasi,
 * lalu html2canvas memotret hasil render tersebut. Tidak ada layout baru:
 * yang terlihat di HTML itulah yang menjadi PDF.
 */
export const htmlToPdfBlob = async (html: string, options: PdfOptions = {}): Promise<Blob | null> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = [
    'position:fixed',
    'top:0',
    'left:-10000px',
    `width:${RENDER_WIDTH_PX}px`,
    'height:1123px',
    'border:0',
    'opacity:0',
    'pointer-events:none',
  ].join(';');
  frame.srcdoc = html;

  const loaded = new Promise<void>((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true });
  });
  document.body.appendChild(frame);

  try {
    await loaded;
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc?.body) return null;

    try {
      await win.document.fonts?.ready;
    } catch {
    }
    await waitForImages(doc);
    // Beri waktu satu frame agar font/layout selesai sebelum dipotret.
    await new Promise((resolve) => window.setTimeout(resolve, 120));

    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ]);

    const body = doc.body;
    const width = Math.max(1, body.scrollWidth);
    const height = Math.max(1, body.scrollHeight);

    const canvas = await html2canvas(body, {
      scale: RENDER_SCALE,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width,
      height,
      windowWidth: RENDER_WIDTH_PX,
      scrollX: 0,
      scrollY: 0,
    });

    // Titik potong yang aman: jangan memotong baris tabel atau blok signature.
    const breakPoints = Array.from(
      doc.querySelectorAll('tr, .avoid-break, .section-title, .head, .sign, .foot'),
    )
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top + win.scrollY;
      })
      .filter((top) => Number.isFinite(top) && top > 0)
      .sort((a, b) => a - b);

    const pdf = new jsPDF({
      unit: 'mm',
      format: 'a4',
      compress: true,
      // Izin hanya "print": pengguna tidak bisa mengubah, menyalin teks, atau
      // mengisi/menambah anotasi lewat pembaca PDF yang menghormati izin file.
      ...(options.confidential
        ? {
            encryption: {
              userPermissions: ['print'],
              ownerPassword: ownerPassword(),
            },
          }
        : {}),
    });
    if (options.confidential) {
      pdf.setProperties({
        title: options.title || 'Rekam Medis',
        subject: `${CONFIDENTIAL_MARK} — dokumen medis, hanya untuk keperluan klinis`,
        keywords: `${CONFIDENTIAL_MARK}, rekam medis, read-only`,
        creator: 'Rekam Medis Elektronik',
      });
    }
    const scale = canvas.width / width;
    const pageHeightPx = width * A4_RATIO;
    let start = 0;
    let page = 0;

    while (start < height) {
      let end = Math.min(height, start + pageHeightPx);
      if (end < height) {
        let safeBreak = 0;
        for (const point of breakPoints) {
          if (point > start + 120 && point <= end - 8) safeBreak = Math.max(safeBreak, point);
        }
        // Hindari halaman yang terlalu pendek; kalau tidak ada titik aman,
        // potong pada batas halaman.
        if (safeBreak > start + 120) end = safeBreak;
      }
      const sliceHeight = Math.max(1, end - start);
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.max(1, Math.round(sliceHeight * scale));
      const context = slice.getContext('2d');
      if (!context) return null;
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, slice.width, slice.height);
      context.drawImage(
        canvas,
        0,
        Math.round(start * scale),
        canvas.width,
        slice.height,
        0,
        0,
        canvas.width,
        slice.height,
      );
      if (options.confidential) {
        drawConfidentialMark(context, slice.width, slice.height, CONFIDENTIAL_MARK);
      }

      if (page > 0) pdf.addPage();
      // Encode sendiri dengan quality terkontrol; bila canvas diberikan langsung,
      // jsPDF memakai JPEG kualitas 1.0 dan file menjadi besar.
      pdf.addImage(
        slice.toDataURL('image/jpeg', JPEG_QUALITY),
        'JPEG',
        0,
        0,
        PDF_WIDTH_MM,
        (sliceHeight / width) * PDF_WIDTH_MM,
      );
      page += 1;
      start = end;
    }

    return pdf.output('blob');
  } catch {
    return null;
  } finally {
    frame.remove();
  }
};

/** Konversi HTML utuh (body + style) menjadi PDF. */
export const htmlDocumentToPdfBlob = (
  html: string,
  options: PdfOptions = {},
): Promise<Blob | null> => htmlToPdfBlob(html, options);

/** Konversi body HTML memakai stylesheet dokumen standar. */
export const bodyToPdfBlob = (
  title: string,
  bodyHtml: string,
  options: PdfOptions = {},
): Promise<Blob | null> => htmlToPdfBlob(buildDocumentHtml(title, bodyHtml), { title, ...options });

/**
 * Tab kosong dibuka sinkron di dalam gesture klik, lalu diisi PDF setelah
 * konversi selesai. Kalau tab dibuka setelah await, browser memblokirnya
 * sebagai pop-up.
 */
const openResult = (win: Window | null, blob: Blob | null, filename: string): PdfResult => {
  if (!blob) {
    try {
      win?.close();
    } catch {
    }
    return 'failed';
  }
  const url = URL.createObjectURL(blob);
  if (!win || win.closed) {
    download(url, filename);
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'downloaded';
  }
  win.opener = null;
  win.location.href = url;
  win.focus();
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
  return 'opened';
};

/** Buka PDF hasil konversi di tab baru; unduh bila pop-up diblokir. */
export const openHtmlPdf = async (
  html: string,
  filename: string,
  options: PdfOptions = { confidential: true },
): Promise<PdfResult> => {
  const win = window.open('', '_blank');
  const blob = await htmlToPdfBlob(html, { title: filename, ...options });
  return openResult(win, blob, `${safeName(filename)}.pdf`);
};

/** Buka PDF dari body dokumen standar di tab baru. */
export const openBodyPdf = async (
  title: string,
  bodyHtml: string,
  filename: string,
  options: PdfOptions = { confidential: true },
): Promise<PdfResult> => {
  const win = window.open('', '_blank');
  const blob = await bodyToPdfBlob(title, bodyHtml, { title, ...options });
  return openResult(win, blob, `${safeName(filename)}.pdf`);
};
