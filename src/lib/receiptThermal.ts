import { CLINIC } from './clinicConfig.ts';
import { formatIDR } from './format.ts';
import { escapeHtml } from './escapeHtml.ts';
import { wibDateTime, type ReceiptPdfData } from './receiptDoc.ts';

/** Struk thermal 80 mm; memakai data transaksi asli (bukan pengaturan saat ini). */
export const buildThermalReceiptBody = (data: ReceiptPdfData): string => {
  const invoiceNo = String(data?.invoiceNo ?? '').trim() || '—';
  const paid = wibDateTime(data?.paidAt);
  const printed = wibDateTime(null, true);
  const subtotal = Number(data?.subtotal) || 0;
  const totalRaw = Number(data?.total);
  const total = data?.total == null || !Number.isFinite(totalRaw) ? subtotal : totalRaw;
  const discount = Math.max(0, Number(data?.discountAmount ?? data?.discount ?? 0));
  const discountType = data?.discountType === 'nominal' ? 'nominal' : 'percent';
  const discountValue = Math.max(0, Number(data?.discountValue ?? 0));
  const discountLabel =
    discountType === 'nominal' ? 'Diskon (Rp)' : `Diskon (${discountValue}%)`;
  const patient = String(data?.patient ?? '').trim() || '—';
  const identifierLabel = String(data?.identifierLabel ?? '').trim() || 'No. RM';
  const identifier = String(data?.identifier ?? '').trim() || String(data?.rm ?? '').trim() || '—';
  const cashier = String(data?.cashier ?? '').trim() || 'Kasir';
  const method = String(data?.method ?? '').trim() || '—';
  const edcReference = String(data?.edcReference ?? '').trim();
  const items = Array.isArray(data?.items) ? data.items : [];
  const tenderedRaw = Number(data?.tendered);
  const hasTendered =
    data?.tendered !== undefined && data?.tendered !== null && Number.isFinite(tenderedRaw);
  const change = hasTendered ? Math.max(0, tenderedRaw - total) : 0;

  const itemHtml = items.length
    ? items
        .map((item) => {
          const label = String(item?.label ?? '').trim() || '—';
          const qty = Number(item?.qty) || 0;
          const unit = Number(item?.unit) || 0;
          return `<div style="margin-top:1.2mm"><div class="row"><span class="value" style="text-align:left;font-weight:600">${escapeHtml(label)}</span><span class="value">${escapeHtml(formatIDR(qty * unit))}</span></div><div class="sub">${escapeHtml(String(qty))} × ${escapeHtml(formatIDR(unit))}</div></div>`;
        })
        .join('')
    : '<div class="sub">Rincian biaya tidak tersedia.</div>';

  const row = (label: string, value: string): string =>
    `<div class="row"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`;

  return `
    <div class="center">
      <div class="clinic">${escapeHtml(CLINIC.name)}</div>
      <div class="sub">${escapeHtml(CLINIC.address)}</div>
      <div class="sub">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(CLINIC.hours)} WIB</div>
      <div class="title">Struk Pembayaran (Cetak Ulang)</div>
    </div>
    <div class="rule"></div>
    ${row('No. Invoice', invoiceNo)}
    ${row('Tanggal Lunas', paid)}
    ${row('Pasien', patient)}
    ${row(identifierLabel, identifier)}
    ${row('Petugas Kasir', cashier)}
    <div class="rule"></div>
    ${itemHtml}
    <div class="rule"></div>
    ${row('Subtotal', formatIDR(subtotal))}
    ${discount > 0 ? row(discountLabel, `− ${formatIDR(discount)}`) : ''}
    ${row('Total Dibayar', formatIDR(total))}
    ${hasTendered ? row('Uang Diterima', formatIDR(tenderedRaw)) : ''}
    ${hasTendered ? row('Kembalian', formatIDR(change)) : ''}
    <div class="rule"></div>
    ${row('Metode Pembayaran', method)}
    ${edcReference ? row('Kode EDC', edcReference) : ''}
    ${row('Status', 'LUNAS')}
    <div class="rule"></div>
    <div class="foot">
      Dicetak ulang ${escapeHtml(printed)}<br />
      Terima kasih. Simpan struk ini sebagai bukti pembayaran.
    </div>
  `;
};
