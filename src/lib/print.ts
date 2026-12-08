import { CLINIC } from '../stores/seed';

const escapeMap: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => escapeMap[char] ?? char);

const baseStyles = `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #1F1D1A; }
body {
  padding: 12mm 13mm 14mm;
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  font-size: 10pt;
  line-height: 1.4;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.doc { width: 100%; }
.head { display: flex; justify-content: space-between; gap: 6mm; border-bottom: 0.6mm solid #6B4C35; padding-bottom: 2.5mm; }
.clinic { font-size: 13pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #6B4C35; }
.addr { margin-top: 0.8mm; font-size: 8pt; color: #6E6A63; }
.head-right { text-align: right; }
.doc-title { font-size: 11pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.doc-no { font-family: "Consolas", monospace; font-size: 8.5pt; color: #6E6A63; }
.section { margin-top: 4mm; }
.section-title {
  display: flex; align-items: center; gap: 2mm;
  font-size: 8pt; font-weight: 700; letter-spacing: 0.12em;
  text-transform: uppercase; color: #6B4C35;
  border-bottom: 0.25mm solid #E2DFD7; padding-bottom: 1mm; margin: 0 0 1.5mm;
}
.sheet { width: 100%; border-collapse: collapse; }
.sheet th, .sheet td {
  border: 0.2mm solid #D8D2C6; padding: 1.4mm 2mm;
  text-align: left; vertical-align: top; font-size: 9pt;
}
.sheet thead th {
  background: #6B4C35 !important; color: #fff !important;
  font-size: 7.6pt; letter-spacing: 0.08em; text-transform: uppercase;
}
.sheet tbody tr:nth-child(even) td { background: #F7F4EE !important; }
.sheet th.label { width: 34mm; background: #F1EDE4 !important; font-weight: 600; color: #4A3423; }
.sheet td.num, .sheet th.num { text-align: right; white-space: nowrap; font-family: "Consolas", monospace; }
.sheet tfoot td { background: #EFE9E1 !important; font-weight: 700; font-size: 10pt; }
.badge {
  display: inline-block; border: 0.25mm solid #6B4C35; border-radius: 1mm;
  padding: 0.2mm 1.2mm; font-size: 7pt; font-weight: 700;
  text-transform: uppercase; color: #6B4C35;
}
.muted { color: #6E6A63; }
.mono { font-family: "Consolas", monospace; }
.totals { margin-top: 2.5mm; width: 72mm; margin-left: auto; }
.totals .row { display: flex; justify-content: space-between; gap: 3mm; padding: 0.8mm 0; font-size: 9pt; }
.totals .row.grand {
  border-top: 0.4mm solid #6B4C35; margin-top: 1mm; padding-top: 1.4mm;
  font-size: 11pt; font-weight: 700;
}
.sign { display: flex; justify-content: space-between; gap: 10mm; margin-top: 10mm; }
.sign .box { width: 55mm; text-align: center; font-size: 8pt; color: #6E6A63; }
.sign .line { margin-top: 14mm; border-top: 0.25mm solid #1F1D1A; padding-top: 1mm; font-size: 8.5pt; color: #1F1D1A; }
.foot { margin-top: 6mm; border-top: 0.25mm solid #E2DFD7; padding-top: 2mm; font-size: 7.6pt; color: #6E6A63; }
`;

/**
 * Watermark RAHASIA untuk jalur cetak HTML. Disembunyikan di layar (jadi tidak
 * ikut terpotret saat HTML dikonversi ke PDF) dan hanya tampil di media print,
 * sehingga penanda cetak bisa diatur tanpa menduplikasi watermark PDF.
 */
export const CONFIDENTIAL_PRINT_STYLES = `
.confidential-layer {
  position: fixed; top: 50%; left: 50%;
  width: 240mm; transform: translate(-50%, -50%) rotate(-32deg);
  text-align: center; font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  font-size: 54pt; font-weight: 700; letter-spacing: 0.18em; line-height: 2.3;
  color: #6B4C35; opacity: 0.11; pointer-events: none; user-select: none; z-index: 5;
}
@media screen { .confidential-layer { display: none; } }
`;

export const confidentialLayer = (): string =>
  `<div class="confidential-layer" aria-hidden="true">${Array.from({ length: 12 }, () => 'RAHASIA').join(' ')}</div>`;

/** Gaya + elemen watermark cetak bila penanda rahasia pada cetak diaktifkan. */
export const confidentialPrint = (enabled: boolean): { styles: string; mark: string } =>
  enabled ? { styles: CONFIDENTIAL_PRINT_STYLES, mark: confidentialLayer() } : { styles: '', mark: '' };

export const documentHead = (title: string, docNo: string, subtitle?: string): string => `
  <div class="head">
    <div>
      <p class="clinic">${escapeHtml(CLINIC.name)}</p>
      <p class="addr">${escapeHtml(CLINIC.address)}</p>
      <p class="addr">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(CLINIC.hours)} WIB</p>
    </div>
    <div class="head-right">
      <p class="doc-title">${escapeHtml(title)}</p>
      <p class="doc-no">${escapeHtml(docNo)}</p>
      ${subtitle ? `<p class="doc-no">${escapeHtml(subtitle)}</p>` : ''}
    </div>
  </div>
`;

