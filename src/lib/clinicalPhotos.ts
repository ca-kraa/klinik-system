import type { MedicalRecord } from '../stores/clinic';

export interface ClinicalPhotoItem {
  id: string;
  url: string;
  filename?: string;
  caption?: string;
}


export const isClinicalPhotoSource = (value?: string): boolean => {
  const src = String(value ?? '').trim();
  return Boolean(
    src &&
      (/^data:image\//i.test(src) || /^https?:\/\//i.test(src) || src.startsWith('/api/media/')),
  );
};


export const clinicalPhotoItems = (record?: MedicalRecord): ClinicalPhotoItem[] => {
  if (!record || !Array.isArray(record.clinicalPhotos)) return [];
  return record.clinicalPhotos
    .map((url, index) => ({
      id: `${record.signatureAt ?? record.updatedAt ?? 'foto'}-${index}`,
      url: String(url ?? '').trim(),
      filename: record.clinicalPhotoNames?.[index]?.trim() || undefined,
    }))
    .filter((photo) => isClinicalPhotoSource(photo.url));
};
