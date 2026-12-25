import { CLINIC, DOCTOR } from './clinicConfig.ts';
import { formatIDR } from './format.ts';
import { escapeHtml } from './escapeHtml.ts';
import { buildDocumentHtml } from './print.ts';
import { BRAND_LOGO_DATA_URI } from './brandLogo.ts';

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
  discountType?: 'percent' | 'nominal';
  discountValue?: number;
  discountAmount?: number;
  total: number;
  tendered?: number;
  cashier?: string;
  edcReference?: string;
  identifierLabel?: string;
  identifier?: string;
  sip?: string;
}

export const wibDateTime = (value?: string | null, fallbackNow = false): string => {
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

export const receiptStyles = `
.nota-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8mm; border-bottom: 0.7mm solid #6B4C35; padding-bottom: 3mm; }
.nota-clinic { display: flex; gap: 3mm; align-items: flex-start; min-width: 0; }
.nota-mark { width: 15mm; height: 15mm; object-fit: contain; flex-shrink: 0; display: block; }
.nota-name { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #4A3423; }
.nota-meta { margin: 0.6mm 0 0; font-size: 8pt; color: #6E5D4F; }
.nota-head-right { text-align: right; flex-shrink: 0; }
.nota-title { margin: 0; font-size: 16pt; font-weight: 700; letter-spacing: 0.1em; color: #4A3423; }
.nota-invoice { margin: 1mm 0 0; font-family: Consolas, ui-monospace, monospace; font-size: 9pt; font-weight: 600; color: #4A3423; }
.nota-printed { margin: 0.6mm 0 0; font-size: 7.6pt; color: #6E5D4F; }
.nota-card { margin-top: 4mm; background: #F5F0EA; border: 0.2mm solid #E2D7C9; border-radius: 2mm; padding: 3mm 4mm; break-inside: avoid; page-break-inside: avoid; }
.nota-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8mm; }
.nota-col { display: flex; flex-direction: column; gap: 2.4mm; min-width: 0; }
.nota-field { min-width: 0; }
.nota-field span { display: block; font-size: 6.8pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #8A7A6A; }
.nota-field strong { display: block; margin-top: 0.4mm; font-size: 8.8pt; font-weight: 600; color: #2C221B; overflow-wrap: anywhere; }
.nota-table th { background: #F5F0EA; color: #4A3423; font-size: 7.2pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; padding: 2mm; border: 0.2mm solid #E2D7C9; text-align: left; }
.nota-table td { padding: 1.8mm 2mm; border: 0.2mm solid #E2D7C9; font-size: 8.6pt; color: #2C221B; vertical-align: top; overflow-wrap: anywhere; }
.nota-table th:first-child { width: 46%; }
.nota-table th:nth-child(2) { width: 10%; }
.nota-table th:nth-child(3), .nota-table th:nth-child(4) { width: 22%; }
.nota-table tr { break-inside: avoid; page-break-inside: avoid; }
.nota-table .num { text-align: right; white-space: nowrap; font-family: Consolas, ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.nota-table th.num { text-align: right; }
.nota-table tbody tr:nth-child(even) td { background: #FBF8F4; }
.nota-table .included { color: #6E5D4F; font-size: 7.8pt; font-style: italic; white-space: normal; }
.nota-bottom { display: flex; flex-wrap: nowrap; justify-content: space-between; align-items: flex-start; gap: 8mm; margin-top: 5mm; break-inside: avoid; page-break-inside: avoid; }
.nota-left { display: flex; flex: 0 0 auto; gap: 4mm; align-items: flex-start; }
.nota-table-wrap { position: relative; margin-top: 4mm; }
.nota-table { position: relative; z-index: 1; width: 100%; border-collapse: collapse; margin-top: 0; table-layout: fixed; }
.nota-watermark { position: absolute; z-index: 0; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-18deg); border: 1.4mm double #3F624D; border-radius: 2.5mm; padding: 3mm 7mm; text-align: center; color: #3F624D; opacity: 0.16; pointer-events: none; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.nota-watermark strong { display: block; font-size: 30pt; font-weight: 700; letter-spacing: 0.18em; line-height: 1; }
.nota-watermark span { display: block; margin-top: 1.5mm; font-size: 7.4pt; font-weight: 600; letter-spacing: 0.06em; }
.nota-sign { width: 48mm; text-align: center; font-size: 7.6pt; color: #6E5D4F; }
.nota-sign-date { margin: 0; }
.nota-sign-space { height: 13mm; }
.nota-sign-line { border-top: 0.25mm solid #8A7A6A; padding-top: 1mm; font-size: 8.2pt; font-weight: 600; color: #2C221B; }
.nota-sign-role { margin: 0.6mm 0 0; font-size: 7.2pt; color: #6E5D4F; }
.nota-totals { margin-left: auto; width: 62mm; flex-shrink: 0; }
.nota-total-row { display: flex; justify-content: space-between; gap: 3mm; padding: 1mm 0; font-size: 8.8pt; color: #4A453B; }
.nota-total-row .val { font-family: Consolas, ui-monospace, monospace; font-variant-numeric: tabular-nums; color: #2C221B; }
.nota-total-row.grand { border-top: 0.5mm solid #6B4C35; margin-top: 1mm; padding-top: 2mm; font-size: 10.5pt; font-weight: 700; color: #2C221B; }
.nota-total-row.grand .val { font-size: 12pt; font-weight: 700; }
.nota-foot { margin-top: 7mm; border-top: 0.2mm solid #E6DDD0; padding-top: 2mm; text-align: center; font-size: 7.4pt; color: #6E5D4F; break-inside: avoid; page-break-inside: avoid; }
`;

/** Body HTML nota pembayaran; sumber tunggal untuk Cetak dan PDF. */
export const buildReceiptBody = (data: ReceiptPdfData): string => {
  const toNumber = (value: unknown, fallback = 0): number => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  };
  const invoiceNo = String(data?.invoiceNo ?? '').trim() || '—';
  const paid = wibDateTime(data?.paidAt);
  const printed = wibDateTime(null, true);
  const subtotal = toNumber(data?.subtotal);
  const totalRaw = Number(data?.total);
  const total = data?.total == null || !Number.isFinite(totalRaw) ? subtotal : totalRaw;
  const discount = Math.max(
    0,
    toNumber(data?.discountAmount ?? data?.discount),
  );
  const discountType = data?.discountType === 'nominal' ? 'nominal' : 'percent';
  const discountValue = Math.max(0, toNumber(data?.discountValue ?? 0));
  const discountLabel =
    discountType === 'nominal' ? 'Diskon (Rp)' : `Diskon (${discountValue}%)`;
  const doctor = String(data?.doctor ?? '').trim() || DOCTOR.name;
  const ref = String(data?.ref ?? '').trim() || invoiceNo;
  const cashier = String(data?.cashier ?? '').trim() || 'Kasir';
  const patient = String(data?.patient ?? '').trim() || '—';
  const rm = String(data?.rm ?? '').trim() || '—';
  const code = String(data?.code ?? '').trim() || '—';
  const method = String(data?.method ?? '').trim() || '—';
  const edcReference = String(data?.edcReference ?? '').trim();
  const identifierLabel = String(data?.identifierLabel ?? '').trim() || 'No. RM';
  const identifier = String(data?.identifier ?? '').trim() || rm;
  const tenderedRaw = Number(data?.tendered);
  const hasTendered = data?.tendered !== undefined && data?.tendered !== null && Number.isFinite(tenderedRaw);
  const change = hasTendered ? Math.max(0, tenderedRaw - total) : 0;
  const items = Array.isArray(data?.items) ? data.items : [];

  const rows = items.length
    ? items
        .map((rawItem) => {
          const item = rawItem ?? ({} as Partial<ReceiptPdfItem>);
          const label = String(item.label ?? '').trim() || '—';
          const qty = toNumber(item.qty);
          const unit = toNumber(item.unit);
          const zero = unit === 0 && qty * unit === 0;
          return `<tr>
        <td>${escapeHtml(label)}</td>
        <td class="num">${escapeHtml(String(qty))}</td>
        <td class="num">${zero ? '—' : escapeHtml(formatIDR(unit))}</td>
        <td class="num">${zero ? '<span class="included">Termasuk paket</span>' : escapeHtml(formatIDR(qty * unit))}</td>
      </tr>`;
        })
        .join('')
    : '<tr><td colspan="4">Rincian biaya tidak tersedia.</td></tr>';

  const field = (label: string, value: string): string =>
    `<div class="nota-field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || '—')}</strong></div>`;

  return `
    <header class="nota-head">
      <div class="nota-clinic">
        <img class="nota-mark" src="${BRAND_LOGO_DATA_URI}" alt="${escapeHtml(CLINIC.name)}" />
        <div>
          <p class="nota-name">${escapeHtml(CLINIC.name)}</p>
          <p class="nota-meta">${escapeHtml(CLINIC.address)}</p>
          <p class="nota-meta">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(CLINIC.hours)} WIB</p>
        </div>
      </div>
      <div class="nota-head-right">
        <p class="nota-title">NOTA PEMBAYARAN</p>
        <p class="nota-invoice">${escapeHtml(invoiceNo)}</p>
        <p class="nota-printed">Dicetak ${escapeHtml(printed)}</p>
      </div>
    </header>

    <section class="nota-card">
      <div class="nota-grid">
        <div class="nota-col">
          ${field('Nama Pasien', patient)}
          ${field(identifierLabel, identifier)}
          ${field(data?.identifierLabel === 'ID Member' ? 'Terapis' : 'Dokter Pemeriksa', doctor)}
        </div>
        <div class="nota-col">
          ${field('Tanggal Lunas', paid)}
          ${field('Kode Kunjungan', code)}
          ${field('Metode Pembayaran', method)}
          ${edcReference ? field('Kode EDC', edcReference) : ''}
          ${field('Ref. Pembayaran', ref)}
        </div>
      </div>
    </section>

    <div class="nota-table-wrap">
      <div class="nota-watermark" aria-hidden="true">
        <strong>LUNAS</strong>
        <span>${escapeHtml(paid)}</span>
      </div>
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
    </div>

    <div class="nota-bottom">
      <div class="nota-left">
        <div class="nota-sign">
          <p class="nota-sign-date">${escapeHtml(paid.split(',')[0] ?? paid)}</p>
          <div class="nota-sign-space"></div>
          <div class="nota-sign-line">${escapeHtml(cashier)}</div>
          <p class="nota-sign-role">Administrasi / Kasir ${escapeHtml(CLINIC.name)}</p>
        </div>
      </div>
      <div class="nota-totals">
        <div class="nota-total-row"><span>Subtotal</span><span class="val">${escapeHtml(formatIDR(subtotal))}</span></div>
        ${
          discount > 0
            ? `<div class="nota-total-row"><span>${escapeHtml(discountLabel)}</span><span class="val">− ${escapeHtml(formatIDR(discount))}</span></div>`
            : ''
        }
        <div class="nota-total-row grand"><span>Total Dibayar</span><span class="val">${escapeHtml(formatIDR(total))}</span></div>
        ${hasTendered ? `<div class="nota-total-row"><span>Uang Diterima</span><span class="val">${escapeHtml(formatIDR(tenderedRaw))}</span></div><div class="nota-total-row"><span>Kembalian</span><span class="val">${escapeHtml(formatIDR(change))}</span></div>` : ''}
      </div>
    </div>

    ${String(data?.sip ?? '').trim() ? `<p class="nota-foot" style="margin-top:2mm">${escapeHtml(String(data.sip).trim())}</p>` : ''}
    <p class="nota-foot">Terima kasih. Nota ini adalah bukti pembayaran yang sah. Data kunjungan bersifat rahasia.</p>
  `;
};

/** Dokumen HTML utuh nota; dipakai Print (klien) dan PDF vector (server). */
export const buildReceiptDocumentHtml = (data: ReceiptPdfData): string =>
  buildDocumentHtml(
    `Nota ${String(data?.invoiceNo ?? '').trim() || 'Pembayaran'}`,
    buildReceiptBody(data),
    receiptStyles,
  );
