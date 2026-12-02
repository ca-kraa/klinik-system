import { CLINIC } from '../stores/seed';

const escapeMap: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => escapeMap[char] ?? char);

/** Gaya dasar dokumen cetak klinik: tabel bergaris, header berwarna, baris zebra. */
const baseStyles = `
@page { size: A4; margin: 12mm 13mm 14mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #1F1D1A; }
body {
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

/** Buka jendela cetak mandiri (bukan window.print halaman) agar dokumen tidak dobel. */
export const printDocument = (title: string, bodyHtml: string, extraStyles = ''): boolean => {
  const win = window.open('', '_blank', 'width=900,height=820');
  if (!win) return false;
  win.document.title = title;
  win.document.head.innerHTML = `<meta charset="utf-8" /><style>${baseStyles}${extraStyles}</style>`;
  win.document.body.innerHTML = `<div class="doc">${bodyHtml}</div>`;
  win.document.close();
  win.focus();
  win.setTimeout(() => win.print(), 300);
  return true;
};
