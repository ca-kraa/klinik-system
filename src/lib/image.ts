import { apiUrl } from './apiBase';
import { withAppHeaders } from './platform';

export const MAX_PRESCRIPTION_BYTES = 10 * 1024 * 1024;

/**
 * Kompres foto klinis menjadi data URL JPEG agar ikut tersimpan di rekam medis
 * dan tampil sama di pratinjau, cetak, serta PDF server.
 */
export const compressImageToDataUrl = (
  file: File,
  { maxSide = 1000, quality = 0.78 }: { maxSide?: number; quality?: number } = {},
): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('File bukan gambar.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Foto gagal dibaca.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Foto gagal diproses.'));
      image.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height || 1));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Kanvas gambar tidak tersedia.'));
          return;
        }
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      image.src = String(reader.result ?? '');
    };
    reader.readAsDataURL(file);
  });

export interface PreparedPhoto {
  /** URL media internal hasil unggahan ke arsip R2. */
  url: string;
}

export interface UploadPhotoOptions {
  onProgress?: (percent: number) => void;
  onStage?: (stage: 'uploading' | 'saving') => void;
}

export class PhotoUploadError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'PhotoUploadError';
    this.code = code;
  }
}

/**
 * Unggah foto resep ke server. Server mengonversi ke WebP dan menyimpannya di
 * arsip; klien hanya menerima URL media internal.
 */
export const uploadPrescriptionPhoto = (
  file: File,
  options: UploadPhotoOptions = {},
): Promise<PreparedPhoto> =>
  new Promise((resolve, reject) => {
    if (!file || file.size === 0) {
      reject(new PhotoUploadError('file_required', 'Pilih foto resep terlebih dahulu.'));
      return;
    }
    if (file.size > MAX_PRESCRIPTION_BYTES) {
      reject(new PhotoUploadError('image_too_large', 'Ukuran foto terlalu besar.'));
      return;
    }
    const form = new FormData();
    form.append('file', file, file.name || 'resep.jpg');

    const request = new XMLHttpRequest();
    request.open('POST', apiUrl('/api/upload/resep'));
    request.withCredentials = true;
    withAppHeaders().forEach((value, key) => request.setRequestHeader(key, value));
    request.responseType = 'json';
    // Batas waktu unggah agar loading foto tidak menggantung selamanya.
    request.timeout = 15_000;

    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };
    request.upload.onload = () => {
      options.onProgress?.(100);
      options.onStage?.('saving');
    };
    request.onload = () => {
      const data = (request.response ?? {}) as {
        url?: string;
        error?: { code?: string; message?: string };
      };
      if (request.status >= 200 && request.status < 300 && data.url) {
        options.onProgress?.(100);
        resolve({ url: data.url });
        return;
      }
      reject(
        new PhotoUploadError(
          data.error?.code ?? 'upload_failed',
          data.error?.message ?? 'Foto gagal diunggah. Coba lagi.',
        ),
      );
    };
    request.onerror = () => {
      reject(new PhotoUploadError('upload_unreachable', 'Foto gagal diunggah. Periksa koneksi Anda.'));
    };
    request.onabort = () => {
      reject(new PhotoUploadError('upload_aborted', 'Unggahan dibatalkan.'));
    };
    request.ontimeout = () => {
      reject(new PhotoUploadError('upload_timeout', 'Unggahan terlalu lama. Coba lagi.'));
    };
    options.onStage?.('uploading');
    request.send(form);
  });
