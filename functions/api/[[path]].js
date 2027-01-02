import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword, verifyPassword, sanitizeStaff } from '../../server/auth.js';
import { uniqueTicketId } from '../../server/ticket.js';
import { normalizePhone } from '../../server/phone.js';
import * as S from './_store.js';
import { createSeedState } from './_seed.js';
import { buildTransactionPage } from '../../src/lib/transactions.ts';
import { buildLocalTherapistHistory } from '../../src/lib/therapistHistoryCore.ts';
import puppeteer from '@cloudflare/puppeteer';
import QRCode from 'qrcode';
import { buildReceiptDocumentHtml } from '../../src/lib/receiptDoc.ts';
import { buildMedicalRecordDocumentHtml } from '../../src/lib/medicalRecordDoc.ts';
import { buildTicketDocumentHtml } from '../../src/lib/ticketDoc.ts';
import { buildKartuStokDocumentHtml } from '../../src/lib/kartuStokDoc.ts';
import { escapeHtml } from '../../src/lib/escapeHtml.ts';
import { recordPdfFilename, safePdfFilename } from '../../src/lib/pdfFilename.ts';
import { CLINIC, DOCTOR } from '../../src/lib/clinicConfig.ts';
import { lockPdf } from './_pdf-lock.js';
import {
  BOOKING_STATUSES,
  SLOT_STATES,
  MAX_CONCERN_CHARS,
  MAX_RX_NOTE_CHARS,
  MAX_RX_NAME_CHARS,
  MAX_PHOTO_DATA_URL_CHARS,
  STAFF_ROLES,
  normalizeInvoiceItems,
  normalizeStockCount,
  isTherapistBookingValid,
} from './_validate.js';

const PAYMENT_METHODS = ['Cash (Tunai)', 'QRIS', 'Debit / Credit Card'];
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
const LOOKUP_FAILED = 'Data tidak ditemukan atau tanggal lahir tidak sesuai.';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const PHOTO_VALUE = /^\/api\/media\/resep\/[A-Za-z0-9-]+\.webp$/;

const assetsBaseUrl = (env) =>
  String(env?.PUBLIC_ASSETS_URL || env?.R2_PUBLIC_URL || 'https://assets.dermave.id')
    .trim()
    .replace(/\/+$/, '');
const mediaObjectUrl = (env, key) => `${assetsBaseUrl(env)}/${String(key ?? '').replace(/^\/+/, '')}`;
const avatarKeyFromUrl = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let pathname = raw;
  try {
    if (/^https?:\/\//i.test(raw)) pathname = new URL(raw).pathname;
  } catch {
    return '';
  }
  pathname = pathname.split('?')[0];
  const legacy = pathname.match(/^\/?api\/media\/(avatars\/[A-Za-z0-9-]+\.webp)$/);
  if (legacy) return legacy[1];
  const direct = pathname.replace(/^\/+/, '');
  return /^avatars\/[A-Za-z0-9-]+\.webp$/.test(direct) ? direct : '';
};

const invoiceSubtotalOf = (invoice) =>
  (invoice?.items ?? []).reduce((sum, item) => sum + Number(item.qty ?? 0) * Number(item.unit ?? 0), 0);
const normalizeUsername = (value) => String(value ?? '').trim().toLowerCase();
const needsOnboarding = (member) =>
  member?.mustChangePassword === true || !String(member?.name ?? '').trim();
const credentialVersion = (member) =>
  createHash('sha256')
    .update(String(member?.passwordHash ?? member?.password ?? ''))
    .digest('base64url')
    .slice(0, 16);
const bad = (message) => S.apiError(400, 'invalid_request', message);
const NOT_FOUND = () => S.apiError(404, 'not_found');
const ID_PHONE = /^\+62\d{8,13}$/;

const frontDeskPatientError = (patient) => {
  const value = patient && typeof patient === 'object' ? patient : {};
  const name = String(value.name ?? '').trim();
  if (name.length < 3 || name.length > 120) return 'Nama pasien harus 3–120 karakter.';
  if (S.nikKey(value.nik).length !== 16) return 'NIK harus 16 digit angka.';
  if (!String(value.birthPlace ?? '').trim()) return 'Tempat lahir wajib diisi.';
  if (!S.isPlausibleDob(value.birthDate)) return 'Tanggal lahir tidak valid.';
  if (!String(value.address ?? '').trim()) return 'Alamat wajib diisi.';
  const phone = normalizePhone(value.phone);
  if (!phone || !ID_PHONE.test(phone)) return 'Nomor HP harus berupa nomor Indonesia yang valid (+62).';
  if (!String(value.gender ?? '').trim()) return 'Jenis kelamin wajib dipilih.';
  return null;
};

const frontDeskBookingError = (booking) => {
  const value = booking && typeof booking === 'object' ? booking : {};
  const name = String(value.name ?? '').trim();
  if (name.length < 3 || name.length > 120) return 'Nama pasien harus 3–120 karakter.';
  const phone = normalizePhone(value.phone);
  if (!phone || !ID_PHONE.test(phone)) return 'Nomor HP harus berupa nomor Indonesia yang valid (+62).';
  if (!S.VISIT_CATEGORIES.has(value.category)) return 'Tujuan kunjungan wajib dipilih.';
  if (value.handledBy === 'therapist') {
    if (!String(value.therapistId ?? '').trim()) return 'Terapis yang bertugas wajib dipilih.';
    return null;
  }
  if (value.category === 'Resep' && !String(value.rm ?? '').trim()) return null;
  if (!String(value.rm ?? '').trim()) return 'No. RM wajib diisi.';
  if (S.nikKey(value.nik).length !== 16) return 'NIK harus 16 digit angka.';
  if (!S.isPlausibleDob(value.dob ?? value.birthDate)) return 'Tanggal lahir tidak valid.';
  if (value.gender !== 'Laki-laki' && value.gender !== 'Perempuan') return 'Jenis kelamin wajib dipilih.';
  if (!String(value.concern ?? '').trim()) return 'Keluhan wajib diisi.';
  return null;
};


const sessionPayload = (env, member, ttl = S.SESSION_TTL_MS, extra = {}) =>
  S.sealJson(env, {
    kind: 'session',
    sub: member.id,
    role: member.role,
    name: member.name,
    exp: Date.now() + ttl,
    pv: credentialVersion(member),
    ...extra,
  });

const SESSION_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SHORT_TTL_MS = 12 * 60 * 60 * 1000;


const sessionTtlOf = (member, rememberMe) => {
  if (!rememberMe) return SESSION_SHORT_TTL_MS;
  return member?.role === 'terapis' ? S.REMEMBER_TTL_MS : SESSION_REMEMBER_TTL_MS;
};

const refreshPayload = (env, member, ttl) =>
  S.sealJson(env, {
    kind: 'refresh',
    sub: member.id,
    role: member.role,
    ttl,
    exp: Date.now() + ttl,
    pv: credentialVersion(member),
  });

const loginPayload = (member) => ({
  ok: true,
  id: member.id,
  uuid: member.uuid ?? null,
  name: member.name,
  role: member.role,
  avatarUrl: member.avatarUrl ?? null,
  mustChangePassword: needsOnboarding(member),
});


function desktopTokenFor(env, request, member) {
  if (!isAppRequest(request)) return null;
  const device = String(request.headers.get(DEVICE_HEADER) ?? '').trim();
  if (device.length < 16 || device.length > 128) return null;
  const ttl = 12 * 60 * 60 * 1000;
  return sessionPayload(env, member, ttl, { dev: deviceKeyOf(device) });
}


const deviceKeyOf = (deviceId) =>
  createHash('sha256').update(String(deviceId ?? '').trim()).digest('base64url').slice(0, 24);
const DEVICE_HEADER = 'x-derma-device';


const bearerTokenOf = (request) => {
  const header = String(request.headers.get('authorization') ?? '').trim();
  return /^bearer\s+/i.test(header) ? header.slice(7).trim() : '';
};

async function resolveSession(env, request) {
  const cookies = S.parseCookies(request.headers.get('cookie') || '');
  const result = { staff: null, display: false, cookies, refresh: null, hasRefresh: false };
  
  const token = bearerTokenOf(request) || cookies.dv_session;
  if (token) {
    const data = S.openJson(env, token);
    if (data?.kind === 'session' && data.exp > Date.now()) {
      const { state } = await S.getDoc(env);
      const member = state.staff.find((row) => row.id === data.sub);
      
      
      const deviceOk =
        !data.dev ||
        deviceKeyOf(String(request.headers.get(DEVICE_HEADER) ?? '')) === data.dev;
      if (
        member &&
        member.active !== false &&
        credentialVersion(member) === data.pv &&
        data.role === member.role &&
        deviceOk
      ) {
        result.staff = {
          staffId: member.id,
          id: member.id,
          role: member.role,
          name: member.name,
          mustChangePassword: needsOnboarding(member),
          member,
        };
      }
    }
  }
  if (cookies.dv_refresh) {
    result.hasRefresh = true;
    result.refresh = S.openJson(env, cookies.dv_refresh);
  }
  if (cookies.dv_display) {
    const data = S.openJson(env, cookies.dv_display);
    if (data?.kind === 'display' && data.exp > Date.now()) result.display = true;
  }
  return result;
}


const buckets = new Map();
const hit = (key, limit, windowMs) => {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((time) => now - time < windowMs);
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear();
  return hits.length <= limit;
};
const clientIp = (request) =>
  String(request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown')
    .split(',')[0]
    .trim();


const applyState = async (env, fn) => {
  const { state } = await S.getDoc(env);
  const out = await fn(state);
  await S.putDoc(env, state);
  return out;
};

const upsertBy = (list, key, item) => {
  const index = list.findIndex((row) => row?.[key] === item[key]);
  if (index >= 0) list[index] = { ...list[index], ...item };
  else list.push(item);
  return list.find((row) => row?.[key] === item[key]);
};

const detectImage = (bytes) => {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: 'image/png' };
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return { mime: 'image/webp' };
  return null;
};

const readUpload = async (request) => {
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') return { error: S.apiError(400, 'file_required', 'Pilih foto yang akan diunggah.') };
    if (file.size > MAX_UPLOAD_BYTES)
      return { error: S.apiError(413, 'image_too_large', 'Ukuran foto melebihi batas 10 MB.') };
    const bytes = await file.arrayBuffer();
    const detected = detectImage(bytes);
    if (!detected)
      return { error: S.apiError(415, 'invalid_image', 'Format foto harus JPG, PNG, WEBP, atau HEIC.') };
    return { bytes, mime: detected.mime };
  } catch {
    return { error: S.apiError(400, 'invalid_upload', 'Foto gagal diproses. Coba pilih ulang.') };
  }
};

const therapistInvoiceFor = (state, booking, staffMember, stage) => {
  if (!Array.isArray(state.invoices)) state.invoices = [];
  const existing = state.invoices.find((row) => row.code === booking.code && row.status === 'Open');
  const therapistId = booking.therapistId || staffMember?.staffId;
  const therapistName = booking.therapistName || staffMember?.name;
  if (existing) {
    existing.stage = stage;
    if (!existing.therapistId) existing.therapistId = therapistId;
    if (!existing.therapistName) existing.therapistName = therapistName;
    return existing;
  }
  const serviceName = String(booking.serviceName ?? '').trim() || 'Layanan Terapis';
  const service = (state.services ?? []).find(
    (row) => row.id === booking.serviceId || row.name === serviceName,
  );
  const created = {
    id: `in-${Date.now()}-${randomBytes(3).toString('hex')}`,
    invoiceNo: `DV-INV-${new Date().getFullYear()}-${String(state.invoices.length + 1).padStart(4, '0')}`,
    code: booking.code,
    patient: booking.name,
    items: [
      {
        label: serviceName,
        qty: 1,
        unit: Number(service?.price ?? 0),
        createdBy: staffMember?.name,
        therapistId,
        therapistName,
      },
    ],
    stage,
    status: 'Open',
    therapistId,
    therapistName,
  };
  state.invoices.unshift(created);
  return created;
};

const nextTransactionId = (invoices) => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const suffix = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `DRV-${Math.floor(Date.now() / 1000)}-${suffix}`.toUpperCase();
};


