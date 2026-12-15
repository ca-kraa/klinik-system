import { buildVisitRecordBody, medicalRecordStyles } from './medicalRecordDoc';
import { closeAfterPrint, escapeHtml } from './print';
import { inlineSvgImages, waitForImages } from './htmlPdf';
import type { PdfOptions } from './htmlPdf';
import type { MedicalRecord } from '../stores/clinic';
import type { Booking, PastVisit } from '../stores/seed';

const PAGE_STYLES = `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0 !important; padding: 0 !important; background: #fff; }
.clinical-doc { width: 180mm; }
.doc-page {
  width: 210mm;
  height: 297mm;
  padding: 15mm;
  background: #fff;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  break-after: page;
  page-break-after: always;
}
.doc-page:last-child { break-after: auto; page-break-after: auto; }
.page-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 3.5mm;
}
.page-body > * { margin-top: 0 !important; margin-bottom: 0 !important; }
.page-body .section { break-inside: avoid; page-break-inside: avoid; }
.page-footer {
  flex: 0 0 auto;
  margin-top: 3mm;
  padding-top: 1.5mm;
  border-top: 0.6pt solid #E6DDD0;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 4mm;
  font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif;
  font-size: 7.5pt;
  line-height: 1.35;
  color: #6E5D4F;
}
.page-footer span:last-child { flex-shrink: 0; text-align: right; }
@media print {
  .doc-page { box-shadow: none !important; }
  .page-body > * { break-inside: avoid; page-break-inside: avoid; }
}
`;

const footerMetaOf = (footer?: string): string => {
  const raw = String(footer ?? '').trim();
  if (!raw) return '';
  const withoutPrefix = raw.replace(/^RM\s+/i, '').trim();
  if (!withoutPrefix) return '';
  return /^RM\b/i.test(withoutPrefix) ? withoutPrefix : `RM ${withoutPrefix}`;
};

interface PaginatedPage {
  page: HTMLElement;
  body: HTMLElement;
  footer: HTMLElement;
}

const nextFrame = (win: Window): Promise<void> =>
  new Promise((resolve) => {
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()));
  });

const waitForIframe = (frame: HTMLIFrameElement): Promise<void> =>
  new Promise((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true });
  });

/**
 * Susun body template rekam medis menjadi halaman A4 utuh. Header, tabel
 * identitas, tiap section (termasuk peta lesi), dan blok tanda tangan tidak
 * pernah dipotong; section yang lebih tinggi dari satu halaman dipecah per
 * baris tabel dengan judul lanjutan.
 */
