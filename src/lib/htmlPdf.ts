import { buildDocumentHtml } from './print';

export type PdfResult = 'downloaded' | 'failed';

const A4_RATIO = 297 / 210;
const RENDER_WIDTH_PX = 794; // 210 mm pada 96 dpi
const PDF_WIDTH_MM = 210;
// 2,5x ≈ 240 dpi: seluruh dokumen (termasuk teks, logo, cap, dan SVG peta
// tubuh) dirasterisasi menjadi gambar sehingga isi PDF tidak bisa dipilih,
// disalin, atau diedit di aplikasi PDF.
const RENDER_SCALE = 2.5;
const JPEG_QUALITY = 0.82;

const safeName = (value: string): string =>
  value.replace(/[\\/:*?"<>|]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'dokumen';

/** Nama file unduhan: Rekam-Medis_[NoRM]_[NamaPasien].pdf */
export const recordPdfFilename = (rm: string | undefined, name: string): string =>
  `Rekam-Medis_${safeName(rm || 'Tanpa-RM')}_${safeName(name)}.pdf`;

/**
 * html2canvas sering menggambar SVG inline sebagai kotak kosong. SVG diubah
 * menjadi data URL <img> agar logo, peta tubuh, dan tanda tangan tetap utuh.
 */
export const inlineSvgImages = (html: string): string =>
  html.replace(/<svg\b[\s\S]*?<\/svg>/gi, (svg) => {
    try {
      const width = svg.match(/\bwidth=["']([^"']+)["']/i)?.[1] ?? '';
      const height = svg.match(/\bheight=["']([^"']+)["']/i)?.[1] ?? '';
      const klass = svg.match(/\bclass=["']([^"']+)["']/i)?.[1] ?? '';
      const source = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
      const encoded = btoa(unescape(encodeURIComponent(source)));
      const size = [width && `width:${width}`, height && `height:${height}`]
        .filter(Boolean)
        .join(';');
      return `<img alt="" src="data:image/svg+xml;base64,${encoded}"${klass ? ` class="${klass}"` : ''}${size ? ` style="${size}"` : ''} />`;
    } catch {
      return svg;
    }
  });

export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
};

export const waitForImages = async (doc: Document): Promise<void> => {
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
  /** Judul untuk metadata PDF (opsional). */
  title?: string;
  /** Penanda tambahan pada nomor halaman, mis. `RM RM-081226-001`. */
  footer?: string;
  /** Teks catatan kecil yang diulang pada setiap halaman. */
  footerNote?: string;
  /** Gaya tambahan untuk dokumen (mis. nota pembayaran). */
  extraStyles?: string;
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
  frame.srcdoc = inlineSvgImages(html);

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
    // Footer dokumen digambar ulang oleh jsPDF di setiap halaman; elemen HTML-nya
    // dilepas agar halaman terakhir tidak memuat footer ganda.
    doc.querySelectorAll('.doc-foot').forEach((element) => element.remove());
    // Beri waktu dua frame agar font/layout/Gambar selesai sebelum dipotret.
    await new Promise((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve(null))));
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

    // Izin dikunci: PDF hanya boleh dicetak. Menyalin, mengubah, menganotasi,
    // atau merakit ulang halaman ditolak oleh pembaca PDF. File tetap terbuka
    // tanpa password karena userPassword kosong.
    const pdf = new jsPDF({
      unit: 'mm',
      format: 'a4',
      compress: true,
      encryption: {
        userPassword: '',
        ownerPassword: `clinic-doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        userPermissions: ['print'],
      },
    });
    pdf.setProperties({
      title: options.title ?? 'Dokumen Klinik',
      subject: options.footerNote ?? 'Dokumen klinik read-only',
      author: options.footer ?? 'Klinik',
      creator: 'Klinik Sistem',
      keywords: 'read-only, flattened, klinik',
    });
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

    // Nomor halaman beserta No. RM dan catatan kerahasiaan, diulang tiap halaman.
    const totalPages = pdf.getNumberOfPages();
    const note = options.footerNote?.trim();
    for (let index = 1; index <= totalPages; index += 1) {
      pdf.setPage(index);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor('#6E5D4F');
      const parts = [`Halaman ${index} dari ${totalPages}`];
      if (options.footer) parts.push(options.footer);
      if (note) parts.push(note);
      pdf.text(parts.join(' · '), PDF_WIDTH_MM / 2, 290, { align: 'center' });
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
): Promise<Blob | null> =>
  htmlToPdfBlob(buildDocumentHtml(title, bodyHtml, options.extraStyles ?? ''), {
    title,
    ...options,
  });

/** Unduh PDF dokumen langsung ke perangkat — tanpa tab baru dan tanpa preview. */
export const downloadBodyPdf = async (
  title: string,
  bodyHtml: string,
  filename: string,
  options: PdfOptions = {},
): Promise<PdfResult> => {
  const blob = await bodyToPdfBlob(title, bodyHtml, { title, ...options });
  if (!blob) return 'failed';
  downloadBlob(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
  return 'downloaded';
};
