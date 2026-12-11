const MAX_DIMENSION = 1200;
const JPEG_QUALITY = 0.72;
const WEBP_QUALITY = 0.82;

const loadImage = (source: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gambar tidak bisa dibaca.'));
    image.src = source;
  });

const drawTo = (
  image: HTMLImageElement,
  type: string,
  quality?: number,
  maxDimension = MAX_DIMENSION,
): string => {
  const ratio = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  const context = canvas.getContext('2d');
  if (!context) return '';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, quality);
};

export const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const source = String(reader.result ?? '');
      try {
        const image = await loadImage(source);
        resolve(drawTo(image, 'image/jpeg', JPEG_QUALITY) || source);
      } catch {
        resolve(source);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Konversi foto ke WebP sebelum dikirim/disimpan. */
export const fileToWebpDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const source = String(reader.result ?? '');
      try {
        const image = await loadImage(source);
        let webp = drawTo(image, 'image/webp', WEBP_QUALITY);
        // Jaga payload tetap kecil walau foto asal mendekati 5 MB.
        if (webp.length > 1_400_000) {
          webp = drawTo(image, 'image/webp', 0.62, 800);
        }
        resolve(webp || source);
      } catch {
        resolve(source);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export interface PreparedPhoto {
  dataUrl: string;
  /** URL ImgBB bila unggahan berhasil; fallback ke data URL lokal. */
  url: string;
}

/**
 * WebP-kan lalu unggah ke ImgBB lewat backend. Tanpa IMGBB_API_KEY (atau saat
 * jaringan gagal) foto tetap tersimpan sebagai data URL agar alur tidak putus.
 */
export const preparePrescriptionPhoto = async (file: File): Promise<PreparedPhoto> => {
  const dataUrl = await fileToWebpDataUrl(file);
  try {
    const response = await fetch('/api/uploads/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ image: dataUrl, name: file.name.replace(/\.[^.]+$/, '') }),
    });
    if (response.ok) {
      const data = (await response.json()) as { url?: string };
      if (data.url) return { dataUrl, url: data.url };
    }
  } catch {
  }
  return { dataUrl, url: dataUrl };
};
