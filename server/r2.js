import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { envValue } from './env.js';

const CF_API = 'https://api.cloudflare.com/client/v4';

// Mode local-first (EXE): media disimpan di filesystem lokal, bukan R2.
const localMediaDir = () => String(process.env.LOCAL_MEDIA_DIR ?? '').trim();
const localMode = () => Boolean(localMediaDir());
const localPathOf = (key) => {
  const base = path.resolve(localMediaDir());
  const full = path.resolve(base, String(key ?? ''));
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
};
const LOCAL_FRIENDLY = 'Gagal mengunggah foto. Coba lagi atau hubungi admin.';
const USER_FRIENDLY = 'Gagal mengunggah foto resep. Coba lagi atau hubungi admin.';

const accountId = () => envValue('CLOUDFLARE_ACCOUNT_ID');
const apiToken = () => envValue('CLOUDFLARE_API_TOKEN');

export const r2Bucket = () => envValue('CLOUDFLARE_R2_BUCKET', 'klinik-media');

/** Konfigurasi R2 dianggap siap bila account ID dan API token tersedia. */
export const r2Configured = () => localMode() || Boolean(accountId() && apiToken());

/**
 * Laporan env yang aman dicetak ke log: hanya status dan panjang nilai,
 * tidak pernah memuat isi token.
 */
export const r2EnvReport = () => {
  const id = accountId();
  const token = apiToken();
  const bucket = r2Bucket();
  const issues = [];
  if (!id) issues.push('CLOUDFLARE_ACCOUNT_ID belum diisi.');
  else if (!/^[a-f0-9]{32}$/i.test(id)) {
    issues.push('CLOUDFLARE_ACCOUNT_ID harus 32 karakter heksadesimal (Account ID Cloudflare).');
  }
  if (!token) issues.push('CLOUDFLARE_API_TOKEN belum diisi.');
  else if (/\s/.test(token)) issues.push('CLOUDFLARE_API_TOKEN mengandung spasi/baris baru.');

  return {
    accountId: id ? `SET (${id.length} chars)` : 'MISSING',
    apiToken: token ? `SET (${token.length} chars)` : 'MISSING',
    bucket,
    issues,
  };
};

const authHeaders = (extra = {}) => ({
  Authorization: `Bearer ${apiToken()}`,
  ...extra,
});

const encodeKey = (key) =>
  String(key)
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/');

const accountUrl = () => `${CF_API}/accounts/${encodeURIComponent(accountId())}`;
const bucketsUrl = () => `${accountUrl()}/r2/buckets`;
const bucketUrl = (bucket = r2Bucket()) =>
  `${bucketsUrl()}/${encodeURIComponent(bucket)}`;

const objectUrl = (key, bucket = r2Bucket()) =>
  `${bucketUrl(bucket)}/objects/${encodeKey(key)}`;

const firstCloudflareError = (data) =>
  Array.isArray(data?.errors) && data.errors.length ? data.errors[0] : null;

/** Ambil status, kode, dan pesan asli Cloudflare tanpa membocorkan token. */
const cloudflareDetails = (status, data, fallbackMessage) => {
  const first = firstCloudflareError(data);
  return {
    cloudflareStatus: status,
    cloudflareCode: first?.code ?? data?.code ?? null,
    cloudflareMessage: String(
      first?.message ?? data?.message ?? fallbackMessage ?? 'Permintaan Cloudflare gagal.',
    ),
  };
};

/** Pesan developer yang lebih jelas untuk kode error Cloudflare yang umum. */
const developerMessage = ({ cloudflareStatus, cloudflareCode, cloudflareMessage }) => {
  switch (Number(cloudflareCode)) {
    case 10000:
      return 'Token API Cloudflare ditolak. Buat token dengan izin Account > Workers R2 Storage: Edit, pastikan Account Resources mencakup akun ini, lalu perbarui CLOUDFLARE_API_TOKEN dan restart server.';
    case 10042:
      return 'CLOUDFLARE_ACCOUNT_ID tidak valid. Salin Account ID (32 karakter) dari dasbor Cloudflare.';
    case 10006:
      return 'Bucket tidak ditemukan dan token tidak diizinkan membuat bucket. Beri izin Workers R2 Storage: Edit atau buat bucket secara manual.';
    default:
      if (cloudflareStatus === 403) {
        return `Cloudflare menolak permintaan (${cloudflareCode ?? 'tanpa kode'}): ${cloudflareMessage}. Periksa izin token R2.`;
      }
      return cloudflareMessage || 'Permintaan Cloudflare gagal.';
  }
};

