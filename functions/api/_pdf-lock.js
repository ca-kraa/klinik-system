import { PDFDocument } from '@cantoo/pdf-lib';

// Password default bila PDF_OWNER_PASSWORD belum diisi di Cloudflare Pages.
// Bukan rahasia; tetap disarankan mengisi env var di Production dan Preview.
const DEFAULT_OWNER_PASSWORD = 'derma-ve-pdf-owner';

/**
 * Kunci izin PDF vector hasil page.pdf(): boleh cetak resolusi tinggi dan
 * salin/aksesibilitas, tolak ubah/annotasi/form/rakit ulang. Tanpa user
 * password agar dokumen terbuka tanpa prompt. Tidak merasterisasi halaman.
 */
export const lockPdf = async (env, bytes) => {
  const ownerPassword = String(env?.PDF_OWNER_PASSWORD ?? '').trim() || DEFAULT_OWNER_PASSWORD;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.encrypt({
    userPassword: '',
    ownerPassword,
    algorithm: 'AES-256',
    permissions: {
      printing: 'highResolution',
      modifying: false,
      copying: true,
      annotating: false,
      fillingForms: false,
      contentAccessibility: true,
      documentAssembly: false,
    },
  });
  const saved = await doc.save();
  return new Uint8Array(saved);
};
