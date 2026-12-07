import { jsPDF } from 'jspdf';
import { formatDateLong } from './date';
import { visitSections } from './medicalRecordDoc';
import { CLINIC, DOCTOR, type Booking, type PastVisit } from '../stores/seed';
import type { MedicalRecord } from '../stores/clinic';

const BRAND = '#6B4C35';
const INK = '#1F1D1A';
const MUTED = '#6E6A63';
const BORDER = '#D6D1C6';

const safeFile = (value: string): string =>
  value
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60) || 'rekam-medis';

const fileOf = (booking: Booking, visit: PastVisit): string =>
  `Rekam-Medis-${safeFile(booking.rm || booking.code)}-${safeFile(
    String(visit.code ?? booking.code),
  )}.pdf`;

/**
 * Satu-satunya sumber tampilan rekam medis: dipakai untuk "Lihat" (PDF di tab
 * baru) dan "Cetak" (PDF yang sama, lalu dialog cetak). Dengan begitu hasil
 * cetak tidak mungkin berbeda dari PDF yang dilihat.
 */
export const buildRecordPdf = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
): jsPDF => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({
    title: `Rekam Medis ${booking.name} — ${visit.code ?? booking.code}`,
    subject: 'Rekam medis rawat jalan',
    author: CLINIC.name,
    creator: CLINIC.name,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const labelWidth = 43;
  const valueX = margin + labelWidth;
  const valueWidth = contentWidth - labelWidth - 3;
  const footerTop = pageHeight - 16;
  let y = 0;

  const newPage = () => {
    doc.addPage();
    y = 18;
  };
  const ensure = (height: number) => {
    if (y + height > footerTop - 4) newPage();
  };

  // ── Kop klinik ─────────────────────────────────────────────
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(BRAND);
  doc.text(CLINIC.name.toUpperCase(), margin, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(MUTED);
  const addressLines = doc.splitTextToSize(
    `${CLINIC.address} · WhatsApp ${CLINIC.whatsapp} · ${CLINIC.hours} WIB`,
    contentWidth,
  );
  doc.text(addressLines, margin, 23.5);
  y = 23.5 + addressLines.length * 3.4 + 1.5;

  doc.setDrawColor(BORDER);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  // ── Judul dokumen ──────────────────────────────────────────
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(INK);
  doc.text('REKAM MEDIS RAWAT JALAN', margin, y);

  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(MUTED);
  doc.text(String(visit.code ?? booking.code), pageWidth - margin, y, { align: 'right' });
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.text(visit.date || formatDateLong(booking.date ?? '', 'id'), pageWidth - margin, y, {
    align: 'right',
  });
  y += 7;

  // ── Identitas pasien ───────────────────────────────────────
  const identity: Array<[string, string]> = [
    ['Nama pasien', booking.name || '—'],
    ['No. RM', booking.rm || '—'],
    ['No. HP', booking.phone || '—'],
    ['Kode kunjungan', String(visit.code ?? booking.code) || '—'],
    // Jam hanya milik kunjungan yang sedang dibuka; riwayat kunjungan lain
    // tidak boleh memakai jam booking hari ini.
    [
      'Tanggal / jam',
      [visit.date, visit.code === booking.code ? booking.time : ''].filter(Boolean).join(' · ') ||
        '—',
    ],
    ['Dokter pemeriksa', DOCTOR.name],
  ];
  identity.forEach(([label, value]) => {
    ensure(6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(MUTED);
    doc.text(label, margin, y + 3);
    doc.setTextColor(INK);
    doc.text(doc.splitTextToSize(value, contentWidth - 45), pageWidth - margin, y + 3, {
      align: 'right',
    });
    doc.setDrawColor('#EFECE5');
    doc.line(margin, y + 5.4, pageWidth - margin, y + 5.4);
    y += 6.4;
  });
  y += 3;

  // ── Bagian rekam medis ─────────────────────────────────────
  const sections = visitSections(record, visit);
  sections.forEach((section) => {
    ensure(11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(BRAND);
    doc.text(section.title.toUpperCase(), margin, y + 3.6);
    y += 5;
    doc.setDrawColor(BORDER);
    doc.setLineWidth(0.25);
    doc.line(margin, y, pageWidth - margin, y);
    y += 2;

    section.rows.forEach(([label, value]) => {
      const valueLines = doc.splitTextToSize(value, valueWidth);
      const rowHeight = Math.max(6, valueLines.length * 3.9 + 2.4);
      ensure(rowHeight);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(MUTED);
      doc.text(doc.splitTextToSize(label, labelWidth - 3), margin, y + 3.4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(INK);
      doc.text(valueLines, valueX, y + 3.4);
      doc.setDrawColor('#EFECE5');
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowHeight - 0.8, pageWidth - margin, y + rowHeight - 0.8);
      y += rowHeight;
    });
    y += 3.5;
  });

  // ── Tanda tangan pasien & dokter ───────────────────────────
  ensure(42);
  const signWidth = 55;
  const leftX = margin + 3;
  const rightX = pageWidth - margin - signWidth - 3;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(MUTED);
  doc.text('Pasien / Keluarga', leftX + signWidth / 2, y + 4, { align: 'center' });
  doc.text('Dokter Pemeriksa', rightX + signWidth / 2, y + 4, { align: 'center' });

  const signature = record?.signature;
  if (signature && signature.startsWith('data:image')) {
    try {
      doc.addImage(signature, 'PNG', rightX + (signWidth - 40) / 2, y + 6, 40, 15);
    } catch {
    }
  }

  const lineY = y + (signature ? 23 : 19);
  doc.setDrawColor(INK);
  doc.setLineWidth(0.25);
  doc.line(leftX, lineY, leftX + signWidth, lineY);
  doc.line(rightX, lineY, rightX + signWidth, lineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(INK);
  doc.text(booking.name || '—', leftX + signWidth / 2, lineY + 4, { align: 'center' });
  doc.text(DOCTOR.name, rightX + signWidth / 2, lineY + 4, { align: 'center' });
  y = lineY + 4;

  // ── Footer di setiap halaman ───────────────────────────────
  const total = doc.getNumberOfPages();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    doc.setTextColor(MUTED);
    doc.text(
      `Dokumen rahasia medis · ${visit.code ?? booking.code} · read-only`,
      margin,
      footerTop + 6,
    );
    doc.text(`Halaman ${page} dari ${total}`, pageWidth - margin, footerTop + 6, {
      align: 'right',
    });
    doc.setDrawColor(BORDER);
    doc.setLineWidth(0.2);
    doc.line(margin, footerTop + 2, pageWidth - margin, footerTop + 2);
  }

  return doc;
};

/** Buka PDF rekam medis read-only di tab baru. */
export const openRecordPdf = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
): boolean => {
  const doc = buildRecordPdf(booking, visit, record);
  try {
    const url = String(doc.output('bloburl'));
    const win = window.open(url, '_blank');
    if (win) {
      win.opener = null;
      win.focus();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return true;
    }
  } catch {
  }
  doc.save(fileOf(booking, visit));
  return false;
};

/**
 * Cetak memakai PDF yang sama dengan mode Lihat. Dialog cetak dibuka dari
 * viewer PDF; bila pop-up diblokir, file diunduh dan bisa dicetak manual.
 */
export const printRecordPdf = (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
): 'opened' | 'downloaded' => {
  const doc = buildRecordPdf(booking, visit, record);
  try {
    const url = String(doc.output('bloburl'));
    const win = window.open(url, '_blank');
    if (win) {
      win.opener = null;
      let triggered = false;
      const trigger = () => {
        if (triggered) return;
        triggered = true;
        try {
          win.focus();
          win.print();
        } catch {
        }
      };
      // Viewer PDF memuat dokumen secara asinkron; tunggu load lalu beri jeda.
      // Timeout kedua menjadi jaring pengaman bila event load tidak tersedia.
      win.addEventListener('load', () => window.setTimeout(trigger, 350));
      window.setTimeout(trigger, 1500);
      window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
      return 'opened';
    }
  } catch {
  }
  doc.save(fileOf(booking, visit));
  return 'downloaded';
};
