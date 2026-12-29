import { PDFDocument } from '@cantoo/pdf-lib';



const DEFAULT_OWNER_PASSWORD = 'derma-ve-pdf-owner';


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
