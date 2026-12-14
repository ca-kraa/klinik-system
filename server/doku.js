import { createHash, createHmac, createSign, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { envValue } from './env.js';

const SANDBOX = 'https://api-sandbox.doku.com';
const PRODUCTION = 'https://api.doku.com';
const CHECKOUT_TARGET = '/checkout/v1/payment';
const ORDER_STATUS_TARGET = '/orders/v1/status';
const TOKEN_TARGET = '/authorization/v1/access-token/b2b';
const QRIS_GENERATE_TARGET = '/snap-adapter/b2b/v1.0/qr/qr-mpm-generate';
const QRIS_QUERY_TARGET = '/snap-adapter/b2b/v1.0/qr/qr-mpm-query';

const baseUrl = () => (envValue('DOKU_ENV', 'sandbox').toLowerCase() === 'production' ? PRODUCTION : SANDBOX);

export const dokuMode = () => (envValue('DOKU_ENV', 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox');

const clientId = () => envValue('DOKU_CLIENT_ID');
const secretKey = () => envValue('DOKU_SECRET_KEY');
// Private key dibaca dari file agar tidak perlu menempelkan isi PEM panjang
// di .env. DOKU_PRIVATE_KEY_FILE dan DOKU_PRIVATE_KEY_PATH sama-sama diterima.
const privateKeyFile = () =>
  envValue('DOKU_PRIVATE_KEY_FILE') || envValue('DOKU_PRIVATE_KEY_PATH', 'keys/private.pem');
const privateKey = () => {
  const file = privateKeyFile();
  if (file) {
    try {
      const pem = readFileSync(file, 'utf8').trim();
      if (pem) return pem;
    } catch {
      // File belum ada; fallback ke isi env bila diisi.
    }
  }
  return envValue('DOKU_PRIVATE_KEY');
};
const qrisMerchantId = () => envValue('DOKU_QRIS_MERCHANT_ID');
const qrisTerminalId = () => envValue('DOKU_QRIS_TERMINAL_ID', 'DV01');

export const dokuCheckoutConfigured = () => Boolean(clientId() && secretKey());
export const dokuQrisConfigured = () =>
  Boolean(clientId() && secretKey() && privateKey() && qrisMerchantId());

const sha256 = (value) => createHash('sha256').update(value).digest();
const sha256Hex = (value) => createHash('sha256').update(value).digest('hex');
const hmacBase64 = (algorithm, key, value) =>
  createHmac(algorithm, key).update(value).digest('base64');
const safeEqual = (left, right) => {
  const a = Buffer.from(String(left ?? ''));
  const b = Buffer.from(String(right ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Verifikasi notifikasi DOKU. Non-SNAP memakai HMAC-SHA256 atas komponen
 * Client-Id/Request-Id/Timestamp/Target/Digest; SNAP memakai HMAC-SHA512 atas
 * POST:path:token:hex(SHA256(body)):timestamp. Body harus mentah.
 */
export const verifyDokuNotification = ({ headers = {}, rawBody = Buffer.alloc(0), paths = [] }) => {
  const secret = secretKey();
  if (!secret) return { valid: false, scheme: '' };
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''));
  const targets = [
    headers['request-target'],
    headers['x-request-target'],
    headers['x-original-url'],
    ...paths,
  ]
    .map((value) => String(value ?? '').split('?')[0])
    .filter(Boolean);
  const uniqueTargets = [...new Set(targets)];

  const nonSnap = String(headers.signature ?? '');
  if (nonSnap) {
    const received = nonSnap.replace(/^HMACSHA256=/i, '');
    const digest = createHash('sha256').update(body).digest('base64');
    for (const target of uniqueTargets) {
      const component = [
        `Client-Id:${headers['client-id'] ?? ''}`,
        `Request-Id:${headers['request-id'] ?? ''}`,
        `Request-Timestamp:${headers['request-timestamp'] ?? ''}`,
        `Request-Target:${target}`,
        `Digest:${digest}`,
      ].join('\n');
      if (safeEqual(received, hmacBase64('sha256', secret, component))) {
        return { valid: true, scheme: 'non-snap' };
      }
    }
  }

  const snap = String(headers['x-signature'] ?? '');
  if (snap) {
    const timestamp = String(headers['x-timestamp'] ?? '');
    const bearer = String(headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const bodyHash = createHash('sha256').update(body).digest('hex').toLowerCase();
    for (const target of uniqueTargets) {
      // Token bisa kosong pada notifikasi; coba keduanya agar tetap cocok.
      for (const token of [...new Set([bearer, ''])]) {
        const stringToSign = `POST:${target}:${token}:${bodyHash}:${timestamp}`;
        if (safeEqual(snap, hmacBase64('sha512', secret, stringToSign))) {
          return { valid: true, scheme: 'snap' };
        }
      }
    }
  }

  return { valid: false, scheme: '' };
};

const timestamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const timestampWib = (date = new Date()) => {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.toISOString().slice(0, 19)}+07:00`;
};
const numericId = () =>
  String(Date.now()) + String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');

export const newPaymentReference = () => {
  const stamp = Date.now();
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `dv-trx-${stamp}-${suffix}`;
};

const jsonRequest = async (target, headers, body, method = 'POST') => {
  try {
    const response = await fetch(`${baseUrl()}${target}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      data: {
        message: [error?.name === 'TimeoutError' ? 'DOKU tidak merespons.' : 'DOKU tidak terjangkau.'],
      },
    };
  }
};

const errorMessage = (data) => {
  const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message;
  return String(
    data?.error?.message ?? data?.responseMessage ?? message ?? 'Permintaan ke DOKU gagal.',
  ).slice(0, 240);
};

// Non-SNAP memakai komponen signature yang dipisah newline, bukan titik dua.
// GET tidak menyertakan baris Digest.
const nonSnapSignature = (requestId, at, target, digest = '') => {
  const lines = [
    `Client-Id:${clientId()}`,
    `Request-Id:${requestId}`,
    `Request-Timestamp:${at}`,
    `Request-Target:${target}`,
  ];
  if (digest) lines.push(`Digest:${digest}`);
  return lines.join('\n');
};

/** Checkout hosted page (kartu). Signature non-SNAP HMAC-SHA256. */
export const createCheckoutPayment = async ({ invoiceNo, amount, customer, notifyUrl, returnUrl }) => {
  if (!dokuCheckoutConfigured()) {
    return {
      ok: false,
      code: 'doku_not_configured',
      message: 'DOKU_CLIENT_ID dan DOKU_SECRET_KEY belum diisi di .env.',
    };
  }
  const body = {
    order: {
      amount: Math.round(Number(amount)),
      invoice_number: String(invoiceNo).slice(0, 30),
      callback_url: returnUrl,
      failed_url: returnUrl,
      auto_redirect: false,
    },
    payment: {
      payment_due_date: 15,
      payment_method_types: ['CREDIT_CARD'],
    },
    customer: {
      name: customer?.name || 'Pasien',
      email: customer?.email || 'customer@customer.com',
      phone: customer?.phone || '',
    },
    additional_info: {
      override_notification_url: notifyUrl,
    },
  };
  const raw = JSON.stringify(body);
  const requestId = randomUUID();
  const at = timestamp();
  const digest = sha256(raw).toString('base64');
  const stringToSign = nonSnapSignature(requestId, at, CHECKOUT_TARGET, digest);
  const signature = `HMACSHA256=${hmacBase64('sha256', secretKey(), stringToSign)}`;
  const result = await jsonRequest(CHECKOUT_TARGET, {
    'Client-Id': clientId(),
    'Request-Id': requestId,
    'Request-Timestamp': at,
    'Request-Target': CHECKOUT_TARGET,
    Digest: digest,
    Signature: signature,
  }, body);

  if (!result.ok) {
    return { ok: false, code: 'doku_checkout_failed', message: errorMessage(result.data) };
  }
  const payment = result.data?.response?.payment ?? {};
  if (!payment.url) {
    return { ok: false, code: 'doku_no_payment_url', message: 'DOKU tidak mengembalikan URL pembayaran.' };
  }
  return {
    ok: true,
    provider: 'doku',
    mode: dokuMode(),
    paymentUrl: payment.url,
    tokenId: payment.token_id ?? null,
    expiresAt: parseExpiredDate(payment.expired_date),
  };
};

const parseExpiredDate = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length >= 14) {
    const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T${digits.slice(8, 10)}:${digits.slice(10, 12)}:${digits.slice(12, 14)}+07:00`;
    const time = Date.parse(iso);
    if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  return new Date(Date.now() + 15 * 60 * 1000).toISOString();
};

// Token disimpan di file teks khusus (bukan database), berisi kedaluwarsa,
// token, dan sidik kredensial. Saat kedaluwarsa, file ditimpa token baru.
const tokenFile = () => envValue('DOKU_TOKEN_FILE', 'keys/doku-token.txt');
const tokenCacheKey = () =>
  createHash('sha256')
    .update(`${baseUrl()}|${clientId()}|${secretKey()}|${privateKey().slice(-32)}`)
    .digest('hex')
    .slice(0, 24);

let tokenMemory = { key: '', token: '', expiresAt: 0 };

const readTokenFile = async (key) => {
  try {
    const [expires, token, savedKey] = (await readFile(tokenFile(), 'utf8')).split('\n');
    const expiresAt = Number(expires);
    if (savedKey === key && token && expiresAt > Date.now() + 60_000) {
      return { key, token, expiresAt };
    }
  } catch {
    // File belum ada atau tidak terbaca; lanjut minta token baru.
  }
  if (tokenMemory.key === key && tokenMemory.token && Date.now() < tokenMemory.expiresAt - 60_000) {
    return tokenMemory;
  }
  return null;
};

const writeTokenFile = async (entry) => {
  tokenMemory = entry;
  try {
    await mkdir(dirname(tokenFile()), { recursive: true });
    await writeFile(tokenFile(), `${entry.expiresAt}\n${entry.token}\n${entry.key}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Filesystem read-only: token tetap dipakai dari memori proses.
  }
};