const routes = [];
const add = (method, pattern, opts, handler) => {
  const keys = [];
  const source = pattern
    .split('/')
    .map((seg) => {
      if (seg === '*key') {
        keys.push('key');
        return '(.*)';
      }
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  routes.push({ method, regex: new RegExp(`^${source}$`), keys, opts, handler });
};


add('GET', '/public/settings', { public: true }, async ({ env, request }) => {
  if (!hit(`public-settings:${clientIp(request)}`, 120, 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const { state } = await S.getDoc(env);
  const settings = S.settingsOf(state);
  return S.json(
    {
    openTime: settings.openTime,
    closeTime: settings.closeTime,
    slotMinutes: settings.slotMinutes,
    closedDays: settings.closedDays,
    holidays: settings.holidays,
    timezone: settings.timezone,
    doctorName: settings.doctorName,
    doctorPhoto: settings.doctorPhoto,
    whatsapp: settings.whatsapp,
    sip: settings.sip,
    consultation: settings.consultation,
  },
  200,
  { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' },
);
});

add('GET', '/public/services', { public: true }, async ({ env, request }) => {
  if (!hit(`public-services:${clientIp(request)}`, 120, 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const { state } = await S.getDoc(env);
  const items = (state.services ?? [])
    .filter(
      (service) =>
        service.active !== false &&
        !service.deletedAt &&
        !/konsultasi\s*&\s*administrasi/i.test(String(service.category ?? '')),
    )
    .map((service) => ({
      id: service.id,
      name: service.name,
      category: service.category,
      price: Number(service.price) || 0,
      note: service.note ?? '',
      handledBy: service.handledBy === 'therapist' ? 'therapist' : 'doctor',
    }));
  return S.json({ items });
});

add('GET', '/public/availability', { public: true }, async ({ env, query, request }) => {
  if (!hit(`public-availability:${clientIp(request)}`, 120, 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const date = String(query.get('date') ?? '');
  if (!S.isIsoDate(date)) return bad('date harus YYYY-MM-DD');
  const requested = String(query.get('category') ?? '');
  const category = S.VISIT_CATEGORIES.has(requested) ? requested : 'Kulit';
  const handledBy = String(query.get('handledBy') ?? '') === 'therapist' ? 'therapist' : 'doctor';
  const { state } = await S.getDoc(env);
  return S.json(S.availabilityOf(state, date, category, handledBy));
});

add('POST', '/public/display/unlock', { public: true }, async ({ env, request }) => {
  if (!hit(`display-unlock:${clientIp(request)}`, 10, 15 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const body = await request.json().catch(() => ({}));
  const { state } = await S.getDoc(env);
  const expected = String(state.displayCode ?? '').trim();
  if (!expected) return S.apiError(403, 'display_not_configured');
  const code = String(body.code ?? '').trim();
  const a = createHash('sha256').update(code).digest();
  const b = createHash('sha256').update(expected).digest();
  if (!code || !timingSafeEqual(a, b)) return S.apiError(401, 'invalid_code');
  const token = S.sealJson(env, { kind: 'display', exp: Date.now() + S.DISPLAY_TTL_MS });
  return S.json({ ok: true }, 200, {
    'Set-Cookie': S.secureCookie('dv_display', token, S.DISPLAY_TTL_MS / 1000),
  });
});

add('POST', '/upload/resep', { public: true }, async ({ env, request }) => {
  if (!hit(`upload-resep:${clientIp(request)}`, 12, 15 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const file = await readUpload(request);
  if (file.error) return file.error;
  if (!env.MEDIA_BUCKET)
    return S.apiError(503, 'upload_not_configured', 'Penyimpanan foto resep belum dikonfigurasi di server.');
  const filename = `${Date.now()}-${randomBytes(6).toString('hex')}.webp`;
  const key = `resep/${filename}`;
  await env.MEDIA_BUCKET.put(key, file.bytes, { httpMetadata: { contentType: file.mime } });
  return S.json({ url: mediaObjectUrl(env, key), filename, mime: file.mime }, 201);
});

add('POST', '/booking/lookup', { public: true }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const identifierType = String(body.identifierType ?? '').trim();
  if (!['phone', 'nik', 'rm'].includes(identifierType)) return bad('Jenis identitas tidak valid.');
  const raw = String(body.identifier ?? '').trim();
  const normalized =
    identifierType === 'phone'
      ? normalizePhone(raw) ?? ''
      : identifierType === 'nik'
        ? S.nikKey(raw)
        : S.normalizeRmLookup(raw);
  const validFormat =
    identifierType === 'phone'
      ? Boolean(normalized)
      : identifierType === 'nik'
        ? normalized.length === 16
        : normalized.length >= 6;
  if (!validFormat) return bad('Format identitas tidak valid.');
  const idHash = S.hashIdentifier(normalized);
  if (!hit(`lookup:${clientIp(request)}:${identifierType}:${idHash}`, 5, 10 * 60 * 1000) ||
      !hit(`lookup-ip:${clientIp(request)}`, 30, 10 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak percobaan. Coba lagi nanti.');
  const dob = String(body.dateOfBirth ?? '').trim();
  if (!dob) return S.json({ requiresDob: true });
  if (!S.isPlausibleDob(dob)) return bad('Tanggal lahir tidak valid.');
  const { state } = await S.getDoc(env);
  const patient = state.patients.find((row) => {
    if (identifierType === 'phone') return normalizePhone(row.phone) === normalized;
    if (identifierType === 'nik') return S.nikKey(row.nik) === normalized;
    return S.rmKey(row.rm) === S.rmKey(normalized);
  });
  if (!patient || String(patient.birthDate ?? '').slice(0, 10) !== dob)
    return S.apiError(404, 'lookup_failed', LOOKUP_FAILED);
  const token = S.sealJson(env, {
    kind: 'lookup',
    rm: patient.rm,
    idh: idHash,
    exp: Date.now() + S.LOOKUP_TTL_MS,
  });
  return S.json({
    found: true,
    patient: {
      rm: S.maskRm(patient.rm),
      name: S.maskPublicName(patient.name),
      phone: S.maskPhone(patient.phone),
      birthDate: S.maskBirthDate(patient.birthDate),
      memberNo: patient.memberNo ? S.maskRm(patient.memberNo) : null,
    },
    token,
  });
});

add('POST', '/public/bookings', { public: true }, async ({ env, request }) => {
  try {
  if (!hit(`public-booking:${clientIp(request)}`, 8, 10 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const body = await request.json().catch(() => ({}));
  const turnstileSecret = String(env.TURNSTILE_SECRET ?? '').trim();
  if (turnstileSecret) {
    const turnstileToken = String(
      body.turnstileToken ?? body['cf-turnstile-response'] ?? '',
    ).trim();
    if (!turnstileToken || turnstileToken.length > 2048)
      return S.apiError(403, 'turnstile_failed', 'Verifikasi keamanan gagal.');
    try {
      const verifyResponse = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            secret: turnstileSecret,
            response: turnstileToken,
            remoteip: clientIp(request),
          }),
        },
      );
      const result = await verifyResponse.json().catch(() => ({}));
      const hostnames = String(env.TURNSTILE_HOSTNAMES ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      if (
        !verifyResponse.ok ||
        result?.success !== true ||
        (result?.action && result.action !== 'booking') ||
        (hostnames.length > 0 && !hostnames.includes(result?.hostname))
      )
        return S.apiError(403, 'turnstile_failed', 'Verifikasi keamanan gagal.');
    } catch {
      return S.apiError(403, 'turnstile_failed', 'Verifikasi keamanan gagal.');
    }
  }
  if (String(body.website ?? '').trim()) return bad('Permintaan tidak valid.');
  const name = String(body.name ?? '').trim();
  const normalizedPhone = normalizePhone(body.phone) ?? '';
  const phone = normalizedPhone.startsWith('+62') ? normalizedPhone : '';
  const category = String(body.category ?? 'Kulit');
  const date = String(body.date ?? '');
  const time = String(body.time ?? '');
  const handledByInput = String(body.handledBy ?? '') === 'therapist' ? 'therapist' : 'doctor';
  const isDoctorFlow = handledByInput === 'doctor';
  const tokenSupplied = Boolean(body.patientToken);
  const lookupRaw = tokenSupplied ? S.openJson(env, body.patientToken) : null;
  const lookup = lookupRaw?.kind === 'lookup' && lookupRaw.exp > Date.now() ? lookupRaw : null;
  if (tokenSupplied && !lookup)
    return S.apiError(422, 'lookup_expired', 'Sesi verifikasi berakhir. Cari ulang data pasien.');
  if (!lookup && String(body.rm ?? '').trim())
    return S.apiError(422, 'verification_required', 'Verifikasi data pasien diperlukan. Cari ulang data pasien.');
  const lookupVerified = Boolean(lookup);
  if (!lookupVerified && (name.length < 3 || name.length > 120)) return bad('Nama minimal 3 karakter.');
  if (!lookupVerified && !phone)
    return S.apiError(422, 'invalid_phone', 'Nomor WhatsApp tidak valid. Gunakan format internasional.');
  if (!S.VISIT_CATEGORIES.has(category)) return bad('Jenis kunjungan tidak valid.');
  if (isDoctorFlow) {
    if (date && !S.isIsoDate(date)) return bad('Tanggal tidak valid.');
    if (time && !S.isClock(time)) return bad('Jam tidak valid.');
  } else if (!S.isIsoDate(date) || !S.isClock(time)) {
    return bad('Tanggal atau jam tidak valid.');
  }
  const concern = String(body.concern ?? '').trim();
  if (concern.length > MAX_CONCERN_CHARS)
    return bad(`Keluhan maksimal ${MAX_CONCERN_CHARS} karakter.`);
  const dob = String(body.dob ?? '').trim();
  if (dob && !S.isIsoDate(dob)) return bad('Tanggal lahir tidak valid.');
  const nik = S.nikKey(body.nik);
  if (String(body.nik ?? '').trim() && nik.length !== 16) return bad('NIK harus 16 digit.');
  const prescription = body.prescription ?? null;
  const photoName = String(prescription?.photoName ?? '').trim();
  const rxDoctorName = String(prescription?.doctorName ?? '').trim();
  const rxNote = String(prescription?.note ?? '').trim();
  const photo = prescription?.photo;
  if (photoName.length > MAX_RX_NAME_CHARS || rxDoctorName.length > MAX_RX_NAME_CHARS)
    return bad('Nama pada resep terlalu panjang.');
  if (rxNote.length > MAX_RX_NOTE_CHARS)
    return bad(`Catatan resep maksimal ${MAX_RX_NOTE_CHARS} karakter.`);
  if (
    photo !== undefined &&
    (typeof photo !== 'string' || photo.length > MAX_PHOTO_DATA_URL_CHARS || !PHOTO_VALUE.test(photo))
  )
    return bad('Format foto resep tidak valid.');
  if (category === 'Resep' && (!photoName || !photo)) return bad('Foto resep wajib diisi.');

  const { state } = await S.getDoc(env);
  const settings = S.settingsOf(state);
  const clock = S.clinicClockOf(settings);
  if (date && date < clock.date) return bad('Tanggal yang dipilih sudah lewat.');
  if (date) {
    const maxDate = new Date(`${clock.date}T00:00:00Z`);
    maxDate.setUTCDate(maxDate.getUTCDate() + 6);
    if (date > maxDate.toISOString().slice(0, 10)) return bad('Tanggal di luar rentang booking yang tersedia.');
  }
  if (!isDoctorFlow && date) {
    const availability = S.availabilityOf(state, date, category, handledByInput);
    const slot = availability.slots.find((row) => row.time === time);
    if (availability.closed) return bad('Praktik tutup pada tanggal tersebut.');
    if (availability.consultationClosed && category !== 'Resep')
      return S.apiError(422, 'consultation_closed', 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.');
    if (!slot || slot.state === 'past')
      return S.apiError(422, 'outside_consultation_hours', 'Jam yang dipilih sudah lewat atau di luar jam praktik.');
    if (slot.state === 'booked')
      return S.apiError(409, 'slot_full', 'Kuota pasien pada slot ini sudah penuh.');
  }

  const isTherapistBooking = handledByInput === 'therapist';
  const skipPatient = (category === 'Resep' && body.skipPatient === true) || isTherapistBooking;
  const requestedRm = lookup?.rm ?? '';
  const requested = requestedRm ? state.patients.find((row) => row.rm === requestedRm) : null;
  const existingByPhone = skipPatient
    ? null
    : state.patients
        .filter((row) => phone.length >= 6 && normalizePhone(row.phone) === phone)
        .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ?? null;
  let therapistMemberNo = '';
  if (isTherapistBooking) {
    const existingMember = state.patients
      .filter((row) => phone.length >= 6 && normalizePhone(row.phone) === phone)
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0];
    const priorMember = [...state.bookings].reverse().find((row) => {
      if (row?.handledBy !== 'therapist' || !row.memberNo) return false;
      if (phone.length >= 6 && normalizePhone(row.phone) === phone) return true;
      return nik.length >= 6 && S.nikKey(row.nik) === nik;
    });
    therapistMemberNo =
      existingMember?.memberNo ??
      priorMember?.memberNo ??
      S.nextMemberNo(
        state.patients,
        (state.bookings ?? []).map((row) => row?.memberNo).filter(Boolean),
      );
  }
  if (!skipPatient && lookupVerified && !requested)
    return S.apiError(409, 'patient_not_found', 'Data pasien tidak ditemukan.');
  const normalizeName = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (
    !skipPatient &&
    !lookupVerified &&
    existingByPhone &&
    normalizePhone(requested?.phone) !== phone &&
    normalizeName(existingByPhone.name) !== normalizeName(name)
  )
    return S.apiError(
      409,
      'phone_mismatch',
      'Nomor WhatsApp sudah terdaftar. Isi No. RM atau gunakan nomor lain.',
    );
  let patient = null;
  if (!skipPatient) {
    patient =
      (requested && (lookupVerified || normalizePhone(requested.phone) === phone) ? requested : null) ??
      existingByPhone ?? {
        rm: S.nextRm(state.patients),
        name,
        phone,
        nik: '',
        birthPlace: '',
        birthDate: dob,
        sex: '',
        address: '',
        occupation: '',
        maritalStatus: '',
      };
    if (!state.patients.some((row) => row.rm === patient.rm)) state.patients.push(patient);
    if (category === 'Estetika' && !patient.memberNo) {
      patient.memberNo = S.nextMemberNo(
        state.patients,
        (state.bookings ?? []).map((row) => row?.memberNo).filter(Boolean),
      );
    }
  }
  const publicId = uniqueTicketId(state.bookings);
  const booking = {
    code: isDoctorFlow ? publicId : S.nextQueueCode(state.bookings, category, date),
    publicId,
    rm: isTherapistBooking ? undefined : patient?.rm,
    ...(therapistMemberNo ? { memberNo: therapistMemberNo } : {}),
    name: patient?.name || name,
    phone: normalizePhone(patient?.phone) || phone,
    category,
    time,
    status: isDoctorFlow ? 'pending_wa' : 'Booked',
    day: S.dayOf(date),
    date,
    online: true,
    concern: concern || undefined,
    serviceId: String(body.serviceId ?? '').trim().slice(0, 80) || undefined,
    serviceName: String(body.serviceName ?? '').trim().slice(0, 160) || undefined,
    handledBy: handledByInput,
    allergies: [],
    profileIncomplete: skipPatient ? false : !patient?.birthDate,
    prescription: prescription
      ? {
          doctorName: rxDoctorName || undefined,
          note: rxNote || undefined,
          photoName: photoName || undefined,
          photo: typeof photo === 'string' ? photo : undefined,
        }
      : undefined,
  };
  state.bookings.push(booking);
  await S.putDoc(env, state);
  return S.json(
    {
      booking,
      patient: patient ? { rm: patient.rm, name: patient.name, memberNo: patient.memberNo ?? null } : null,
    },
    201,
  );
  } catch (error) {
    console.error('[public/bookings] server error:', error?.stack || error);
    return S.apiError(500, 'server_error', 'Terjadi kesalahan server.');
  }
});


add('POST', '/auth/login', { public: true }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const identifier = String(body.staffId || body.username || '').trim();
  const password = String(body.password ?? '');
  if (body.rememberMe !== undefined && typeof body.rememberMe !== 'boolean')
    return S.apiError(400, 'invalid_request', 'rememberMe harus boolean.');
  const rememberMe = body.rememberMe !== false;
  const id = identifier.toUpperCase();
  const ip = clientIp(request);
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const failed = (key) => (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (failed(`login-id:${id}`).length >= 8 || failed(`login-ip:${ip}`).length >= 40)
    return S.apiError(429, 'rate_limited', 'Terlalu banyak percobaan. Coba lagi nanti.');
  const noteFailure = () => {
    for (const key of [`login-id:${id}`, `login-ip:${ip}`]) {
      const hits = failed(key);
      hits.push(now);
      buckets.set(key, hits);
    }
  };
  const { state } = await S.getDoc(env);
  const lower = identifier.toLowerCase();
  const member =
    (lower ? state.staff.find((row) => normalizeUsername(row.username) === lower) : undefined) ??
    state.staff.find((row) => String(row.id).toUpperCase() === id);
  if (!member) {
    noteFailure();
    return S.json({ ok: false, code: 'invalid-id' }, 401);
  }
  if (!member.active) return S.json({ ok: false, code: 'inactive' }, 403);
  if (!verifyPassword(password, member).ok) {
    noteFailure();
    return S.json({ ok: false, code: 'password' }, 401);
  }
  const ttl = sessionTtlOf(member, rememberMe);
  const payload = loginPayload(member);
  const desktopToken = desktopTokenFor(env, request, member);
  if (desktopToken) payload.desktopToken = desktopToken;
  const res = S.json(payload);
  res.headers.append('Set-Cookie', S.secureCookie('dv_session', sessionPayload(env, member, ttl), ttl / 1000));
  res.headers.append('Set-Cookie', S.secureCookie('dv_refresh', refreshPayload(env, member, ttl), ttl / 1000));
  return res;
});

add('POST', '/auth/device-code', { staff: true }, async ({ env, staff }) => {
  const member = staff?.member ?? null;
  if (!member) return S.apiError(401, 'unauthorized');
  const code = randomBytes(4).toString('hex').toUpperCase();
  const codeHash = createHash('sha256').update(code).digest('hex');
  const expiresAt = Date.now() + 10 * 60 * 1000;
  await applyState(env, (draft) => {
    if (!Array.isArray(draft.loginCodes)) draft.loginCodes = [];
    draft.loginCodes = draft.loginCodes.filter(
      (row) => row && !row.used && Number(row.expiresAt) > Date.now(),
    );
    draft.loginCodes.push({
      id: randomUUID(),
      staffId: member.id,
      codeHash,
      expiresAt,
      used: false,
      createdAt: new Date().toISOString(),
    });
    return null;
  });
  return S.json({ ok: true, code, expiresIn: 600 });
});

add('POST', '/auth/login-code', { public: true }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const code = String(body.code ?? '').replace(/\s+/g, '').trim().toUpperCase();
  if (!code) return bad('Kode wajib diisi.');
  const ip = clientIp(request);
  if (!hit(`login-code:${ip}`, 20, 15 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak percobaan. Coba lagi nanti.');
  const codeHash = createHash('sha256').update(code).digest('hex');
  const now = Date.now();
  let reason = 'code_not_found';
  const result = await applyState(env, (draft) => {
    if (!Array.isArray(draft.loginCodes)) draft.loginCodes = [];
    const matches = draft.loginCodes.filter((row) => row?.codeHash === codeHash);
    const entry = matches.find(
      (row) => row.used !== true && Number(row.expiresAt) > now,
    );
    if (entry) {
      const member = (draft.staff ?? []).find((row) => row.id === entry.staffId);
      if (member && member.active !== false) {
        entry.used = true;
        entry.usedAt = new Date().toISOString();
        return { ok: true, member };
      }
    }
    if (matches.length > 0) {
      if (matches.some((row) => row.used === true)) reason = 'code_already_used';
      else if (matches.some((row) => Number(row.expiresAt) <= now)) reason = 'code_expired';
    }
    return { ok: false };
  });
  if (!result?.ok || !result.member) {
    const message =
      reason === 'code_expired'
        ? 'Kode sudah kedaluwarsa. Silakan ambil kode baru dari browser.'
        : reason === 'code_already_used'
          ? 'Kode sudah digunakan. Silakan ambil kode baru dari browser.'
          : 'Kode tidak ditemukan. Silakan ambil kode baru dari browser.';
    console.error(`[auth/login-code] rejected: ${reason} code=${code}`);
    return S.json(
      {
        ok: false,
        code: reason,
        message,
        error: { code: reason, message },
      },
      401,
    );
  }
  const member = result.member;
  const ttl = sessionTtlOf(member, true);
  const payload = loginPayload(member);
  const desktopToken = desktopTokenFor(env, request, member);
  if (desktopToken) payload.desktopToken = desktopToken;
  const res = S.json(payload);
  res.headers.append('Set-Cookie', S.secureCookie('dv_session', sessionPayload(env, member, ttl), ttl / 1000));
  res.headers.append('Set-Cookie', S.secureCookie('dv_refresh', refreshPayload(env, member, ttl), ttl / 1000));
  return res;
});

const loginCodeStatusHandler = async ({ env, request }) => {
  const url = new URL(request.url);
  const code = String(url.searchParams.get('code') ?? '').replace(/\s+/g, '').trim().toUpperCase();
  if (!code) return S.json({ ok: false, error: 'code_required' }, 400);
  const codeHash = createHash('sha256').update(code).digest('hex');
  const { state } = await S.getDoc(env);
  const matches = (state.loginCodes ?? []).filter((row) => row?.codeHash === codeHash);
  const now = Date.now();
  const used = matches.some((row) => row?.used === true);
  const active = matches.some((row) => row?.used !== true && Number(row?.expiresAt) > now);
  return S.json({ ok: true, used, expired: !used && !active }, 200, {
    'Cache-Control': 'no-store',
  });
};
add('GET', '/auth/login-code/status', { public: true }, loginCodeStatusHandler);
add('GET', '/auth/device-code/status', { public: true }, loginCodeStatusHandler);
add('POST', '/auth/login-code/status', { public: true }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const req = new Request(request.url, { method: 'GET' });
  const url = new URL(request.url);
  url.searchParams.set('code', String(body?.code ?? ''));
  const fakeReq = new Request(url.toString(), { method: 'GET' });
  return loginCodeStatusHandler({ env, request: fakeReq });
});

add('POST', '/auth/refresh', { public: true }, async ({ env, request, session }) => {
  const data = session.refresh;
  if (!data?.sub || data.exp <= Date.now()) return S.apiError(401, 'unauthorized');
  const { state } = await S.getDoc(env);
  const member = state.staff.find((row) => row.id === data.sub);
  if (!member || member.active === false || credentialVersion(member) !== data.pv)
    return S.apiError(401, 'unauthorized');
  const ttl = Number.isFinite(Number(data.ttl))
    ? Number(data.ttl)
    : sessionTtlOf(member, data.remember !== false);
  const res = S.json(loginPayload(member));
  res.headers.append('Set-Cookie', S.secureCookie('dv_session', sessionPayload(env, member, ttl), ttl / 1000));
  res.headers.append('Set-Cookie', S.secureCookie('dv_refresh', refreshPayload(env, member, ttl), ttl / 1000));
  return res;
});



add('POST', '/auth/desktop-token', { staff: true }, async ({ env, request, staff }) => {
  const device = String(request.headers.get(DEVICE_HEADER) ?? '').trim();
  if (device.length < 16 || device.length > 128) {
    return S.apiError(400, 'invalid_request', 'Header X-Derma-Device wajib diisi.');
  }
  const ttl = 12 * 60 * 60 * 1000;
  const token = sessionPayload(env, staff.member, ttl, { dev: deviceKeyOf(device) });
  return S.json({ ok: true, token, role: staff.role, expiresIn: ttl / 1000 });
});

add('POST', '/auth/logout', { public: true }, () => {
  const res = S.json({ ok: true });
  res.headers.append('Set-Cookie', S.clearCookie('dv_session'));
  res.headers.append('Set-Cookie', S.clearCookie('dv_refresh'));
  return res;
});

add('GET', '/auth/me', { public: true }, async ({ env, request, session }) => {
  if (!session.staff) {
    if (session.hasRefresh) return S.apiError(401, 'unauthorized');
    return S.json({ staff: null });
  }
  const staff = session.staff;
  return S.json({
    staff: {
      id: staff.staffId,
      uuid: staff.member.uuid ?? null,
      name: staff.member.name ?? staff.name,
      role: staff.member.role,
      avatarUrl: staff.member.avatarUrl ?? null,
      mustChangePassword: needsOnboarding(staff.member),
    },
  });
});

add('POST', '/auth/password', { staff: true, allowMustChange: true }, async ({ env, request, staff }) => {
  const body = await request.json().catch(() => ({}));
  const password = String(body.password ?? '');
  if (password.length < 6) return bad('Password minimal 6 karakter.');
  const rawName = body.name;
  const name = rawName === undefined ? undefined : String(rawName).trim();
  if (name !== undefined && (name.length < 3 || name.length > 120)) return bad('Nama lengkap 3–120 karakter.');
  const rawUsername = body.username;
  const username = rawUsername === undefined ? undefined : normalizeUsername(rawUsername);
  if (username !== undefined && !USERNAME_PATTERN.test(username))
    return bad('Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
  const rawAvatar = body.avatarUrl;
  const avatarUrl =
    rawAvatar === undefined || rawAvatar === null || rawAvatar === '' ? undefined : String(rawAvatar);
  if (avatarUrl !== undefined && avatarUrl && !avatarKeyFromUrl(avatarUrl))
    return bad('Foto profil tidak valid.');
  const { state: beforeState } = await S.getDoc(env);
  const currentMember = (beforeState.staff ?? []).find((row) => row.id === staff.staffId);
  if (!currentMember) return NOT_FOUND();
  const wasOnboarding = needsOnboarding(currentMember);
  if (wasOnboarding && (!name || name.length < 3))
    return bad('Nama lengkap wajib diisi minimal 3 karakter.');
  if (
    name !== undefined &&
    !wasOnboarding &&
    String(currentMember.name ?? '').trim() &&
    name !== String(currentMember.name).trim()
  )
    return bad('Nama lengkap hanya dapat diisi satu kali dan tidak dapat diubah.');
  const member = await applyState(env, (draft) => {
    const target = draft.staff.find((row) => row.id === staff.staffId);
    if (!target) return null;
    if (verifyPassword(password, target).ok) return 'same_password';
    if (username && draft.staff.some((row) => row.id !== staff.staffId && normalizeUsername(row.username) === username))
      return 'username_taken';
    target.passwordHash = hashPassword(password);
    if (name !== undefined) target.name = name;
    if (username !== undefined) target.username = username;
    if (rawAvatar !== undefined) {
      if (avatarUrl) target.avatarUrl = avatarUrl;
      else delete target.avatarUrl;
    }
    delete target.password;
    delete target.mustChangePassword;
    return { ...target };
  });
  if (!member) return NOT_FOUND();
  if (member === 'same_password')
    return S.apiError(409, 'same_password', 'Password baru tidak boleh sama dengan password lama.');
  if (member === 'username_taken') return S.apiError(409, 'username_taken', 'Username sudah dipakai staf lain.');
  
  
  
  const ttl = sessionTtlOf(member, true);
  const passwordPayload = { ok: true, ...loginPayload(member) };
  const desktopToken = desktopTokenFor(env, request, member);
  if (desktopToken) passwordPayload.desktopToken = desktopToken;
  const res = S.json(passwordPayload);
  res.headers.append('Set-Cookie', S.secureCookie('dv_session', sessionPayload(env, member, ttl), ttl / 1000));
  res.headers.append('Set-Cookie', S.secureCookie('dv_refresh', refreshPayload(env, member, ttl), ttl / 1000));
  return res;
});

add('PATCH', '/auth/profile', { staff: true }, async ({ env, request, staff }) => {
  const body = await request.json().catch(() => ({}));
  if (body.avatarUrl === undefined) return bad('Tidak ada perubahan profil.');
  const avatarUrl = body.avatarUrl === null ? '' : String(body.avatarUrl ?? '');
  if (avatarUrl && !avatarKeyFromUrl(avatarUrl))
    return bad('Foto profil tidak valid.');
  const member = await applyState(env, (draft) => {
    const target = draft.staff.find((row) => row.id === staff.staffId);
    if (!target) return null;
    if (avatarUrl !== undefined) {
      if (avatarUrl) target.avatarUrl = avatarUrl;
      else delete target.avatarUrl;
    }
    return sanitizeStaff({ ...target });
  });
  if (!member) return NOT_FOUND();
  return S.json({ ok: true, staff: member });
});

add('GET', '/auth/sessions', { staff: true }, async ({ env, query, staff }) => {
  const limit = Math.max(1, Math.min(100, Number(query.get('limit')) || 50));
  const rows = await env.DB.prepare(
    'SELECT id, at, actor, action, detail, method, status FROM ClinicAudit ORDER BY at DESC LIMIT 500',
  ).all();
  const items = (rows.results ?? [])
    .map((row) => ({
      id: row.id,
      at: row.at,
      actor: JSON.parse(row.actor || '{}'),
      action: row.action,
      detail: row.detail,
      method: row.method,
      status: row.status,
    }))
    .filter(
      (item) =>
        (item.action === 'Login' || item.action === 'Logout') &&
        String(item.actor?.id ?? '') === String(staff.staffId ?? staff.id ?? ''),
    )
    .slice(0, limit);
  return S.json({ items });
});



add('GET', '/ping', { public: true }, () => S.json({ ok: true }));

add('GET', '/state', { staffOrDisplay: true }, async ({ env, session }) => {
  const doc = await S.getDoc(env);
  if (!session.staff) return S.json({ version: doc.version, state: S.publicDisplayStateOf(doc.state) });
  return S.json({ version: doc.version, state: S.stateForRole(doc.state, session.staff.role) });
});


add('GET', '/sync', { staffOrDisplay: true }, async ({ env, session, query }) => {
  const since = Number(query.get('since') ?? NaN);
  const doc = await S.getDoc(env);
  if (Number.isFinite(since) && since >= doc.version) return S.json({ version: doc.version, changed: {} });
  const scoped = !session.staff
    ? S.publicDisplayStateOf(doc.state)
    : S.stateForRole(doc.state, session.staff.role);
  return S.json({ version: doc.version, changed: scoped });
});

add('GET', '/bootstrap', { roles: ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'] }, async ({ env, staff }) => {
  const doc = await S.getDoc(env);
  return S.json({ version: doc.version, state: S.stateForRole(doc.state, staff.role) });
});

add('PUT', '/state', { roles: ['superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  if (!body.state || typeof body.state !== 'object' || Array.isArray(body.state))
    return bad('state harus berupa objek');
  await applyState(env, (draft) => {
    const current = draft;
    const nextState = S.normalizeState(body.state);
    
    
    if (current.dataRevision !== undefined) nextState.dataRevision = current.dataRevision;
    const previous = new Map((current.staff ?? []).map((member) => [member.id, member]));
    nextState.staff = (nextState.staff ?? []).map((member) => {
      const before = previous.get(member.id);
      const target = { ...before, ...member };
      if (before?.passwordHash) target.passwordHash = before.passwordHash;
      else if (member.password) target.passwordHash = hashPassword(member.password);
      if (before) target.mustChangePassword = before.mustChangePassword;
      delete target.password;
      return target;
    });
    for (const key of Object.keys(current)) delete current[key];
    Object.assign(current, nextState);
    return null;
  });
  const { version } = await S.getDoc(env);
  return S.json({ version });
});

add('GET', '/events', { public: true }, () => S.apiError(404, 'not_found', 'SSE tidak tersedia; gunakan polling.'));


const apiKeys = async (env) => {
  try {
    const { state } = await S.getDoc(env);
    return Array.isArray(state.__keys) ? state.__keys : [];
  } catch {
    return [];
  }
};


add('GET', '/staff', { roles: ['superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: (state.staff ?? []).map(sanitizeStaff) });
});

add('GET', '/staff/username-check', { roles: ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'], allowMustChange: true }, async ({ env, query }) => {
  const username = normalizeUsername(query.get('username'));
  const ignore = String(query.get('ignore') ?? '').trim();
  const valid = USERNAME_PATTERN.test(username);
  if (!valid) return S.json({ valid: false, available: false, message: 'Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.' });
  const { state } = await S.getDoc(env);
  const taken = (state.staff ?? []).some((row) => row.id !== ignore && normalizeUsername(row.username) === username);
  return S.json({ valid: true, available: !taken, message: taken ? 'Username sudah dipakai.' : undefined });
});

add('POST', '/staff', { roles: ['superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const raw = body.staff;
  if (!raw?.id) return bad('staff.id wajib diisi');
  const staffId = String(raw.id).trim();
  if (!/^[A-Za-z0-9-]{1,32}$/.test(staffId)) return bad('staff.id tidak valid');
  if (!STAFF_ROLES.includes(raw.role)) return bad('Peran staf tidak dikenal.');
  const staffName = String(raw.name ?? '').trim();
  if (staffName !== '' && (staffName.length < 3 || staffName.length > 120))
    return bad('Nama staf 3–120 karakter.');
  if (raw.password !== undefined && String(raw.password).length < 6)
    return bad('Password minimal 6 karakter.');
  if (raw.active !== undefined && typeof raw.active !== 'boolean')
    return bad('Status aktif staf tidak valid.');
  const username = normalizeUsername(raw.username);
  if (username && !USERNAME_PATTERN.test(username))
    return bad('Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
  const password = String(raw.password || staffId);
  const conflict = await applyState(env, (draft) => {
    if (
      username &&
      (draft.staff ?? []).some((row) => row.id !== staffId && normalizeUsername(row.username) === username)
    )
      return 'username_taken';
    const previous = (draft.staff ?? []).find((row) => row.id === staffId);
    if (!Array.isArray(draft.staff)) draft.staff = [];
    const clean = { ...raw, id: staffId, name: staffName, username: username || undefined };
    delete clean.password;
    delete clean.passwordHash;
    const usedUuids = new Set((draft.staff ?? []).map((row) => row.uuid).filter(Boolean));
    const member = {
      ...previous,
      ...clean,
      uuid: previous?.uuid || (raw.uuid && !usedUuids.has(raw.uuid) ? raw.uuid : randomUUID()),
      active: clean.active === undefined ? previous?.active !== false : clean.active,
      passwordHash: raw.password
        ? hashPassword(password)
        : previous?.passwordHash ?? hashPassword(staffId),
      mustChangePassword: previous ? previous.mustChangePassword : true,
      createdAt: previous?.createdAt || clean.createdAt || new Date().toISOString(),
    };
    const index = draft.staff.findIndex((row) => row.id === staffId);
    if (index >= 0) draft.staff[index] = member;
    else draft.staff.push(member);
    return null;
  });
  if (conflict === 'username_taken') return S.apiError(409, 'username_taken', 'Username sudah dipakai staf lain.');
  const { state } = await S.getDoc(env);
  return S.json({ staff: sanitizeStaff(state.staff.find((row) => row.id === staffId)) }, 201);
});

add('PATCH', '/staff/:id', { roles: ['superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = body.patch ?? body;
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return bad('patch staf tidak valid.');
  if (patch.role !== undefined && !STAFF_ROLES.includes(patch.role))
    return bad('Peran staf tidak dikenal.');
  if (
    patch.name !== undefined &&
    (String(patch.name).trim().length < 3 || String(patch.name).trim().length > 120)
  )
    return bad('Nama staf 3–120 karakter.');
  if (patch.password !== undefined && String(patch.password).length < 6)
    return bad('Password minimal 6 karakter.');
  if (patch.active !== undefined && typeof patch.active !== 'boolean')
    return bad('Status aktif staf tidak valid.');
  if (patch.username !== undefined) {
    const clean = normalizeUsername(patch.username);
    if (clean && !USERNAME_PATTERN.test(clean))
      return bad('Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
    patch.username = clean || undefined;
  }
  const result = await applyState(env, (draft) => {
    const index = (draft.staff ?? []).findIndex((row) => row.id === params.id);
    if (index < 0) return 'not_found';
    const before = draft.staff[index];
    if (
      patch.username &&
      draft.staff.some((row) => row.id !== before.id && normalizeUsername(row.username) === normalizeUsername(patch.username))
    )
      return 'username_taken';
    const member = { ...before, ...patch, id: before.id };
    delete member.password;
    delete member.passwordHash;
    if (patch.password) {
      member.passwordHash = hashPassword(String(patch.password));
      member.mustChangePassword = patch.mustChangePassword !== false;
    } else {
      member.passwordHash = before.passwordHash;
    }
    if (member.username !== undefined) member.username = normalizeUsername(member.username) || undefined;
    draft.staff[index] = member;
    return sanitizeStaff(member);
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'username_taken') return S.apiError(409, 'username_taken', 'Username sudah dipakai staf lain.');
  return S.json({ staff: result });
});

add('DELETE', '/staff/:id', { roles: ['superadmin'] }, async ({ env, params, staff }) => {
  const targetId = String(params.id ?? '').trim();
  if (!targetId) return bad('Staff ID wajib diisi.');
  if (String(staff.staffId) === targetId)
    return S.apiError(400, 'self_delete', 'Tidak dapat menghapus akun sendiri.');
  const result = await applyState(env, (draft) => {
    const index = (draft.staff ?? []).findIndex((row) => row.id === targetId);
    if (index < 0) return 'not_found';
    draft.staff.splice(index, 1);
    return 'ok';
  });
  if (result === 'not_found') return NOT_FOUND();
  
  
  return S.json({ ok: true });
});


add('GET', '/patients', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, query, staff }) => {
  const q = String(query.get('q') ?? '').trim().toLowerCase();
  const includeDeleted = query.get('includeDeleted') === '1' && staff?.role === 'superadmin';
  const { state } = await S.getDoc(env);
  const items = (state.patients ?? []).filter((patient) => {
    if (patient.deletedAt && !includeDeleted) return false;
    if (!q) return true;
    const digits = q.replace(/\D/g, '');
    return (
      String(patient.name ?? '').toLowerCase().includes(q) ||
      String(patient.rm ?? '').toLowerCase().includes(q) ||
      String(patient.nik ?? '').includes(q) ||
      String(patient.birthDate ?? '').includes(q) ||
      String(patient.birthPlace ?? '').toLowerCase().includes(q) ||
      String(patient.address ?? '').toLowerCase().includes(q) ||
      (digits.length >= 3 && String(patient.phone ?? '').replace(/\D/g, '').includes(digits))
    );
  });
  return S.json({ items, total: items.length });
});

add('POST', '/patients', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const patient = body.patient;
  if (!patient?.rm) return bad('patient.rm wajib diisi');
  if (body.frontDesk === true) {
    const message = frontDeskPatientError(patient);
    if (message) return bad(message);
  }
  const name = String(patient.name ?? '').trim();
  if (patient.name !== undefined && (name.length < 3 || name.length > 120))
    return bad('Nama pasien 3–120 karakter.');
  if (patient.nik !== undefined && String(patient.nik).trim() && S.nikKey(patient.nik).length !== 16)
    return bad('NIK harus 16 digit.');
  if (patient.phone !== undefined && patient.phone !== '') {
    const normalized = normalizePhone(patient.phone);
    if (!normalized) return S.apiError(422, 'invalid_phone', 'Nomor HP tidak valid untuk negara yang dipilih.');
    patient.phone = normalized;
  }
  const result = await applyState(env, (draft) => {
    if (body.frontDesk === true) {
      const settings = S.settingsOf(draft);
      const clock = S.clinicClockOf(settings);
      if (S.isClinicClosedDate(settings, clock.date)) return 'clinic_closed';
    }
    if (
      patient.phone &&
      draft.patients.some((row) => row.rm !== patient.rm && normalizePhone(row.phone) === normalizePhone(patient.phone))
    )
      return 'phone_taken';
    const wantedNik = S.nikKey(patient.nik);
    if (wantedNik.length >= 6 && draft.patients.some((row) => row.rm !== patient.rm && S.nikKey(row.nik) === wantedNik))
      return 'nik_taken';
    const saved = upsertBy(draft.patients, 'rm', { createdAt: new Date().toISOString(), ...patient });
    return saved;
  });
  if (result === 'clinic_closed')
    return S.apiError(422, 'clinic_closed', 'Praktik sedang tutup atau libur hari ini. Pendaftaran pasien baru dinonaktifkan.');
  if (result === 'phone_taken') return S.apiError(409, 'phone_taken', 'Nomor HP sudah dipakai pasien lain.');
  if (result === 'nik_taken') return S.apiError(409, 'nik_taken', 'NIK sudah dipakai pasien lain.');
  return S.json({ patient: result }, 201);
});

add('PATCH', '/patients/:rm', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = { ...(body.patch ?? {}) };
  if (body.frontDesk === true) {
    if (patch.birthDate !== undefined && !S.isPlausibleDob(patch.birthDate))
      return bad('Tanggal lahir tidak valid.');
    if (patch.address !== undefined && !String(patch.address ?? '').trim())
      return bad('Alamat wajib diisi.');
  }
  if (patch.name !== undefined && (String(patch.name).trim().length < 3 || String(patch.name).trim().length > 120))
    return bad('Nama pasien 3–120 karakter.');
  if (patch.nik !== undefined && String(patch.nik).trim() && S.nikKey(patch.nik).length !== 16)
    return bad('NIK harus 16 digit.');
  if (patch.phone) {
    const normalized = normalizePhone(patch.phone);
    if (!normalized) return S.apiError(422, 'invalid_phone', 'Nomor HP tidak valid.');
    patch.phone = normalized;
  }
  const result = await applyState(env, (draft) => {
    const index = draft.patients.findIndex((row) => row.rm === params.rm);
    if (index < 0) return 'not_found';
    const current = draft.patients[index];
    if (patch.phone && draft.patients.some((row) => row.rm !== params.rm && normalizePhone(row.phone) === normalizePhone(patch.phone)))
      return 'phone_taken';
    const wantedNik = S.nikKey(patch.nik);
    if (
      wantedNik.length >= 6 &&
      draft.patients.some((row) => row.rm !== params.rm && S.nikKey(row.nik) === wantedNik)
    )
      return 'nik_taken';
    draft.patients[index] = { ...current, ...patch, rm: current.rm };
    return draft.patients[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'phone_taken') return S.apiError(409, 'phone_taken', 'Nomor HP sudah dipakai pasien lain.');
  if (result === 'nik_taken') return S.apiError(409, 'nik_taken', 'NIK sudah dipakai pasien lain.');
  return S.json({ patient: result });
});

add('DELETE', '/patients/:rm', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  const result = await applyState(env, (draft) => {
    const patient = draft.patients.find((row) => row.rm === params.rm);
    if (!patient) return 'not_found';
    patient.deletedAt = new Date().toISOString();
    patient.deletedBy = staff.name;
    patient.deleteReason = String(body.reason ?? '').trim() || undefined;
    return patient;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true, patient: result });
});

add('POST', '/patients/:rm/restore', { roles: ['superadmin'] }, async ({ env, params }) => {
  const result = await applyState(env, (draft) => {
    const patient = draft.patients.find((row) => row.rm === params.rm);
    if (!patient) return 'not_found';
    delete patient.deletedAt;
    delete patient.deletedBy;
    delete patient.deleteReason;
    return patient;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true, patient: result });
});


add('GET', '/bookings', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: state.bookings ?? [], total: (state.bookings ?? []).length });
});

add('GET', '/bookings/:code', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, params }) => {
  const { state } = await S.getDoc(env);
  const booking = (state.bookings ?? []).find((row) => row.code === params.code);
  if (!booking) return NOT_FOUND();
  const patient = (state.patients ?? []).find((row) => row.rm === booking.rm) ?? null;
  return S.json({ booking, patient });
});

add('POST', '/bookings', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, staff }) => {
  const body = await request.json().catch(() => ({}));
  const booking = body.booking;
  if (!booking?.code) return bad('booking.code wajib diisi');
  if (!booking || typeof booking !== 'object' || Array.isArray(booking)) return bad('booking tidak valid.');
  if (body.frontDesk === true) {
    const message = frontDeskBookingError(booking);
    if (message) return bad(message);
  }
  if (
    booking.name !== undefined &&
    String(booking.name).trim() &&
    (String(booking.name).trim().length < 3 || String(booking.name).trim().length > 120)
  )
    return bad('Nama pasien 3–120 karakter.');
  if (booking.nik !== undefined && String(booking.nik).trim() && S.nikKey(booking.nik).length !== 16)
    return bad('NIK harus 16 digit.');
  if (booking.date !== undefined && !S.isIsoDate(booking.date)) return bad('Tanggal booking tidak valid.');
  if (booking.time !== undefined && !S.isClock(booking.time)) return bad('Jam booking tidak valid.');
  if (booking.status !== undefined && !BOOKING_STATUSES.has(booking.status))
    return bad('Status booking tidak valid.');
  if (booking.concern !== undefined && String(booking.concern ?? '').length > MAX_CONCERN_CHARS)
    return bad(`Keluhan maksimal ${MAX_CONCERN_CHARS} karakter.`);
  if (booking.phone !== undefined && booking.phone !== '') {
    const normalized = normalizePhone(booking.phone);
    if (!normalized) return S.apiError(422, 'invalid_phone', 'Nomor WhatsApp tidak valid untuk negara yang dipilih.');
    booking.phone = normalized;
  }
  if (booking.handledBy === 'therapist') delete booking.rm;
  const conflict = await applyState(env, (draft) => {
    if (!Array.isArray(draft.bookings)) draft.bookings = [];
    const existing = draft.bookings.find((row) => row.code === booking.code);
    if (booking.handledBy === 'therapist') booking.rm = undefined;
    if (!existing) {
      if (body.frontDesk === true && booking.handledBy === 'therapist') {
        const assigned = isTherapistBookingValid(booking, draft.staff);
        if (!assigned) return { error: S.apiError(422, 'invalid_therapist', 'Terapis yang dipilih tidak aktif.') };
        booking.therapistName = assigned.name;
      }
      const bookingDate = booking.date;
      const bookingTime = booking.time;
      if (bookingDate && bookingTime) {
        const settings = S.settingsOf(draft);
        const clock = S.clinicClockOf(settings);
        const maxDate = new Date(`${clock.date}T00:00:00Z`);
        maxDate.setUTCDate(maxDate.getUTCDate() + 6);
        const latestDate = maxDate.toISOString().slice(0, 10);
        if (bookingDate < clock.date || bookingDate > latestDate)
          return { error: bad('Tanggal di luar rentang booking yang tersedia.') };
        if (S.isClinicClosedDate(settings, bookingDate))
          return {
            error: S.apiError(
              body.frontDesk === true ? 422 : 400,
              'clinic_closed',
              'Praktik tutup pada tanggal tersebut.',
            ),
          };
        const category = booking.category;
        const isTherapist = booking.handledBy === 'therapist';
        if (category !== 'Resep' && !isTherapist) {
          const consultDay = settings.consultation?.days?.[String(new Date(`${bookingDate}T00:00:00Z`).getUTCDay())];
          if (!consultDay || !consultDay.active)
            return { error: S.apiError(422, 'consultation_closed', 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.') };
        }
        const timesBetween = (start, end, step) => {
          const list = [];
          for (let minute = S.minutesOf(start); minute + step <= S.minutesOf(end); minute += step) {
            list.push(`${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`);
          }
          return list;
        };
        const allowedTimes = isTherapist
          ? timesBetween(settings.openTime, settings.closeTime, 60)
          : S.slotTimesForDate(settings, bookingDate, category);
        if (!allowedTimes.includes(bookingTime))
          return { error: S.apiError(422, 'outside_consultation_hours', 'Jam yang dipilih tidak tersedia.') };
        if (
          bookingDate === clock.date &&
          S.minutesOf(bookingTime) < S.minutesOf(clock.time) + S.SLOT_PAST_BUFFER_MINUTES
        )
          return { error: bad('Jam yang dipilih sudah lewat.') };
        const taken = draft.bookings.filter(
          (row) => row.date === bookingDate && row.time === bookingTime && row.status !== 'Completed',
        ).length;
        const slotQuota = isTherapist
          ? S.SLOT_CAPACITY
          : S.quotaForDate(settings, bookingDate, category);
        if (taken >= slotQuota)
          return { error: S.apiError(422, 'slot_full', 'Kuota pasien pada slot tersebut sudah penuh.') };
      }
      const rm = String(booking.rm ?? '').trim().toUpperCase();
      const phone = normalizePhone(booking.phone);
      const nik = S.nikKey(booking.nik);
      const duplicate = draft.bookings.find((row) => {
        if (!['Checked-In', 'In Room'].includes(row.status)) return false;
        if (rm && String(row.rm ?? '').toUpperCase() === rm) return true;
        if (nik.length >= 6 && S.nikKey(row.nik) === nik) return true;
        if (phone && normalizePhone(row.phone) === phone) return true;
        return false;
      });
      if (duplicate)
        return {
          error: bad(
            `Pasien ini masih memiliki antrean aktif (${duplicate.code}) yang belum selesai.`,
          ),
        };
    }
    if (
      booking.status === 'Completed' &&
      existing?.status !== 'Completed' &&
      !['apoteker', 'superadmin'].includes(staff?.role)
    )
      return {
        error: S.apiError(403, 'forbidden', 'Hanya apoteker atau Super Admin yang dapat menyelesaikan kunjungan.'),
      };
    if (existing) {
      booking.publicId =
        String(existing.publicId ?? '').trim() ||
        String(booking.publicId ?? '').trim() ||
        uniqueTicketId(draft.bookings);
    } else if (!String(booking.publicId ?? '').trim()) {
      booking.publicId = uniqueTicketId(draft.bookings);
    }
    const saved = upsertBy(draft.bookings, 'code', booking);
    return { saved };
  });
  if (conflict?.error) return conflict.error;
  return S.json({ booking: conflict.saved }, 201);
});

add('PATCH', '/bookings/:code', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  const patch = body.patch ?? {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return bad('patch booking tidak valid.');
  if (patch.status !== undefined && !BOOKING_STATUSES.has(patch.status))
    return bad('Status booking tidak valid.');
  if (
    patch.name !== undefined &&
    String(patch.name).trim().length > 0 &&
    (String(patch.name).trim().length < 3 || String(patch.name).trim().length > 120)
  )
    return bad('Nama pasien 3–120 karakter.');
  if (patch.nik !== undefined && String(patch.nik).trim() && S.nikKey(patch.nik).length !== 16)
    return bad('NIK harus 16 digit.');
  if (patch.date !== undefined && !S.isIsoDate(patch.date)) return bad('Tanggal booking tidak valid.');
  if (patch.time !== undefined && !S.isClock(patch.time)) return bad('Jam booking tidak valid.');
  if (patch.concern !== undefined && String(patch.concern ?? '').length > MAX_CONCERN_CHARS)
    return bad(`Keluhan maksimal ${MAX_CONCERN_CHARS} karakter.`);
  if (patch.phone !== undefined && patch.phone !== '') {
    const normalized = normalizePhone(patch.phone);
    if (!normalized) return S.apiError(422, 'invalid_phone', 'Nomor WhatsApp tidak valid untuk negara yang dipilih.');
    patch.phone = normalized;
  }
  if (patch.date !== undefined || patch.time !== undefined) {
    const { state } = await S.getDoc(env);
    const existing = (state.bookings ?? []).find((row) => row.code === params.code);
    if (!existing) return NOT_FOUND();
    const nextDate = patch.date ?? existing.date;
    const nextTime = patch.time ?? existing.time;
    const category = patch.category ?? existing.category;
    if (!S.isIsoDate(nextDate) || !S.isClock(nextTime)) return bad('Tanggal atau jam tidak valid.');
    const settings = S.settingsOf(state);
    if (S.isClinicClosedDate(settings, nextDate)) return bad('Praktik tutup pada tanggal tersebut.');
    const clock = S.clinicClockOf(settings);
    if (nextDate < clock.date) return bad('Tanggal yang dipilih sudah lewat.');
    if (!S.slotTimesForDate(settings, nextDate, category).includes(nextTime))
      return S.apiError(422, 'outside_consultation_hours', 'Jam yang dipilih di luar jam praktik.');
    if (nextDate === clock.date && S.minutesOf(nextTime) < S.minutesOf(clock.time) + S.SLOT_PAST_BUFFER_MINUTES)
      return bad('Jam yang dipilih sudah lewat.');
    const taken = (state.bookings ?? []).filter(
      (row) => row.code !== existing.code && row.date === nextDate && row.time === nextTime && row.status !== 'Completed',
    ).length;
    if (taken >= S.quotaForDate(settings, nextDate, category))
      return S.apiError(422, 'slot_full', 'Kuota pasien pada slot tujuan sudah penuh.');
    patch.rescheduleCount = (existing.rescheduleCount ?? 0) + 1;
    patch.rescheduledAt = new Date().toISOString();
  }
  const result = await applyState(env, (draft) => {
    const index = draft.bookings.findIndex((row) => row.code === params.code);
    if (index < 0) return 'not_found';
    const before = draft.bookings[index];
    if (
      patch.status === 'Completed' &&
      before.status !== 'Completed' &&
      !['apoteker', 'superadmin'].includes(staff?.role)
    )
      return 'complete_forbidden';
    draft.bookings[index] = { ...before, ...patch, code: before.code };
    return draft.bookings[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'complete_forbidden')
    return S.apiError(403, 'forbidden', 'Hanya apoteker atau Super Admin yang dapat menyelesaikan kunjungan.');
  return S.json({ booking: result });
});

add('DELETE', '/bookings/:code', { roles: ['register', 'superadmin'] }, async ({ env, params }) => {
  const result = await applyState(env, (draft) => {
    const index = draft.bookings.findIndex((row) => row.code === params.code);
    if (index < 0) return 'not_found';
    draft.bookings.splice(index, 1);
    return 'ok';
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true });
});

add('PUT', '/bookings/:code/allergies', { roles: ['dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const allergies = Array.isArray(body.allergies) ? body.allergies.map((row) => String(row)) : [];
  const result = await applyState(env, (draft) => {
    const booking = draft.bookings.find((row) => row.code === params.code);
    if (!booking) return 'not_found';
    booking.allergies = allergies;
    return booking;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ booking: result });
});

add('POST', '/bookings/:code/therapist/start', { roles: ['terapis', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  const result = await applyState(env, (draft) => {
    if (!Array.isArray(draft.bookings)) draft.bookings = [];
    let booking = draft.bookings.find((row) => row.code === params.code);
    if (!booking) {
      const row = body.booking;
      if (!row || row.code !== params.code || row.handledBy !== 'therapist') return 'not_found';
      booking = { ...row, code: params.code, handledBy: 'therapist' };
      draft.bookings.push(booking);
    }
    if (booking.handledBy !== 'therapist') return 'not_therapist';
    booking.therapistId = staff.staffId;
    booking.therapistName = staff.name;
    booking.therapistStartedAt = booking.therapistStartedAt || new Date().toISOString();
    if (booking.status !== 'Completed') booking.status = 'In Room';
    therapistInvoiceFor(draft, booking, staff, 'Waiting Pharmacy');
    return booking;
  });
  if (result === 'not_found') return S.apiError(404, 'not_found', 'Kunjungan terapis tidak ditemukan.');
  if (result === 'not_therapist') return S.apiError(422, 'not_therapist', 'Kunjungan ini bukan layanan terapis.');
  return S.json({ booking: result });
});

add('POST', '/bookings/:code/therapist/finish', { roles: ['terapis', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  let invoice = null;
  const result = await applyState(env, (draft) => {
    if (!Array.isArray(draft.bookings)) draft.bookings = [];
    let booking = draft.bookings.find((row) => row.code === params.code);
    if (!booking) {
      const row = body.booking;
      if (!row || row.code !== params.code || row.handledBy !== 'therapist') return 'not_found';
      booking = { ...row, code: params.code, handledBy: 'therapist' };
      draft.bookings.push(booking);
    }
    if (booking.handledBy !== 'therapist') return 'not_therapist';
    if (!booking.therapistId) booking.therapistId = staff.staffId;
    if (!booking.therapistName) booking.therapistName = staff.name;
    if (!booking.therapistStartedAt) booking.therapistStartedAt = new Date().toISOString();
    booking.therapistCompletedAt = new Date().toISOString();
    if (booking.status !== 'Completed') booking.status = 'In Room';
    invoice = therapistInvoiceFor(draft, booking, staff, 'Ready');
    return booking;
  });
  if (result === 'not_found') return S.apiError(404, 'not_found', 'Kunjungan terapis tidak ditemukan.');
  if (result === 'not_therapist') return S.apiError(422, 'not_therapist', 'Kunjungan ini bukan layanan terapis.');
  return S.json({ booking: result, invoice });
});


add('POST', '/slots', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const date = String(body.date ?? '');
  const time = String(body.time ?? '');
  if (!S.isIsoDate(date) || !S.isClock(time)) return bad('Tanggal atau jam tidak valid.');
  if (body.state !== undefined && !SLOT_STATES.has(body.state)) return bad('state slot tidak valid');
  await applyState(env, (draft) => {
    if (!draft.slots || typeof draft.slots !== 'object') draft.slots = {};
    if (!draft.slots[date]) draft.slots[date] = {};
    draft.slots[date][time] = String(body.state ?? 'booked');
  });
  return S.json({ ok: true });
});

add('GET', '/availability', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, query }) => {
  const date = String(query.get('date') ?? '');
  if (!S.isIsoDate(date)) return bad('date harus YYYY-MM-DD');
  const requested = String(query.get('category') ?? '');
  const category = S.VISIT_CATEGORIES.has(requested) ? requested : 'Kulit';
  const { state } = await S.getDoc(env);
  return S.json(S.availabilityOf(state, date, category));
});


add('GET', '/medical-records/:code', { roles: ['dokter', 'apoteker', 'superadmin'] }, async ({ env, params }) => {
  const { state } = await S.getDoc(env);
  return S.json({ record: state.medicalRecords?.[params.code] ?? null });
});

add('PUT', '/medical-records/:code', { roles: ['dokter', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const record = body.record;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return bad('record wajib berupa objek');
  const { state } = await S.getDoc(env);
  if ((state.bookings ?? []).find((row) => row.code === params.code)?.handledBy === 'therapist')
    return S.apiError(422, 'therapist_no_medical_record', 'Layanan terapis tidak menggunakan rekam medis.');
  const saved = await applyState(env, (draft) => {
    if (!draft.medicalRecords || typeof draft.medicalRecords !== 'object') draft.medicalRecords = {};
    draft.medicalRecords[params.code] = { ...record, updatedAt: new Date().toISOString() };
    return draft.medicalRecords[params.code];
  });
  return S.json({ record: saved });
});

add('PUT', '/soap/:code', { roles: ['dokter', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const soap = body.soap;
  if (!soap || typeof soap !== 'object' || Array.isArray(soap)) return bad('soap wajib berupa objek');
  const { state } = await S.getDoc(env);
  if ((state.bookings ?? []).find((row) => row.code === params.code)?.handledBy === 'therapist')
    return S.apiError(422, 'therapist_no_medical_record', 'Layanan terapis tidak menggunakan rekam medis.');
  const saved = await applyState(env, (draft) => {
    if (!draft.soap || typeof draft.soap !== 'object') draft.soap = {};
    draft.soap[params.code] = { ...soap, updatedAt: new Date().toISOString() };
    return draft.soap[params.code];
  });
  return S.json({ soap: saved });
});


add('GET', '/prescriptions', { roles: ['dokter', 'apoteker', 'superadmin'] }, async ({ env, query }) => {
  const status = query.get('status');
  const { state } = await S.getDoc(env);
  const items = (state.prescriptions ?? []).filter((row) => !status || row.status === status);
  return S.json({ items, total: items.length });
});

add('POST', '/prescriptions', { roles: ['dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const prescription = body.prescription;
  if (!prescription?.id) return bad('prescription.id wajib diisi');
  const saved = await applyState(env, (draft) => upsertBy(draft.prescriptions, 'id', prescription));
  return S.json({ prescription: saved }, 201);
});

add('PATCH', '/prescriptions/:id', { roles: ['dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  const patch = body.patch ?? {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return bad('patch resep tidak valid.');
  const result = await applyState(env, (draft) => {
    const index = draft.prescriptions.findIndex((row) => row.id === params.id);
    if (index < 0) return 'not_found';
    const current = draft.prescriptions[index];
    if (Array.isArray(patch.checked)) {
      const previous = Array.isArray(current.checked) ? current.checked : [];
      const next = patch.checked;
      const itemsByName = new Map((Array.isArray(current.items) ? current.items : []).map((item) => [item.name, item]));
      const stockRows = Array.isArray(draft.stock) ? draft.stock : [];
      const stockByName = (name) => stockRows.find((row) => row.name === name);
      const booking = (draft.bookings ?? []).find((row) => row.code === current.code);
      const plan = [];
      const addPlan = (name, direction) => {
        const main = stockByName(name);
        if (!main) return;
        const qty = Math.max(1, Math.round(Number(itemsByName.get(name)?.qty) || 1));
        plan.push({
          item: main,
          delta: direction * qty,
          note: direction < 0 ? 'Penyerahan obat' : 'Batal serah obat',
        });
        const ingredients = main.isCompound && Array.isArray(main.compoundIngredients) ? main.compoundIngredients : [];
        for (const ingredient of ingredients) {
          const need = Math.max(0, Math.round(Number(ingredient.qty) || 0)) * qty;
          if (need <= 0) continue;
          const ingredientStock =
            stockRows.find((row) => row.code === ingredient.medicineId) || stockByName(ingredient.medicineId);
          if (!ingredientStock || ingredientStock === main) continue;
          plan.push({
            item: ingredientStock,
            delta: direction * need,
            note: `${direction < 0 ? 'Penyerahan obat' : 'Batal serah obat'} · bahan racikan ${name}`,
          });
        }
      };
      for (const name of next) if (!previous.includes(name)) addPlan(name, -1);
      for (const name of previous) if (!next.includes(name)) addPlan(name, 1);
      for (const step of plan) {
        if (step.item.count === null || step.item.count === undefined) continue;
        if (Number(step.item.count) + step.delta < 0) return 'stock_insufficient';
      }
      if (!Array.isArray(draft.stockMovements)) draft.stockMovements = [];
      for (const step of plan) {
        if (step.item.count !== null && step.item.count !== undefined) {
          step.item.count = Number(step.item.count) + step.delta;
        }
        
        
        if (staff?.role !== 'superadmin') {
          draft.stockMovements.push({
            id: `sm-${Date.now()}-${randomBytes(3).toString('hex')}`,
            medicineId: step.item.code || step.item.name,
            medicineName: step.item.name,
            date: new Date().toISOString(),
            unit: step.item.unit,
            referenceId: current.id,
            referenceType: 'prescription',
            patientId: booking?.rm,
            patientName: current.patient,
            inQty: step.delta > 0 ? step.delta : 0,
            outQty: step.delta < 0 ? -step.delta : 0,
            remainingStock: step.item.count ?? null,
            staffId: staff?.staffId,
            staffName: staff?.name,
            note: step.note,
          });
        }
      }
    }
    draft.prescriptions[index] = { ...current, ...patch, id: current.id };
    return draft.prescriptions[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'stock_insufficient') return S.apiError(409, 'stock_insufficient', 'Stok obat tidak mencukupi.');
  return S.json({ prescription: result });
});


add('GET', '/transactions', { roles: ['register', 'superadmin'] }, async ({ env, query }) => {
  const from = String(query.get('from') ?? '').trim();
  const to = String(query.get('to') ?? '').trim();
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return bad('from harus YYYY-MM-DD');
  if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) return bad('to harus YYYY-MM-DD');
  const { state } = await S.getDoc(env);
  const result = buildTransactionPage({
    invoices: state.invoices ?? [],
    bookings: state.bookings ?? [],
    patients: state.patients ?? [],
    staff: state.staff ?? [],
    catalog: state.catalog ?? [],
    prescriptions: state.prescriptions ?? [],
    from,
    to,
    method: String(query.get('method') ?? '').trim(),
    q: String(query.get('q') ?? '').trim(),
    page: Number(query.get('page') ?? 1),
    pageSize: Number(query.get('pageSize') ?? 25),
    timezone: String(state.settings?.timezone ?? 'Asia/Jakarta'),
  });
  return S.json(result);
});

add('GET', '/therapist-history', { roles: ['terapis', 'superadmin'] }, async ({ env, query, staff }) => {
  const from = String(query.get('from') ?? '').trim();
  const to = String(query.get('to') ?? '').trim();
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return bad('from harus YYYY-MM-DD');
  if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) return bad('to harus YYYY-MM-DD');
  const { state } = await S.getDoc(env);
  const therapistId = staff.role === 'terapis' ? String(staff.staffId) : String(query.get('therapistId') ?? '').trim();
  const page = buildLocalTherapistHistory({
    bookings: state.bookings ?? [],
    invoices: state.invoices ?? [],
    patients: state.patients ?? [],
    from,
    to,
    q: String(query.get('q') ?? '').trim(),
    therapistId,
    page: Number(query.get('page') ?? 1),
    pageSize: Number(query.get('pageSize') ?? 25),
  });
  return S.json(page);
});


add('GET', '/invoices', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: state.invoices ?? [], total: (state.invoices ?? []).length });
});

add('POST', '/invoices', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, staff }) => {
  const body = await request.json().catch(() => ({}));
  const invoice = body.invoice;
  if (!invoice?.id) return bad('invoice.id wajib diisi');
  let entry = invoice.transactionId
    ? { ...invoice, transactionId: String(invoice.transactionId).trim().toUpperCase() }
    : invoice;
  if (staff?.role === 'dokter') {
    const items = normalizeInvoiceItems(invoice.items);
    if (!items) return bad('items invoice tidak valid');
    entry = {
      id: String(invoice.id).slice(0, 80),
      invoiceNo: String(invoice.invoiceNo ?? '').slice(0, 40),
      code: String(invoice.code ?? '').slice(0, 40),
      patient: String(invoice.patient ?? '').slice(0, 160),
      items,
      stage: 'Waiting Pharmacy',
      status: 'Open',
    };
  }
  const result = await applyState(env, (draft) => {
    if (!Array.isArray(draft.invoices)) draft.invoices = [];
    const existing = draft.invoices.find((row) => row.id === entry.id);
    if (existing) return existing.status === 'Paid' ? 'invoice_locked' : 'invoice_exists';
    draft.invoices.push(entry);
    return 'ok';
  });
  if (result === 'invoice_locked')
    return S.apiError(409, 'invoice_locked', 'Invoice sudah lunas dan tidak dapat diubah.');
  if (result === 'invoice_exists')
    return S.apiError(409, 'invoice_exists', 'Invoice dengan ID ini sudah ada. Gunakan PATCH untuk mengubah invoice terbuka.');
  return S.json({ invoice: entry }, 201);
});

add('PATCH', '/invoices/:id', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  let patch = body.patch ?? {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return bad('patch invoice tidak valid.');
  if (staff?.role === 'dokter') {
    const keys = Object.keys(patch);
    if (keys.some((key) => key !== 'items' && key !== 'stage'))
      return bad('Dokter hanya boleh menambah item layanan atau menandai siap bayar.');
    if ('stage' in patch && patch.stage !== 'Waiting Pharmacy' && patch.stage !== 'Ready')
      return bad('Stage invoice tidak valid.');
  }
  if ('items' in patch) {
    const items = normalizeInvoiceItems(patch.items);
    if (!items) return bad('items invoice tidak valid');
    patch = { ...patch, items };
  }
  if ('transactionId' in patch) {
    patch = { ...patch, transactionId: String(patch.transactionId ?? '').trim().toUpperCase() };
  }
  const lockedFields = [
    'status', 'total', 'items', 'discountPercent', 'discountApplied', 'discountType', 'discountValue',
    'discountAmount', 'tendered', 'method', 'paidAt', 'transactionId', 'cashier', 'edcReference',
  ];
  const result = await applyState(env, (draft) => {
    const index = draft.invoices.findIndex((row) => row.id === params.id);
    if (index < 0) return 'not_found';
    const current = draft.invoices[index];
    if (current.status === 'Paid' && lockedFields.some((key) => key in patch && patch[key] !== current[key]))
      return 'invoice_locked';
    if (patch.transactionId !== undefined) patch.transactionId = String(patch.transactionId).trim().toUpperCase();
    draft.invoices[index] = { ...current, ...patch, id: current.id };
    return draft.invoices[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'invoice_locked')
    return S.apiError(409, 'invoice_locked', 'Invoice sudah dibayar dan tidak bisa diubah. Batalkan lewat Super Admin.');
  return S.json({ invoice: result });
});

add('POST', '/invoices/:id/pay', { roles: ['register', 'apoteker', 'superadmin'] }, async ({ env, request, params, staff }) => {
  const body = await request.json().catch(() => ({}));
  const payment = body.payment;
  if (!payment || typeof payment !== 'object') return bad('payment wajib berupa objek');
  const result = await applyState(env, (draft) => {
    const index = (draft.invoices ?? []).findIndex((row) => row.id === params.id);
    if (index < 0) return { error: S.apiError(404, 'not_found') };
    const existing = draft.invoices[index];
    if (existing.status === 'Paid')
      return { error: S.apiError(409, 'already_paid', 'Invoice sudah lunas dan tidak dapat dibayar ulang.') };
    const allowed = [
      'status', 'method', 'total', 'tendered', 'discountApplied', 'discountPercent', 'discountType',
      'discountValue', 'discountAmount', 'paidAt', 'transactionId', 'edcReference',
    ];
    const patch = Object.fromEntries(Object.entries(payment).filter(([key]) => allowed.includes(key)));
    if (patch.status !== 'Paid') return { error: bad('Status pembayaran harus Paid.') };
    if (patch.method !== undefined && !PAYMENT_METHODS.includes(patch.method))
      return { error: bad('Metode pembayaran tidak dikenal.') };
    const paidMethod = patch.method ?? existing.method ?? 'Cash (Tunai)';
    const edcReference = String(patch.edcReference ?? '').trim();
    if (paidMethod !== 'Cash (Tunai)' && edcReference.length < 4)
      return { error: S.apiError(400, 'edc_reference_required', 'Kode transaksi / approval code EDC wajib diisi untuk pembayaran QRIS atau kartu.') };
    if (edcReference) patch.edcReference = edcReference.slice(0, 80);
    else delete patch.edcReference;
    const subtotal = invoiceSubtotalOf(existing);
    if (patch.total !== undefined && (!Number.isFinite(Number(patch.total)) || Number(patch.total) > subtotal))
      return { error: bad('Nominal pembayaran tidak valid.') };
    const discountType = patch.discountType ?? existing.discountType ?? 'percent';
    if (discountType !== 'percent' && discountType !== 'nominal')
      return { error: S.apiError(422, 'invalid_discount_type', 'Tipe diskon harus percent atau nominal.') };
    const rawDiscountValue = Number(
      patch.discountValue ??
        existing.discountValue ??
        (patch.discountType || existing.discountType ? 0 : existing.discountPercent ?? 0),
    );
    if (!Number.isFinite(rawDiscountValue) || rawDiscountValue < 0)
      return { error: S.apiError(422, 'invalid_discount', 'Nilai diskon tidak valid.') };
    let discountAmount;
    if (discountType === 'percent') {
      if (rawDiscountValue > 100) return { error: S.apiError(422, 'invalid_discount', 'Diskon persen harus antara 0 dan 100.') };
      discountAmount = Math.round((subtotal * rawDiscountValue) / 100);
    } else {
      if (rawDiscountValue > subtotal)
        return { error: S.apiError(422, 'invalid_discount', 'Diskon nominal tidak boleh melebihi subtotal.') };
      discountAmount = Math.round(rawDiscountValue);
    }
    const hasStructuredDiscount =
      patch.discountType !== undefined ||
      patch.discountValue !== undefined ||
      existing.discountType !== undefined ||
      existing.discountApplied === true;
    const total = hasStructuredDiscount
      ? Math.max(0, subtotal - discountAmount)
      : Math.min(subtotal, Math.max(0, Number(patch.total ?? existing.total ?? subtotal)));
    patch.total = total;
    patch.discountType = discountType;
    patch.discountValue = rawDiscountValue;
    patch.discountAmount = discountAmount;
    patch.discountApplied = discountAmount > 0;
    patch.discountPercent = subtotal > 0 ? Math.round((discountAmount / subtotal) * 10000) / 100 : 0;
    if (patch.tendered !== undefined) {
      const tendered = Number(patch.tendered);
      if (!Number.isFinite(tendered) || tendered < total)
        return { error: bad('Uang diterima kurang dari total tagihan.') };
      patch.tendered = tendered;
    }
    if (patch.transactionId !== undefined) patch.transactionId = String(patch.transactionId).trim().toUpperCase();
    const merged = { ...existing, ...patch, id: existing.id };
    const taken = new Set(
      draft.invoices
        .filter((row) => row.id !== params.id)
        .map((row) => String(row.transactionId ?? '').trim().toUpperCase())
        .filter(Boolean),
    );
    const requestedId = String(merged.transactionId ?? '').trim().toUpperCase();
    merged.transactionId = requestedId && !taken.has(requestedId) ? requestedId : nextTransactionId(draft.invoices);
    if (!merged.paidAt) merged.paidAt = new Date().toISOString();
    if (!merged.cashier && staff?.name) merged.cashier = staff.name;
    const linkedBooking = (draft.bookings ?? []).find((row) => row.code === merged.code);
    if (linkedBooking?.handledBy === 'therapist') {
      merged.therapistId = linkedBooking.therapistId ?? merged.therapistId;
      merged.therapistName = linkedBooking.therapistName ?? merged.therapistName;
    }
    draft.invoices[index] = merged;
    const linkedRx = (draft.prescriptions ?? []).find((row) => row.code === merged.code);
    if (linkedRx && linkedRx.status !== 'Completed') linkedRx.status = 'Completed';
    return { invoice: merged };
  });
  if (result.error) return result.error;
  return S.json({ invoice: result.invoice });
});

add('POST', '/invoices/:id/receipt-link', { roles: ['apoteker', 'register', 'superadmin'] }, async ({ env, params }) => {
  const id = decodeURIComponent(String(params.id ?? '').trim());
  const { state } = await S.getDoc(env);
  const wanted = id.toUpperCase();
  const upper = (value) => String(value ?? '').trim().toUpperCase();
  const invoice =
    (state.invoices ?? []).find((row) => upper(row.id) === wanted) ??
    (state.invoices ?? []).find((row) => upper(row.invoiceNo) === wanted) ??
    null;
  if (!invoice) return S.apiError(404, 'not_found', 'Invoice tidak ditemukan.');
  if (invoice.status !== 'Paid') return S.apiError(409, 'not_paid', 'Nota hanya tersedia untuk invoice yang sudah lunas.');
  const canonical = String(invoice.id ?? id);
  const exp = Date.now() + S.PDF_LINK_TTL_MS;
  const token = S.sealJson(env, { kind: 'receipt', id: canonical, exp });
  return S.json({
    url: `/api/pdf/nota-link/${encodeURIComponent(canonical)}?exp=${exp}&token=${encodeURIComponent(token)}`,
    expiresAt: new Date(exp).toISOString(),
  });
});


add('GET', '/calls/current', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({
    call: state.activeCall ?? null,
    calledCodes: state.calledCodes ?? [],
    history: (state.callHistory ?? []).slice(0, 20),
  });
});

add('POST', '/calls', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const call = body.call;
  if (!call?.code || !call?.point) return bad('call.code dan call.point wajib diisi');
  const stored = {
    ...call,
    status: call.status === 'pending' ? 'pending' : call.status === 'rejected' ? 'rejected' : 'approved',
    device: call.device || String(request.headers.get('user-agent') ?? '').slice(0, 140) || 'Perangkat tidak dikenal',
    calledAt: Number(call.calledAt) || Date.now(),
  };
  const result = await applyState(env, (draft) => {
    const last = (draft.callHistory ?? [])[0];
    if (
      last &&
      last.code === stored.code &&
      last.point === stored.point &&
      Date.now() - Number(last.calledAt ?? 0) < 2000
    )
      return last;
    draft.activeCall = stored;
    draft.callHistory = [stored, ...(draft.callHistory ?? [])].slice(0, 100);
    draft.calledCodes = Array.from(new Set([...(draft.calledCodes ?? []), stored.code]));
    return stored;
  });
  return S.json({ call: result }, 201);
});

add('DELETE', '/calls', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env }) => {
  await applyState(env, (draft) => {
    draft.activeCall = null;
  });
  return S.json({ ok: true });
});


add('GET', '/settings', { roles: ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ settings: S.settingsOf(state), displayCode: state.displayCode ?? '' });
});

add('PUT', '/settings', { roles: ['superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  if (body.settings !== undefined) {
    if (!body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings))
      return bad('settings tidak valid.');
    const input = body.settings;
    if (input.openTime !== undefined && !S.isClock(input.openTime)) return bad('Jam buka tidak valid.');
    if (input.closeTime !== undefined && !S.isClock(input.closeTime)) return bad('Jam tutup tidak valid.');
    if (input.slotMinutes !== undefined) {
      const value = Number(input.slotMinutes);
      if (!Number.isInteger(value) || value < 5 || value > 240) return bad('Durasi slot tidak valid.');
    }
  }
  if (body.settings === undefined && body.displayCode === undefined)
    return bad('settings atau displayCode wajib diisi');
  if (body.displayCode !== undefined && !/^\d{4,12}$/.test(String(body.displayCode ?? '').trim()))
    return bad('Kode display harus 4–12 digit angka.');
  const saved = await applyState(env, (draft) => {
    if (body.settings !== undefined) {
      const merged = S.settingsOf({ settings: { ...S.settingsOf(draft), ...body.settings } });
      draft.settings = merged;
    }
    if (body.displayCode !== undefined) draft.displayCode = String(body.displayCode ?? '').trim();
    return { settings: S.settingsOf(draft), displayCode: draft.displayCode ?? '' };
  });
  return S.json(saved);
});


add('GET', '/stock', { roles: ['apoteker', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: state.stock ?? [], total: (state.stock ?? []).length });
});

add('POST', '/stock', { roles: ['apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const item = body.item;
  if (!item?.name || typeof item !== 'object' || Array.isArray(item)) return bad('item.name wajib diisi');
  if (String(item.name).trim().length > 160) return bad('Nama item stok maksimal 160 karakter.');
  const count = normalizeStockCount(item.count);
  if (!count.ok) return bad('Jumlah stok harus berupa bilangan bulat 0 atau lebih, atau null untuk tidak terbatas.');
  const clean = { ...item, count: count.value };
  const saved = await applyState(env, (draft) => upsertBy(draft.stock, 'name', clean));
  return S.json({ item: saved }, 201);
});

add('POST', '/stock-entry', { roles: ['apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const originalName = String(body.originalName ?? '').trim();
  const { item, drug } = body;
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const count = normalizeStockCount(item.count);
    if (!count.ok) return bad('Jumlah stok harus berupa bilangan bulat 0 atau lebih, atau null untuk tidak terbatas.');
    item.count = count.value;
  }
  const saved = await applyState(env, (draft) => {
    if (!Array.isArray(draft.stock)) draft.stock = [];
    if (!Array.isArray(draft.catalog)) draft.catalog = [];
    if (originalName && (originalName !== String(item?.name ?? '').trim())) {
      const oldIndex = draft.stock.findIndex((row) => row.name === originalName);
      if (oldIndex >= 0) draft.stock.splice(oldIndex, 1);
      const oldDrugIndex = draft.catalog.findIndex((row) => row.name === originalName);
      if (oldDrugIndex >= 0) draft.catalog.splice(oldDrugIndex, 1);
    }
    if (drug?.name) upsertBy(draft.catalog, 'name', drug);
    if (item?.name) upsertBy(draft.stock, 'name', item);
    return { item: item?.name ? draft.stock.find((row) => row.name === item.name) : null };
  });
  return S.json(saved, 201);
});

add('POST', '/drugs', { roles: ['apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const { drug, item } = body;
  if (!drug?.name) return bad('drug.name wajib diisi');
  const saved = await applyState(env, (draft) => {
    const savedDrug = upsertBy(draft.catalog, 'name', drug);
    const savedItem = item?.name ? upsertBy(draft.stock, 'name', item) : null;
    return { drug: savedDrug, item: savedItem };
  });
  return S.json(saved, 201);
});

add('DELETE', '/stock/:name', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const result = await applyState(env, (draft) => {
    const item = (draft.stock ?? []).find((row) => row.name === params.name);
    if (!item) return 'not_found';
    item.deletedAt = new Date().toISOString();
    item.deleteReason = String(body.reason ?? '').trim() || undefined;
    return item;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true, item: result });
});

add('POST', '/stock/:name/restore', { roles: ['superadmin'] }, async ({ env, params }) => {
  const result = await applyState(env, (draft) => {
    const item = (draft.stock ?? []).find((row) => row.name === params.name);
    if (!item) return 'not_found';
    delete item.deletedAt;
    delete item.deleteReason;
    return item;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true, item: result });
});


add('GET', '/services', { roles: ['dokter', 'apoteker', 'superadmin', 'register', 'terapis'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: state.services ?? [], total: (state.services ?? []).length });
});

add('POST', '/services', { roles: ['dokter', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const service = body.service;
  if (!service?.id || !service?.name) return bad('Layanan tidak lengkap.');
  const saved = await applyState(env, (draft) => upsertBy(draft.services, 'id', service));
  return S.json({ service: saved }, 201);
});

add('PATCH', '/services/:id', { roles: ['dokter', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = body.patch ?? {};
  const result = await applyState(env, (draft) => {
    const index = (draft.services ?? []).findIndex((row) => row.id === params.id);
    if (index < 0) return 'not_found';
    const current = draft.services[index];
    draft.services[index] = { ...current, ...patch, id: current.id };
    return draft.services[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ service: result });
});

add('DELETE', '/services/:id', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const result = await applyState(env, (draft) => {
    const service = (draft.services ?? []).find((row) => row.id === params.id);
    if (!service) return 'not_found';
    service.deletedAt = new Date().toISOString();
    service.deleteReason = String(body.reason ?? '').trim() || undefined;
    return service;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true, service: result });
});

add('POST', '/services/:id/restore', { roles: ['superadmin'] }, async ({ env, params }) => {
  const result = await applyState(env, (draft) => {
    const service = (draft.services ?? []).find((row) => row.id === params.id);
    if (!service) return 'not_found';
    delete service.deletedAt;
    delete service.deleteReason;
    return service;
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true, service: result });
});


add('POST', '/reset', { roles: ['superadmin'] }, async ({ env }) => {
  await applyState(env, (draft) => {
    const fresh = S.normalizeState(createSeedState(env));
    for (const key of Object.keys(draft)) delete draft[key];
    Object.assign(draft, fresh);
  });
  return S.json({ ok: true });
});

add('GET', '/keys', { roles: ['superadmin'] }, async ({ env }) => S.json({ items: await apiKeys(env) }));

add('POST', '/keys', { roles: ['superadmin'] }, async ({ env, request, staff }) => {
  const body = await request.json().catch(() => ({}));
  const raw = `dvk_${randomBytes(24).toString('base64url')}`;
  const meta = {
    id: randomUUID(),
    name: String(body.name ?? '').trim().slice(0, 80) || 'Integrasi',
    prefix: `${raw.slice(0, 12)}…`,
    scopes: ['bookings:read', 'availability:read'],
    createdBy: staff.name ?? staff.staffId,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revokedAt: null,
  };
  const hash = createHash('sha256').update(raw).digest('hex');
  await applyState(env, (draft) => {
    if (!Array.isArray(draft.__keys)) draft.__keys = [];
    draft.__keys.push({ ...meta, hash });
  });
  return S.json({ key: raw, meta }, 201);
});

add('DELETE', '/keys/:id', { roles: ['superadmin'] }, async ({ env, params }) => {
  const result = await applyState(env, (draft) => {
    const item = (draft.__keys ?? []).find((row) => row.id === params.id);
    if (!item) return 'not_found';
    item.revokedAt = new Date().toISOString();
    return 'ok';
  });
  if (result === 'not_found') return NOT_FOUND();
  return S.json({ ok: true });
});

add('GET', '/audit', { roles: ['superadmin'] }, async ({ env, query }) => {
  const limit = Math.min(500, Math.max(1, Number(query.get('limit')) || 200));
  const rows = await env.DB.prepare(
    'SELECT id, at, actor, action, detail, method, status FROM ClinicAudit ORDER BY at DESC LIMIT ?',
  )
    .bind(limit)
    .all();
  const items = (rows.results ?? []).map((row) => ({
    id: row.id,
    at: row.at,
    actor: JSON.parse(row.actor || '{}'),
    action: row.action,
    detail: row.detail,
    method: row.method,
    status: row.status,
  }));
  return S.json({ items });
});


add('POST', '/upload/avatar', { staff: true, allowMustChange: true }, async ({ env, request }) => {
  if (!hit(`upload-avatar:${clientIp(request)}`, 12, 15 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const file = await readUpload(request);
  if (file.error) return file.error;
  if (!env.MEDIA_BUCKET)
    return S.apiError(503, 'upload_not_configured', 'Penyimpanan foto belum dikonfigurasi di server.');
  const filename = `${randomUUID()}.webp`;
  const key = `avatars/${filename}`;
  await env.MEDIA_BUCKET.put(key, file.bytes, { httpMetadata: { contentType: file.mime } });
  return S.json({ url: mediaObjectUrl(env, key), filename, mime: file.mime }, 201);
});

add('GET', '/media/*key', { staff: true }, async ({ env, params }) => {
  const key = String(params.key ?? '');
  if (!/^(resep|avatars|clinical|klinis)\/[A-Za-z0-9._-]+$/.test(key))
    return S.apiError(400, 'invalid_key', 'Kunci media tidak valid.');
  if (!env.MEDIA_BUCKET) return S.apiError(503, 'upload_not_configured');
  const object = await env.MEDIA_BUCKET.get(key);
  if (!object) return S.apiError(404, 'not_found', 'Foto tidak ditemukan.');
  const headers = new Headers();
  headers.set('Content-Type', object.httpMetadata?.contentType || 'image/webp');
  headers.set('Cache-Control', 'private, max-age=300');
  headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return new Response(object.body, { status: 200, headers });
});

add('DELETE', '/media/*key', { staff: true, allowMustChange: true }, async ({ env, params }) => {
  const key = String(params.key ?? '');
  if (!/^(resep|avatars|clinical|klinis)\/[A-Za-z0-9._-]+$/.test(key))
    return S.apiError(400, 'invalid_key', 'Kunci media tidak valid.');
  if (!env.MEDIA_BUCKET) return S.apiError(503, 'upload_not_configured');
  await env.MEDIA_BUCKET.delete(key);
  return S.json({ ok: true });
});

add('GET', '/recipe-photos', { roles: ['apoteker', 'superadmin'] }, async ({ env }) => {
  if (!env.MEDIA_BUCKET) return S.json({ items: [] });
  const listed = await env.MEDIA_BUCKET.list({ prefix: 'resep/' });
  const { state } = await S.getDoc(env);
  const items = (listed.objects ?? [])
    .filter((item) => /^resep\/[A-Za-z0-9-]+\.webp$/.test(item.key))
    .map((item) => {
      const url = mediaObjectUrl(env, item.key);
      const filename = item.key.slice('resep/'.length);
      const booking = (state.bookings ?? []).find((row) => {
        const photo = String(row.prescription?.photo ?? '');
        return photo === url || photo.includes(filename);
      });
      const rx = booking ? (state.prescriptions ?? []).find((row) => row.code === booking.code) : undefined;
      const paid = booking
        ? (state.invoices ?? []).find((row) => row.code === booking.code && row.status === 'Paid')
        : undefined;
      const dispensed = Boolean(booking && (booking.status === 'Completed' || rx?.status === 'Completed' || paid));
      const stamp = Number(filename.split('-')[0]);
      const uploadedAt = item.uploaded
        ? new Date(item.uploaded).toISOString()
        : Number.isFinite(stamp) && stamp > 1e11
          ? new Date(stamp).toISOString()
          : null;
      return {
        key: item.key,
        url,
        uploadedAt,
        patientName: booking?.name ?? null,
        ticketCode: booking?.code ?? null,
        dispensed,
      };
    })
    .sort((a, b) => String(b.uploadedAt ?? '').localeCompare(String(a.uploadedAt ?? '')));
  return S.json({ items });
});


const PHOTO_MIME_BY_EXT = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

const paymentMethodLabel = (method) =>
  method === 'qris' ? 'QRIS' : method === 'card' ? 'Debit / Credit Card' : method === 'cash' ? 'Cash (Tunai)' : String(method || '—');

const recordFooterTemplate = ({ footer, footerNote }) => {
  const note = escapeHtml(footerNote || 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.');
  const meta = footer ? ` · ${escapeHtml(footer)}` : '';
  return `<div style="width:100%;padding:0 15mm;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:7px;line-height:1.35;color:#6E5D4F;display:flex;justify-content:space-between;align-items:flex-start;gap:4mm;"><span>${note}</span><span style="flex-shrink:0;text-align:right;">Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span>${meta}</span></div>`;
};

const sendPdfResponse = (bytes, filename) => {
  const safe = safePdfFilename(filename);
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safe}"`,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  });
};

const renderPdf = async (
  env,
  html,
  {
    footerTemplate = '',
    displayHeaderFooter = Boolean(footerTemplate),
    margin = { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' },
  } = {},
) => {
  if (!env.BROWSER)
    return {
      error: S.apiError(
        503,
        'pdf_unavailable',
        'Layanan PDF butuh Cloudflare Browser Rendering. Aktifkan binding BROWSER atau gunakan Cetak dari browser.',
      ),
    };
  let browser;
  try {
    browser = await puppeteer.launch(env.BROWSER);
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
      await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
      await page.emulateMediaType('print');
      await page.evaluate(async () => {
        try {
          await document.fonts?.ready;
        } catch {
          
        }
        await Promise.all(
          Array.from(document.images).map(async (image) => {
            if (!image.complete) {
              await new Promise((resolve) => {
                image.addEventListener('load', () => resolve(null), { once: true });
                image.addEventListener('error', () => resolve(null), { once: true });
              });
            }
            try {
              await image.decode?.();
            } catch {
              
            }
          }),
        );
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
        );
      });
      await page.waitForNetworkIdle({ idleTime: 500, timeout: 5_000 }).catch(() => undefined);
      const pdfBytes = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter,
        headerTemplate: '<div style="font-size:0"></div>',
        footerTemplate: footerTemplate || '<div></div>',
        margin,
        timeout: 30_000,
      });
      const locked = await lockPdf(env, new Uint8Array(pdfBytes));
      return { bytes: Buffer.from(locked) };
    } finally {
      await page.close().catch(() => undefined);
    }
  } catch (error) {
    console.error('[pdf] render gagal', error?.stack || error);
    return { error: S.apiError(500, 'pdf_render_failed', 'PDF gagal dibuat di server. Coba lagi atau gunakan Cetak.') };
  } finally {
    await browser?.close().catch(() => undefined);
  }
};

const embedPhotoSource = async (env, src) => {
  const value = String(src ?? '').trim();
  if (!value) return '';
  if (/^data:image\//i.test(value)) return value;
  if (value.startsWith('/api/media/')) {
    let key = value.slice('/api/media/'.length).split('?')[0];
    try {
      key = decodeURIComponent(key);
    } catch {
      
    }
    if (!/^(resep|avatars|klinis|clinical)\/[A-Za-z0-9-]+\.(webp|jpe?g|png)$/i.test(key)) return '';
    const object = await env.MEDIA_BUCKET?.get(key);
    if (!object) return '';
    const bytes = Buffer.from(await object.arrayBuffer());
    const ext = key.split('.').pop()?.toLowerCase() ?? '';
    const mime = object.httpMetadata?.contentType || PHOTO_MIME_BY_EXT[ext] || 'image/webp';
    return `data:${mime};base64,${bytes.toString('base64')}`;
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const response = await fetch(value, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) return '';
      const mime = String(response.headers.get('content-type') ?? '').split(';')[0].trim();
      if (!/^image\//i.test(mime)) return '';
      const buffer = Buffer.from(await response.arrayBuffer());
      return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch {
      return '';
    }
  }
  return '';
};

const embedClinicalRecordPhotos = async (env, record) => {
  if (!record || !Array.isArray(record.clinicalPhotos) || record.clinicalPhotos.length === 0) return record;
  const photos = [];
  const names = [];
  for (let index = 0; index < record.clinicalPhotos.length; index += 1) {
    const embedded = await embedPhotoSource(env, record.clinicalPhotos[index]);
    if (!embedded) continue;
    photos.push(embedded);
    names.push(String(record.clinicalPhotoNames?.[index] ?? '').trim() || `Foto klinis ${photos.length}`);
  }
  return { ...record, clinicalPhotos: photos, clinicalPhotoNames: names };
};

const buildNotaData = ({ invoice, payment, state, cashier }) => {
  const invoiceItems = Array.isArray(invoice?.items) ? invoice.items : [];
  const items = invoiceItems.map((item) => ({
    label: String(item?.label ?? 'Layanan').trim() || 'Layanan',
    qty: Number.isFinite(Number(item?.qty)) ? Number(item.qty) : 0,
    unit: Number.isFinite(Number(item?.unit)) ? Number(item.unit) : 0,
  }));
  const paymentAmount = Number(payment?.amount);
  if (items.length === 0 && payment && Number.isFinite(paymentAmount)) {
    items.push({
      label: `Pembayaran ${String(payment.invoiceNo ?? payment.id ?? '').trim() || payment.id}`,
      qty: 1,
      unit: paymentAmount,
    });
  }
  const invoiceNo = String(payment?.invoiceNo ?? invoice?.invoiceNo ?? payment?.id ?? invoice?.id ?? '').trim() || '—';
  const invoiceSubtotal = invoice ? invoiceSubtotalOf(invoice) : NaN;
  const subtotal =
    Number.isFinite(invoiceSubtotal) && (invoiceItems.length > 0 || !payment)
      ? invoiceSubtotal
      : Number.isFinite(paymentAmount)
        ? paymentAmount
        : 0;
  const invoiceTotal = invoice ? Number(invoice.total) : NaN;
  const total = Number.isFinite(invoiceTotal) ? invoiceTotal : subtotal;
  const discount = Math.max(0, subtotal - total);
  const code = String(payment?.code ?? invoice?.code ?? '').trim();
  const booking = code ? (state.bookings ?? []).find((row) => row.code === code) : undefined;
  const patient = booking?.rm ? (state.patients ?? []).find((row) => row.rm === booking.rm) : undefined;
  const handledBy = booking?.handledBy === 'therapist' ? 'therapist' : 'doctor';
  const memberNo = patient?.memberNo ?? booking?.memberNo;
  return {
    invoiceNo,
    ref: String(payment?.gatewayInvoiceNo?.trim() || invoice?.invoiceNo?.trim() || invoiceNo).trim() || invoiceNo,
    patient: String(payment?.patient ?? invoice?.patient ?? '—').trim() || '—',
    rm: booking?.rm,
    identifierLabel: handledBy === 'therapist' ? 'ID Member' : 'No. RM',
    identifier: handledBy === 'therapist' ? memberNo || booking?.rm || invoice?.invoiceNo || '—' : booking?.rm || memberNo || '—',
    doctor: DOCTOR.name,
    code: code || '—',
    method: String(invoice?.method ?? '').trim() || (payment ? paymentMethodLabel(payment.method) : '') || '—',
    paidAt: invoice?.paidAt ?? payment?.paidAt ?? null,
    items,
    subtotal,
    discount,
    discountType: invoice?.discountType ?? 'percent',
    discountValue:
      invoice?.discountValue ?? (invoice?.discountType === 'nominal' ? discount : invoice?.discountPercent ?? 0),
    discountAmount: discount,
    total,
    tendered: Number.isFinite(Number(invoice?.tendered)) ? Number(invoice.tendered) : total,
    cashier: String(cashier ?? 'Kasir').trim() || 'Kasir',
    edcReference: String(invoice?.edcReference ?? '').trim() || undefined,
    sip: state.settings?.sip,
  };
};

const sendNotaPdf = async (env, state, invoiceId, cashierFallback) => {
  let id = String(invoiceId ?? '').trim();
  try {
    id = decodeURIComponent(id);
  } catch {
    
  }
  const wanted = id.toUpperCase();
  const upper = (value) => String(value ?? '').trim().toUpperCase();
  const invoices = Array.isArray(state.invoices) ? state.invoices : [];
  const invoice =
    invoices.find((row) => upper(row.id) === wanted) ?? invoices.find((row) => upper(row.invoiceNo) === wanted) ?? null;
  if (!invoice) return S.apiError(404, 'not_found', 'Invoice tidak ditemukan.');
  if (invoice.status !== 'Paid')
    return S.apiError(409, 'not_paid', 'Nota hanya tersedia untuk invoice yang sudah lunas.');
  const data = buildNotaData({ invoice, state, cashier: invoice.cashier || cashierFallback || 'Kasir' });
  const html = buildReceiptDocumentHtml(data);
  const result = await renderPdf(env, html);
  if (result.error) return result.error;
  return sendPdfResponse(result.bytes, `Nota-${data.invoiceNo}.pdf`);
};

add('GET', '/pdf/ticket/:id', { public: true }, async ({ env, params, request, origin }) => {
  if (!hit(`pdf-ticket:${clientIp(request)}`, 30, 15 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  let id = String(params.id ?? '').trim();
  try {
    id = decodeURIComponent(id);
  } catch {
    
  }
  const wanted = id.toUpperCase();
  if (!wanted || wanted.length > 60) return S.apiError(404, 'not_found', 'Tiket tidak ditemukan.');
  const { state } = await S.getDoc(env);
  const booking = (state.bookings ?? []).find((row) => String(row.publicId ?? '').toUpperCase() === wanted);
  if (!booking) return S.apiError(404, 'not_found', 'Tiket tidak ditemukan.');
  const rescheduleUrl = `${origin}/booking/reschedule?ticket=${encodeURIComponent(booking.publicId)}`;
  const qrPayload = [
    `TVS|${CLINIC.name}`,
    `KODE|${booking.code}`,
    `RM|${booking.rm ?? '-'}`,
    `NAMA|${booking.name}`,
    `HP|${booking.phone}`,
    `JADWAL|${booking.date ?? ''} ${booking.time}`,
    `DOKTER|${DOCTOR.name}`,
  ].join('\n');
  let qrSvg;
  try {
    qrSvg = (
      await QRCode.toString(qrPayload, {
        type: 'svg',
        margin: 1,
        width: 420,
        errorCorrectionLevel: 'Q',
        color: { dark: '#1F1D1A', light: '#FFFFFF' },
      })
    ).replace(/^<\?xml[^>]*\?>\s*/i, '');
  } catch (error) {
    console.error('[pdf/ticket] qr gagal', error?.stack || error);
    return S.apiError(500, 'pdf_render_failed', 'Tiket PDF gagal dibuat di server.');
  }
  const html = buildTicketDocumentHtml(booking, qrSvg, rescheduleUrl);
  const result = await renderPdf(env, html);
  if (result.error) return result.error;
  return sendPdfResponse(result.bytes, `Tiket-${booking.publicId}.pdf`);
});

add('GET', '/pdf/nota-link/:id', { public: true }, async ({ env, params, query }) => {
  const tokenData = S.openJson(env, String(query.get('token') ?? ''));
  const exp = Number(query.get('exp'));
  const id = String(params.id ?? '').trim();
  const valid =
    tokenData?.kind === 'receipt' &&
    String(tokenData.id) === id &&
    Number.isFinite(exp) &&
    exp === Number(tokenData.exp) &&
    exp > Date.now() &&
    exp <= Date.now() + S.PDF_LINK_TTL_MS + 60_000;
  if (!valid) return S.apiError(403, 'invalid_link', 'Tautan nota tidak valid atau kedaluwarsa.');
  const { state } = await S.getDoc(env);
  return sendNotaPdf(env, state, id, 'Kasir');
});

add('GET', '/pdf/nota/:id', { roles: ['apoteker', 'register', 'superadmin'] }, async ({ env, params, staff }) => {
  const { state } = await S.getDoc(env);
  return sendNotaPdf(env, state, params.id, staff?.name || 'Kasir');
});

add('GET', '/pdf/kartu-stok/:name', { roles: ['apoteker', 'superadmin'] }, async ({ env, params, query }) => {
  let name = String(params.name ?? '').trim();
  try {
    name = decodeURIComponent(name);
  } catch {
    
  }
  const { state } = await S.getDoc(env);
  const stockItem = (state.stock ?? []).find((row) => row.name === name);
  const catalogItem = (state.catalog ?? []).find((row) => row.name === name);
  if (!stockItem && !catalogItem) return S.apiError(404, 'not_found', 'Obat tidak ditemukan.');
  const from = String(query.get('from') ?? '').trim();
  const to = String(query.get('to') ?? '').trim();
  const fromTime = from ? Date.parse(`${from}T00:00:00+07:00`) : NaN;
  const toTime = to ? Date.parse(`${to}T23:59:59+07:00`) : NaN;
  const rows = (state.stockMovements ?? [])
    .filter((row) => row.medicineName === name || (row.code && row.code === (stockItem?.code ?? catalogItem?.code)))
    .filter((row) => {
      const time = Date.parse(row.date);
      if (!Number.isFinite(time)) return true;
      if (Number.isFinite(fromTime) && time < fromTime) return false;
      if (Number.isFinite(toTime) && time > toTime) return false;
      return true;
    })
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const lang = String(query.get('lang') ?? '') === 'en' ? 'en' : 'id';
  const html = buildKartuStokDocumentHtml({
    medicineName: name,
    packaging: stockItem?.unit ? `${stockItem.unit} · ${stockItem.code ?? catalogItem?.code ?? ''}`.trim() : catalogItem?.code,
    code: stockItem?.code ?? catalogItem?.code,
    from,
    to,
    lang,
    rows,
  });
  const result = await renderPdf(env, html, {
    footerTemplate: recordFooterTemplate({
      footer: `${lang === 'en' ? 'Stock Card' : 'Kartu Stok'} ${name}`,
      footerNote: `${CLINIC.name} · Apotek — ${lang === 'en' ? 'printed' : 'dicetak'} ${new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'id-ID')}`,
    }),
    margin: { top: '15mm', bottom: '18mm', left: '12mm', right: '12mm' },
  });
  if (result.error) return result.error;
  const safeName = safePdfFilename(name);
  const stamp = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).replace(/-/g, '');
  return sendPdfResponse(result.bytes, `Kartu-Stok-${safeName}-${stamp}.pdf`);
});

add('GET', '/pdf/medical-record/:id', { roles: ['dokter', 'superadmin'] }, async ({ env, params }) => {
  let id = String(params.id ?? '').trim();
  try {
    id = decodeURIComponent(id);
  } catch {
    
  }
  const wanted = id.toUpperCase();
  if (!wanted) return S.apiError(404, 'not_found', 'Rekam medis tidak ditemukan.');
  const { state } = await S.getDoc(env);
  let booking = (state.bookings ?? []).find((row) => String(row.code ?? '').toUpperCase() === wanted);
  let historyVisit = null;
  if (!booking) {
    booking = (state.bookings ?? []).find((row) =>
      (row.history ?? []).some((visit) => String(visit.code ?? '').toUpperCase() === wanted),
    );
    if (booking) {
      historyVisit =
        (booking.history ?? []).find((visit) => String(visit.code ?? '').toUpperCase() === wanted) ?? null;
    }
  }
  let record;
  let visit;
  const records = state.medicalRecords ?? {};
  if (booking) {
    const visitCode = historyVisit?.code ?? booking.code;
    record = records[visitCode] ?? records[booking.code];
    visit = {
      date: historyVisit?.date ?? '',
      diagnosis: record?.primaryDiagnosis || historyVisit?.diagnosis || booking.concern || '—',
      note: record?.therapy || historyVisit?.note || '',
      code: visitCode,
    };
  } else {
    const patient = (state.patients ?? []).find((row) => String(row.rm ?? '').toUpperCase() === wanted);
    if (!patient) return S.apiError(404, 'not_found', 'Rekam medis tidak ditemukan.');
    const date = patient.createdAt ? String(patient.createdAt).slice(0, 10) : '';
    record = records[patient.rm];
    booking = {
      code: patient.rm,
      rm: patient.rm,
      name: patient.name,
      phone: patient.phone,
      category: 'Kulit',
      time: '—',
      status: 'Completed',
      day: 'today',
      date,
      online: false,
    };
    visit = {
      date: date || 'Belum ada kunjungan',
      diagnosis: record?.primaryDiagnosis || 'Belum ada rekam medis',
      note: record?.therapy || '',
    };
  }
  const patient = booking.rm
    ? (state.patients ?? []).find((row) => String(row.rm ?? '').toUpperCase() === String(booking.rm).toUpperCase())
    : undefined;
  const footer = booking.rm ?? booking.code;
  const footerNote = 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.';
  const pdfRecord = await embedClinicalRecordPhotos(env, record);
  const html = buildMedicalRecordDocumentHtml(booking, visit, pdfRecord, {
    patient,
    footer,
    footerNote,
    title: `${booking.name} - Rekam Medis`,
    sip: state.settings?.sip || DOCTOR.sip,
  });
  const result = await renderPdf(env, html, {
    footerTemplate: recordFooterTemplate({ footer, footerNote }),
    margin: { top: '15mm', bottom: '18mm', left: '15mm', right: '15mm' },
  });
  if (result.error) return result.error;
  return sendPdfResponse(result.bytes, recordPdfFilename(booking.rm ?? booking.code, booking.name));
});


const MUST_CHANGE_ALLOWED = new Set([
  'GET /auth/me',
  'GET /staff/username-check',
  'POST /auth/password',
  'POST /auth/logout',
  'POST /upload/avatar',
]);

const isAppRequest = (request) =>
  String(request.headers.get('X-Derma-App') ?? '').trim().toLowerCase() === 'tauri-desktop';


const WEB_ALLOWED_MUTATIONS = ['/auth/', '/public/', '/booking/', '/upload/resep', '/upload/avatar', '/media/', '/calls'];


const isWebBlocked = (method, path, request) => {
  if (isAppRequest(request)) return false;
  if (path.startsWith('/pdf/')) return true;
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  if (WEB_ALLOWED_MUTATIONS.some((prefix) => path === prefix || path.startsWith(prefix))) return false;
  return true;
};


const TAURI_ORIGINS = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);
const LOCAL_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i;
const CORS_ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const CORS_ALLOW_HEADERS =
  'Content-Type, Authorization, X-API-Key, X-Derma-App, X-Derma-Device';

const allowedCorsOrigin = (request) => {
  const origin = String(request.headers.get('Origin') ?? '').trim();
  if (!origin) return '';
  if (TAURI_ORIGINS.has(origin) || LOCAL_ORIGIN.test(origin)) return origin;
  if (origin === 'https://dermave.id') return origin;
  return '';
};


const withCors = (response, origin) => {
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Access-Control-Allow-Methods', CORS_ALLOW_METHODS);
  headers.set('Access-Control-Allow-Headers', CORS_ALLOW_HEADERS);
  headers.set('Vary', 'Origin');
  return new Response(response.body, { status: response.status, headers });
};

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/^\/api/, '') || '/';
  const corsOrigin = allowedCorsOrigin(request);
  const reply = (response) => withCors(response, corsOrigin);

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
        'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
        ...(corsOrigin
          ? {
              'Access-Control-Allow-Origin': corsOrigin,
              'Access-Control-Allow-Credentials': 'true',
              'Vary': 'Origin',
            }
          : {}),
      },
    });
  }

  
  
  if (isWebBlocked(method, path, request)) {
    return reply(
      S.apiError(
        403,
        'app_only',
        'Gunakan aplikasi desktop DERMA VE untuk fitur ini.',
      ),
    );
  }

  try {
    let matched = null;
    let params = {};
    for (const route of routes) {
      if (route.method !== method) continue;
      const found = route.regex.exec(path);
      if (!found) continue;
      matched = route;
      route.keys.forEach((key, index) => {
        try {
          params[key] = decodeURIComponent(found[index + 1] ?? '');
        } catch {
          params[key] = found[index + 1] ?? '';
        }
      });
      break;
    }
    if (!matched) return reply(S.apiError(404, 'not_found'));

    const session = await resolveSession(env, request);
    const staff = session.staff;
    const opts = matched.opts;

    if (!opts.public) {
      if (opts.staffOrDisplay) {
        if (!staff && !session.display) return reply(S.apiError(401, 'unauthorized'));
      } else if (opts.roles) {
        if (!staff) return reply(S.apiError(401, 'unauthorized'));
        if (!opts.roles.includes(staff.role)) return reply(S.apiError(403, 'forbidden'));
      } else if (opts.staff) {
        if (!staff) return reply(S.apiError(401, 'unauthorized'));
      }
      if (staff && !opts.allowMustChange && !opts.skipMustChange) {
        const routeKey = `${method} ${path}`;
        if (!MUST_CHANGE_ALLOWED.has(routeKey) && needsOnboarding(staff.member)) {
          return reply(
            S.apiError(403, 'must_change_password', 'Wajib mengganti password sebelum melanjutkan.'),
          );
        }
      }
    }

    const response = await matched.handler({
      request,
      env,
      params,
      query: url.searchParams,
      session,
      staff,
      waitUntil: context.waitUntil?.bind(context),
      origin: url.origin,
    });

    if (method !== 'GET' && staff && response.status < 400) {
      const entry = {
        id: randomUUID(),
        at: new Date().toISOString(),
        actor: { id: staff.staffId, name: staff.name, role: staff.role },
        action: `${method} ${matched.regex.source.slice(1, -1).replace(/\\/g, '')}`,
        detail: null,
        method,
        status: response.status,
      };
      const write = env.DB.prepare(
        'INSERT INTO ClinicAudit (id, at, actor, action, detail, method, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
        .bind(entry.id, entry.at, JSON.stringify(entry.actor), entry.action, null, method, entry.status)
        .run()
        .catch(() => undefined);
      if (context.waitUntil) context.waitUntil(write);
      else await write;
    }

    const headers = new Headers(response.headers);
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    return reply(new Response(response.body, { status: response.status, headers }));
  } catch (error) {
    console.error('[api]', error?.stack || error);
    return reply(S.apiError(500, 'server_error', 'Terjadi kesalahan server.'));
  }
}
