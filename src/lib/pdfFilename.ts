export const safePdfFilename = (value: string): string =>
  value.replace(/[\\/:*?"<>|]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'dokumen';

export const recordPdfFilename = (rm: string | undefined, name: string): string =>
  `Rekam-Medis_${safePdfFilename(rm || 'Tanpa-RM')}_${safePdfFilename(name)}.pdf`;