const clearTokenFile = async () => {
  tokenMemory = { key: '', token: '', expiresAt: 0 };
  try {
    await unlink(tokenFile());
  } catch {
    // Tidak ada file yang perlu dihapus.
  }
};

/** Access token B2B SNAP: SHA256withRSA atas `clientId|timestamp`. */
const getAccessToken = async () => {
  if (!privateKey()) {
    return {
      ok: false,
      code: 'doku_qris_not_configured',
      message: `Private key DOKU belum ada di ${privateKeyFile()}.`,
    };
  }
  const key = tokenCacheKey();
  const cached = await readTokenFile(key);
  if (cached) return { ok: true, token: cached.token, cached: true };
  const at = timestampWib();
  let signature = '';
  try {
    const signer = createSign('RSA-SHA256');
    signer.update(`${clientId()}|${at}`);
    signer.end();
    signature = signer.sign(privateKey(), 'base64');
  } catch {
    return { ok: false, code: 'doku_private_key_invalid', message: 'DOKU_PRIVATE_KEY tidak valid (harus PEM).' };
  }
  const result = await jsonRequest(TOKEN_TARGET, {
    'X-CLIENT-KEY': clientId(),
    'X-TIMESTAMP': at,
    'X-SIGNATURE': signature,
  }, { grantType: 'client_credentials' });
  if (!result.ok || !result.data?.accessToken) {
    await clearTokenFile();
    return { ok: false, code: 'doku_token_failed', message: errorMessage(result.data) };
  }
  const expiresIn = Number(result.data.expiresIn ?? result.data.expires_in ?? 900);
  const lifetime = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 900;
  const entry = {
    key,
    token: result.data.accessToken,
    expiresAt: Date.now() + lifetime * 1000,
  };
  await writeTokenFile(entry);
  return { ok: true, token: entry.token, cached: false };
};