const logFailure = (stage, details, extra = {}) => {
  console.error('[r2]', stage, {
    ...extra,
    ...details,
    developerMessage: developerMessage(details),
  });
};

const failure = (code, details, { friendly = USER_FRIENDLY } = {}) => {
  logFailure(code, details);
  return {
    ok: false,
    code,
    message: friendly,
    developerMessage: developerMessage(details),
    ...details,
  };
};

// Status bucket di-cache per akun/bucket agar pengecekan hanya terjadi pada
// unggahan pertama, bukan setiap kali foto resep diunggah.
const bucketChecks = new Map();

const createBucketIfNeeded = async (bucket) => {
  let check;
  try {
    check = await fetch(`${bucketsUrl()}?per_page=100`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return {
      ok: false,
      code: 'upload_unreachable',
      message: 'Penyimpanan foto tidak terjangkau.',
      developerMessage:
        error?.name === 'TimeoutError'
          ? 'Cloudflare R2 tidak merespons saat memeriksa bucket.'
          : 'Cloudflare R2 tidak terjangkau saat memeriksa bucket.',
    };
  }
  const listData = await check.json().catch(() => ({}));
  if (!check.ok) {
    return failure('r2_bucket_check_failed', cloudflareDetails(check.status, listData, 'Gagal memeriksa bucket R2.'));
  }
  const buckets = Array.isArray(listData?.result) ? listData.result : [];
  if (buckets.some((item) => item?.name === bucket)) return { ok: true };

  let created;
  try {
    created = await fetch(bucketsUrl(), {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name: bucket }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return {
      ok: false,
      code: 'upload_unreachable',
      message: 'Penyimpanan foto tidak terjangkau.',
      developerMessage:
        error?.name === 'TimeoutError'
          ? 'Cloudflare R2 tidak merespons saat membuat bucket.'
          : 'Cloudflare R2 tidak terjangkau saat membuat bucket.',
    };
  }
  const createdData = await created.json().catch(() => ({}));
  if (created.ok) return { ok: true };
  // Balapan dua unggahan pertama: bucket sudah dibuat oleh proses lain.
  const rawMessage = String(firstCloudflareError(createdData)?.message ?? '');
  if (created.status === 409 || /already exists|sudah ada/i.test(rawMessage)) {
    return { ok: true };
  }
  return failure('r2_bucket_create_failed', cloudflareDetails(created.status, createdData, 'Gagal membuat bucket R2.'));
};

/** Pastikan bucket ada; buat otomatis lewat API Cloudflare bila belum ada. */
export const ensureR2Bucket = async () => {
  if (localMode()) {
    await fsp.mkdir(localMediaDir(), { recursive: true });
    return { ok: true };
  }
  if (!r2Configured()) {
    console.error('[r2] upload belum dikonfigurasi:', r2EnvReport());
    return {
      ok: false,
      code: 'upload_not_configured',
      message: 'Penyimpanan foto resep belum dikonfigurasi di server.',
      developerMessage: r2EnvReport().issues.join(' '),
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
    message: 'Penyimpanan foto tidak terjangkau.',
    developerMessage:
      error?.name === 'TimeoutError'
        ? 'Cloudflare R2 tidak merespons.'
        : 'Cloudflare R2 tidak terjangkau.',
  }));
  bucketChecks.set(cacheKey, promise);
  const result = await promise;
  if (!result.ok) bucketChecks.delete(cacheKey);
  return result;
};

const uploadFailure = (status, data, fallback) => {
  const details = cloudflareDetails(status, data, fallback);
  logFailure('r2_upload_failed', details);
  return {
    ok: false,
    code: 'upload_failed',
    message: USER_FRIENDLY,
    developerMessage: developerMessage(details),
    ...details,
  };
};

/** Unggah objek ke R2 memakai REST API Cloudflare (Bearer API token). */
export const uploadR2Object = async (key, body, contentType = 'image/webp') => {
  if (localMode()) {
    const target = localPathOf(key);
    if (!target) return { ok: false, code: 'upload_failed', message: LOCAL_FRIENDLY, developerMessage: 'Key media tidak valid.' };
    try {
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, Buffer.from(body));
      void contentType;
      return { ok: true, url: `/api/media/${key}` };
    } catch (error) {
      console.error('[media] gagal menulis', key, error.message);
      return { ok: false, code: 'upload_failed', message: LOCAL_FRIENDLY, developerMessage: error.message };
    }
  }
  const ready = await ensureR2Bucket();
  if (!ready.ok) return ready;
  try {
    const response = await fetch(objectUrl(key), {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': contentType }),
      body,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      return uploadFailure(response.status, data, 'Gagal menyimpan foto ke arsip.');
    }
    return { ok: true, url: `/api/media/${key}` };
  } catch (error) {
    const details = {
      cloudflareStatus: null,
      cloudflareCode: null,
      cloudflareMessage:
        error?.name === 'TimeoutError'
          ? 'Cloudflare R2 tidak merespons saat mengunggah objek.'
          : 'Cloudflare R2 tidak terjangkau saat mengunggah objek.',
    };
    logFailure('r2_upload_unreachable', details);
    return {
      ok: false,
      code: 'upload_unreachable',
      message: 'Penyimpanan foto tidak terjangkau.',
      developerMessage: details.cloudflareMessage,
      ...details,
    };
  }
};

/** Daftar objek di R2 untuk arsip foto (mis. prefix `resep/`). */
export const listR2Objects = async (prefix = 'resep/') => {
  if (localMode()) {
    try {
      const base = path.resolve(localMediaDir());
      const items = [];
      const walk = async (dir) => {
        let entries = [];
        try {
          entries = await fsp.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(full);
            continue;
          }
          const key = path.relative(base, full).split(path.sep).join('/');
          if (!key.startsWith(prefix)) continue;
          const stat = await fsp.stat(full);
          items.push({ key, size: stat.size, uploaded: stat.mtime.toISOString() });
        }
      };
      await walk(base);
      items.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
      return { ok: true, items };
    } catch (error) {
      return { ok: false, code: 'list_failed', message: 'Gagal memuat arsip foto.', developerMessage: error.message };
    }
  }
  if (!r2Configured()) {
    return {
      ok: false,
      code: 'upload_not_configured',
      message: 'Penyimpanan foto resep belum dikonfigurasi di server.',
    };
  }
  try {
    const params = new URLSearchParams({
      prefix,
      limit: '1000',
      per_page: '1000',
    });
    const response = await fetch(`${bucketUrl()}/objects?${params.toString()}`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const details = cloudflareDetails(response.status, data, 'Gagal memuat arsip foto resep.');
      logFailure('r2_media_list_failed', details, { prefix });
      return {
        ok: false,
        code: 'list_failed',
        message: 'Gagal memuat arsip foto resep.',
        developerMessage: developerMessage(details),
        ...details,
      };
    }
    const raw = Array.isArray(data?.result)
      ? data.result
      : Array.isArray(data?.result?.objects)
        ? data.result.objects
        : Array.isArray(data?.objects)
          ? data.objects
          : [];
    const items = raw
      .filter((item) => item && typeof item.key === 'string')
      .map((item) => ({
        key: item.key,
        size: Number(item.size ?? 0),
        uploaded: item.uploaded ?? item.last_modified ?? item.lastModified ?? null,
      }));
    return { ok: true, items };
  } catch (error) {
    const details = {
      cloudflareStatus: null,
      cloudflareCode: null,
      cloudflareMessage:
        error?.name === 'TimeoutError'
          ? 'Cloudflare R2 tidak merespons saat memuat daftar foto.'
          : 'Cloudflare R2 tidak terjangkau saat memuat daftar foto.',
    };
    logFailure('r2_media_list_unreachable', details, { prefix });
    return {
      ok: false,
      code: 'list_unreachable',
      message: 'Penyimpanan foto tidak terjangkau.',
      developerMessage: details.cloudflareMessage,
      ...details,
    };
  }
};

