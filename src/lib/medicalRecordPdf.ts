import { buildMedicalRecordHtml } from './medicalRecordPrint';
import { downloadBlob, recordPdfFilename, waitForImages, type PdfOptions, type PdfResult } from './htmlPdf';
import type { MedicalRecord } from '../stores/clinic';
import type { Booking, PastVisit } from '../stores/seed';

export type { PdfResult };
export { recordPdfFilename };

const RENDER_SCALE = 3;
const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const RENDER_WIDTH_PX = 794;
const RENDER_HEIGHT_PX = 1123;

const waitForIframe = (frame: HTMLIFrameElement): Promise<void> =>
  new Promise((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true });
  });

/**
 * PDF rekam medis dari template print tunggal: setiap halaman A4 di template
 * dirasterisasi utuh (PNG resolusi tinggi) lalu ditempel ke halaman PDF A4.
 * Tidak ada teks/koordinat manual, sehingga hasilnya identik dengan Cetak dan
 * isi PDF tidak bisa dipilih, disalin, atau diedit.
 */
const renderMedicalRecordBlob = async (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  options: PdfOptions,
): Promise<Blob | null> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const html = await buildMedicalRecordHtml(booking, visit, record, options);
  if (!html) return null;

  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = [
    'position:fixed',
    'top:0',
    'left:-10000px',
    `width:${RENDER_WIDTH_PX}px`,
    `height:${RENDER_HEIGHT_PX}px`,
    'border:0',
    'opacity:0',
    'pointer-events:none',
  ].join(';');

  const loaded = waitForIframe(frame);
  frame.srcdoc = html;
  document.body.appendChild(frame);

  try {
    await loaded;
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc?.body) return null;

    try {
      await win.document.fonts?.ready;
    } catch {
      // Font sistem tetap dirender walau fonts.ready tidak tersedia.
    }
    await waitForImages(doc);
    await new Promise<void>((resolve) =>
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())),
    );
    await new Promise((resolve) => window.setTimeout(resolve, 100));

    const pages = Array.from(doc.querySelectorAll<HTMLElement>('.doc-page'));
    if (pages.length === 0) return null;

    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ]);

    // Hanya izin cetak: menyalin, mengubah, menganotasi, dan merakit ulang
    // halaman ditolak oleh pembaca PDF. File terbuka tanpa password.
    const pdf = new jsPDF({
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait',
      compress: true,
      encryption: {
        userPassword: '',
        ownerPassword: `clinic-doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        userPermissions: ['print'],
      },
    });
    pdf.setProperties({
      title: options.title ?? `${booking.name} - Rekam Medis`,
      subject: options.footerNote ?? 'Dokumen klinik read-only',
      author: options.footer ?? 'Klinik',
      creator: 'Klinik Sistem',
      keywords: 'read-only, flattened, rekam medis',
    });

    for (let index = 0; index < pages.length; index += 1) {
      const page = pages[index];
      const rect = page.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const canvas = await html2canvas(page, {
        scale: RENDER_SCALE,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width,
        height,
        windowWidth: RENDER_WIDTH_PX,
        windowHeight: RENDER_HEIGHT_PX,
        scrollX: 0,
        scrollY: 0,
      });
      if (index > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, PAGE_WIDTH_MM, PAGE_HEIGHT_MM);
    }

    return pdf.output('blob');
  } catch {
    return null;
  } finally {
    frame.remove();
  }
};

/** Unduh rekam medis sebagai PDF hasil rasterisasi template print yang sama. */
export const downloadMedicalRecordPdf = async (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  filename: string,
  options: PdfOptions = {},
): Promise<PdfResult> => {
  const blob = await renderMedicalRecordBlob(booking, visit, record, {
    title: `${booking.name} - Rekam Medis`,
    ...options,
  });
  if (!blob) return 'failed';
  downloadBlob(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
  return 'downloaded';
};