const snapHeaders = (token, target, body, externalId) => {
  const at = timestampWib();
  const minified = JSON.stringify(body);
  const stringToSign = `POST:${target}:${token}:${sha256Hex(minified)}:${at}`;
  return {
    'X-PARTNER-ID': clientId(),
    'X-EXTERNAL-ID': externalId,
    'X-TIMESTAMP': at,
    'X-SIGNATURE': hmacBase64('sha512', secretKey(), stringToSign),
    Authorization: `Bearer ${token}`,
    'CHANNEL-ID': envValue('DOKU_CHANNEL_ID', 'H2H'),
  };
};

/** Dynamic QRIS via SNAP B2B; qrContent disimpan untuk reload halaman. */
export const createQrisPayment = async ({ referenceNo, amount }) => {
  if (!dokuQrisConfigured()) {
    return {
      ok: false,
      code: 'doku_qris_not_configured',
      message:
        'DOKU_CLIENT_ID, DOKU_SECRET_KEY, DOKU_PRIVATE_KEY, dan DOKU_QRIS_MERCHANT_ID belum lengkap di .env.',
    };
  }
  const token = await getAccessToken();
  if (!token.ok) return token;

  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const body = {
    partnerReferenceNo: referenceNo,
    amount: { value: `${Math.round(Number(amount))}.00`, currency: 'IDR' },
    merchantId: qrisMerchantId(),
    terminalId: qrisTerminalId().slice(0, 16),
    validityPeriod: timestampWib(expiresAt),
    additionalInfo: { postalCode: envValue('DOKU_QRIS_POSTAL_CODE', '12190'), feeType: '1' },
  };
  const result = await jsonRequest(
    QRIS_GENERATE_TARGET,
    snapHeaders(token.token, QRIS_GENERATE_TARGET, body, numericId()),
    body,
  );
  if (!result.ok || !result.data?.qrContent) {
    return { ok: false, code: 'doku_qris_failed', message: errorMessage(result.data) };
  }
  return {
    ok: true,
    provider: 'doku',
    mode: dokuMode(),
    qrContent: result.data.qrContent,
    referenceNo: result.data.referenceNo ?? null,
    partnerReferenceNo: result.data.partnerReferenceNo ?? referenceNo,
    expiresAt: expiresAt.toISOString(),
  };
};

