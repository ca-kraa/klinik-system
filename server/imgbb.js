import { envValue } from './env.js';

const IMGBB_ENDPOINT = 'https://api.imgbb.com/1/upload';
const MAX_BASE64_CHARS = 2_000_000;
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/;

export const imgbbConfigured = () => Boolean(envValue('IMGBB_API_KEY'));

/**
 * Unggah gambar (data URL base64) ke ImgBB. Klien sudah mengonversi ke WebP;
 * server hanya memvalidasi tipe/ukuran agar API key tidak pernah ke browser.
 */
export const uploadToImgbb = async (dataUrl, name = '') => {
  const key = envValue('IMGBB_API_KEY');
  if (!key) {
    return { ok: false, code: 'upload_not_configured', message: 'IMGBB_API_KEY belum diisi.' };
  }
  const match = String(dataUrl ?? '').match(DATA_URL);
  if (!match) {
    return { ok: false, code: 'invalid_image', message: 'Format gambar harus JPEG, PNG, atau WebP.' };
  }
  const [, , base64] = match;
  if (base64.length > MAX_BASE64_CHARS) {
    return { ok: false, code: 'image_too_large', message: 'Ukuran gambar terlalu besar (maks ±1,5 MB).' };
  }

  const form = new FormData();
  form.append('image', base64);
  if (name) form.append('name', String(name).slice(0, 80));

  try {
    const response = await fetch(`${IMGBB_ENDPOINT}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.success === false || !data?.data?.url) {
      return {
        ok: false,
        code: 'upload_failed',
        message: data?.error?.message || 'ImgBB menolak unggahan.',
      };
    }
    return {
      ok: true,
      url: data.data.url,
      displayUrl: data.data.display_url ?? data.data.url,
      deleteUrl: data.data.delete_url ?? null,
      mime: match[1],
    };
  } catch (error) {
    return {
      ok: false,
      code: 'upload_unreachable',
      message: error?.name === 'TimeoutError' ? 'ImgBB tidak merespons.' : 'ImgBB tidak terjangkau.',
    };
  }
};