export const closeAfterPrint = (win: Window): void => {
  const close = () => {
    try {
      win.close();
    } catch {
    }
  };
  win.addEventListener('afterprint', close);
  win.onafterprint = close;
};

const watchPrintWindow = (win: Window, onClosed?: () => void): void => {
  if (!onClosed) return;
  const timer = window.setInterval(() => {
    if (!win.closed) return;
    window.clearInterval(timer);
    onClosed();
  }, 400);
};

/** Cetak dokumen HTML utuh di jendela popup; jendela menutup sendiri setelah dialog cetak selesai. */
export const printHtmlWindow = (
  title: string,
  html: string,
  features = 'width=900,height=820',
  onClosed?: () => void,
): boolean => {
  const win = window.open('', '_blank', features);
  if (!win) return false;
  win.document.title = title;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  closeAfterPrint(win);
  watchPrintWindow(win, onClosed);
  win.setTimeout(() => win.print(), 300);
  return true;
};

/** Buka dokumen HTML read-only di tab baru (bukan popup berukuran tetap). */
export const viewHtmlTab = (html: string): boolean => {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const win = window.open(url, '_blank');
  if (!win) {
    URL.revokeObjectURL(url);
    return false;
  }
  win.opener = null;
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  win.focus();
  return true;
};

/** Dokumen HTML lengkap (head + body) dari potongan body dokumen. */
export const buildDocumentHtml = (
  title: string,
  bodyHtml: string,
  extraStyles = '',
): string =>
  `<!doctype html><html lang="id"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${escapeHtml(title)}</title><style>${baseStyles}${extraStyles}</style></head><body><div class="doc">${bodyHtml}</div></body></html>`;

export const viewDocument = (
  title: string,
  bodyHtml: string,
  extraStyles = '',
): boolean => {
  // Blob + window.open tanpa fitur membuka tab browser biasa (bukan popup
  // berukuran tetap). Halaman statis ini read-only: tidak ada input/form.
  return viewHtmlTab(buildDocumentHtml(title, bodyHtml, extraStyles));
};

export const printDocument = (
  title: string,
  bodyHtml: string,
  extraStyles = '',
  onClosed?: () => void,
): boolean => {
  const win = window.open('', '_blank', 'width=900,height=820');
  if (!win) return false;
  win.document.title = title;
  win.document.head.innerHTML = `<meta charset="utf-8" /><style>${baseStyles}${extraStyles}</style>`;
  win.document.body.innerHTML = `<div class="doc">${bodyHtml}</div>`;
  win.document.close();
  win.focus();
  closeAfterPrint(win);
  watchPrintWindow(win, onClosed);
  win.setTimeout(() => win.print(), 300);
  return true;
};

const receiptStyles = `
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; }
body { width: 80mm; padding: 4mm 4.5mm 6mm; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; font-size: 9pt; line-height: 1.35; }
.receipt { width: 71mm; }
.center { text-align: center; }
.clinic { font-size: 11pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
.sub { font-size: 7.4pt; color: #444; }
.title { margin-top: 2mm; font-size: 8.6pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
.rule { border-top: 0.3mm dashed #111; margin: 2mm 0; }
.row { display: flex; justify-content: space-between; gap: 3mm; font-size: 8.2pt; }
.row .label { color: #444; }
.row .value { text-align: right; font-weight: 600; overflow-wrap: anywhere; }
.mono { font-family: "Consolas", monospace; }
.obat { margin-top: 1.6mm; }
.obat-name { font-size: 8.6pt; font-weight: 700; }
.obat-line { font-size: 7.8pt; color: #333; }
.body-text { font-size: 7.6pt; line-height: 1.4; text-align: justify; margin: 0; }
.list { margin: 1mm 0 0; padding-left: 4mm; font-size: 7.4pt; line-height: 1.4; }
.sign { display: flex; justify-content: space-between; gap: 4mm; margin-top: 3mm; }
.sign .box { width: 32mm; text-align: center; font-size: 7.4pt; color: #444; }
.sign .line { margin-top: 8mm; border-top: 0.25mm solid #111; padding-top: 1mm; font-size: 7.8pt; color: #111; }
.foot { margin-top: 3mm; font-size: 6.8pt; color: #444; text-align: center; }
`;

export const printReceipt = (
  title: string,
  bodyHtml: string,
  extraStyles = '',
  onClosed?: () => void,
): boolean => {
  const win = window.open('', '_blank', 'width=420,height=740');
  if (!win) return false;
  win.document.title = title;
  win.document.head.innerHTML = `<meta charset="utf-8" /><style>${receiptStyles}${extraStyles}</style>`;
  win.document.body.innerHTML = `<div class="receipt">${bodyHtml}</div>`;
  win.document.close();
  win.focus();
  closeAfterPrint(win);
  watchPrintWindow(win, onClosed);
  win.setTimeout(() => win.print(), 300);
  return true;
};
