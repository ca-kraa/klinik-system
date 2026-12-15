import { CLINIC, DOCTOR } from '../stores/seed';
import { formatIDR } from './format';
import { escapeHtml } from './print';
import { downloadBodyPdf } from './htmlPdf';

export type ReceiptPdfResult = 'downloaded' | 'failed';

export interface ReceiptPdfItem {
  label: string;
  qty: number;
  unit: number;
}

export interface ReceiptPdfData {
  invoiceNo: string;
  /** Nomor yang dipakai untuk rekonsiliasi, mis. DV-INV-2026-0003-E2B82A. */
  ref: string;
  patient: string;
  rm?: string;
  doctor?: string;
  code?: string;
  method?: string;
  paidAt?: string | null;
  items: ReceiptPdfItem[];
  subtotal: number;
  discount?: number;
  total: number;
  tendered?: number;
  cashier?: string;
}

const wibDateTime = (value?: string | null, fallbackNow = false): string => {
  const date = value ? new Date(value) : fallbackNow ? new Date() : null;
  if (!date || !Number.isFinite(date.getTime())) return '—';
  const day = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
  const time = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);
  return `${day}, ${time} WIB`;
};

const receiptStyles = `
.nota-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; border-bottom: 0.7mm solid #6B4C35; padding-bottom: 3mm; }
.nota-clinic { display: flex; gap: 3mm; align-items: flex-start; min-width: 0; }
.nota-mark { width: 13mm; height: 13mm; border-radius: 2mm; background: #6B4C35; color: #FAF7F2; display: flex; align-items: center; justify-content: center; font-size: 13pt; font-weight: 700; flex-shrink: 0; }
.nota-name { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #4A3423; }
.nota-meta { margin: 0.6mm 0 0; font-size: 8pt; color: #6E5D4F; }
.nota-head-right { text-align: right; flex-shrink: 0; }
.nota-title { margin: 0; font-size: 16pt; font-weight: 700; letter-spacing: 0.1em; color: #4A3423; }
.nota-invoice { margin: 1mm 0 0; font-family: Consolas, ui-monospace, monospace; font-size: 9pt; font-weight: 600; color: #4A3423; }
.nota-printed { margin: 0.6mm 0 0; font-size: 7.6pt; color: #6E5D4F; }
.nota-card { margin-top: 4mm; background: #F5F0EA; border: 0.2mm solid #E2D7C9; border-radius: 2mm; padding: 3mm 4mm; break-inside: avoid; page-break-inside: avoid; }
.nota-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2.4mm 8mm; }
.nota-field span { display: block; font-size: 6.8pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #8A7A6A; }
.nota-field strong { display: block; margin-top: 0.4mm; font-size: 8.8pt; font-weight: 600; color: #2C221B; overflow-wrap: anywhere; }
.nota-table { width: 100%; border-collapse: collapse; margin-top: 4mm; }
.nota-table th { background: #F5F0EA; color: #4A3423; font-size: 7.2pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; padding: 2mm; border: 0.2mm solid #E2D7C9; text-align: left; }
.nota-table td { padding: 1.8mm 2mm; border: 0.2mm solid #E2D7C9; font-size: 8.6pt; color: #2C221B; vertical-align: top; }
.nota-table tr { break-inside: avoid; page-break-inside: avoid; }
.nota-table .num { text-align: right; white-space: nowrap; font-family: Consolas, ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.nota-table th.num { text-align: right; }
.nota-table tbody tr:nth-child(even) td { background: #FBF8F4; }
.nota-table .included { color: #6E5D4F; font-size: 7.8pt; font-style: italic; }
.nota-bottom { display: flex; justify-content: space-between; align-items: flex-start; gap: 8mm; margin-top: 5mm; break-inside: avoid; page-break-inside: avoid; }
.nota-left { display: flex; gap: 4mm; align-items: flex-start; }
.nota-stamp { border: 1.1mm double #3F624D; border-radius: 2mm; padding: 2mm 4mm; text-align: center; color: #3F624D; transform: rotate(-4deg); }
.nota-stamp strong { display: block; font-size: 16pt; font-weight: 700; letter-spacing: 0.14em; line-height: 1; }
.nota-stamp span { display: block; margin-top: 1mm; font-size: 6.4pt; font-weight: 600; }
.nota-sign { width: 48mm; text-align: center; font-size: 7.6pt; color: #6E5D4F; }
.nota-sign-date { margin: 0; }
.nota-sign-space { height: 13mm; }
.nota-sign-line { border-top: 0.25mm solid #8A7A6A; padding-top: 1mm; font-size: 8.2pt; font-weight: 600; color: #2C221B; }
.nota-sign-role { margin: 0.6mm 0 0; font-size: 7.2pt; color: #6E5D4F; }
.nota-totals { margin-left: auto; width: 62mm; }
.nota-total-row { display: flex; justify-content: space-between; gap: 3mm; padding: 1mm 0; font-size: 8.8pt; color: #4A453B; }
.nota-total-row .val { font-family: Consolas, ui-monospace, monospace; font-variant-numeric: tabular-nums; color: #2C221B; }
.nota-total-row.grand { border-top: 0.5mm solid #6B4C35; margin-top: 1mm; padding-top: 2mm; font-size: 10.5pt; font-weight: 700; color: #2C221B; }
.nota-total-row.grand .val { font-size: 12pt; font-weight: 700; }
.nota-foot { margin-top: 7mm; border-top: 0.2mm solid #E6DDD0; padding-top: 2mm; text-align: center; font-size: 7.4pt; color: #6E5D4F; }
`;