/** Status QRIS: 00 success, 03 pending, 05 cancel, 06 failed. */
export const queryQrisPayment = async ({ referenceNo, partnerReferenceNo }) => {
  if (!dokuQrisConfigured()) {
    return { ok: false, code: 'doku_qris_not_configured', message: 'Konfigurasi QRIS belum lengkap.' };
  }
  const token = await getAccessToken();
  if (!token.ok) return token;
  const body = {
    originalReferenceNo: referenceNo,
    originalPartnerReferenceNo: partnerReferenceNo,
    serviceCode: '47',
    merchantId: qrisMerchantId(),
  };
  const result = await jsonRequest(
    QRIS_QUERY_TARGET,
    snapHeaders(token.token, QRIS_QUERY_TARGET, body, numericId()),
    body,
  );
  if (!result.ok) {
    return { ok: false, code: 'doku_query_failed', message: errorMessage(result.data) };
  }
  const status = String(result.data?.latestTransactionStatus ?? '');
  return {
    ok: true,
    status: status === '00' ? 'paid' : status === '05' ? 'cancelled' : status === '06' ? 'failed' : 'pending',
    paidAt: result.data?.paidTime ?? null,
    raw: result.data,
  };
};

/** Status checkout kartu (best effort; notifikasi/webhook tetap sumber utama). */
export const queryCheckoutStatus = async (invoiceNo) => {
  if (!dokuCheckoutConfigured()) {
    return { ok: false, code: 'doku_not_configured', message: 'Konfigurasi DOKU belum lengkap.' };
  }
  const target = `${ORDER_STATUS_TARGET}/${encodeURIComponent(String(invoiceNo))}`;
  const requestId = randomUUID();
  const at = timestamp();
  const stringToSign = nonSnapSignature(requestId, at, target);
  const result = await jsonRequest(
    target,
    {
      'Client-Id': clientId(),
      'Request-Id': requestId,
      'Request-Timestamp': at,
      'Request-Target': target,
      Signature: `HMACSHA256=${hmacBase64('sha256', secretKey(), stringToSign)}`,
    },
    undefined,
    'GET',
  );
  if (!result.ok) {
    return { ok: false, code: 'doku_status_failed', message: errorMessage(result.data) };
  }
  const orderStatus = String(result.data?.order?.status ?? '').toUpperCase();
  const status = String(
    result.data?.transaction?.status ?? result.data?.status ?? orderStatus,
  ).toUpperCase();
  const paid = ['SUCCESS', 'PAID', 'SETTLEMENT'].includes(status) || orderStatus === 'PAID';
  const closed = ['CANCEL', 'CANCELLED', 'FAILED', 'EXPIRED', 'ORDER_EXPIRED'].includes(status) ||
    orderStatus === 'ORDER_EXPIRED';
  return {
    ok: true,
    status: paid ? 'paid' : closed ? 'cancelled' : 'pending',
    raw: result.data,
  };
};
