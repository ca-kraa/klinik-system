import { CLINIC, DOCTOR } from '../stores/seed';
import { formatIDR } from './format';

export type ReceiptPdfResult = 'downloaded' | 'failed';

export interface ReceiptPdfItem {
  label: string;
  qty: number;
  unit: number;
}

export interface ReceiptPdfData {
  invoiceNo: string;
  /** Nomor yang dipakai untuk rekonsiliasi, mis. INV-2026-0003-E2B82A. */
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

const WIDTH = 210;
const HEIGHT = 297;
const MARGIN = 14;
const CONTENT = WIDTH - MARGIN * 2;
const BROWN: [number, number, number] = [107, 76, 53];
const INK: [number, number, number] = [31, 29, 26];
const MUTED: [number, number, number] = [110, 106, 99];
const GREEN: [number, number, number] = [63, 98, 77];
const CREAM: [number, number, number] = [247, 244, 238];
const LINE: [number, number, number] = [216, 210, 198];

const dateOf = (value?: string | null): string =>
  value
    ? new Date(value).toLocaleString('id-ID', {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta',
      })
    : '—';

const dateOnly = (value?: string | null): string =>
  value
    ? new Date(value).toLocaleDateString('id-ID', {
        dateStyle: 'long',
        timeZone: 'Asia/Jakarta',
      })
    : new Date().toLocaleDateString('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });

const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
};

/**
 * Nota pembayaran berbasis teks (jsPDF), bukan hasil potret HTML.
 * Teks dapat dipilih, dicari, dan disalin di pembaca PDF.
 */
export const downloadReceiptPdf = async (
  data: ReceiptPdfData,
  filename: string,
): Promise<ReceiptPdfResult> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'failed';
  try {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({
      title: `Nota ${data.invoiceNo}`,
      subject: 'Nota pembayaran',
      creator: 'Klinik',
    });

    const paid = dateOf(data.paidAt);
    const discount = Math.max(0, Number(data.discount ?? 0));
    const doctor = data.doctor?.trim() || DOCTOR.name;
    let y = MARGIN;

    const line = (at: number) => {
      pdf.setDrawColor(...LINE);
      pdf.setLineWidth(0.25);
      pdf.line(MARGIN, at, WIDTH - MARGIN, at);
    };

    const labelValue = (label: string, value: string, x: number, width: number) => {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...MUTED);
      pdf.text(label.toUpperCase(), x, y);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(...INK);
      const lines = pdf.splitTextToSize(value || '—', width);
      pdf.text(lines[0] ?? '—', x, y + 4.2);
      return 4.2;
    };

    const drawLetterhead = () => {
      pdf.setFillColor(...BROWN);
      pdf.roundedRect(MARGIN, MARGIN, 16, 16, 1.2, 1.2, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(DOCTOR.initials || 'NK', MARGIN + 8, MARGIN + 10.2, { align: 'center' });

      pdf.setTextColor(...BROWN);
      pdf.setFontSize(14);
      pdf.text(CLINIC.name.toUpperCase(), MARGIN + 21, MARGIN + 7);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...MUTED);
      pdf.text(CLINIC.address, MARGIN + 21, MARGIN + 12);
      pdf.text(`WhatsApp ${CLINIC.whatsapp} - ${CLINIC.hours} WIB`, MARGIN + 21, MARGIN + 16);
      line(MARGIN + 21);
    };

