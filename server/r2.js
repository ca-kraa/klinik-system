import { envValue } from './env.js';

const CF_API = 'https://api.cloudflare.com/client/v4';

const accountId = () => envValue('CLOUDFLARE_ACCOUNT_ID');
const apiToken = () => envValue('CLOUDFLARE_API_TOKEN');

export const r2Bucket = () => envValue('CLOUDFLARE_R2_BUCKET', 'klinik-media');

/** Konfigurasi R2 dianggap siap bila account ID dan API token tersedia. */
export const r2Configured = () => Boolean(accountId() && apiToken());

const authHeaders = () => ({ Authorization: `Bearer ${apiToken()}` });

const encodeKey = (key) =>
  String(key)
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');

const bucketUrl = (bucket = r2Bucket()) =>
  `${CF_API}/accounts/${encodeURIComponent(accountId())}/r2/buckets/${encodeURIComponent(bucket)}`;

const objectUrl = (key, bucket = r2Bucket()) =>
  `${bucketUrl(bucket)}/objects/${encodeKey(key)}`;

const cloudflareError = (data, fallback) => {
  const first = Array.isArray(data?.errors) ? data.errors[0] : null;
  return String(first?.message ?? data?.message ?? fallback ?? 'Permintaan Cloudflare gagal.');
};

// Status bucket di-cache per akun/bucket agar pengecekan hanya terjadi pada
// unggahan pertama, bukan setiap kali foto resep diunggah.
const bucketChecks = new Map();

const createBucketIfNeeded = async (bucket) => {
  const check = await fetch(bucketUrl(bucket), {
    headers: authHeaders(),
    signal: AbortSignal.timeout(15_000),
  });
  if (check.ok) return { ok: true };
  if (check.status !== 404) {
    const data = await check.json().catch(() => ({}));
    return {
      ok: false,
      code: 'r2_bucket_check_failed',
      message: cloudflareError(data, 'Gagal memeriksa bucket R2.'),
    };
  }
  const created = await fetch(`${CF_API}/accounts/${encodeURIComponent(accountId())}/r2/buckets`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: bucket }),
    signal: AbortSignal.timeout(15_000),
  });
  if (created.ok) return { ok: true };
  const data = await created.json().catch(() => ({}));
  // Balapan dua unggahan pertama: bucket sudah dibuat oleh proses lain.
  const message = cloudflareError(data, '');
  if (created.status === 409 || /already exists|sudah ada/i.test(message)) {
    return { ok: true };
  }
  return {
    ok: false,
    code: 'r2_bucket_create_failed',
    message: message || 'Gagal membuat bucket R2.',
  };
};

/** Pastikan bucket ada; buat otomatis lewat API Cloudflare bila belum ada. */
export const ensureR2Bucket = async () => {
  if (!r2Configured()) {
    return {
      ok: false,
      code: 'upload_not_configured',
      message: 'Penyimpanan foto resep belum dikonfigurasi di server.',
    };
  }
  const bucket = r2Bucket();
  const cacheKey = `${accountId()}:${bucket}`;
  if (bucketChecks.has(cacheKey)) {
    const cached = await bucketChecks.get(cacheKey);
    if (cached.ok) return cached;
    bucketChecks.delete(cacheKey);
  }
  const promise = createBucketIfNeeded(bucket).catch((error) => ({
    ok: false,
    code: 'upload_unreachable',
    message:
      error?.name === 'TimeoutError'
        ? 'Penyimpanan foto tidak merespons.'
        : 'Penyimpanan foto tidak terjangkau.',
  }));
  bucketChecks.set(cacheKey, promise);
  const result = await promise;
  if (!result.ok) bucketChecks.delete(cacheKey);
  return result;
};

/** Unggah objek ke R2 memakai REST API Cloudflare (Bearer API token). */
export const uploadR2Object = async (key, body, contentType = 'image/webp') => {
  const ready = await ensureR2Bucket();
  if (!ready.ok) return ready;
  try {
    const response = await fetch(objectUrl(key), {
      method: 'PUT',
      headers: { ...authHeaders(), 'Content-Type': contentType },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return {
        ok: false,
        code: 'upload_failed',
        message: cloudflareError(data, 'Gagal menyimpan foto ke arsip.'),
      };
    }
    return { ok: true, url: `/api/media/${key}` };
  } catch (error) {
    return {
      ok: false,
      code: 'upload_unreachable',
      message:
        error?.name === 'TimeoutError'
          ? 'Penyimpanan foto tidak merespons.'
          : 'Penyimpanan foto tidak terjangkau.',
    };
  }
};

/** Ambil objek dari R2 untuk endpoint media internal. */
export const getR2Object = async (key) => {
  if (!r2Configured()) {
    return {
      ok: false,
      code: 'upload_not_configured',
      message: 'Penyimpanan foto resep belum dikonfigurasi di server.',
    };
  }
  try {
    const response = await fetch(objectUrl(key), {
      headers: authHeaders(),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      return { ok: false, code: 'not_found', message: 'Foto tidak ditemukan.' };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return {
      ok: true,
      body: buffer,
      contentType: response.headers.get('content-type') || 'image/webp',
    };
  } catch (error) {
    return {
      ok: false,
      code: 'upload_unreachable',
      message:
        error?.name === 'TimeoutError'
          ? 'Penyimpanan foto tidak merespons.'
          : 'Penyimpanan foto tidak terjangkau.',
    };
  }
};
