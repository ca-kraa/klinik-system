import { CLINIC } from './clinicConfig.ts';
import { escapeHtml } from './escapeHtml.ts';
import { buildDocumentHtml } from './print.ts';

export interface KartuStokRow {
  date: string;
  reference?: string;
  patientName?: string;
  patientId?: string;
  inQty?: number;
  outQty?: number;
  remainingStock?: number | null;
  batchNo?: string;
  staffName?: string;
}

export interface KartuStokData {
  medicineName: string;
  packaging?: string;
  code?: string;
  from?: string;
  to?: string;
  lang?: 'id' | 'en';
  rows: KartuStokRow[];
}

export const kartuStokStyles = `
.ks-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; border-bottom: 0.7mm solid #6b4c35; padding-bottom: 3mm; margin-bottom: 4mm; }
.ks-brand { display: flex; align-items: flex-start; gap: 3mm; }
.ks-mark { width: 12mm; height: 12mm; border-radius: 2mm; background: #6b4c35; color: #faf7f2; display: flex; align-items: center; justify-content: center; font-size: 11pt; font-weight: 700; letter-spacing: 0.04em; flex-shrink: 0; }
.ks-title { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.06em; color: #4a3423; }
.ks-sub { margin: 0.8mm 0 0; font-size: 8pt; color: #6e5d4f; }
.ks-meta { margin-top: 3mm; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3mm 6mm; font-size: 8.6pt; color: #2c221b; }
.ks-meta span { display: block; font-size: 6.8pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #8a7a6a; }
.ks-meta strong { display: block; margin-top: 0.4mm; font-weight: 600; overflow-wrap: anywhere; }
.ks-table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 4mm; }
.ks-table th { background: #f5f0ea; color: #4a3423; font-size: 7.2pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; padding: 2mm 1.6mm; border: 0.2mm solid #e2dfd7; text-align: left; }
.ks-table td { padding: 1.8mm 1.6mm; border: 0.2mm solid #e2dfd7; font-size: 8.4pt; color: #2c221b; vertical-align: top; overflow-wrap: anywhere; }
.ks-table .num { text-align: right; font-family: Consolas, ui-monospace, monospace; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ks-table th.num { text-align: right; }
.ks-table tr { break-inside: avoid; page-break-inside: avoid; }
.ks-empty { text-align: center; color: #6e5d4f; padding: 6mm 0; }
`;

const fmtDate = (iso?: string, lang: 'id' | 'en' = 'id'): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return String(iso);
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
};

const LABELS = {
  id: {
    title: '— KARTU STOK',
    printed: 'Dicetak',
    itemName: 'Nama Barang',
    packaging: 'Kemasan',
    period: 'Periode',
    all: 'Semua transaksi',
    to: 's.d.',
    date: 'Tanggal',
    source: 'Sumber / ID Pasien',
    in: 'Masuk',
    out: 'Keluar',
    remaining: 'Sisa Stok',
    batch: 'No. Batch',
    signature: 'Paraf',
    empty: 'Belum ada transaksi stok.',
    docTitle: 'Kartu Stok',
  },
  en: {
    title: '— STOCK CARD',
    printed: 'Printed',
    itemName: 'Item Name',
    packaging: 'Packaging',
    period: 'Period',
    all: 'All transactions',
    to: 'to',
    date: 'Date',
    source: 'Source / Patient ID',
    in: 'In',
    out: 'Out',
    remaining: 'Remaining',
    batch: 'Batch No.',
    signature: 'Signature',
    empty: 'No stock transactions yet.',
    docTitle: 'Stock Card',
  },
} as const;

export const buildKartuStokBody = (data: KartuStokData): string => {
  const lang = data.lang === 'en' ? 'en' : 'id';
  const L = LABELS[lang];
  const printed = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
  const mark = CLINIC.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
  const rows = (data.rows ?? [])
    .map((row) => {
      const source = [row.reference, row.patientName, row.patientId].filter(Boolean).join(' · ') || '—';
      return `<tr>
        <td>${escapeHtml(fmtDate(row.date, lang))}</td>
        <td>${escapeHtml(source)}</td>
        <td class="num">${row.inQty ? escapeHtml(String(row.inQty)) : '—'}</td>
        <td class="num">${row.outQty ? escapeHtml(String(row.outQty)) : '—'}</td>
        <td class="num">${row.remainingStock === null || row.remainingStock === undefined ? '∞' : escapeHtml(String(row.remainingStock))}</td>
        <td>${escapeHtml(row.batchNo || '—')}</td>
        <td>${escapeHtml(row.staffName || '—')}</td>
      </tr>`;
    })
    .join('');
  const range =
    data.from || data.to
      ? `${data.from ? fmtDate(data.from, lang) : '…'} ${L.to} ${data.to ? fmtDate(data.to, lang) : '…'}`
      : L.all;
  return `
    <header class="ks-head">
      <div class="ks-brand">
        <div class="ks-mark" aria-hidden="true">${escapeHtml(mark || 'DV')}</div>
        <div>
          <p class="ks-title">APOTEK ${escapeHtml(CLINIC.name)} ${L.title}</p>
          <p class="ks-sub">${escapeHtml(CLINIC.address)}</p>
          <p class="ks-sub">${L.printed} ${escapeHtml(printed)} WIB</p>
        </div>
      </div>
    </header>
    <div class="ks-meta">
      <div><span>${L.itemName}</span><strong>${escapeHtml(data.medicineName)}</strong></div>
      <div><span>${L.packaging}</span><strong>${escapeHtml(data.packaging || data.code || '—')}</strong></div>
      <div><span>${L.period}</span><strong>${escapeHtml(range)}</strong></div>
    </div>
    <table class="ks-table">
      <thead>
        <tr>
          <th>${L.date}</th>
          <th>${L.source}</th>
          <th class="num">${L.in}</th>
          <th class="num">${L.out}</th>
          <th class="num">${L.remaining}</th>
          <th>${L.batch}</th>
          <th>${L.signature}</th>
        </tr>
      </thead>
      <tbody>
        ${rows || `<tr><td colspan="7" class="ks-empty">${L.empty}</td></tr>`}
      </tbody>
    </table>
  `;
};

export const buildKartuStokDocumentHtml = (data: KartuStokData): string => {
  const lang = data.lang === 'en' ? 'en' : 'id';
  return buildDocumentHtml(
    `${LABELS[lang].docTitle} ${data.medicineName}`,
    buildKartuStokBody(data),
    kartuStokStyles,
  );
};
