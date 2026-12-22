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
  rows: KartuStokRow[];
}

export const kartuStokStyles = `
.ks-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; border-bottom: 0.7mm solid #6b4c35; padding-bottom: 3mm; margin-bottom: 4mm; }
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

const fmtDate = (iso?: string): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return String(iso);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
};

export const buildKartuStokBody = (data: KartuStokData): string => {
  const printed = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
  const rows = (data.rows ?? [])
    .map((row) => {
      const source = [row.reference, row.patientName, row.patientId].filter(Boolean).join(' · ') || '—';
      return `<tr>
        <td>${escapeHtml(fmtDate(row.date))}</td>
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
      ? `${data.from ? fmtDate(data.from) : '…'} s.d. ${data.to ? fmtDate(data.to) : '…'}`
      : 'Semua transaksi';
  return `
    <header class="ks-head">
      <div>
        <p class="ks-title">APOTEK ${escapeHtml(CLINIC.name)} — KARTU STOK</p>
        <p class="ks-sub">${escapeHtml(CLINIC.address)}</p>
        <p class="ks-sub">Dicetak ${escapeHtml(printed)} WIB</p>
      </div>
    </header>
    <div class="ks-meta">
      <div><span>Nama Barang</span><strong>${escapeHtml(data.medicineName)}</strong></div>
      <div><span>Kemasan</span><strong>${escapeHtml(data.packaging || data.code || '—')}</strong></div>
      <div><span>Periode</span><strong>${escapeHtml(range)}</strong></div>
    </div>
    <table class="ks-table">
      <thead>
        <tr>
          <th>Tanggal</th>
          <th>Sumber / ID Pasien</th>
          <th class="num">Masuk</th>
          <th class="num">Keluar</th>
          <th class="num">Sisa Stok</th>
          <th>No. Batch</th>
          <th>Paraf</th>
        </tr>
      </thead>
      <tbody>
        ${rows || '<tr><td colspan="7" class="ks-empty">Belum ada transaksi stok.</td></tr>'}
      </tbody>
    </table>
  `;
};

export const buildKartuStokDocumentHtml = (data: KartuStokData): string =>
  buildDocumentHtml(
    `Kartu Stok ${data.medicineName}`,
    buildKartuStokBody(data),
    kartuStokStyles,
  );