/** Body HTML nota pembayaran; juga dipakai sebagai sumber satu-satunya untuk PDF. */
export const buildReceiptBody = (data: ReceiptPdfData): string => {
  const paid = wibDateTime(data.paidAt);
  const printed = wibDateTime(null, true);
  const discount = Math.max(0, Number(data.discount ?? 0));
  const doctor = data.doctor?.trim() || DOCTOR.name;
  const ref = data.ref?.trim() || data.invoiceNo;
  const cashier = data.cashier?.trim() || 'Administrasi / Kasir';

  const rows = data.items
    .map((item) => {
      const zero = Number(item.unit) === 0 && Number(item.qty) * Number(item.unit) === 0;
      return `<tr>
        <td>${escapeHtml(item.label || '—')}</td>
        <td class="num">${escapeHtml(String(item.qty))}</td>
        <td class="num">${zero ? '—' : escapeHtml(formatIDR(item.unit))}</td>
        <td class="num">${zero ? '<span class="included">Termasuk paket</span>' : escapeHtml(formatIDR(item.qty * item.unit))}</td>
      </tr>`;
    })
    .join('');

  const field = (label: string, value: string): string =>
    `<div class="nota-field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || '—')}</strong></div>`;

  return `
    <header class="nota-head">
      <div class="nota-clinic">
        <div class="nota-mark" aria-hidden="true">${escapeHtml(DOCTOR.initials || 'NK')}</div>
        <div>
          <p class="nota-name">${escapeHtml(CLINIC.name)}</p>
          <p class="nota-meta">${escapeHtml(CLINIC.address)}</p>
          <p class="nota-meta">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(CLINIC.hours)} WIB</p>
        </div>
      </div>
      <div class="nota-head-right">
        <p class="nota-title">NOTA PEMBAYARAN</p>
        <p class="nota-invoice">${escapeHtml(data.invoiceNo)}</p>
        <p class="nota-printed">Dicetak ${escapeHtml(printed)}</p>
      </div>
    </header>

    <section class="nota-card">
      <div class="nota-grid">
        ${field('Nama Pasien', data.patient)}
        ${field('No. RM', data.rm ?? '—')}
        ${field('Dokter Pemeriksa', doctor)}
        ${field('Kode Kunjungan', data.code ?? '—')}
        ${field('Metode Pembayaran', data.method ?? '—')}
        ${field('Ref DOKU', ref)}
      </div>
    </section>

    <table class="nota-table">
      <thead>
        <tr>
          <th>Layanan / Obat</th>
          <th class="num">Qty</th>
          <th class="num">Harga</th>
          <th class="num">Jumlah</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="nota-bottom">
      <div class="nota-left">
        <div class="nota-stamp">
          <strong>LUNAS</strong>
          <span>${escapeHtml(paid)}</span>
        </div>
        <div class="nota-sign">
          <p class="nota-sign-date">${escapeHtml(paid.split(',')[0] ?? paid)}</p>
          <div class="nota-sign-space"></div>
          <div class="nota-sign-line">${escapeHtml(cashier)}</div>
          <p class="nota-sign-role">Administrasi / Kasir ${escapeHtml(CLINIC.name)}</p>
        </div>
      </div>
      <div class="nota-totals">
        <div class="nota-total-row"><span>Subtotal</span><span class="val">${escapeHtml(formatIDR(data.subtotal))}</span></div>
        ${
          discount > 0
            ? `<div class="nota-total-row"><span>Diskon</span><span class="val">− ${escapeHtml(formatIDR(discount))}</span></div>`
            : ''
        }
        <div class="nota-total-row grand"><span>Total Dibayar</span><span class="val">${escapeHtml(formatIDR(data.total))}</span></div>
      </div>
    </div>

    <p class="nota-foot">Terima kasih. Nota ini adalah bukti pembayaran yang sah. Data kunjungan bersifat rahasia.</p>
  `;
};

/**
 * Nota pembayaran dirender dari template HTML yang sama dengan gaya warm ivory
 * & espresso, lalu dirasterisasi beresolusi tinggi menjadi PDF read-only.
 * Teks di dalam PDF tidak dapat dipilih, disalin, atau diedit.
 */
export const downloadReceiptPdf = async (
  data: ReceiptPdfData,
  filename: string,
): Promise<ReceiptPdfResult> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'failed';
  try {
    const result = await downloadBodyPdf(
      `Nota ${data.invoiceNo}`,
      buildReceiptBody(data),
      filename,
      {
        title: `Nota Pembayaran ${data.invoiceNo}`,
        footerNote: 'Nota pembayaran read-only',
        extraStyles: receiptStyles,
      },
    );
    return result === 'downloaded' ? 'downloaded' : 'failed';
  } catch {
    return 'failed';
  }
};