/** Hapus objek R2 secara permanen (404 dianggap sudah terhapus). */
export const deleteR2Object = async (key) => {
  if (localMode()) {
    const target = localPathOf(key);
    if (!target) return { ok: true };
    try {
      await fsp.unlink(target);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        return { ok: false, code: 'delete_failed', message: 'Foto gagal dihapus. Coba lagi.', developerMessage: error.message };
      }
    }
    return { ok: true };
  }
  if (!r2Configured()) {
    return {
      ok: false,
      code: 'upload_not_configured',
      message: 'Penyimpanan foto belum dikonfigurasi di server.',
    };
  }
  try {
    const response = await fetch(objectUrl(key), {
      method: 'DELETE',
      headers: authHeaders(),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok || response.status === 404) return { ok: true };
    const data = await response.json().catch(() => ({}));
    const details = cloudflareDetails(response.status, data, 'Gagal menghapus foto dari penyimpanan.');
    logFailure('r2_delete_failed', details, { key });
    return {
      ok: false,
      code: 'delete_failed',
      message: 'Foto gagal dihapus dari penyimpanan. Coba lagi.',
      developerMessage: developerMessage(details),
      ...details,
    };
  } catch (error) {
    const details = {
      cloudflareStatus: null,
      cloudflareCode: null,
      cloudflareMessage:
        error?.name === 'TimeoutError'
          ? 'Cloudflare R2 tidak merespons saat menghapus foto.'
          : 'Cloudflare R2 tidak terjangkau saat menghapus foto.',
    };
    logFailure('r2_delete_unreachable', details, { key });
    return {
      ok: false,
      code: 'delete_unreachable',
      message: 'Penyimpanan foto tidak terjangkau. Coba lagi.',
      developerMessage: details.cloudflareMessage,
      ...details,
    };
  }
};