const paginateBodyHtml = async (bodyHtml: string, options: PdfOptions): Promise<string | null> => {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = [
    'position:fixed',
    'top:0',
    'left:-10000px',
    'width:210mm',
    'height:297mm',
    'border:0',
    'opacity:0',
    'pointer-events:none',
  ].join(';');

  const loaded = waitForIframe(frame);
  frame.srcdoc = `<!doctype html><html lang="id"><head><meta charset="utf-8" /><style>${PAGE_STYLES}</style></head><body>${inlineSvgImages(bodyHtml)}</body></html>`;
  document.body.appendChild(frame);

  try {
    await loaded;
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc?.body) return null;

    try {
      await win.document.fonts?.ready;
    } catch {
      // Font sistem tetap bisa dirender walau fonts.ready tidak tersedia.
    }
    await waitForImages(doc);
    await nextFrame(win);

    const source = doc.querySelector<HTMLElement>('.clinical-doc');
    if (!source) return null;

    const footEl = source.querySelector<HTMLElement>('.doc-foot');
    const footerNote = String(options.footerNote ?? footEl?.textContent ?? '').trim();
    const footerMeta = footerMetaOf(options.footer);
    const sourceChildren = Array.from(source.children).filter(
      (element) => !element.classList.contains('doc-foot'),
    );

    const createPage = (): PaginatedPage => {
      const page = doc.createElement('div');
      page.className = 'doc-page';
      const body = doc.createElement('div');
      body.className = 'page-body';
      const footer = doc.createElement('div');
      footer.className = 'page-footer';
      page.append(body, footer);
      doc.body.appendChild(page);
      return { page, body, footer };
    };

    const probe = createPage();
    probe.footer.innerHTML = `<span>${escapeHtml(footerNote)}</span><span>Halaman 99 dari 99 · ${escapeHtml(footerMeta || 'RM')}</span>`;
    const probeBody = probe.body;
    const maxHeight = probeBody.clientHeight;
    const gap = Number.parseFloat(win.getComputedStyle(probeBody).rowGap) || 13.23;
    probe.page.remove();

    const pages: PaginatedPage[] = [];
    let current = createPage();
    pages.push(current);
    let used = 0;

    const startPage = () => {
      current = createPage();
      pages.push(current);
      used = 0;
    };

    const heightOf = (element: Element) => element.getBoundingClientRect().height;
    const fits = (height: number) => used === 0 || used + gap + height <= maxHeight + 0.5;
    const appendBlock = (element: Element) => {
      const height = heightOf(element);
      if (!fits(height)) startPage();
      current.body.appendChild(element);
      used += (used === 0 ? 0 : gap) + heightOf(element);
    };

    // Header (letterhead, judul, blok header, identitas pasien) selalu satu
    // kelompok di halaman pertama.
    const firstSectionIndex = sourceChildren.findIndex((element) =>
      element.classList.contains('section'),
    );
    const headerChildren =
      firstSectionIndex < 0 ? sourceChildren : sourceChildren.slice(0, firstSectionIndex);
    const restChildren =
      firstSectionIndex < 0 ? [] : sourceChildren.slice(firstSectionIndex);
    headerChildren.forEach((element) => appendBlock(element));

    const splitTallSection = (section: Element) => {
      const rows = Array.from(section.querySelectorAll('table tbody > tr'));
      if (rows.length === 0) {
        if (used > 0) startPage();
        current.body.appendChild(section);
        used = heightOf(section);
        return;
      }
      const titleText = section.querySelector('.section-title')?.textContent?.trim() ?? '';
      const makeFragment = (continuation: boolean) => {
        const clone = section.cloneNode(true) as HTMLElement;
        const title = clone.querySelector('.section-title');
        if (continuation && title) title.textContent = `${titleText} (lanjutan)`;
        const table = clone.querySelector('table');
        const target = (table?.querySelector('tbody') ?? table) as HTMLElement | null;
        if (target) target.innerHTML = '';
        return { clone, target };
      };

      if (used > 0) startPage();
      const queue = rows.map((row) => row.cloneNode(true) as HTMLElement);
      let continuation = false;
      while (queue.length > 0) {
        const fragment = makeFragment(continuation);
        current.body.appendChild(fragment.clone);
        let added = 0;
        while (queue.length > 0) {
          const row = queue[0];
          fragment.target?.appendChild(row);
          const height = heightOf(fragment.clone);
          if (height > maxHeight + 0.5 && added > 0) {
            row.remove();
            break;
          }
          queue.shift();
          added += 1;
        }
        used = heightOf(fragment.clone);
        continuation = true;
        if (queue.length > 0) startPage();
      }
    };

    restChildren.forEach((element) => {
      if (!element.classList.contains('section')) {
        appendBlock(element);
        return;
      }
      const height = heightOf(element);
      if (height <= maxHeight + 0.5) {
        appendBlock(element);
        return;
      }
      splitTallSection(element);
    });

    source.remove();

    const total = pages.length;
    pages.forEach(({ footer }, index) => {
      const pageInfo = `Halaman ${index + 1} dari ${total}${footerMeta ? ` · ${footerMeta}` : ''}`;
      footer.innerHTML = `<span>${escapeHtml(footerNote)}</span><span>${escapeHtml(pageInfo)}</span>`;
    });

    return `<!doctype html><html lang="id"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${escapeHtml(options.title ?? 'Rekam Medis')}</title><style>${medicalRecordStyles}${PAGE_STYLES}</style></head><body>${pages
      .map(({ page }) => page.outerHTML)
      .join('')}</body></html>`;
  } catch {
    return null;
  } finally {
    frame.remove();
  }
};

/** HTML final satu sumber untuk Pratinjau, Cetak, dan Download PDF rekam medis. */
export const buildMedicalRecordHtml = async (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  options: PdfOptions = {},
): Promise<string | null> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const bodyHtml = buildVisitRecordBody(booking, visit, record);
  return paginateBodyHtml(bodyHtml, {
    title: `${booking.name} - Rekam Medis`,
    ...options,
  });
};

/**
 * Cetak memakai HTML halaman A4 yang sama persis dengan Download PDF, jadi
 * posisi header, section, peta lesi, dan nomor halaman tidak berbeda.
 */
export const printMedicalRecord = async (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  options: PdfOptions = {},
): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  const win = window.open('', '_blank', 'width=900,height=820');
  if (!win) return false;
  win.document.title = `${booking.name} - Rekam Medis`;
  win.document.write(
    '<!doctype html><html lang="id"><head><meta charset="utf-8" /><title>Menyiapkan dokumen…</title></head><body style="font-family:system-ui;padding:24px;color:#1F1D1A">Menyiapkan dokumen cetak…</body></html>',
  );
  win.document.close();

  const html = await buildMedicalRecordHtml(booking, visit, record, options);
  if (!html) {
    try {
      win.close();
    } catch {
      // Abaikan bila jendela sudah ditutup.
    }
    return false;
  }

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  closeAfterPrint(win);
  try {
    await win.document.fonts?.ready;
  } catch {
    // Lanjutkan dengan font yang tersedia.
  }
  await waitForImages(win.document);
  await new Promise((resolve) => win.setTimeout(resolve, 300));
  try {
    win.print();
  } catch {
    return false;
  }
  return true;
};
