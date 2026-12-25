import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword, verifyPassword, sanitizeStaff } from '../../server/auth.js';
import { uniqueTicketId } from '../../server/ticket.js';
import { normalizePhone } from '../../server/phone.js';
import * as S from './_store.js';
import { createSeedState } from './_seed.js';
import { buildTransactionPage } from '../../src/lib/transactions.ts';
import { buildLocalTherapistHistory } from '../../src/lib/therapistHistory.ts';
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

const PAYMENT_METHODS = ['Cash (Tunai)', 'QRIS', 'Debit / Credit Card'];
const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
const LOOKUP_FAILED = 'Data tidak ditemukan atau tanggal lahir tidak sesuai.';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const PHOTO_VALUE = /^\/api\/media\/resep\/[A-Za-z0-9-]+\.webp$/;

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

// ── Session & cookie ──────────────────────────────────────────────────────────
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

const refreshPayload = (env, member, remember) =>
  S.sealJson(env, {
    kind: 'refresh',
    sub: member.id,
    role: member.role,
    remember: !!remember,
    exp: Date.now() + (remember ? S.REMEMBER_TTL_MS : S.REFRESH_TTL_MS),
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

async function resolveSession(env, request) {
  const cookies = S.parseCookies(request.headers.get('cookie') || '');
  const result = { staff: null, display: false, cookies, refresh: null, hasRefresh: false };
  const token = cookies.dv_session;
  if (token) {
    const data = S.openJson(env, token);
    if (data?.kind === 'session' && data.exp > Date.now()) {
      const { state } = await S.getDoc(env);
      const member = state.staff.find((row) => row.id === data.sub);
      if (member && member.active !== false && credentialVersion(member) === data.pv) {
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

// Rate limit sederhana per isolate Worker (best effort).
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

// ── Util lain ─────────────────────────────────────────────────────────────────
const applyState = async (env, fn) => {
  const { state } = await S.getDoc(env);
  const out = await fn(state);
  const version = await S.putDoc(env, state);
  return { state, version, out };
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

// ── Router ────────────────────────────────────────────────────────────────────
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

// ── Publik ────────────────────────────────────────────────────────────────────
add('GET', '/ping', { public: true }, () => S.json({ ok: true, t: Date.now() }));

add('GET', '/public/settings', { public: true }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  const settings = S.settingsOf(state);
  return S.json({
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
  });
});

add('GET', '/public/services', { public: true }, async ({ env }) => {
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

add('GET', '/public/availability', { public: true }, async ({ env, query }) => {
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
  return S.json({ url: `/api/media/${key}`, filename, mime: file.mime }, 201);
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
  if (!hit(`public-booking:${clientIp(request)}`, 8, 10 * 60 * 1000))
    return S.apiError(429, 'rate_limited', 'Terlalu banyak permintaan. Coba lagi nanti.');
  const body = await request.json().catch(() => ({}));
  if (String(body.website ?? '').trim()) return bad('Permintaan tidak valid.');
  const name = String(body.name ?? '').trim();
  const normalizedPhone = normalizePhone(body.phone) ?? '';
  const phone = normalizedPhone.startsWith('+62') ? normalizedPhone : '';
  const category = String(body.category ?? 'Kulit');
  const date = String(body.date ?? '');
  const time = String(body.time ?? '');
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
  if (!S.isIsoDate(date) || !S.isClock(time)) return bad('Tanggal atau jam tidak valid.');
  const concern = String(body.concern ?? '').trim().slice(0, 500);
  const dob = String(body.dob ?? '').trim();
  if (dob && !S.isIsoDate(dob)) return bad('Tanggal lahir tidak valid.');
  const prescription = body.prescription ?? null;
  const photo = prescription?.photo;
  if (
    photo !== undefined &&
    (typeof photo !== 'string' || photo.length > 1_500_000 || !PHOTO_VALUE.test(photo))
  )
    return bad('Format foto resep tidak valid.');
  if (category === 'Resep' && (!String(prescription?.photoName ?? '').trim() || !photo))
    return bad('Foto resep wajib diisi.');

  const { state } = await S.getDoc(env);
  const settings = S.settingsOf(state);
  const clock = S.clinicClockOf(settings);
  if (date < clock.date) return bad('Tanggal yang dipilih sudah lewat.');
  const maxDate = new Date(`${clock.date}T00:00:00Z`);
  maxDate.setUTCDate(maxDate.getUTCDate() + 6);
  if (date > maxDate.toISOString().slice(0, 10)) return bad('Tanggal di luar rentang booking yang tersedia.');
  const handledByInput = String(body.handledBy ?? '') === 'therapist' ? 'therapist' : 'doctor';
  const availability = S.availabilityOf(state, date, category, handledByInput);
  const slot = availability.slots.find((row) => row.time === time);
  if (availability.closed) return bad('Praktik tutup pada tanggal tersebut.');
  if (availability.consultationClosed && category !== 'Resep')
    return S.apiError(422, 'consultation_closed', 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.');
  if (!slot || slot.state === 'past')
    return S.apiError(422, 'outside_consultation_hours', 'Jam yang dipilih sudah lewat atau di luar jam praktik.');
  if (slot.state === 'booked') return S.apiError(422, 'slot_full', 'Kuota pasien pada jam tersebut sudah penuh.');

  const isTherapistBooking = handledByInput === 'therapist';
  const requestedRm = lookup?.rm ?? '';
  let patient = null;
  if (!body.skipPatient) {
    const requested = requestedRm ? state.patients.find((row) => row.rm === requestedRm) : null;
    const existingByPhone =
      phone.length >= 6
        ? state.patients
            .filter((row) => normalizePhone(row.phone) === phone)
            .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ?? null
        : null;
    patient =
      (requested && (lookupVerified || normalizePhone(requested.phone) === phone) ? requested : null) ??
      existingByPhone ??
      (isTherapistBooking
        ? {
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
            memberNo: S.nextMemberNo(state.patients, state.bookings.map((row) => row?.memberNo).filter(Boolean)),
          }
        : {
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
          });
    if (!state.patients.some((row) => row.rm === patient.rm)) state.patients.push(patient);
  }
  const booking = {
    code: S.nextQueueCode(state.bookings, category, date),
    publicId: uniqueTicketId(state.bookings),
    rm: isTherapistBooking ? undefined : patient?.rm,
    name: patient?.name || name,
    phone: normalizePhone(patient?.phone) || phone,
    category,
    time,
    status: 'Booked',
    day: S.dayOf(date),
    date,
    online: true,
    concern: concern || undefined,
    serviceId: String(body.serviceId ?? '').trim().slice(0, 80) || undefined,
    serviceName: String(body.serviceName ?? '').trim().slice(0, 160) || undefined,
    handledBy: handledByInput,
    allergies: [],
    profileIncomplete: body.skipPatient ? false : !patient?.birthDate,
    prescription: prescription
      ? {
          doctorName: String(prescription.doctorName ?? '').trim() || undefined,
          note: String(prescription.note ?? '').trim() || undefined,
          photoName: String(prescription.photoName ?? '').trim() || undefined,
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
});

// ── Auth ──────────────────────────────────────────────────────────────────────
add('POST', '/auth/login', { public: true }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const identifier = String(body.staffId || body.username || '').trim();
  const password = String(body.password ?? '');
  const remember = body.remember !== false;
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
  const res = S.json(loginPayload(member));
  res.headers.append('Set-Cookie', S.secureCookie('dv_session', sessionPayload(env, member), S.SESSION_TTL_MS / 1000));
  res.headers.append(
    'Set-Cookie',
    S.secureCookie(
      'dv_refresh',
      refreshPayload(env, member, remember),
      (remember ? S.REMEMBER_TTL_MS : S.REFRESH_TTL_MS) / 1000,
    ),
  );
  return res;
});

add('POST', '/auth/refresh', { public: true }, async ({ env, request, session }) => {
  const data = session.refresh;
  if (!data?.sub || data.exp <= Date.now())
    return S.apiError(401, 'unauthorized');
  const { state } = await S.getDoc(env);
  const member = state.staff.find((row) => row.id === data.sub);
  if (!member || member.active === false || credentialVersion(member) !== data.pv)
    return S.apiError(401, 'unauthorized');
  const res = S.json(loginPayload(member));
  res.headers.append('Set-Cookie', S.secureCookie('dv_session', sessionPayload(env, member), S.SESSION_TTL_MS / 1000));
  res.headers.append(
    'Set-Cookie',
    S.secureCookie('dv_refresh', refreshPayload(env, member, data.remember), (data.remember ? S.REMEMBER_TTL_MS : S.REFRESH_TTL_MS) / 1000),
  );
  return res;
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
  if (avatarUrl !== undefined && !/^\/api\/media\/avatars\/[A-Za-z0-9-]+\.webp$/.test(avatarUrl))
    return bad('Foto profil tidak valid.');
  const { state, out: member } = await applyState(env, (draft) => {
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
  const res = S.json({ ok: true, requireLogin: true });
  res.headers.append('Set-Cookie', S.clearCookie('dv_session'));
  res.headers.append('Set-Cookie', S.clearCookie('dv_refresh'));
  return res;
});

add('PATCH', '/auth/profile', { staff: true }, async ({ env, request, staff }) => {
  const body = await request.json().catch(() => ({}));
  const avatarUrl = body.avatarUrl === undefined ? undefined : String(body.avatarUrl ?? '');
  if (avatarUrl !== undefined && avatarUrl && !/^\/api\/media\/avatars\/[A-Za-z0-9-]+\.webp$/.test(avatarUrl))
    return bad('Foto profil tidak valid.');
  const { out: member } = await applyState(env, (draft) => {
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

add('GET', '/auth/sessions', { staff: true }, async ({ env }) => {
  const rows = await env.DB.prepare(
    'SELECT id, at, actor, action, detail, method, status FROM ClinicAudit ORDER BY at DESC LIMIT 100',
  ).all();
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

// ── State ─────────────────────────────────────────────────────────────────────
add('GET', '/state', { staffOrDisplay: true, skipMustChange: true }, async ({ env, session }) => {
  const doc = await S.getDoc(env);
  if (!session.staff) return S.json({ version: doc.version, state: S.publicDisplayStateOf(doc.state) });
  return S.json({ version: doc.version, state: S.stateForRole(doc.state, session.staff.role) });
});

add('GET', '/bootstrap', { roles: ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'] }, async ({ env, staff }) => {
  const doc = await S.getDoc(env);
  return S.json({ version: doc.version, state: S.stateForRole(doc.state, staff.role) });
});

add('PUT', '/state', { roles: ['superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  if (!body.state || typeof body.state !== 'object' || Array.isArray(body.state))
    return bad('state harus berupa objek');
  const { out: version } = await applyState(env, (draft) => {
    const current = draft;
    const nextState = S.normalizeState(body.state);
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
  return S.json({ version });
});

add('GET', '/events', { public: true }, () => S.apiError(404, 'not_found', 'SSE tidak tersedia; gunakan polling.'));

// ── Integrasi API key (hanya baca) ────────────────────────────────────────────
const apiKeys = async (env) => {
  const row = await env.DB.prepare('SELECT json FROM ClinicState WHERE id = 1').first();
  try {
    const state = JSON.parse(row?.json ?? '{}');
    return Array.isArray(state.__keys) ? state.__keys : [];
  } catch {
    return [];
  }
};

// ── Staff ─────────────────────────────────────────────────────────────────────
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
  const staff = body.staff;
  if (!staff?.id || !staff?.name || !staff?.role) return bad('Data staf tidak lengkap.');
  if (!['register', 'dokter', 'apoteker', 'terapis', 'superadmin'].includes(staff.role))
    return bad('Peran staf tidak dikenal.');
  const password = String(staff.password || staff.id);
  const conflict = await applyState(env, (draft) => {
    if (draft.staff.some((row) => row.id === staff.id)) return 'duplicate_id';
    if (staff.username && draft.staff.some((row) => normalizeUsername(row.username) === normalizeUsername(staff.username)))
      return 'username_taken';
    const clean = { ...staff };
    delete clean.password;
    draft.staff.push({
      ...clean,
      uuid: staff.uuid || randomUUID(),
      active: clean.active !== false,
      passwordHash: hashPassword(password),
      mustChangePassword: true,
      createdAt: clean.createdAt || new Date().toISOString(),
    });
    return null;
  });
  if (conflict === 'duplicate_id') return S.apiError(409, 'duplicate_id', 'Staff ID sudah dipakai.');
  if (conflict === 'username_taken') return S.apiError(409, 'username_taken', 'Username sudah dipakai staf lain.');
  const { state } = await S.getDoc(env);
  return S.json({ staff: sanitizeStaff(state.staff.find((row) => row.id === staff.id)) }, 201);
});

add('PATCH', '/staff/:id', { roles: ['superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = body.patch ?? {};
  const result = await applyState(env, (draft) => {
    const index = draft.staff.findIndex((row) => row.id === params.id);
    if (index < 0) return 'not_found';
    const before = draft.staff[index];
    if (
      patch.username &&
      draft.staff.some((row) => row.id !== before.id && normalizeUsername(row.username) === normalizeUsername(patch.username))
    )
      return 'username_taken';
    const member = { ...before, ...patch, id: before.id };
    if (patch.password) {
      member.passwordHash = hashPassword(String(patch.password));
      member.mustChangePassword = patch.mustChangePassword !== false;
      delete member.password;
    }
    if (member.username !== undefined) member.username = normalizeUsername(member.username) || undefined;
    draft.staff[index] = member;
    return sanitizeStaff(member);
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'username_taken') return S.apiError(409, 'username_taken', 'Username sudah dipakai staf lain.');
  return S.json({ staff: result });
});

// ── Patients ──────────────────────────────────────────────────────────────────
add('GET', '/patients', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, query }) => {
  const q = String(query.get('q') ?? '').trim().toLowerCase();
  const includeDeleted = query.get('includeDeleted') === '1';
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
  if (result === 'phone_taken') return S.apiError(409, 'phone_taken', 'Nomor HP sudah dipakai pasien lain.');
  if (result === 'nik_taken') return S.apiError(409, 'nik_taken', 'NIK sudah dipakai pasien lain.');
  return S.json({ patient: result }, 201);
});

add('PATCH', '/patients/:rm', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = { ...(body.patch ?? {}) };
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
    draft.patients[index] = { ...current, ...patch, rm: current.rm };
    return draft.patients[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'phone_taken') return S.apiError(409, 'phone_taken', 'Nomor HP sudah dipakai pasien lain.');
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

// ── Bookings ──────────────────────────────────────────────────────────────────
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

add('POST', '/bookings', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const booking = body.booking;
  if (!booking?.code) return bad('booking.code wajib diisi');
  const result = await applyState(env, (draft) => {
    const saved = upsertBy(draft.bookings, 'code', booking);
    return saved;
  });
  return S.json({ booking: result }, 201);
});

add('PATCH', '/bookings/:code', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = { ...(body.patch ?? {}) };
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
    draft.bookings[index] = { ...before, ...patch, code: before.code };
    return draft.bookings[index];
  });
  if (result === 'not_found') return NOT_FOUND();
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

// ── Slots & availability ──────────────────────────────────────────────────────
add('POST', '/slots', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const date = String(body.date ?? '');
  const time = String(body.time ?? '');
  if (!S.isIsoDate(date) || !S.isClock(time)) return bad('Tanggal atau jam tidak valid.');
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

// ── Rekam medis & SOAP ────────────────────────────────────────────────────────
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
  const saved = await applyState(env, (draft) => {
    if (!draft.soap || typeof draft.soap !== 'object') draft.soap = {};
    draft.soap[params.code] = { ...soap, updatedAt: new Date().toISOString() };
    return draft.soap[params.code];
  });
  return S.json({ soap: saved });
});

// ── Prescriptions ─────────────────────────────────────────────────────────────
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

add('PATCH', '/prescriptions/:id', { roles: ['dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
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
      const adjustStock = (name, delta) => {
        const stockItem = (draft.stock ?? []).find((row) => row.name === name);
        if (!stockItem || stockItem.count === null || stockItem.count === undefined) return true;
        const qty = Math.max(1, Math.round(Number(itemsByName.get(name)?.qty) || 1));
        const nextCount = Number(stockItem.count) + delta * qty;
        if (nextCount < 0) return false;
        stockItem.count = nextCount;
        return true;
      };
      for (const name of next) if (!previous.includes(name) && !adjustStock(name, -1)) return 'stock_insufficient';
      for (const name of previous) if (!next.includes(name)) adjustStock(name, 1);
    }
    draft.prescriptions[index] = { ...current, ...patch, id: current.id };
    return draft.prescriptions[index];
  });
  if (result === 'not_found') return NOT_FOUND();
  if (result === 'stock_insufficient') return S.apiError(409, 'stock_insufficient', 'Stok obat tidak mencukupi.');
  return S.json({ prescription: result });
});

// ── Transaksi & riwayat terapis ───────────────────────────────────────────────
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

// ── Invoices ──────────────────────────────────────────────────────────────────
add('GET', '/invoices', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: state.invoices ?? [], total: (state.invoices ?? []).length });
});

add('POST', '/invoices', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const invoice = body.invoice;
  if (!invoice?.id) return bad('invoice.id wajib diisi');
  const saved = await applyState(env, (draft) => upsertBy(draft.invoices, 'id', invoice));
  return S.json({ invoice: saved }, 201);
});

add('PATCH', '/invoices/:id', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request, params }) => {
  const body = await request.json().catch(() => ({}));
  const patch = { ...(body.patch ?? {}) };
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

// ── Panggilan antrean ─────────────────────────────────────────────────────────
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

// ── Pengaturan ────────────────────────────────────────────────────────────────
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
  const saved = await applyState(env, (draft) => {
    if (body.settings !== undefined) {
      const merged = S.settingsOf({ settings: { ...S.settingsOf(draft), ...body.settings } });
      draft.settings = merged;
    }
    if (body.displayCode !== undefined) draft.displayCode = String(body.displayCode ?? '').trim().slice(0, 32);
    return { settings: S.settingsOf(draft), displayCode: draft.displayCode ?? '' };
  });
  return S.json(saved);
});

// ── Stok & katalog obat ───────────────────────────────────────────────────────
add('GET', '/stock', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env }) => {
  const { state } = await S.getDoc(env);
  return S.json({ items: state.stock ?? [], total: (state.stock ?? []).length });
});

add('POST', '/stock', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const item = body.item;
  if (!item?.name) return bad('item.name wajib diisi');
  const saved = await applyState(env, (draft) => upsertBy(draft.stock, 'name', item));
  return S.json({ item: saved }, 201);
});

add('POST', '/stock-entry', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
  const body = await request.json().catch(() => ({}));
  const originalName = String(body.originalName ?? '').trim();
  const { item, drug } = body;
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

add('POST', '/drugs', { roles: ['register', 'dokter', 'apoteker', 'superadmin'] }, async ({ env, request }) => {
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

// ── Layanan klinik ────────────────────────────────────────────────────────────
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

// ── Reset & API key & audit ───────────────────────────────────────────────────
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

// ── Upload avatar & media R2 ──────────────────────────────────────────────────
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
  return S.json({ url: `/api/media/${key}`, filename, mime: file.mime }, 201);
});

add('GET', '/media/*key', { staff: true, skipMustChange: true }, async ({ env, params }) => {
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
      const url = `/api/media/${item.key}`;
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

// ── PDF vector (Cloudflare Browser Rendering, template sama dengan Cetak) ────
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
          // Lanjutkan dengan font yang tersedia.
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
              // Gambar gagal didekode; lanjutkan agar dokumen lain tetap dibuat.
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
      // Key mentah akan ditolak oleh validasi di bawah.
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
    // Nilai mentah akan ditolak saat pencarian.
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
    // Biarkan nilai mentah; pencocokan di bawah akan menolak bila tidak cocok.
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
    // Nilai mentah dipakai apa adanya.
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
    // Nilai mentah akan ditolak saat pencarian.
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

// ── Pintu masuk Pages Function ────────────────────────────────────────────────
const MUST_CHANGE_ALLOWED = new Set([
  'GET /auth/me',
  'GET /staff/username-check',
  'POST /auth/password',
  'POST /auth/logout',
  'POST /upload/avatar',
]);

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/^\/api/, '') || '/';

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
      },
    });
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
    if (!matched) return S.apiError(404, 'not_found');

    const session = await resolveSession(env, request);
    const staff = session.staff;
    const opts = matched.opts;

    if (!opts.public) {
      if (opts.staffOrDisplay) {
        if (!staff && !session.display) return S.apiError(401, 'unauthorized');
      } else if (opts.roles) {
        if (!staff) return S.apiError(401, 'unauthorized');
        if (!opts.roles.includes(staff.role)) return S.apiError(403, 'forbidden');
      } else if (opts.staff) {
        if (!staff) return S.apiError(401, 'unauthorized');
      }
      if (staff && !opts.allowMustChange && !opts.skipMustChange) {
        const routeKey = `${method} ${path}`;
        if (!MUST_CHANGE_ALLOWED.has(routeKey) && needsOnboarding(staff.member)) {
          return S.apiError(403, 'must_change_password', 'Wajib mengganti password sebelum melanjutkan.');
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
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    console.error('[api]', error?.stack || error);
    return S.apiError(500, 'server_error', 'Terjadi kesalahan server.');
  }
}