/** Ambil objek dari R2 untuk endpoint media internal. */
export const getR2Object = async (key) => {
  if (localMode()) {
    const target = localPathOf(key);
    if (!target) return { ok: false, code: 'not_found', message: 'Foto tidak ditemukan.' };
    try {
      const buffer = await fsp.readFile(target);
      let mime = 'image/webp';
      if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) mime = 'image/jpeg';
      else if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) mime = 'image/png';
      return { ok: true, body: buffer, contentType: mime };
    } catch (error) {
      if (error.code === 'ENOENT') return { ok: false, code: 'not_found', message: 'Foto tidak ditemukan.' };
      return { ok: false, code: 'upload_failed', message: 'Gagal memuat foto.', developerMessage: error.message };
    }
  }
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
      const data = await response.json().catch(() => ({}));
      if (response.status === 404) {
        return { ok: false, code: 'not_found', message: 'Foto tidak ditemukan.' };
      }
      const details = cloudflareDetails(response.status, data, 'Gagal mengambil foto dari arsip.');
      logFailure('r2_media_read_failed', details, { key });
      return {
        ok: false,
        code: 'upload_failed',
        message: 'Gagal memuat foto resep.',
        developerMessage: developerMessage(details),
        ...details,
      };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    return {
      ok: true,
      body: buffer,
      contentType: response.headers.get('content-type') || 'image/webp',
    };
  } catch (error) {
    const details = {
      cloudflareStatus: null,
      cloudflareCode: null,
      cloudflareMessage:
        error?.name === 'TimeoutError'
          ? 'Cloudflare R2 tidak merespons saat mengambil foto.'
          : 'Cloudflare R2 tidak terjangkau saat mengambil foto.',
    };
    logFailure('r2_media_read_unreachable', details, { key });
    return {
      ok: false,
      code: 'upload_unreachable',
      message: 'Penyimpanan foto tidak terjangkau.',
      developerMessage: details.cloudflareMessage,
      ...details,
    };
  }
};

/**
 * Validasi kredensial R2 saat server mulai. Aman dipanggil tanpa kredensial:
 * hasilnya hanya laporan status, bukan error fatal.
 */
export const checkR2AtStartup = async () => {
  if (localMode()) {
    fs.mkdirSync(localMediaDir(), { recursive: true });
    console.log(`Media lokal siap: ${localMediaDir()}`);
    return { ok: true };
  }
  const report = r2EnvReport();
  console.log('R2 ENV CHECK:', report);
  if (report.issues.length) console.error('[r2] masalah env:', report.issues);
  if (!r2Configured()) return { ok: false, code: 'upload_not_configured' };
  const result = await ensureR2Bucket();
  if (result.ok) {
    console.log(`R2 siap: bucket "${r2Bucket()}" tersedia.`);
  } else {
    console.error('[r2] pemeriksaan awal gagal:', {
      code: result.code,
      cloudflareStatus: result.cloudflareStatus ?? null,
      cloudflareCode: result.cloudflareCode ?? null,
      cloudflareMessage: result.cloudflareMessage ?? null,
      developerMessage: result.developerMessage ?? null,
    });
  }
  return result;
};