    drawLetterhead();
    y = 40;

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(...BROWN);
    pdf.text('NOTA PEMBAYARAN', MARGIN, y);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...MUTED);
    pdf.text(`No. Invoice: ${data.invoiceNo}`, WIDTH - MARGIN, y - 4, { align: 'right' });
    pdf.text(paid, WIDTH - MARGIN, y, { align: 'right' });
    line(y + 4);
    y += 11;

    pdf.setFillColor(...CREAM);
    pdf.roundedRect(MARGIN, y, CONTENT, 27, 1, 1, 'F');
    const col1 = MARGIN + 4;
    const col2 = MARGIN + CONTENT / 2 + 2;
    const colWidth = CONTENT / 2 - 6;
    labelValue('Pasien', data.patient, col1, colWidth);
    labelValue('No. RM', data.rm || '—', col2, colWidth);
    y += 9;
    labelValue('Dokter Pemeriksa', doctor, col1, colWidth);
    labelValue('Kode Kunjungan', data.code || '—', col2, colWidth);
    y += 9;
    labelValue('Metode Pembayaran', data.method || '—', col1, colWidth);
    labelValue('Ref Pembayaran', data.ref || data.invoiceNo, col2, colWidth);
    y += 15;

    const drawItemsHeader = () => {
      pdf.setFillColor(...BROWN);
      pdf.rect(MARGIN, y, CONTENT, 8, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.2);
      pdf.text('LAYANAN / OBAT', MARGIN + 3, y + 5.2);
      pdf.text('QTY', MARGIN + 119, y + 5.2, { align: 'right' });
      pdf.text('HARGA', MARGIN + 151, y + 5.2, { align: 'right' });
      pdf.text('JUMLAH', WIDTH - MARGIN - 3, y + 5.2, { align: 'right' });
      y += 8;
    };

    const newPage = () => {
      pdf.addPage();
      drawLetterhead();
      y = 38;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(9);
      pdf.setTextColor(...BROWN);
      pdf.text(`NOTA PEMBAYARAN - ${data.invoiceNo}`, MARGIN, y);
      y += 6;
      drawItemsHeader();
    };

    const ensureSpace = (needed: number) => {
      if (y + needed > HEIGHT - 30) newPage();
    };

    drawItemsHeader();
    data.items.forEach((item, index) => {
      const labelLines = pdf.splitTextToSize(item.label || '—', 105);
      const rowHeight = Math.max(7, labelLines.length * 4 + 2.5);
      ensureSpace(rowHeight);
      if (index % 2 === 1) {
        pdf.setFillColor(...CREAM);
        pdf.rect(MARGIN, y, CONTENT, rowHeight, 'F');
      }
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...INK);
      pdf.text(labelLines, MARGIN + 3, y + 4.8);
      pdf.text(String(item.qty), MARGIN + 119, y + 4.8, { align: 'right' });
      pdf.text(formatIDR(item.unit), MARGIN + 151, y + 4.8, { align: 'right' });
      pdf.text(formatIDR(item.qty * item.unit), WIDTH - MARGIN - 3, y + 4.8, {
        align: 'right',
      });
      y += rowHeight;
    });

    ensureSpace(42);
    line(y + 1);
    y += 5;

    const totalX = WIDTH - MARGIN - 3;
    const totals = [
      ['Subtotal', formatIDR(data.subtotal)],
      ...(discount > 0 ? [['Diskon', `- ${formatIDR(discount)}`]] : []),
      ['Total dibayar', formatIDR(data.total)],
    ];
    totals.forEach(([label, value], index) => {
      const isTotal = index === totals.length - 1;
      pdf.setFont('helvetica', isTotal ? 'bold' : 'normal');
      pdf.setFontSize(isTotal ? 10 : 8);
      pdf.setTextColor(...(isTotal ? INK : MUTED));
      pdf.text(label, MARGIN + 112, y);
      pdf.setTextColor(...INK);
      pdf.text(value, totalX, y, { align: 'right' });
      y += isTotal ? 8 : 5;
    });

    if (data.tendered !== undefined) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...MUTED);
      pdf.text('Diterima', MARGIN + 112, y);
      pdf.setTextColor(...INK);
      pdf.text(formatIDR(data.tendered), totalX, y, { align: 'right' });
      y += 5;
    }

    // Cap LUNAS di area ringkasan total, tetap sebagai teks PDF.
    const stampX = MARGIN + 4;
    const stampY = Math.min(y - 17, HEIGHT - 65);
    pdf.setDrawColor(...GREEN);
    pdf.setLineWidth(0.8);
    pdf.roundedRect(stampX, stampY, 47, 14, 1.5, 1.5, 'S');
    pdf.setTextColor(...GREEN);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(15);
    pdf.text('LUNAS', stampX + 23.5, stampY + 8, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.5);
    pdf.text(paid, stampX + 23.5, stampY + 12, { align: 'center' });

    y = Math.max(y + 8, HEIGHT - 48);
    const endorseX = WIDTH - MARGIN - 62;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...MUTED);
    pdf.text(`Jakarta, ${dateOnly(data.paidAt)}`, endorseX, y);
    pdf.setDrawColor(...LINE);
    pdf.line(endorseX, y + 13, endorseX + 55, y + 13);
    pdf.setTextColor(...INK);
    pdf.text('Administrasi / Kasir', endorseX, y + 17);
    pdf.setTextColor(...MUTED);
    pdf.text(data.cashier?.trim() || CLINIC.name, endorseX, y + 21);

    pdf.setFontSize(6.8);
    pdf.setTextColor(...MUTED);
    pdf.text(
      'Terima kasih. Nota ini adalah bukti pembayaran yang sah. Data kunjungan bersifat rahasia.',
      WIDTH / 2,
      HEIGHT - 12,
      { align: 'center' },
    );

    downloadBlob(pdf.output('blob'), filename);
    return 'downloaded';
  } catch {
    return 'failed';
  }
};
