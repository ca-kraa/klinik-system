import { CLINIC, DOCTOR } from './clinicConfig.ts';
import { escapeHtml } from './escapeHtml.ts';
import { buildDocumentHtml } from './print.ts';
import type { Booking } from '../stores/seed.ts';

export const ticketStyles = `
.tk-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 6mm; border-bottom: 0.7mm solid #6B4C35; padding-bottom: 3mm; }
.tk-clinic { display: flex; gap: 3mm; align-items: flex-start; }
.tk-mark { width: 13mm; height: 13mm; border-radius: 2mm; background: #6B4C35; color: #FAF7F2; display: flex; align-items: center; justify-content: center; font-size: 13pt; font-weight: 700; flex-shrink: 0; }
.tk-name { margin: 0; font-size: 14pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #4A3423; }
.tk-meta { margin: 0.6mm 0 0; font-size: 8pt; color: #6E5D4F; }
.tk-title { margin: 0; font-size: 13pt; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: #4A3423; text-align: right; }
.tk-sub { margin: 0.8mm 0 0; font-size: 8pt; color: #6E5D4F; text-align: right; }
.tk-card { margin-top: 5mm; border: 0.25mm solid #D8D2C6; border-radius: 2mm; padding: 5mm; background: #FBF8F4; }
.tk-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 4mm; border-bottom: 0.25mm solid #E2D7C9; padding-bottom: 3mm; }
.tk-eyebrow { margin: 0; font-size: 7pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #6E5D4F; }
.tk-code { margin: 1mm 0 0; font-family: Consolas, ui-monospace, monospace; font-size: 28pt; font-weight: 700; line-height: 1; color: #1F1D1A; }
.tk-public { margin: 1.2mm 0 0; font-family: Consolas, ui-monospace, monospace; font-size: 7.6pt; color: #6E5D4F; }
.tk-badge { display: inline-block; border: 0.25mm solid #3F624D; border-radius: 1mm; background: #EBF2EE; color: #3F624D; padding: 0.6mm 2mm; font-size: 7pt; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
.tk-rows { width: 100%; border-collapse: collapse; margin-top: 3mm; }
.tk-rows th, .tk-rows td { padding: 1.6mm 0; border-bottom: 0.2mm solid #EDE6DB; font-size: 9pt; vertical-align: top; }
.tk-rows th { text-align: left; font-size: 8pt; font-weight: 500; color: #6E5D4F; width: 42%; }
.tk-rows td { text-align: right; font-weight: 600; color: #1F1D1A; }
.tk-rows tr:last-child th, .tk-rows tr:last-child td { border-bottom: 0; }
.tk-qr { margin-top: 3.5mm; display: flex; gap: 5mm; align-items: flex-start; border: 0.25mm solid #E2D7C9; border-radius: 2mm; padding: 4mm; background: #fff; break-inside: avoid; page-break-inside: avoid; }
.tk-qr svg { width: 36mm; height: 36mm; flex-shrink: 0; display: block; }
.tk-qr strong { display: block; font-size: 9pt; color: #1F1D1A; margin-bottom: 1.5mm; }
.tk-qr p { margin: 0 0 1.5mm; font-size: 8pt; line-height: 1.45; color: #6E5D4F; }
.tk-note { margin: 3mm 0 0; font-size: 8pt; color: #8A5A19; }
.tk-url { margin: 3mm 0 0; font-size: 7.6pt; color: #6E5D4F; overflow-wrap: anywhere; }
.tk-url + .tk-url { margin-top: 1mm; }
.tk-link { color: #6B4C35; font-weight: 600; text-decoration: underline; }
.tk-foot { margin-top: 5mm; border-top: 0.2mm solid #E6DDD0; padding-top: 2mm; text-align: center; font-size: 7.4pt; color: #6E5D4F; }
`;

const CATEGORY_LABEL: Record<Booking['category'], string> = {
  Kulit: 'Kulit',
  Kelamin: 'Kelamin',
  Estetika: 'Estetika',
  Resep: 'Tebus Resep',
};

/** Format tanggal ISO menjadi DD-MM-YYYY, sama dengan formatDateLong aplikasi. */
const formatDate = (iso: string): string =>
  /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : iso;

