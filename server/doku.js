import { createHash, createHmac, createSign, randomBytes, randomUUID } from 'node:crypto';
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
const privateKey = () => envValue('DOKU_PRIVATE_KEY');
const qrisMerchantId = () => envValue('DOKU_QRIS_MERCHANT_ID');
const qrisTerminalId = () => envValue('DOKU_QRIS_TERMINAL_ID', 'DV01');

export const dokuCheckoutConfigured = () => Boolean(clientId() && secretKey());
export const dokuQrisConfigured = () =>
  Boolean(clientId() && secretKey() && privateKey() && qrisMerchantId());

const sha256 = (value) => createHash('sha256').update(value).digest();
const sha256Hex = (value) => createHash('sha256').update(value).digest('hex');
const hmacBase64 = (algorithm, key, value) =>
  createHmac(algorithm, key).update(value).digest('base64');

const timestamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const timestampWib = () => {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return `${now.toISOString().slice(0, 19)}+07:00`;
};
const numericId = () =>
  String(Date.now()) + String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');

export const newPaymentReference = () => {
  const stamp = Date.now();
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  return `dv-trx-${stamp}-${suffix}`;
};

const jsonRequest = async (target, headers, body) => {
  try {
    const response = await fetch(`${baseUrl()}${target}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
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
  return String(data?.error?.message ?? message ?? 'Permintaan ke DOKU gagal.').slice(0, 240);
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
  const stringToSign = `${clientId()}:${requestId}:${at}:${CHECKOUT_TARGET}:${digest}`;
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

/** Access token B2B SNAP: SHA256withRSA atas `clientId|timestamp`. */
const getAccessToken = async () => {
  if (!privateKey()) {
    return { ok: false, code: 'doku_qris_not_configured', message: 'DOKU_PRIVATE_KEY belum diisi di .env.' };
  }
  const key = tokenCacheKey();
  if (
    tokenCache.key === key &&
    tokenCache.token &&
    Date.now() < tokenCache.expiresAt - 60_000
  ) {
    return { ok: true, token: tokenCache.token, cached: true };
  }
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
    tokenCache = { key: '', token: '', expiresAt: 0 };
    return { ok: false, code: 'doku_token_failed', message: errorMessage(result.data) };
  }
  const expiresIn = Number(result.data.expiresIn ?? result.data.expires_in ?? 900);
  const lifetime = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 900;
  tokenCache = {
    key,
    token: result.data.accessToken,
    expiresAt: Date.now() + lifetime * 1000,
  };
  return { ok: true, token: tokenCache.token, cached: false };
};

// Token B2B di-cache per kredensial. Saat mendekati kedaluwarsa (atau sudah
// lewat), permintaan berikutnya otomatis mengambil token baru tanpa langkah
// manual dari kasir.
let tokenCache = { key: '', token: '', expiresAt: 0 };

const tokenCacheKey = () => `${baseUrl()}:${clientId()}:${secretKey()}:${privateKey().slice(-24)}`;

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
    'CHANNEL-ID': 'H2H',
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
    validityPeriod: expiresAt.toISOString(),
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
  const body = { order: { invoice_number: invoiceNo } };
  const raw = JSON.stringify(body);
  const requestId = randomUUID();
  const at = timestamp();
  const digest = sha256(raw).toString('base64');
  const stringToSign = `${clientId()}:${requestId}:${at}:${ORDER_STATUS_TARGET}:${digest}`;
  const result = await jsonRequest(ORDER_STATUS_TARGET, {
    'Client-Id': clientId(),
    'Request-Id': requestId,
    'Request-Timestamp': at,
    'Request-Target': ORDER_STATUS_TARGET,
    Digest: digest,
    Signature: `HMACSHA256=${hmacBase64('sha256', secretKey(), stringToSign)}`,
  }, body);
  if (!result.ok) {
    return { ok: false, code: 'doku_status_failed', message: errorMessage(result.data) };
  }
  const status = String(
    result.data?.order?.status ?? result.data?.transaction?.status ?? result.data?.status ?? '',
  ).toUpperCase();
  return {
    ok: true,
    status: ['SUCCESS', 'PAID', 'SETTLEMENT'].includes(status)
      ? 'paid'
      : ['CANCEL', 'CANCELLED', 'FAILED', 'EXPIRED'].includes(status)
        ? 'cancelled'
        : 'pending',
    raw: result.data,
  };
};