const formatClock = (time: string): string => {
  const [hour, minute] = String(time ?? '').split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return time;
  return `${String(hour).padStart(2, '0')}.${String(minute).padStart(2, '0')}`;
};

/** Body HTML tiket; sumber tunggal untuk Cetak dan PDF. */
export const buildTicketBody = (
  booking: Booking,
  qrSvg: string,
  rescheduleUrl: string,
): string => {
  const rows: Array<[string, string]> = [
    ['Tanggal', formatDate(booking.date ?? '')],
    ...(booking.handledBy === 'doctor'
      ? ([['Nomor Antrean', booking.code]] as Array<[string, string]>)
      : ([['Waktu', `${formatClock(booking.time)} WIB`]] as Array<[string, string]>)),
    ['Dokter', DOCTOR.name],
    ['Kunjungan', CATEGORY_LABEL[booking.category] ?? booking.category],
    ['Pasien', booking.name],
    ['No. Rekam Medis', booking.rm ?? '—'],
  ];
  const rowHtml = rows
    .map(
      ([label, value]) =>
        `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`,
    )
    .join('');
  return `
    <header class="tk-head">
      <div class="tk-clinic">
        <div class="tk-mark" aria-hidden="true">${escapeHtml(DOCTOR.initials || 'NK')}</div>
        <div>
          <p class="tk-name">${escapeHtml(CLINIC.name)}</p>
          <p class="tk-meta">${escapeHtml(CLINIC.address)}</p>
          <p class="tk-meta">WhatsApp ${escapeHtml(CLINIC.whatsapp)} · ${escapeHtml(CLINIC.hours)} WIB</p>
        </div>
      </div>
      <div>
        <p class="tk-title">Tiket Antrean Digital</p>
        <p class="tk-sub">${escapeHtml(CLINIC.name)}</p>
      </div>
    </header>
    <section class="tk-card">
      <div class="tk-top">
        <div>
          <p class="tk-eyebrow">Tiket Antrean Digital</p>
          <p class="tk-code">${escapeHtml(booking.code)}</p>
          <p class="tk-public">ID tiket: ${escapeHtml(booking.publicId ?? booking.code)}</p>
        </div>
        <span class="tk-badge">Terkonfirmasi</span>
      </div>
      <table class="tk-rows"><tbody>${rowHtml}</tbody></table>
      <div class="tk-qr">
        ${qrSvg}
        <div>
          <strong>Bawa bukti tiket ini ke praktik untuk verifikasi data pasien di resepsionis.</strong>
          <p>Pindai QR untuk membaca data tiket pasien.</p>
          <p>Datang 15 menit sebelum jadwal dan tunjukkan tiket ini di resepsionis. Bawa kartu identitas asli untuk verifikasi.</p>
        </div>
      </div>
      ${
        booking.category === 'Resep'
          ? `<p class="tk-note">${escapeHtml(
              booking.prescriptionVerified
                ? 'Resep sudah diverifikasi front desk dan masuk antrean apotek.'
                : 'Bawa resep asli ke meja registrasi. Setelah diverifikasi front desk, obat masuk antrean apotek.',
            )}</p>`
          : booking.profileIncomplete
            ? `<p class="tk-note">${escapeHtml(
                'Data diri Anda belum lengkap. Silakan lanjutkan registrasi langsung di front desk atau layanan registrasi praktik sebelum konsultasi.',
              )}</p>`
            : ''
      }
      <p class="tk-url">Ubah jadwal: <a class="tk-link" href="${escapeHtml(rescheduleUrl)}" target="_blank" rel="noopener">Klik di sini untuk mengubah jadwal / cek status tiket</a></p>
      <p class="tk-url">${escapeHtml(rescheduleUrl)}</p>
    </section>
    <p class="tk-foot">Tunjukkan tiket ini di resepsionis. Simpan sebagai bukti booking yang sah.</p>
  `;
};

/** Dokumen HTML utuh tiket; dipakai Print (klien) dan PDF vector (server). */
export const buildTicketDocumentHtml = (
  booking: Booking,
  qrSvg: string,
  rescheduleUrl: string,
): string =>
  buildDocumentHtml(`Tiket ${booking.code}`, buildTicketBody(booking, qrSvg, rescheduleUrl), ticketStyles);
