import express from 'express';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword, sanitizeStaff, sanitizeState, verifyPassword } from './auth.js';
import { nikTaken, normalizePhone, phoneTaken } from './phone.js';
import multer from 'multer';
import { processImage } from './local-image.js';
import { deleteR2Object, getR2Object, listR2Objects, r2Configured, uploadR2Object } from './r2.js';
import { notifyCashPayment } from './discord.js';
import QRCode from 'qrcode';
import { buildReceiptDocumentHtml } from '../src/lib/receiptDoc.ts';
import { buildMedicalRecordDocumentHtml } from '../src/lib/medicalRecordDoc.ts';
import { buildTicketDocumentHtml } from '../src/lib/ticketDoc.ts';
import { buildKartuStokDocumentHtml } from '../src/lib/kartuStokDoc.ts';
import { escapeHtml } from '../src/lib/escapeHtml.ts';
import { uniqueTicketId } from './ticket.js';
import { recordPdfFilename, safePdfFilename } from '../src/lib/pdfFilename.ts';
import { buildTransactionPage } from '../src/lib/transactions.ts';
import { CLINIC, DOCTOR } from '../src/lib/clinicConfig.ts';

const PAYMENT_METHODS = ['Cash (Tunai)', 'QRIS', 'Debit / Credit Card'];
const invoiceSubtotalOf = (invoice) =>
  (invoice?.items ?? []).reduce(
    (sum, item) => sum + Number(item.qty ?? 0) * Number(item.unit ?? 0),
    0,
  );

const SLOT_CAPACITY = 4;
// Slot yang mulai kurang dari 15 menit lagi dianggap lewat (sama dengan klien).
const SLOT_PAST_BUFFER_MINUTES = 15;
const LOOKUP_SECRET = randomBytes(32);
const PDF_LINK_SECRET = randomBytes(32);
const PDF_LINK_TTL_MS = 15 * 60 * 1000;
const signPdfLink = (invoiceId, exp) =>
  createHmac('sha256', PDF_LINK_SECRET).update(`${invoiceId}.${exp}`).digest('base64url');
const verifyPdfLink = (invoiceId, exp, token) => {
  const expiry = Number(exp);
  if (!Number.isFinite(expiry) || expiry < Date.now() || expiry > Date.now() + PDF_LINK_TTL_MS + 60_000) {
    return false;
  }
  const expected = signPdfLink(invoiceId, expiry);
  const given = String(token ?? '');
  if (expected.length !== given.length) return false;
  try {
    return timingSafeEqual(Buffer.from(expected), Buffer.from(given));
  } catch {
    return false;
  }
};
const LOOKUP_TTL_MS = 10 * 60 * 1000;
const LOOKUP_WINDOW_MS = 10 * 60 * 1000;
const LOOKUP_MAX_ATTEMPTS = 5;
// Batas tambahan per IP agar penyerang tidak bisa berputar-putar ke banyak
// identifier (mis. menebak No. RM berurutan) tanpa pernah kena limit.
const LOOKUP_IP_MAX_ATTEMPTS = 30;
const MIN_BIRTH_YEAR = 1906;
const VISIT_CATEGORIES = new Set(['Kulit', 'Kelamin', 'Estetika', 'Resep']);
// Batas isian dari endpoint publik: field ini disimpan ke state dan ikut
// disiarkan ke semua klien, jadi ukurannya tidak boleh mengikuti body request.
const MAX_CONCERN_CHARS = 500;
const MAX_RX_NOTE_CHARS = 1000;
const MAX_RX_NAME_CHARS = 120;
const MAX_PHOTO_DATA_URL_CHARS = 1_500_000;
const MAX_INVOICE_ITEMS = 100;
const FRONT_DESK_MARITAL = new Set(['Belum menikah', 'Menikah', 'Cerai']);
const ID_PHONE = /^\+62\d{8,13}$/;

/** Validasi ketat field pasien Front Desk (defense in depth di server). */
const frontDeskPatientError = (patient) => {
  const value = patient && typeof patient === 'object' ? patient : {};
  const name = String(value.name ?? '').trim();
  if (name.length < 3 || name.length > 120) return 'Nama pasien harus 3–120 karakter.';
  const nik = nikKey(value.nik);
  if (nik.length !== 16) return 'NIK harus 16 digit angka.';
  if (!String(value.birthPlace ?? '').trim()) return 'Tempat lahir wajib diisi.';
  if (!isPlausibleDob(value.birthDate)) return 'Tanggal lahir tidak valid.';
  if (value.sex !== 'L' && value.sex !== 'P') return 'Jenis kelamin wajib dipilih.';
  const phone = normalizePhone(value.phone);
  if (!phone || !ID_PHONE.test(phone)) return 'Nomor HP harus berupa nomor Indonesia yang valid (+62).';
  if (String(value.address ?? '').trim().length < 5) return 'Alamat wajib diisi minimal 5 karakter.';
  if (!String(value.occupation ?? '').trim()) return 'Pekerjaan wajib diisi.';
  if (!FRONT_DESK_MARITAL.has(String(value.maritalStatus ?? '').trim())) {
    return 'Status perkawinan wajib dipilih.';
  }
  return null;
};

/** Validasi booking yang dibuat Front Desk; Tebus Obat mandiri hanya butuh nama & HP. */
  const frontDeskBookingError = (booking) => {
  const value = booking && typeof booking === 'object' ? booking : {};
  const name = String(value.name ?? '').trim();
  if (name.length < 3 || name.length > 120) return 'Nama pasien harus 3–120 karakter.';
  const phone = normalizePhone(value.phone);
  if (!phone || !ID_PHONE.test(phone)) return 'Nomor HP harus berupa nomor Indonesia yang valid (+62).';
  if (!VISIT_CATEGORIES.has(value.category)) return 'Tujuan kunjungan wajib dipilih.';
  // Layanan terapis memakai ID Member, bukan No. RM: NIK/No. RM tidak wajib.
  if (value.handledBy === 'therapist') {
    if (!String(value.therapistId ?? '').trim()) return 'Terapis yang bertugas wajib dipilih.';
    return null;
  }
  if (value.category === 'Resep' && !String(value.rm ?? '').trim()) return null;
  if (!String(value.rm ?? '').trim()) return 'No. RM wajib diisi.';
  if (nikKey(value.nik).length !== 16) return 'NIK harus 16 digit angka.';
  if (!isPlausibleDob(value.dob)) return 'Tanggal lahir tidak valid.';
  if (value.gender !== 'Laki-laki' && value.gender !== 'Perempuan') {
    return 'Jenis kelamin wajib dipilih.';
  }
  if (!String(value.concern ?? '').trim()) return 'Keluhan wajib diisi.';
  return null;
};

const PHOTO_MIME_BY_EXT = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

/**
 * Ubah sumber foto klinis menjadi data URL agar PDF server tidak bergantung
 * pada cookie sesi, CORS, atau lazy-load browser. Data URL yang sudah ada
 * dipakai apa adanya.
 */
const embedPhotoSource = async (src) => {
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
    if (!/^(resep|avatars|klinis|clinical)\/[A-Za-z0-9-]+\.(webp|jpe?g|png)$/i.test(key)) {
      return '';
    }
    const object = await getR2Object(key);
    if (!object.ok || !object.body?.length) return '';
    const ext = key.split('.').pop()?.toLowerCase() ?? '';
    const mime = object.contentType || PHOTO_MIME_BY_EXT[ext] || 'image/webp';
    return `data:${mime};base64,${Buffer.from(object.body).toString('base64')}`;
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

const embedClinicalRecordPhotos = async (record) => {
  if (!record || !Array.isArray(record.clinicalPhotos) || record.clinicalPhotos.length === 0) {
    return record;
  }
  const photos = [];
  const names = [];
  for (let index = 0; index < record.clinicalPhotos.length; index += 1) {
    const embedded = await embedPhotoSource(record.clinicalPhotos[index]);
    if (!embedded) continue;
    photos.push(embedded);
    names.push(
      String(record.clinicalPhotoNames?.[index] ?? '').trim() || `Foto klinis ${photos.length}`,
    );
  }
  return { ...record, clinicalPhotos: photos, clinicalPhotoNames: names };
};

const normalizeInvoiceItems = (value) => {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_INVOICE_ITEMS) return null;
  const items = [];
  for (const row of value) {
    const label = String(row?.label ?? '').trim().slice(0, 160);
    const qty = Math.round(Number(row?.qty));
    const unit = Math.round(Number(row?.unit));
    if (!label || !Number.isFinite(qty) || qty < 1 || qty > 999) return null;
    if (!Number.isFinite(unit) || unit < 0 || unit > 100_000_000) return null;
    items.push({
      ...row,
      label,
      qty,
      unit,
      ...(row?.serviceId ? { serviceId: String(row.serviceId).slice(0, 80) } : {}),
    });
  }
  return items;
};
// Foto resep disimpan di R2 dan disajikan lewat endpoint media internal.
const PHOTO_VALUE = /^\/api\/media\/resep\/[A-Za-z0-9-]+\.webp$/;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const isIsoDate = (value) => {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};
const isClock = (value) => {
  const text = String(value ?? '');
  if (!/^\d{2}:\d{2}$/.test(text)) return false;
  const [hour, minute] = text.split(':').map(Number);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
};
const BOOKING_STATUSES = new Set(['Booked', 'Checked-In', 'In Room', 'Completed']);
const SLOT_STATES = new Set(['available', 'booked']);

const validTimeZone = (value) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const CONSULTATION_SLOT_MIN = 5;
const CONSULTATION_SLOT_MAX = 240;
const CONSULTATION_QUOTA_MIN = 1;
const CONSULTATION_QUOTA_MAX = 200;
const weekdaysOf = [0, 1, 2, 3, 4, 5, 6];

/** Jam konsultasi bawaan mengikuti jam operasional praktik. */
const defaultConsultationDays = (openTime, closeTime, closedDays = [0]) => {
  const days = {};
  for (const day of weekdaysOf) {
    days[String(day)] = {
      active: !closedDays.includes(day),
      start: openTime,
      end: closeTime,
      slotMinutes: null,
      quota: null,
    };
  }
  return { days };
};

/** Validasi jam konsultasi dokter per hari; null bila ada isian tidak sah. */
const normalizeConsultationSettings = (input, fallback) => {
  if (input === undefined || input === null) return fallback;
  if (typeof input !== 'object' || Array.isArray(input)) return null;
  const source = input.days;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const days = {};
  for (const day of weekdaysOf) {
    const key = String(day);
    const base = fallback.days[key];
    const raw = source[key];
    if (raw === undefined || raw === null) {
      days[key] = { ...base };
      continue;
    }
    if (typeof raw !== 'object' || Array.isArray(raw)) return null;
    const active = raw.active === undefined ? base.active : raw.active;
    if (typeof active !== 'boolean') return null;
    const start = raw.start === undefined ? base.start : raw.start;
    const end = raw.end === undefined ? base.end : raw.end;
    if (!isClock(start) || !isClock(end)) return null;
    if (minutesOf(start) >= minutesOf(end)) return null;
    let slotMinutes = null;
    if (raw.slotMinutes !== undefined && raw.slotMinutes !== null && raw.slotMinutes !== '') {
      const value = Number(raw.slotMinutes);
      if (
        !Number.isInteger(value) ||
        value < CONSULTATION_SLOT_MIN ||
        value > CONSULTATION_SLOT_MAX
      ) {
        return null;
      }
      slotMinutes = value;
    }
    let quota = null;
    if (raw.quota !== undefined && raw.quota !== null && raw.quota !== '') {
      const value = Number(raw.quota);
      if (
        !Number.isInteger(value) ||
        value < CONSULTATION_QUOTA_MIN ||
        value > CONSULTATION_QUOTA_MAX
      ) {
        return null;
      }
      quota = value;
    }
    days[key] = { active, start, end, slotMinutes, quota };
  }
  return { days };
};

/** Bersihkan & validasi objek pengaturan praktik; null bila ada isian tidak sah. */
const normalizeClinicSettings = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const openTime = input.openTime ?? '09:00';
  const closeTime = input.closeTime ?? '17:00';
  if (!isClock(openTime) || !isClock(closeTime)) return null;
  if (minutesOf(openTime) >= minutesOf(closeTime)) return null;
  const slotMinutes = Number(input.slotMinutes ?? 30);
  if (!Number.isInteger(slotMinutes) || slotMinutes < 5 || slotMinutes > 240) return null;
  const closedDays = input.closedDays ?? [0];
  if (
    !Array.isArray(closedDays) ||
    closedDays.length > 7 ||
    closedDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
  ) {
    return null;
  }
  const holidays = input.holidays ?? [];
  if (
    !Array.isArray(holidays) ||
    holidays.length > 366 ||
    holidays.some((date) => !isIsoDate(date))
  ) {
    return null;
  }
  const timezone = String(input.timezone ?? 'Asia/Jakarta').trim();
  if (!timezone || timezone.length > 64 || !validTimeZone(timezone)) return null;
  const confidentialPrint = input.confidentialPrint ?? true;
  if (typeof confidentialPrint !== 'boolean') return null;
  const doctorName = String(input.doctorName ?? 'dr. Nadine Kusuma, Sp.DVE').trim().slice(0, 120);
  const doctorPhotoRaw = String(input.doctorPhoto ?? '/images/doctor.jpg').trim();
  const doctorPhoto =
    doctorPhotoRaw.startsWith('/') || /^https:\/\//.test(doctorPhotoRaw) || /^data:image\//.test(doctorPhotoRaw)
      ? doctorPhotoRaw.slice(0, 2000)
      : '/images/doctor.jpg';
  const whatsappDigits = digitsOf(input.whatsapp ?? '+6282378831977');
  const whatsapp =
    whatsappDigits.length >= 10 && whatsappDigits.length <= 15
      ? String(input.whatsapp ?? '+62 823-7883-1977').trim()
      : '+62 823-7883-1977';
  const fallbackConsultation = defaultConsultationDays(openTime, closeTime, closedDays);
  const consultation = normalizeConsultationSettings(input.consultation, fallbackConsultation);
  if (!consultation) return null;
  const sipRaw = String(input.sip ?? '').trim().slice(0, 80);
  return {
    openTime,
    closeTime,
    slotMinutes,
    closedDays: [...new Set(closedDays)].sort(),
    holidays: [...new Set(holidays)].sort(),
    timezone,
    confidentialPrint,
    doctorName,
    doctorPhoto,
    whatsapp,
    sip: sipRaw || DOCTOR.sip,
    consultation,
  };
};
const digitsOf = (value) => String(value ?? '').replace(/\D/g, '');

// Hanya dipakai untuk layar publik. Sesi staf menerima nama asli dari
// stateForRole(), jadi jangan panggil fungsi ini di halaman internal.
const maskPublicName = (value) =>
  String(value ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0)}${'*'.repeat(Math.max(1, word.length - 1))}`)
    .join(' ');

const maskPhone = (value) => {
  const digits = digitsOf(value);
  if (digits.length <= 4) return '*'.repeat(digits.length);
  return `${digits.slice(0, 4)}${'*'.repeat(Math.max(2, digits.length - 8))}${digits.slice(-4)}`;
};

const maskBirthDate = (value) => {
  const year = String(value ?? '').slice(0, 4);
  return /^\d{4}$/.test(year) ? `**-**-${year}` : '—';
};

const hashIdentifier = (value) =>
  createHash('sha256').update(String(value ?? '')).digest('base64url').slice(0, 24);

/** Token verifikasi terikat pada RM + hash identifier, berlaku 10 menit. */
const signLookupToken = (rm, identifierHash) => {
  const payload = Buffer.from(
    JSON.stringify({ rm, idh: identifierHash, exp: Date.now() + LOOKUP_TTL_MS }),
  ).toString('base64url');
  const mac = createHmac('sha256', LOOKUP_SECRET).update(payload).digest('base64url');
  return `${payload}.${mac}`;
};

const verifyLookupToken = (token) => {
  if (!token) return null;
  const [payload, mac] = String(token).split('.');
  if (!payload || !mac) return null;
  const expected = createHmac('sha256', LOOKUP_SECRET).update(payload).digest('base64url');
  if (expected.length !== mac.length) return null;
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.rm || !data?.idh || !Number.isFinite(data?.exp)) return null;
    if (data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
};

const normalizeRmLookup = (value) => {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw) return '';
  if (/^\d{9}$/.test(raw)) return `RM-${raw.slice(0, 6)}-${raw.slice(6)}`;
  return raw.replace(/\s+/g, '');
};

const rmKey = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const nikKey = (value) => String(value ?? '').replace(/\D/g, '');

const maskRm = (value) => {
  const key = String(value ?? '');
  if (key.length <= 4) return '****';
  return `${key.slice(0, 3)}${'*'.repeat(Math.max(2, key.length - 6))}${key.slice(-3)}`;
};

const isPlausibleDob = (dob) => {
  if (!isIsoDate(dob)) return false;
  const time = Date.parse(`${dob}T00:00:00Z`);
  if (!Number.isFinite(time)) return false;
  const now = new Date();
  const oldest = Date.UTC(now.getUTCFullYear() - 120, now.getUTCMonth(), now.getUTCDate());
  return time <= Date.now() && time >= oldest && now.getUTCFullYear() >= MIN_BIRTH_YEAR;
};

// Hanya layar antrean publik yang menerima nama tersamarkan. Sesi staf
// (dokter, apoteker, register) memakai stateForRole() dengan identitas asli.
const publicDisplayStateOf = (state) => {
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    bookings: (state.bookings ?? [])
      .filter((booking) => booking.date === today)
      .map((booking) => ({
        code: booking.code,
        name: maskPublicName(booking.name),
        category: booking.category,
        date: booking.date,
        day: booking.day,
        time: booking.time,
        status: booking.status,
        prescription: booking.prescription
          ? { doctorName: booking.prescription.doctorName, note: booking.prescription.note }
          : undefined,
      })),
    prescriptions: (state.prescriptions ?? []).map((rx) => ({
      ...rx,
      patient: maskPublicName(rx.patient),
    })),
    activeCall: state.activeCall
      ? {
          ...state.activeCall,
          name: maskPublicName(state.activeCall.name),
          patients: (state.activeCall.patients ?? []).map((patient) => ({
            ...patient,
            name: maskPublicName(patient.name),
          })),
        }
      : null,
    callHistory: (state.callHistory ?? []).map((entry) => ({
      ...entry,
      name: maskPublicName(entry.name),
      patients: (entry.patients ?? []).map((patient) => ({
        ...patient,
        name: maskPublicName(patient.name),
      })),
    })),
    calledCodes: state.calledCodes ?? [],
    settings: state.settings,
  };
};

const emptyState = () => ({
  bookings: [],
  slots: {},
  patients: [],
  prescriptions: [],
  invoices: [],
  soap: {},
  medicalRecords: {},
  rxDrafts: {},
  staff: [],
  stock: [],
  stockMovements: [],
  catalog: [],
  services: [],
  activeCall: null,
  callHistory: [],
  calledCodes: [],
  settings: null,
  displayCode: null,
});

const normalizeMedicineCodeTop = (value) => String(value ?? '').trim().toUpperCase();
const ensureMedicineCodes = (state) => {
  const catalog = Array.isArray(state.catalog) ? state.catalog : [];
  const stock = Array.isArray(state.stock) ? state.stock : [];
  const hasMissing =
    catalog.some((row) => !normalizeMedicineCodeTop(row?.code)) ||
    stock.some((row) => !normalizeMedicineCodeTop(row?.code));
  if (!hasMissing) return state;
  const used = new Set(
    [...catalog, ...stock]
      .map((row) => normalizeMedicineCodeTop(row?.code))
      .filter(Boolean),
  );
  let highest = 0;
  for (const code of used) {
    const match = code.match(/^OBT-(\d+)$/);
    const value = Number.parseInt(match?.[1] ?? '', 10);
    if (Number.isFinite(value) && value > highest) highest = value;
  }
  const nextCode = () => {
    let next = highest + 1;
    let candidate = `OBT-${String(next).padStart(3, '0')}`;
    while (used.has(candidate)) {
      next += 1;
      candidate = `OBT-${String(next).padStart(3, '0')}`;
    }
    highest = next;
    used.add(candidate);
    return candidate;
  };
  const nextCatalog = catalog.map((row) => {
    if (!row || normalizeMedicineCodeTop(row.code)) return row;
    return { ...row, code: nextCode() };
  });
  const codeByName = new Map(nextCatalog.map((row) => [row?.name, row?.code]));
  const nextStock = stock.map((row) => {
    if (!row || normalizeMedicineCodeTop(row.code)) return row;
    const matched = codeByName.get(row.name);
    if (matched) return { ...row, code: matched };
    return { ...row, code: nextCode() };
  });
  return { ...state, catalog: nextCatalog, stock: nextStock };
};

const normalize = (state) =>
  ensureMedicineCodes({
    ...emptyState(),
    ...(state && typeof state === 'object' && !Array.isArray(state) ? state : {}),
  });

const upsert = (list, key, item) => {
  if (!item || typeof item !== 'object') throw new TypeError(`${key} harus berupa objek`);
  const value = item[key];
  if (value === undefined || value === null) throw new TypeError(`${key} wajib diisi`);
  const index = list.findIndex((row) => row?.[key] === value);
  if (index >= 0) list[index] = { ...list[index], ...item };
  else list.push(item);
  return list[index];
};

const removeBy = (list, key, value) => {
  const index = list.findIndex((row) => row?.[key] === value);
  if (index >= 0) list.splice(index, 1);
};

const minutesOf = (time) => {
  const [hour = 0, minute = 0] = String(time).split(':').map(Number);
  return hour * 60 + minute;
};

// Jam dinding "sekarang" di zona waktu praktik (bukan zona waktu server/pasien).
const clinicClockOf = (settings) => {
  const timeZone = settings.timezone || 'Asia/Jakarta';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const part = (type) => parts.find((item) => item.type === type)?.value ?? '00';
    return {
      date: `${part('year')}-${part('month')}-${part('day')}`,
      time: `${part('hour')}:${part('minute')}`,
    };
  } catch {
    const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return { date: wib.toISOString().slice(0, 10), time: wib.toISOString().slice(11, 16) };
  }
};

const timeLabel = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const bad = (res, message) => res.status(400).json({ error: { code: 'invalid_request', message } });
const unprocessable = (res, message) =>
  res.status(422).json({ error: { code: 'invalid_phone', message } });

const AUDIT_ACTIONS = {
  'POST /auth/login': 'Login',
  'POST /auth/desktop-token': 'Login lewat browser',
  'POST /auth/logout': 'Logout',
  'POST /public/bookings': 'Booking publik',
  'PUT /state': 'Sinkronisasi state',
  'GET /audit': 'Buka log aktivitas',
  'POST /staff': 'Tambah staf',
  'PATCH /staff/:id': 'Ubah data staf',
  'DELETE /staff/:id': 'Hapus staf',
  'POST /patients': 'Tambah pasien',
  'PATCH /patients/:rm': 'Ubah data pasien',
  'DELETE /patients/:rm': 'Hapus pasien',
  'POST /patients/:rm/restore': 'Pulihkan pasien',
  'DELETE /stock/:name': 'Hapus obat',
  'POST /stock/:name/restore': 'Pulihkan obat',
  'DELETE /services/:id': 'Hapus layanan',
  'POST /services/:id/restore': 'Pulihkan layanan',
  'POST /bookings': 'Tambah/ubah antrean',
  'PATCH /bookings/:code': 'Ubah antrean',
  'DELETE /bookings/:code': 'Hapus antrean',
  'PUT /bookings/:code/allergies': 'Ubah alergi pasien',
  'POST /slots': 'Ubah slot jadwal',
  'PUT /medical-records/:code': 'Simpan rekam medis',
  'PUT /soap/:code': 'Simpan SOAP',
  'POST /prescriptions': 'Tambah resep',
  'PATCH /prescriptions/:id': 'Ubah resep',
  'POST /invoices': 'Buat tagihan',
  'PATCH /invoices/:id': 'Ubah tagihan',
  'POST /invoices/:id/pay': 'Pembayaran di apotek',
  'POST /calls': 'Panggil pasien',
  'DELETE /calls': 'Selesaikan panggilan',
  'PUT /settings': 'Ubah pengaturan',
  'POST /stock': 'Ubah stok obat',
  'POST /stock-entry': 'Ubah data obat',
  'POST /drugs': 'Tambah obat',
  'GET /staff/username-check': 'Cek ketersediaan username',
  'GET /services': 'Buka katalog layanan',
  'POST /services': 'Tambah layanan',
  'PATCH /services/:id': 'Ubah layanan',
  'DELETE /services/:id': 'Hapus layanan',
  'POST /services/:id/restore': 'Pulihkan layanan',
  'POST /keys': 'Buat API key',
  'DELETE /keys/:id': 'Cabut API key',
};

// Detail ringkas untuk log aktivitas; dipakai bila endpoint tidak mengisi sendiri.
const auditDetailFor = (key, req) => {
  const body = req.body ?? {};
  const query = req.query ?? {};
  if (key === 'POST /staff') {
    const staff = body.staff ?? {};
    return `Staff ID ${staff.id ?? '-'} · ${staff.role ?? '-'}`;
  }
  if (key === 'PATCH /staff/:id') {
    const patch = body.patch ?? body;
    const action = patch?.password
      ? ' · reset password'
      : patch?.active === false
        ? ' · nonaktif'
        : patch?.active === true
          ? ' · aktif'
          : ' · ubah data';
    return `Staff ID ${req.params?.id ?? '-'}${action}`;
  }
  if (key === 'DELETE /staff/:id') return `Staff ID ${req.params?.id ?? '-'}`;
  if (key === 'POST /patients') {
    const patient = body.patient ?? {};
    return [patient.rm, patient.name].filter(Boolean).join(' · ') || null;
  }
  if (key === 'POST /bookings' || key === 'PATCH /bookings/:code') {
    const booking = body.booking ?? body.patch ?? {};
    return [booking.code ?? req.params?.code, booking.name, booking.status]
      .filter(Boolean)
      .join(' · ') || null;
  }
  if (key === 'PUT /medical-records/:code') {
    const record = body.record ?? {};
    return [req.params?.code, record.primaryDiagnosis, record.icd10].filter(Boolean).join(' · ') || null;
  }
  if (key === 'PUT /soap/:code') return req.params?.code ? `Antrean ${req.params.code}` : null;
  if (key === 'POST /prescriptions') {
    const rx = body.prescription ?? {};
    return [rx.id, rx.patient, rx.doctor].filter(Boolean).join(' · ') || null;
  }
  if (key === 'POST /calls') {
    const call = body.call ?? {};
    return [call.code, call.name, call.point, call.device].filter(Boolean).join(' · ') || null;
  }
  if (key === 'POST /stock' || key === 'POST /drugs' || key === 'POST /stock-entry') {
    const item = body.item ?? body.drug ?? {};
    return [item.name, item.count != null ? `stok ${item.count}` : null].filter(Boolean).join(' · ') || null;
  }
  if (key === 'PUT /settings') {
    if (Array.isArray(body.settings?.holidays)) {
      return `Tanggal libur: ${body.settings.holidays.length} hari`;
    }
    return body.displayCode ? 'Kode display antrean' : 'Pengaturan praktik';
  }
  if (key === 'POST /invoices') {
    const invoice = body.invoice ?? {};
    const items = Array.isArray(invoice.items) ? invoice.items.length : 0;
    const services = Array.isArray(invoice.items)
      ? invoice.items.filter((item) => item?.visitService).length
      : 0;
    return [invoice.invoiceNo, invoice.code, `${items} item`, services ? `${services} layanan` : null]
      .filter(Boolean)
      .join(' · ') || null;
  }
  if (key === 'PATCH /invoices/:id') {
    const patch = body.patch ?? {};
    if (Array.isArray(patch.items)) {
      const services = patch.items.filter((item) => item?.visitService).length;
      return `Tagihan ${req.params?.id ?? '-'} · ${patch.items.length} item${
        services ? ` · ${services} layanan` : ''
      }`;
    }
    return `Tagihan ${req.params?.id ?? '-'}`;
  }
  if (key === 'POST /invoices/:id/pay') {
    const payment = body.payment ?? {};
    const items = Array.isArray(payment.items) ? payment.items.length : 0;
    const services = Array.isArray(payment.items)
      ? payment.items.filter((item) => item?.visitService).length
      : 0;
    return [
      payment.id,
      payment.code,
      payment.total != null ? `Rp${Number(payment.total).toLocaleString('id-ID')}` : null,
      items ? `${items} item` : null,
      services ? `${services} layanan` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null;
  }
  if (key === 'POST /public/bookings') {
    const booking = body.booking ?? {};
    return [booking.code, booking.name, booking.date, booking.time].filter(Boolean).join(' · ') || null;
  }
  if (key === 'GET /audit') return `limit ${query.limit ?? 200}`;
  return null;
};

const actorOf = (session) =>
  session
    ? { id: session.staffId ?? session.id, name: session.name, role: session.role }
    : { id: '-', name: 'Booking publik', role: 'public' };

const clientSummary = (req) => {
  const ua = String(req.headers?.['user-agent'] ?? '');
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  const forwarded = String(req.headers?.['x-forwarded-for'] ?? '').split(',')[0].trim();
  const ip = (forwarded || req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  return [os ? `${browser} · ${os}` : browser, ip].filter(Boolean).join(' · ');
};

const nextMemberNo = (patients, extraTaken = []) => {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate(),
  ).padStart(2, '0')}`;
  const prefix = `MB-${ymd}-`;
  const taken = new Set(
    [...patients.map((patient) => patient.memberNo), ...extraTaken].filter(Boolean),
  );
  let highest = 0;
  taken.forEach((value) => {
    if (!String(value).startsWith(prefix)) return;
    const parsed = Number.parseInt(String(value).slice(prefix.length), 10);
    if (!Number.isNaN(parsed)) highest = Math.max(highest, parsed);
  });
  let sequence = highest + 1;
  let candidate = `${prefix}${String(sequence).padStart(3, '0')}`;
  while (taken.has(candidate)) {
    sequence += 1;
    candidate = `${prefix}${String(sequence).padStart(3, '0')}`;
  }
  return candidate;
};

const TRANSACTION_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomSuffix = (length = 5) =>
  Array.from(
    { length },
    () => TRANSACTION_CHARS[Math.floor(Math.random() * TRANSACTION_CHARS.length)],
  ).join('');

const nextTransactionId = (invoices) => {
  const stamp = Math.floor(Date.now() / 1000);
  const taken = new Set(
    invoices
      .map((invoice) => String(invoice.transactionId ?? '').trim().toUpperCase())
      .filter(Boolean),
  );
  let candidate = '';
  do {
    candidate = `DRV-${stamp}-${randomSuffix()}`.toUpperCase();
  } while (taken.has(candidate));
  return candidate;
};

export function createApiRouter({ store, auth, keys, audit, pdf, chat }) {
  if (!store) throw new Error('createApiRouter: store wajib diisi');
  if (!auth) throw new Error('createApiRouter: auth wajib diisi');

  const router = express.Router();

  router.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigin = (value) => {
      if (!value) return false;
      if (
        ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost', 'https://dermave.id'].includes(
          value,
        )
      )
        return true;
      try {
        const parsed = new URL(value);
        return (
          parsed.host === req.headers.host ||
          ((parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') && parsed.protocol === 'http:')
        );
      } catch {
        return false;
      }
    };
    if (allowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-API-Key, X-Derma-App, X-Derma-Device',
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.use(
    express.json({
      limit: '25mb',
    }),
  );

  if (audit) {
    router.use((req, res, next) => {
      if (req.method === 'GET') return next();
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const routePath = req.route?.path ?? req.path;
        const key = `${req.method} ${routePath}`;
        const params = Object.entries(req.params ?? {})
          .map(([name, value]) => `${name.toUpperCase()}: ${value}`)
          .join(' · ');
        const detail = res.locals.auditDetail ?? auditDetailFor(key, req) ?? params;
        void audit
          .add({
            actor: actorOf(res.locals.auditActor ?? req.staff),
            action: res.locals.auditAction ?? AUDIT_ACTIONS[key] ?? key,
            detail: detail || null,
            method: req.method,
            status: res.statusCode,
          })
          .catch(() => undefined);
      });
      next();
    });
  }

  // Kunci pada state lengkap hanya untuk peran yang memang membutuhkannya.
  // Tanpa ini, sesi register/apoteker bisa membaca medicalRecords dan NIK pasien.
  const STATE_KEYS_BY_ROLE = {
    register: [
      'bookings',
      'slots',
      'patients',
      'prescriptions',
      'invoices',
      'services',
      'catalog',
      'stock',
      'stockMovements',
      'staff',
      'activeCall',
      'callHistory',
      'calledCodes',
      'settings',
      'displayCode',
    ],
    terapis: [
      'bookings',
      'slots',
      'patients',
      'invoices',
      'services',
      'stock',
      'stockMovements',
      'catalog',
      'staff',
      'activeCall',
      'callHistory',
      'calledCodes',
      'settings',
      'displayCode',
    ],
    dokter: [
      'bookings',
      'slots',
      'patients',
      'prescriptions',
      'invoices',
      'soap',
      'medicalRecords',
      'rxDrafts',
      'catalog',
      'stock',
      'stockMovements',
      'services',
      'staff',
      'activeCall',
      'callHistory',
      'calledCodes',
      'settings',
      'displayCode',
    ],
    apoteker: [
      'bookings',
      'patients',
      'prescriptions',
      'invoices',
      'stock',
      'stockMovements',
      'catalog',
      'services',
      'soap',
      'medicalRecords',
      'staff',
      'activeCall',
      'callHistory',
      'calledCodes',
      'settings',
      'displayCode',
    ],
  };

  // Nama dan identitas pasien tidak dimasking untuk sesi staf yang berwenang;
  // masking nama hanya dilakukan publicDisplayStateOf() untuk layar antrean.
  const stateForRole = (state, role) => {
    const safe = sanitizeState(state);
    const keys = STATE_KEYS_BY_ROLE[role];
    if (!keys) return safe;
    const scoped = keys.reduce((acc, key) => {
      if (key in safe) acc[key] = safe[key];
      return acc;
    }, {});
    // Antrean dokter tidak memuat kunjungan layanan terapis.
    if (role === 'dokter' && Array.isArray(scoped.bookings)) {
      scoped.bookings = scoped.bookings.filter((row) => row?.handledBy !== 'therapist');
    }
    return scoped;
  };

  const buckets = new Map();
  const LIMITED_BUCKET_LIMIT = 5000;
  const bucketId = (req, key) => `${key}:${req.ip ?? req.socket?.remoteAddress ?? 'unknown'}`;
  const hitsWithin = (id, windowMs, now = Date.now()) =>
    (buckets.get(id) ?? []).filter((time) => now - time < windowMs);

  const pruneBuckets = (windowMs) => {
    if (buckets.size <= LIMITED_BUCKET_LIMIT) return;
    const now = Date.now();
    for (const [id, times] of buckets) {
      if (!times.some((time) => now - time < windowMs)) buckets.delete(id);
    }
  };

  const rateLimited = (res, windowMs) => {
    res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
    res.status(429).json({ error: { code: 'rate_limited', message: 'Terlalu banyak permintaan. Coba lagi nanti.' } });
    return true;
  };

  const limited = (req, res, key, limit, windowMs) => {
    const now = Date.now();
    pruneBuckets(windowMs);
    const id = bucketId(req, key);
    const hits = hitsWithin(id, windowMs, now);
    hits.push(now);
    buckets.set(id, hits);
    if (hits.length <= limit) return false;
    return rateLimited(res, windowMs);
  };

  // Login dihitung hanya saat gagal, agar staf sah tidak ikut terkunci.
  const LOGIN_LIMIT = 8;
  const LOGIN_IP_LIMIT = 40;
  const LOGIN_WINDOW_MS = 15 * 60 * 1000;
  const loginKey = (staffId) => `auth-login:${String(staffId ?? '').trim().toUpperCase() || '-'}`;

  const loginBlocked = (req, res, staffId) => {
    pruneBuckets(LOGIN_WINDOW_MS);
    const byId = hitsWithin(bucketId(req, loginKey(staffId)), LOGIN_WINDOW_MS).length >= LOGIN_LIMIT;
    const byIp = hitsWithin(bucketId(req, 'auth-login-ip'), LOGIN_WINDOW_MS).length >= LOGIN_IP_LIMIT;
    return byId || byIp ? rateLimited(res, LOGIN_WINDOW_MS) : false;
  };

  const noteLoginFailure = (req, staffId) => {
    for (const key of [loginKey(staffId), 'auth-login-ip']) {
      const id = bucketId(req, key);
      const hits = hitsWithin(id, LOGIN_WINDOW_MS);
      hits.push(Date.now());
      buckets.set(id, hits);
    }
  };

  const unauth = (res) => res.status(401).json({ error: { code: 'unauthorized' } });
  const forbidden = (res) => res.status(403).json({ error: { code: 'forbidden' } });

  /** Sidik Device ID; token handoff desktop hanya sah dengan perangkat yang sama. */
  const deviceKeyOf = (deviceId) =>
    createHash('sha256').update(String(deviceId ?? '').trim()).digest('base64url').slice(0, 24);
  const DEVICE_HEADER = 'x-derma-device';
  const APP_HEADER = 'x-derma-app';

  /**
   * Validasi sesi terhadap data staf TERBARU, bukan hanya tanda tangan token.
   * Menolak staf yang dihapus/nonaktif, token dengan peran lama, token dari
   * password lama, dan token desktop yang dipakai tanpa perangkat asalnya.
   * Mengembalikan `{ session, member }`, atau `{ status: 401 | 403 }`.
   */
  const verifySession = async (session, req) => {
    const member = (await readState()).staff.find(
      (row) => String(row.id) === String(session.staffId),
    );
    if (!member || member.active === false) return { status: 401 };
    if (session.pv && auth.refreshVersion(member) !== session.pv) return { status: 401 };
    if (session.role !== member.role) return { status: 403 };
    if (session.device) {
      const device = String(req?.headers?.[DEVICE_HEADER] ?? '').trim();
      if (!device || deviceKeyOf(device) !== session.device) return { status: 401 };
    }
    return { session, member };
  };
  const allow = (...roles) => (req, res, next) => {
    if (!req.staff) return unauth(res);
    if (!roles.includes(req.staff.role)) return forbidden(res);
    next();
  };

  const authGate = async (req, res, next) => {
    try {
      const session = auth.get(req);
      if (session) {
        const checked = await verifySession(session, req);
        if (checked.status === 401) return unauth(res);
        if (checked.status === 403) return forbidden(res);
        req.staff = { ...checked.session, role: checked.member.role };
        req.staffMember = checked.member;
        next();
        return;
      }
      if (auth.getDisplay(req)) {
        req.display = true;
        next();
        return;
      }
      unauth(res);
    } catch (error) {
      next(error);
    }
  };

  const readState = async () => normalize((await store.get()).state);

  /** Tagihan terbuka untuk kunjungan terapis; dibuat bila belum ada. */
  const therapistInvoiceFor = (state, booking, staffMember, stage) => {
    if (!Array.isArray(state.invoices)) state.invoices = [];
    const invoices = state.invoices;
    const existing = invoices.find((row) => row.code === booking.code && row.status === 'Open');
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
    const unit = Number(service?.price ?? 0);
    const year = new Date().getFullYear();
    const created = {
      id: `in-${Date.now()}-${randomBytes(3).toString('hex')}`,
      invoiceNo: `DV-INV-${year}-${String(invoices.length + 1).padStart(4, '0')}`,
      code: booking.code,
      patient: booking.name,
      items: [
        {
          label: serviceName,
          qty: 1,
          unit,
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
    invoices.unshift(created);
    return created;
  };

  // Staf yang masih memakai password awal hanya boleh membaca sesi, mengganti
  // password, atau logout. Klien hanya pertahanan berlapis; server sumber aturan.
  const needsOnboarding = (member) =>
    member?.mustChangePassword === true || !String(member?.name ?? '').trim();
  const MUST_CHANGE_ALLOWED = new Set([
    'GET /auth/me',
    'GET /staff/username-check',
    'POST /auth/password',
    'POST /auth/logout',
    'POST /upload/avatar',
  ]);
  const mustChangePasswordGate = async (req, res, next) => {
    try {
      if (!req.staff) {
        next();
        return;
      }
      const route = `${req.method} ${String(req.path ?? '').replace(/\/+$/, '') || '/'}`;
      const mediaDelete = req.method === 'DELETE' && String(req.path ?? '').startsWith('/media/');
      if (MUST_CHANGE_ALLOWED.has(route) || mediaDelete) {
        next();
        return;
      }
      const member =
        req.staffMember ??
        (await readState()).staff.find((row) => row.id === req.staff.staffId);
      if (needsOnboarding(member)) {
        res.status(403).json({
          error: {
            code: 'must_change_password',
            message: 'Wajib mengganti password sebelum melanjutkan.',
          },
        });
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };

  // ── Real-time (SSE) ────────────────────────────────────────────────────────
  // Klien workspace dan layar antrean berlangganan /api/events. Event hanya
  // membawa nomor versi; klien mengambil state yang sudah difilter per peran
  // lewat /api/state, sehingga data sensitif tidak ikut tersiar ke layar publik.
  const sseClients = new Set();
  const sendEvent = (res, payload) => {
    try {
      res.write(`event: change\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
    }
  };
  const broadcast = (payload) => {
    for (const client of sseClients) sendEvent(client.res, payload);
  };

  // Serialisasi read-modify-write agar dua permintaan yang hampir bersamaan
  // (mis. lengkapi profil lalu check-in) tidak saling menimpa snapshot lama.
  let applyQueue = Promise.resolve();
  const apply = (mutate) => {
    const run = applyQueue.then(async () => {
      const state = await readState();
      const result = await mutate(state);
      const data = await store.put(state);
      broadcast({ version: data.version, kind: result === 'call' ? 'call' : 'state' });
      return state;
    });
    applyQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const sendPdfResponse = (res, bytes, filename) => {
    const safe = safePdfFilename(filename);
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
    res.setHeader('Content-Length', String(bytes.length));
    res.send(bytes);
  };

  const requirePdfService = (res) => {
    if (pdf) return true;
    res.status(503).json({
      error: { code: 'pdf_unavailable', message: 'Layanan PDF belum dikonfigurasi di server.' },
    });
    return false;
  };

  const recordFooterTemplate = ({ footer, footerNote }) => {
    const note = escapeHtml(
      footerNote || 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.',
    );
    const meta = footer ? ` · ${escapeHtml(footer)}` : '';
    return `<div style="width:100%;padding:0 15mm;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;font-size:7px;line-height:1.35;color:#6E5D4F;display:flex;justify-content:space-between;align-items:flex-start;gap:4mm;"><span>${note}</span><span style="flex-shrink:0;text-align:right;">Halaman <span class="pageNumber"></span> dari <span class="totalPages"></span>${meta}</span></div>`;
  };

  const paymentMethodLabel = (method) =>
    method === 'qris'
      ? 'QRIS'
      : method === 'card'
        ? 'Debit / Credit Card'
        : method === 'cash'
          ? 'Cash (Tunai)'
          : String(method || '—');

  const deviceOf = (req) => {
    const agent = String(req.headers['user-agent'] ?? '').trim();
    return agent ? agent.slice(0, 140) : 'Perangkat tidak dikenal';
  };

  const settingsOf = (state) => {
    const saved =
      state.settings && typeof state.settings === 'object' && !Array.isArray(state.settings)
        ? state.settings
        : {};
    const base = {
      openTime: '09:00',
      closeTime: '17:00',
      slotMinutes: 30,
      closedDays: [0],
      holidays: [],
      timezone: 'Asia/Jakarta',
      confidentialPrint: true,
      doctorName: 'dr. Nadine Kusuma, Sp.DVE',
      doctorPhoto: '/images/doctor.jpg',
      whatsapp: '+62 823-7883-1977',
      sip: DOCTOR.sip,
      ...saved,
    };
    base.consultation =
      normalizeConsultationSettings(
        saved.consultation,
        defaultConsultationDays(base.openTime, base.closeTime, base.closedDays),
      ) ?? defaultConsultationDays(base.openTime, base.closeTime, base.closedDays);
    return base;
  };

  const slotTimesOf = (settings) => {
    const step = settings.slotMinutes > 0 ? settings.slotMinutes : 30;
    const start = minutesOf(settings.openTime);
    const end = minutesOf(settings.closeTime);
    const times = [];
    for (let minute = start; minute + step <= end; minute += step) times.push(timeLabel(minute));
    return times;
  };

  const timesBetween = (start, end, stepInput) => {
    const step = stepInput > 0 ? stepInput : 30;
    const from = minutesOf(start);
    const to = minutesOf(end);
    const times = [];
    for (let minute = from; minute + step <= to; minute += step) times.push(timeLabel(minute));
    return times;
  };

  const weekdayOfIso = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

  const isClinicClosedDate = (settings, date) => {
    const day = weekdayOfIso(date);
    if (Array.isArray(settings.closedDays) && settings.closedDays.includes(day)) return true;
    return Array.isArray(settings.holidays) && settings.holidays.includes(date);
  };

  const consultationDayForDate = (settings, date) =>
    settings.consultation.days[String(weekdayOfIso(date))] ?? null;

  /** Jam praktik untuk kategori kunjungan; konsultasi memakai Jam Konsultasi Dokter. */
  const slotTimesForDate = (settings, date, category) => {
    if (category === 'Resep') return slotTimesOf(settings);
    const day = consultationDayForDate(settings, date);
    if (!day || !day.active) return [];
    return timesBetween(day.start, day.end, day.slotMinutes ?? settings.slotMinutes);
  };

  const quotaForDate = (settings, date, category) => {
    if (category === 'Resep') return SLOT_CAPACITY;
    const day = consultationDayForDate(settings, date);
    return day?.quota ?? SLOT_CAPACITY;
  };

  const availabilityOf = (state, date, category = 'Kulit', handledBy = '') => {
    const settings = settingsOf(state);
    const isTherapist = handledBy === 'therapist';
    const isConsultation = category !== 'Resep' && !isTherapist;
    if (isClinicClosedDate(settings, date)) {
      return {
        date,
        closed: true,
        consultationClosed: isConsultation,
        capacity: isConsultation ? quotaForDate(settings, date, category) : SLOT_CAPACITY,
        slots: [],
      };
    }
    if (isConsultation) {
      const day = consultationDayForDate(settings, date);
      if (!day || !day.active) {
        return {
          date,
          closed: true,
          consultationClosed: true,
          capacity: SLOT_CAPACITY,
          slots: [],
        };
      }
    }
    const clock = clinicClockOf(settings);
    const todayIso = clock.date;
    const nowMinutes = minutesOf(clock.time) + SLOT_PAST_BUFFER_MINUTES;
    const capacity = isTherapist ? SLOT_CAPACITY : quotaForDate(settings, date, category);
    const slotTimes = isTherapist
      ? timesBetween(settings.openTime, settings.closeTime, 60)
      : slotTimesForDate(settings, date, category);
    const slots = slotTimes.map((time) => {
      const taken = (state.bookings ?? []).filter(
        (booking) => booking.date === date && booking.time === time && booking.status !== 'Completed',
      ).length;
      const past = date < todayIso || (date === todayIso && minutesOf(time) < nowMinutes);
      return {
        time,
        taken,
        seatsLeft: Math.max(0, capacity - taken),
        state: past ? 'past' : taken >= capacity ? 'booked' : 'available',
      };
    });
    // Slot yang sudah lewat tidak dikirim ke klien (pertahanan berlapis di
    // samping filter klien); data slot yang disimpan tidak berubah.
    return {
      date,
      closed: false,
      consultationClosed: false,
      capacity,
      slots: slots.filter((slot) => slot.state !== 'past'),
    };
  };

  const prefixOf = (category) => (category === 'Estetika' ? 'ES' : category === 'Resep' ? 'RX' : 'DV');

  const dayOf = (date) => {
    const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 7 * 60 * 60 * 1000 + 86400000).toISOString().slice(0, 10);
    if (date === today) return 'today';
    if (date === tomorrow) return 'tomorrow';
    return 'week';
  };

  const nextRm = (patients) => {
    const now = new Date();
    const prefix = `RM-${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(
      2,
      '0',
    )}${String(now.getFullYear()).slice(-2)}`;
    const highest = patients.reduce((max, patient) => {
      if (!String(patient.rm ?? '').startsWith(`${prefix}-`)) return max;
      const value = Number.parseInt(String(patient.rm).slice(prefix.length + 1), 10);
      return Number.isNaN(value) ? max : Math.max(max, value);
    }, 0);
    let sequence = highest + 1;
    let candidate = `${prefix}-${String(sequence).padStart(3, '0')}`;
    while (patients.some((patient) => patient.rm === candidate)) {
      sequence += 1;
      candidate = `${prefix}-${String(sequence).padStart(3, '0')}`;
    }
    return candidate;
  };

  const nextQueueCode = (bookings, category, date) => {
    const prefix = prefixOf(category);
    // Nomor antrean direset setiap hari: hanya booking pada tanggal yang sama dihitung.
    const highest = bookings
      .filter((booking) => booking.date === date)
      .filter((booking) => String(booking.code ?? '').startsWith(`${prefix}-`))
      .reduce((max, booking) => {
        const value = Number.parseInt(String(booking.code).slice(prefix.length + 1), 10);
        return Number.isNaN(value) ? max : Math.max(max, value);
      }, 0);
    return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
  };

  router.post('/public/display/unlock', async (req, res, next) => {
    try {
      if (limited(req, res, 'display-unlock', 10, 15 * 60 * 1000)) return;
      const state = await readState();
      const expected = String(state.displayCode ?? '').trim();
      if (!expected) {
        res.status(403).json({ error: { code: 'display_not_configured' } });
        return;
      }
      const code = String(req.body?.code ?? '').trim();
      // Bandingkan digest berukuran tetap agar waktu respons tidak membocorkan
      // panjang/awalan kode display.
      const codeDigest = createHash('sha256').update(code).digest();
      const expectedDigest = createHash('sha256').update(expected).digest();
      if (!code || !timingSafeEqual(codeDigest, expectedDigest)) {
        res.status(401).json({ error: { code: 'invalid_code' } });
        return;
      }
      const token = auth.createDisplay();
      res.setHeader('Set-Cookie', auth.displayCookie(token, req));
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  // Pengaturan publik yang aman dibaca tanpa sesi: jam praktik, hari tutup,
  // libur, zona waktu, dan jam konsultasi. Tanpa kode display/opsi internal.
  const publicSettingsOf = (settings) => ({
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

  router.get('/public/settings', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-settings', 120, 60 * 1000)) return;
      res.setHeader('Cache-Control', 'no-store');
      res.json(publicSettingsOf(settingsOf(await readState())));
    } catch (error) {
      next(error);
    }
  });

  router.get('/public/services', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-services', 120, 60 * 1000)) return;
      const state = await readState();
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
      res.json({ items });
    } catch (error) {
      next(error);
    }
  });

  router.get('/public/availability', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-availability', 120, 60 * 1000)) return;
      const date = String(req.query.date ?? '');
      if (!isIsoDate(date)) {
        bad(res, 'date harus YYYY-MM-DD');
        return;
      }
      const requested = String(req.query.category ?? '');
      const category = VISIT_CATEGORIES.has(requested) ? requested : 'Kulit';
      const handledBy = String(req.query.handledBy ?? '') === 'therapist' ? 'therapist' : 'doctor';
      res.json(availabilityOf(await readState(), date, category, handledBy));
    } catch (error) {
      next(error);
    }
  });

  const LOOKUP_FAILED = 'Data tidak ditemukan atau tanggal lahir tidak sesuai.';

  // Lookup pasien lama untuk booking publik. Identitas tunggal + tanggal lahir
  // (wajib untuk No. HP/NIK) menghasilkan token bertanda tangan yang dipakai
  // saat membuat booking; respons hanya berisi data tersamarkan.
  router.post('/booking/lookup', async (req, res, next) => {
    try {
      const identifierType = String(req.body?.identifierType ?? '').trim();
      if (!['phone', 'nik', 'rm'].includes(identifierType)) {
        bad(res, 'Jenis identitas tidak valid.');
        return;
      }
      const rawIdentifier = String(req.body?.identifier ?? '').trim();
      const normalized =
        identifierType === 'phone'
          ? (normalizePhone(rawIdentifier) ?? '')
          : identifierType === 'nik'
            ? nikKey(rawIdentifier)
            : normalizeRmLookup(rawIdentifier);

      const validFormat =
        identifierType === 'phone'
          ? Boolean(normalized)
          : identifierType === 'nik'
            ? normalized.length === 16
            : normalized.length >= 6;
      if (!validFormat) {
        bad(res, 'Format identitas tidak valid.');
        return;
      }

      // Batasi per IP + identifier tanpa menyimpan identifier mentah di bucket.
      const now = Date.now();
      pruneBuckets(LOOKUP_WINDOW_MS);
      const bucket = bucketId(
        req,
        `booking-lookup:${identifierType}:${hashIdentifier(normalized)}`,
      );
      const ipBucket = bucketId(req, 'booking-lookup-ip');
      const hits = hitsWithin(bucket, LOOKUP_WINDOW_MS, now);
      const ipHits = hitsWithin(ipBucket, LOOKUP_WINDOW_MS, now);
      if (hits.length >= LOOKUP_MAX_ATTEMPTS || ipHits.length >= LOOKUP_IP_MAX_ATTEMPTS) {
        res.setHeader('Retry-After', String(Math.ceil(LOOKUP_WINDOW_MS / 1000)));
        res.status(429).json({
          error: {
            code: 'rate_limited',
            message: 'Terlalu banyak percobaan. Coba lagi nanti.',
          },
        });
        return;
      }
      hits.push(now);
      ipHits.push(now);
      buckets.set(bucket, hits);
      buckets.set(ipBucket, ipHits);

      const dob = String(req.body?.dateOfBirth ?? '').trim();
      // Tahap pertama selalu meminta tanggal lahir tanpa mengungkap apakah
      // identifier terdaftar; bentuk respons dan status sama untuk semua kasus.
      if (!dob) {
        res.json({ requiresDob: true });
        return;
      }
      if (!isPlausibleDob(dob)) {
        bad(res, 'Tanggal lahir tidak valid.');
        return;
      }

      const state = await readState();
      const patient = state.patients.find((row) => {
        if (identifierType === 'phone') return normalizePhone(row.phone) === normalized;
        if (identifierType === 'nik') return nikKey(row.nik) === normalized;
        return rmKey(row.rm) === rmKey(normalized);
      });

      const dobMatches = String(patient?.birthDate ?? '').slice(0, 10) === dob;
      if (!patient || !dobMatches) {
        res.status(404).json({ error: { code: 'lookup_failed', message: LOOKUP_FAILED } });
        return;
      }

      res.json({
        found: true,
        patient: {
          rm: maskRm(patient.rm),
          name: maskPublicName(patient.name),
          phone: maskPhone(patient.phone),
          birthDate: maskBirthDate(patient.birthDate),
          memberNo: patient.memberNo ? maskRm(patient.memberNo) : null,
        },
        token: signLookupToken(patient.rm, hashIdentifier(normalized)),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/public/bookings', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-booking', 8, 10 * 60 * 1000)) return;
      const body = req.body ?? {};
      if (String(body.website ?? '').trim()) {
        bad(res, 'Permintaan tidak valid.');
        return;
      }
      const name = String(body.name ?? '').trim();
      const normalizedPhone = normalizePhone(body.phone) ?? '';
      // Booking publik hanya untuk nomor WhatsApp Indonesia (+62).
      const phone = normalizedPhone.startsWith('+62') ? normalizedPhone : '';
      const category = String(body.category ?? 'Kulit');
      const date = String(body.date ?? '');
      const time = String(body.time ?? '');
      const tokenSupplied = Boolean(body.patientToken);
      const lookup = verifyLookupToken(body.patientToken);
      // Booking pasien lama wajib membawa token hasil verifikasi lookup. Token
      // kedaluwarsa/tidak sah gagal tertutup, bukan diperlakukan sebagai pasien baru.
      if (tokenSupplied && !lookup) {
        res.status(422).json({
          error: { code: 'lookup_expired', message: 'Sesi verifikasi berakhir. Cari ulang data pasien.' },
        });
        return;
      }
      if (!lookup && String(body.rm ?? '').trim()) {
        res.status(422).json({
          error: {
            code: 'verification_required',
            message: 'Verifikasi data pasien diperlukan. Cari ulang data pasien.',
          },
        });
        return;
      }
      const requestedRm = lookup?.rm ?? '';
      const lookupVerified = Boolean(lookup);
      if (!lookupVerified && (name.length < 3 || name.length > 120)) {
        bad(res, 'Nama minimal 3 karakter.');
        return;
      }
      if (!lookupVerified && !phone) {
        unprocessable(res, 'Nomor WhatsApp tidak valid. Gunakan format internasional.');
        return;
      }
      if (!VISIT_CATEGORIES.has(category)) {
        bad(res, 'Jenis kunjungan tidak valid.');
        return;
      }
      if (!isIsoDate(date) || !isClock(time)) {
        bad(res, 'Tanggal atau jam tidak valid.');
        return;
      }
      const concern = String(body.concern ?? '').trim();
      if (concern.length > MAX_CONCERN_CHARS) {
        bad(res, `Keluhan maksimal ${MAX_CONCERN_CHARS} karakter.`);
        return;
      }
      const dob = String(body.dob ?? '').trim();
      if (dob && !isIsoDate(dob)) {
        bad(res, 'Tanggal lahir tidak valid.');
        return;
      }
      const nik = nikKey(body.nik);
      if (String(body.nik ?? '').trim() && nik.length !== 16) {
        bad(res, 'NIK harus 16 digit.');
        return;
      }
      const prescription = body.prescription ?? null;
      const photoName = String(prescription?.photoName ?? '').trim();
      const rxDoctorName = String(prescription?.doctorName ?? '').trim();
      const rxNote = String(prescription?.note ?? '').trim();
      const rxPhoto = prescription?.photo;
      if (photoName.length > MAX_RX_NAME_CHARS || rxDoctorName.length > MAX_RX_NAME_CHARS) {
        bad(res, 'Nama pada resep terlalu panjang.');
        return;
      }
      if (rxNote.length > MAX_RX_NOTE_CHARS) {
        bad(res, `Catatan resep maksimal ${MAX_RX_NOTE_CHARS} karakter.`);
        return;
      }
      if (
        rxPhoto !== undefined &&
        (typeof rxPhoto !== 'string' ||
          rxPhoto.length > MAX_PHOTO_DATA_URL_CHARS ||
          !PHOTO_VALUE.test(rxPhoto))
      ) {
        bad(res, 'Format foto resep tidak valid.');
        return;
      }
      if (category === 'Resep' && (!photoName || !rxPhoto)) {
        bad(res, 'Foto resep wajib diisi.');
        return;
      }

      const state = await readState();
      const settings = settingsOf(state);
      const clock = clinicClockOf(settings);
      if (date < clock.date) {
        bad(res, 'Tanggal yang dipilih sudah lewat.');
        return;
      }
      const maxDate = new Date(`${clock.date}T00:00:00Z`);
      maxDate.setUTCDate(maxDate.getUTCDate() + 6);
      const latestDate = maxDate.toISOString().slice(0, 10);
      if (date > latestDate) {
        bad(res, 'Tanggal di luar rentang booking yang tersedia.');
        return;
      }
      const handledByInput = String(body.handledBy ?? '') === 'therapist' ? 'therapist' : 'doctor';
      const availability = availabilityOf(state, date, category, handledByInput);
      const slot = availability.slots.find((row) => row.time === time);
      const holidays = Array.isArray(settings.holidays) ? settings.holidays : [];
      if (availability.closed || holidays.includes(date)) {
        bad(res, 'Praktik tutup pada tanggal tersebut.');
        return;
      }
      if (availability.consultationClosed && category !== 'Resep') {
        res.status(422).json({
          error: {
            code: 'consultation_closed',
            message: 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.',
          },
        });
        return;
      }
      if (!slot || slot.state === 'past') {
        res.status(422).json({
          error: {
            code: 'outside_consultation_hours',
            message:
              category === 'Resep'
                ? 'Jam yang dipilih sudah lewat atau di luar jam praktik.'
                : 'Jam yang dipilih di luar jam konsultasi dokter atau sudah lewat.',
          },
        });
        return;
      }
      if (slot.state === 'booked') {
        res.status(409).json({
          error: {
            code: 'slot_full',
            message: 'Kuota pasien pada slot ini sudah penuh.',
          },
        });
        return;
      }

      const isTherapistBooking = handledByInput === 'therapist';
      // Layanan terapis tidak membuat data pasien/No. RM, termasuk booking online.
      const skipPatient = (category === 'Resep' && body.skipPatient === true) || isTherapistBooking;
      const existingByPhone = skipPatient
        ? null
        : (state.patients
            .filter((patient) => phone.length >= 6 && normalizePhone(patient.phone) === phone)
            .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ??
          null);
      const requested = requestedRm
        ? state.patients.find((patient) => patient.rm === requestedRm)
        : null;
      let therapistMemberNo = '';
      if (isTherapistBooking) {
        const existingMember = state.patients
          .filter((patient) => phone.length >= 6 && normalizePhone(patient.phone) === phone)
          .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0];
        const priorMember = [...state.bookings].reverse().find((row) => {
          if (row?.handledBy !== 'therapist' || !row.memberNo) return false;
          if (phone.length >= 6 && normalizePhone(row.phone) === phone) return true;
          return nik.length >= 6 && nikKey(row.nik) === nik;
        });
        therapistMemberNo =
          existingMember?.memberNo ??
          priorMember?.memberNo ??
          nextMemberNo(
            state.patients,
            (state.bookings ?? []).map((row) => row?.memberNo).filter(Boolean),
          );
      }
      if (!skipPatient && lookupVerified && !requested) {
        res.status(409).json({
          error: { code: 'patient_not_found', message: 'Data pasien tidak ditemukan.' },
        });
        return;
      }
      const normalizeName = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (
        !skipPatient &&
        !lookupVerified &&
        existingByPhone &&
        normalizePhone(requested?.phone) !== phone &&
        normalizeName(existingByPhone.name) !== normalizeName(name)
      ) {
        res.status(409).json({
          error: {
            code: 'phone_mismatch',
            message: 'Nomor WhatsApp sudah terdaftar. Isi No. RM atau gunakan nomor lain.',
          },
        });
        return;
      }
      let patient = null;
      if (!skipPatient) {
        patient =
          (requested && (lookupVerified || normalizePhone(requested.phone) === phone) ? requested : null) ??
          existingByPhone ?? {
            rm: nextRm(state.patients),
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
          patient.memberNo = nextMemberNo(
            state.patients,
            (state.bookings ?? []).map((row) => row?.memberNo).filter(Boolean),
          );
        }
      }

      const booking = {
        code: nextQueueCode(state.bookings, category, date),
        publicId: uniqueTicketId(state.bookings),
        rm: isTherapistBooking ? undefined : patient?.rm,
        ...(therapistMemberNo ? { memberNo: therapistMemberNo } : {}),
        name: patient?.name || name,
        phone: normalizePhone(patient?.phone) || phone,
        category,
        time,
        status: 'Booked',
        day: dayOf(date),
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
              photo: typeof rxPhoto === 'string' ? rxPhoto : undefined,
            }
          : undefined,
      };
      state.bookings.push(booking);
      await store.put(state);
      res.status(201).json({
        booking,
        patient: patient
          ? { rm: patient.rm, name: patient.name, memberNo: patient.memberNo ?? null }
          : null,
      });
    } catch (error) {
      next(error);
    }
  });

  // Ping ringan: tanpa database, tanpa sesi, untuk cek konektivitas/preloader.
  router.get('/ping', (_req, res) => {
    res.json({ ok: true });
  });

  // ── LAN Chat (desktop app saja; data tersimpan lokal, tanpa Cloudflare) ──
  const chatIdentity = (req) => {
    if (!req.staff || !chat) return null;
    chat.setIdentity(req.staff);
    return req.staff;
  };
  router.get('/chat/contacts', authGate, mustChangePasswordGate, (req, res) => {
    if (!chat) {
      res.status(503).json({ error: { code: 'chat_unavailable', message: 'Chat LAN tidak tersedia.' } });
      return;
    }
    const staff = chatIdentity(req);
    res.json({
      self: { staffId: staff.staffId, staffName: staff.name, role: staff.role },
      online: chat.contacts(staff.staffId),
      ports: chat.getPorts(),
    });
  });
  router.get('/chat/messages', authGate, mustChangePasswordGate, (req, res) => {
    if (!chat) {
      res.status(503).json({ error: { code: 'chat_unavailable', message: 'Chat LAN tidak tersedia.' } });
      return;
    }
    const staff = chatIdentity(req);
    const withStaffId = String(req.query?.with ?? '').trim();
    if (!withStaffId) {
      res.status(400).json({ error: { code: 'invalid_request', message: 'with wajib diisi.' } });
      return;
    }
    res.json({ items: chat.history(staff.staffId, withStaffId) });
  });
  router.post('/chat/send', authGate, mustChangePasswordGate, async (req, res, next) => {
    if (!chat) {
      res.status(503).json({ error: { code: 'chat_unavailable', message: 'Chat LAN tidak tersedia.' } });
      return;
    }
    try {
      const staff = chatIdentity(req);
      const message = await chat.sendMessage(staff, {
        toStaffId: req.body?.toStaffId,
        toName: req.body?.toName,
        text: req.body?.text,
      });
      res.status(201).json({ message });
    } catch (error) {
      if (['text_required', 'recipient_required'].includes(error?.message)) {
        res.status(400).json({ error: { code: 'invalid_request', message: 'Pesan tidak valid.' } });
        return;
      }
      next(error);
    }
  });
  router.post('/chat/read', authGate, mustChangePasswordGate, (req, res) => {
    if (!chat) {
      res.json({ ok: true });
      return;
    }
    const staff = chatIdentity(req);
    const fromStaffId = String(req.body?.fromStaffId ?? '').trim();
    if (fromStaffId) chat.markRead(staff.staffId, fromStaffId);
    res.json({ ok: true });
  });
  router.get('/chat/unread', authGate, mustChangePasswordGate, (req, res) => {
    if (!chat) {
      res.json({ items: [] });
      return;
    }
    const staff = chatIdentity(req);
    res.json({ items: chat.unread(staff.staffId) });
  });

  router.get('/state', authGate, mustChangePasswordGate, async (req, res, next) => {
    try {
      const data = await store.get();
      if (req.display) {
        res.json({ version: data.version, state: publicDisplayStateOf(normalize(data.state)) });
        return;
      }
      res.json({ ...data, state: stateForRole(normalize(data.state), req.staff.role) });
    } catch (error) {
      next(error);
    }
  });

  // Sinkronisasi delta hemat data: bila versi tidak berubah, cukup balas
  // { version, changed: {} } tanpa mengirim ulang seluruh state.
  router.get('/sync', authGate, mustChangePasswordGate, async (req, res, next) => {
    try {
      const since = Number(req.query?.since ?? NaN);
      const data = await store.get();
      if (Number.isFinite(since) && since >= data.version) {
        res.json({ version: data.version, changed: {} });
        return;
      }
      const state = normalize(data.state);
      const scoped = req.display
        ? publicDisplayStateOf(state)
        : stateForRole(state, req.staff.role);
      res.json({ version: data.version, changed: scoped });
    } catch (error) {
      next(error);
    }
  });

  // Server-Sent Events: didukung staf (cookie sesi) maupun layar antrean
  // (cookie display). Proxy tunnel harus meneruskan stream tanpa buffering;
  // header X-Accel-Buffering mematikan buffer pada nginx. Bila SSE terputus,
  // klien tetap menyinkronkan state lewat polling sebagai cadangan.
  // EventSource tidak bisa mengirim header Authorization/Device. Aplikasi
  // desktop mengirim token + Device ID lewat query; hanya dari loopback.
  const bearerFromQuery = (req, res, next) => {
    try {
      if (req.staff || String(req.headers.authorization ?? '').trim()) return next();
      const token = String(req.query?.token ?? '').trim();
      if (!token || token.length > 4096) return next();
      const remote = String(req.ip ?? req.socket?.remoteAddress ?? '');
      if (!/^(::1$|::ffff:127\.|127\.)/.test(remote)) return next();
      req.headers.authorization = `Bearer ${token}`;
      const device = String(req.query?.device ?? '').trim();
      if (device) req.headers[DEVICE_HEADER] = device;
      next();
    } catch (error) {
      next(error);
    }
  };

  router.get('/events', bearerFromQuery, authGate, mustChangePasswordGate, async (req, res, next) => {
    try {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('retry: 2000\n\n');
      const client = { res, display: !!req.display };
      sseClients.add(client);

      const data = await store.get();
      res.write(`event: hello\ndata: ${JSON.stringify({ version: data.version })}\n\n`);

      const heartbeat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
        }
      }, 25_000);

      req.on('close', () => {
        clearInterval(heartbeat);
        sseClients.delete(client);
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/bootstrap', authGate, mustChangePasswordGate, allow('register', 'dokter', 'apoteker', 'terapis', 'superadmin'), async (req, res, next) => {
    try {
      const data = await store.get();
      res.json({ version: data.version, state: stateForRole(normalize(data.state), req.staff.role) });
    } catch (error) {
      next(error);
    }
  });

  router.put('/state', authGate, mustChangePasswordGate, async (req, res, next) => {
    try {
      if (req.display || req.staff?.role !== 'superadmin') {
        forbidden(res);
        return;
      }
      const nextState = normalize(req.body?.state);
      const current = await readState();
      // Snapshot klien tidak menyertakan dataRevision. Tanpa ini migrateState
      // menganggap state lama dan mereset seluruh data, termasuk password admin.
      if (current.dataRevision !== undefined) nextState.dataRevision = current.dataRevision;
      const previous = new Map(current.staff.map((member) => [member.id, member]));
      nextState.staff = (nextState.staff ?? []).map((member) => {
        const before = previous.get(member.id);
        const target = { ...before, ...member };
        if (before?.passwordHash) {
          // Hash yang sudah tersimpan dipertahankan agar sinkronisasi state tidak
          // dianggap perubahan password (yang akan mencabut sesi staf).
          target.passwordHash = before.passwordHash;
        } else if (member.password) {
          target.passwordHash = hashPassword(member.password);
        } else if (before?.password) {
          target.passwordHash = hashPassword(before.password);
        }
        if (before) target.mustChangePassword = before.mustChangePassword;
        delete target.password;
        return target;
      });
      const nextById = new Map(nextState.staff.map((member) => [member.id, member]));
      for (const [id, before] of previous) {
        const after = nextById.get(id);
        if (
          !after ||
          after.active === false ||
          after.passwordHash !== before.passwordHash ||
          after.role !== before.role
        ) {
          // Penurunan peran juga harus memutus sesi lama: sesi menyimpan peran
          // saat login, jadi tanpa ini Super Admin yang diturunkan tetap punya
          // akses penuh sampai sesi kedaluwarsa.
          auth.revokeStaff(id);
        }
      }
      const data = await store.put(nextState);
      broadcast({ version: data.version, kind: 'state' });
      res.json({ version: data.version });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  const integrationKey = (scope) => async (req, res, next) => {
    try {
      const header = String(req.headers.authorization ?? '');
      const raw = String(
        req.headers['x-api-key'] ?? (header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''),
      ).trim();
      if (!raw) return unauth(res);
      if (!keys) return forbidden(res);
      const meta = await keys.verify(raw);
      if (!meta) return unauth(res);
      if (!Array.isArray(meta.scopes) || !meta.scopes.includes(scope)) return forbidden(res);
      req.apiKey = meta;
      next();
    } catch (error) {
      next(error);
    }
  };

  router.get('/integration/bookings', integrationKey('bookings:read'), async (req, res, next) => {
    try {
      const date = req.query.date ? String(req.query.date) : '';
      if (date && !isIsoDate(date)) {
        bad(res, 'date harus YYYY-MM-DD');
        return;
      }
      const items = (await readState()).bookings
        .filter((booking) => !date || booking.date === date)
        .map(({ code, date: bookingDate, time, status, category }) => ({
          code,
          date: bookingDate,
          time,
          status,
          category,
        }));
      res.json({ items, total: items.length });
    } catch (error) {
      next(error);
    }
  });

  router.get('/integration/availability', integrationKey('availability:read'), async (req, res, next) => {
    try {
      const date = String(req.query.date ?? '');
      if (!isIsoDate(date)) {
        bad(res, 'date harus YYYY-MM-DD');
        return;
      }
      res.json(availabilityOf(await readState(), date));
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const { staffId = '', username = '', password = '' } = req.body ?? {};
      if (req.body?.rememberMe !== undefined && typeof req.body.rememberMe !== 'boolean') {
        bad(res, 'rememberMe harus boolean.');
        return;
      }
      // Default Ingat saya aktif: sesi staf (khususnya terapis) bertahan di perangkat.
      const rememberMe = req.body?.rememberMe !== false;
      const identifier = String(staffId || username).trim();
      const id = identifier.toUpperCase();
      if (loginBlocked(req, res, id)) return;
      const state = await readState();
      const lower = identifier.toLowerCase();
      // Login menerima Username atau Staff ID dalam satu kolom.
      const member =
        (lower
          ? state.staff.find(
              (row) => String(row.username ?? '').trim().toLowerCase() === lower,
            )
          : undefined) ?? state.staff.find((row) => String(row.id).toUpperCase() === id);
      if (!member) {
        noteLoginFailure(req, id);
        res.status(401).json({ ok: false, code: 'invalid-id' });
        return;
      }
      const resolvedKey = String(member.id).toUpperCase();
      if (!member.active) {
        res.status(403).json({ ok: false, code: 'inactive' });
        return;
      }
      void resolvedKey;
      const check = verifyPassword(password, member);
      if (!check.ok) {
        noteLoginFailure(req, resolvedKey);
        res.status(401).json({ ok: false, code: 'invalid-id' });
        return;
      }
      if (check.legacy) {
        await apply((draft) => {
          const target = draft.staff.find((row) => row.id === member.id);
          if (!target) return;
          target.passwordHash = hashPassword(password);
          delete target.password;
        });
      }
      const sessionTtl = !rememberMe
        ? 12 * 60 * 60 * 1000
        : member.role === 'terapis'
          ? 90 * 24 * 60 * 60 * 1000
          : 30 * 24 * 60 * 60 * 1000;
      const token = auth.create(member, sessionTtl);
      res.locals.auditActor = member;
      res.locals.auditDetail = `Staff ID ${member.id} · ${clientSummary(req)}`;
      res.setHeader('Set-Cookie', [
        auth.cookie(token, req, sessionTtl),
        auth.refreshCookie(auth.createRefresh(member, rememberMe, sessionTtl), req, rememberMe, sessionTtl),
      ]);
      const desktopToken =
        String(req.headers[APP_HEADER] ?? '').trim().toLowerCase() === 'tauri-desktop' &&
        String(req.headers[DEVICE_HEADER] ?? '').trim().length >= 16
          ? auth.create(member, 12 * 60 * 60 * 1000, {
              device: deviceKeyOf(String(req.headers[DEVICE_HEADER] ?? '').trim()),
            })
          : null;
      res.json({
        ok: true,
        id: member.id,
        uuid: member.uuid ?? null,
        name: member.name,
        role: member.role,
        avatarUrl: member.avatarUrl ?? null,
        mustChangePassword: needsOnboarding(member),
        ...(desktopToken ? { desktopToken } : {}),
      });
    } catch (error) {
      next(error);
    }
  });

  // Perbarui sesi tanpa meminta login ulang. Dipakai apiFetch saat menerima
  // 401, termasuk setelah dev server restart (sesi in-memory hilang).
  router.post('/auth/refresh', async (req, res, next) => {
    try {
      if (limited(req, res, 'auth-refresh', 60, 15 * 60 * 1000)) return;
      const data = auth.verifyRefresh(req);
      if (!data) {
        res.status(401).json({ ok: false });
        return;
      }
      const state = await readState();
      const member = state.staff.find((row) => String(row.id) === String(data.sub));
      if (
        !member ||
        !member.active ||
        auth.refreshVersion(member) !== data.pv ||
        data.role !== member.role
      ) {
        res.status(401).json({ ok: false });
        return;
      }
      const remember = data.remember !== false;
      const sessionTtl = Number.isFinite(Number(data.ttl))
        ? Number(data.ttl)
        : remember
          ? member.role === 'terapis'
            ? 90 * 24 * 60 * 60 * 1000
            : 30 * 24 * 60 * 60 * 1000
          : 12 * 60 * 60 * 1000;
      const token = auth.create(member, sessionTtl);
      res.setHeader('Set-Cookie', [
        auth.cookie(token, req, sessionTtl),
        auth.refreshCookie(auth.createRefresh(member, remember, sessionTtl), req, remember, sessionTtl),
      ]);
      res.json({
        ok: true,
        id: member.id,
        uuid: member.uuid ?? null,
        name: member.name,
        role: member.role,
        avatarUrl: member.avatarUrl ?? null,
        mustChangePassword: needsOnboarding(member),
      });
    } catch (error) {
      next(error);
    }
  });

  // Aplikasi desktop: setelah staf login di browser, server menerbitkan token
  // sesi (Bearer) untuk diteruskan lewat deep link `dermave://auth?token=...`.
  // Token ini terpisah dari cookie browser dan bebas dari batasan WebView2.
  router.post('/auth/desktop-token', authGate, async (req, res, next) => {
    try {
      if (limited(req, res, 'auth-desktop-token', 20, 15 * 60 * 1000)) return;
      const state = await readState();
      const member = state.staff.find((row) => row.id === req.staff.staffId);
      if (!member || member.active === false) {
        unauth(res);
        return;
      }
      if (needsOnboarding(member)) {
        res.status(403).json({
          error: {
            code: 'must_change_password',
            message: 'Wajib mengganti password sebelum melanjutkan.',
          },
        });
        return;
      }
      // Sidik perangkat wajib: token hanya sah dipakai dengan Device ID yang
      // sama (header X-Derma-Device). Handoff selalu berumur pendek: 12 jam.
      const device = String(req.headers[DEVICE_HEADER] ?? '').trim();
      if (!device || device.length < 16 || device.length > 128) {
        bad(res, 'Header X-Derma-Device wajib diisi.');
        return;
      }
      const ttl = 12 * 60 * 60 * 1000;
      const token = auth.create(member, ttl, { device: deviceKeyOf(device) });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, token, role: member.role, expiresIn: ttl / 1000 });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/logout', (req, res) => {
    res.locals.auditActor = auth.get(req) ?? null;
    res.locals.auditDetail = `Keluar dari workspace · ${clientSummary(req)}`;
    auth.destroy(req);
    res.setHeader('Set-Cookie', [auth.clearCookie(req), auth.clearRefreshCookie(req)]);
    res.json({ ok: true });
  });

  // ── Foto resep: unggah ke Cloudflare R2 (auto-WebP) & media internal ─────
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  });

  const receiveResepFile = (req, res, next) => {
    upload.single('file')(req, res, (error) => {
      if (!error) {
        next();
        return;
      }
      if (error.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: { code: 'image_too_large', message: 'Ukuran foto melebihi batas 10 MB.' },
        });
        return;
      }
      res.status(400).json({
        error: { code: 'invalid_upload', message: 'Foto gagal diproses. Coba pilih ulang.' },
      });
    });
  };

  router.post(
    '/upload/resep',
    (req, res, next) => {
      if (limited(req, res, 'upload-resep', 12, 15 * 60 * 1000)) return;
      next();
    },
    receiveResepFile,
    async (req, res, next) => {
    try {
      if (!r2Configured()) {
        res.status(503).json({
          error: {
            code: 'upload_not_configured',
            message: 'Penyimpanan foto resep belum dikonfigurasi di server.',
          },
        });
        return;
      }
      const file = req.file;
      if (!file?.buffer?.length) {
        res.status(400).json({
          error: { code: 'file_required', message: 'Pilih foto resep yang akan diunggah.' },
        });
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        res.status(413).json({
          error: { code: 'image_too_large', message: 'Ukuran foto melebihi batas 10 MB.' },
        });
        return;
      }
      // Verifikasi tipe asli dari isi file, bukan sekadar MIME/ekstensi klien.
      const processed = await processImage(file.buffer, { width: 1600, quality: 84 });
      if (!processed.ok) {
        res.status(415).json({
          error: { code: 'invalid_image', message: processed.message },
        });
        return;
      }
      const webp = processed.buffer;
      const filename = `${Date.now()}-${randomBytes(6).toString('hex')}.webp`;
      const key = `resep/${filename}`;
      const uploaded = await uploadR2Object(key, webp, 'image/webp');
      if (!uploaded.ok) {
        const detail = {
          code: uploaded.code,
          message: uploaded.message,
          ...(uploaded.developerMessage ? { developerMessage: uploaded.developerMessage } : {}),
          ...(uploaded.cloudflareStatus !== undefined
            ? {
                cloudflareStatus: uploaded.cloudflareStatus,
                cloudflareCode: uploaded.cloudflareCode,
                cloudflareMessage: uploaded.cloudflareMessage,
              }
            : {}),
        };
        res.status(uploaded.code === 'upload_not_configured' ? 503 : 502).json({ error: detail });
        return;
      }
      res.status(201).json({ url: `/api/media/${key}`, filename, mime: 'image/webp' });
    } catch (error) {
      next(error);
    }
    },
  );

  // Tiket publik: ID tiket (publicId) adalah token akses yang dibawa pasien.
  router.get('/pdf/ticket/:ticketId', async (req, res, next) => {
    try {
      if (!requirePdfService(res)) return;
      if (limited(req, res, 'pdf-ticket', 30, 15 * 60 * 1000)) return;
      let id = String(req.params.ticketId ?? '').trim();
      try {
        id = decodeURIComponent(id);
      } catch {
        // Biarkan nilai mentah; pencocokan di bawah akan menolak bila tidak cocok.
      }
      const wanted = id.toUpperCase();
      if (!wanted || wanted.length > 60) {
        res.status(404).json({ error: { code: 'not_found', message: 'Tiket tidak ditemukan.' } });
        return;
      }
      const state = await readState();
      // Hanya publicId acak yang boleh dipakai; kode antrean berurutan ditolak.
      const booking = state.bookings.find(
        (row) => String(row.publicId ?? '').toUpperCase() === wanted,
      );
      if (!booking) {
        res.status(404).json({ error: { code: 'not_found', message: 'Tiket tidak ditemukan.' } });
        return;
      }
      const base = requestOrigin(req);
      const rescheduleUrl = `${base}/booking/reschedule?ticket=${encodeURIComponent(
        booking.publicId,
      )}`;
      const qrPayload = [
        `TVS|${CLINIC.name}`,
        `KODE|${booking.code}`,
        `RM|${booking.rm ?? '-'}`,
        `NAMA|${booking.name}`,
        `HP|${booking.phone}`,
        `JADWAL|${booking.date ?? ''} ${booking.time}`,
        `DOKTER|${DOCTOR.name}`,
      ].join('\n');
      const qrSvg = (await QRCode.toString(qrPayload, {
        type: 'svg',
        margin: 1,
        width: 420,
        errorCorrectionLevel: 'Q',
        color: { dark: '#1F1D1A', light: '#FFFFFF' },
      })).replace(/^<\?xml[^>]*\?>\s*/i, '');
      const html = buildTicketDocumentHtml(booking, qrSvg, rescheduleUrl);
      const result = await pdf.renderPdf(html, { title: `Tiket ${booking.code}` });
      sendPdfResponse(res, result.bytes, `Tiket-${booking.publicId}.pdf`);
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.use((req, res, next) => {
    // /auth/me menangani tamu tanpa sesi sendiri (200 { staff: null }) agar
    // halaman login tidak menghasilkan 401 di konsol.
    if (req.method === 'GET' && String(req.path ?? '') === '/auth/me') {
      next();
      return;
    }
    return authGate(req, res, (error) => {
      if (error) {
        next(error);
        return;
      }
      mustChangePasswordGate(req, res, next);
    });
  });

  // Foto profil staf (opsional) diunggah ke R2 prefix `avatars/` sebagai WebP.
  router.post(
    '/upload/avatar',
    (req, res, next) => {
      if (limited(req, res, 'upload-avatar', 12, 15 * 60 * 1000)) return;
      next();
    },
    receiveResepFile,
    async (req, res, next) => {
      try {
        if (!req.staff) return unauth(res);
        if (!r2Configured()) {
          res.status(503).json({
            error: {
              code: 'upload_not_configured',
              message: 'Penyimpanan foto belum dikonfigurasi di server.',
            },
          });
          return;
        }
        const file = req.file;
        if (!file?.buffer?.length) {
          res.status(400).json({
            error: { code: 'file_required', message: 'Pilih foto profil yang akan diunggah.' },
          });
          return;
        }
        const processed = await processImage(file.buffer, {
          width: 512,
          height: 512,
          fit: 'cover',
          quality: 82,
        });
        if (!processed.ok) {
          res.status(415).json({
            error: { code: 'invalid_image', message: processed.message },
          });
          return;
        }
        const webp = processed.buffer;
        const filename = `${Date.now()}-${randomBytes(6).toString('hex')}.webp`;
        const uploaded = await uploadR2Object(`avatars/${filename}`, webp, 'image/webp');
        if (!uploaded.ok) {
          res.status(uploaded.code === 'upload_not_configured' ? 503 : 502).json({
            error: {
              code: uploaded.code,
              message: uploaded.message,
              ...(uploaded.developerMessage ? { developerMessage: uploaded.developerMessage } : {}),
            },
          });
          return;
        }
        res.status(201).json({ url: `/api/media/avatars/${filename}`, filename, mime: 'image/webp' });
      } catch (error) {
        next(error);
      }
    },
  );

  // Arsip foto resep dari R2, ditautkan ke data pasien/kunjungan bila ada.
  router.get('/recipe-photos', allow('apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      if (!r2Configured()) {
        res.status(503).json({
          error: {
            code: 'upload_not_configured',
            message: 'Penyimpanan foto resep belum dikonfigurasi di server.',
          },
        });
        return;
      }
      const listed = await listR2Objects('resep/');
      if (!listed.ok) {
        res.status(listed.code === 'upload_not_configured' ? 503 : 502).json({
          error: { code: listed.code, message: listed.message },
        });
        return;
      }
      const state = await readState();
      const items = listed.items
        .filter((item) => /^resep\/[A-Za-z0-9-]+\.webp$/.test(item.key))
        .map((item) => {
          const url = `/api/media/${item.key}`;
          const filename = item.key.slice('resep/'.length);
          const booking = state.bookings.find((row) => {
            const photo = String(row.prescription?.photo ?? '');
            return photo === url || photo.includes(filename);
          });
          const rx = booking
            ? state.prescriptions.find((row) => row.code === booking.code)
            : undefined;
          const paid = booking
            ? state.invoices.find((row) => row.code === booking.code && row.status === 'Paid')
            : undefined;
          const dispensed = Boolean(
            booking && (booking.status === 'Completed' || rx?.status === 'Completed' || paid),
          );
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
      res.json({ items });
    } catch (error) {
      next(error);
    }
  });

  // Media internal (foto resep & avatar) hanya bisa dibaca staf yang sudah login.
  router.get('/media/*key', async (req, res, next) => {
    try {
      if (!req.staff) return unauth(res);
      if (limited(req, res, 'media-read', 600, 15 * 60 * 1000)) return;
      const raw = Array.isArray(req.params.key)
        ? req.params.key.join('/')
        : String(req.params.key ?? '');
      let key = raw;
      try {
        key = decodeURIComponent(raw);
      } catch {
        // Biarkan key mentah; validasi regex di bawah akan menolaknya.
      }
      if (!/^(resep|avatars)\/[A-Za-z0-9-]+\.webp$/.test(key)) {
        res.status(404).json({ error: { code: 'not_found', message: 'Foto tidak ditemukan.' } });
        return;
      }
      const object = await getR2Object(key);
      if (!object.ok) {
        const detail = {
          code: object.code,
          message: object.message,
          ...(object.developerMessage ? { developerMessage: object.developerMessage } : {}),
          ...(object.cloudflareStatus !== undefined
            ? {
                cloudflareStatus: object.cloudflareStatus,
                cloudflareCode: object.cloudflareCode,
                cloudflareMessage: object.cloudflareMessage,
              }
            : {}),
        };
        res.status(object.code === 'not_found' ? 404 : 502).json({ error: detail });
        return;
      }
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Content-Type', object.contentType || 'image/webp');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(object.body);
    } catch (error) {
      next(error);
    }
  });

  // Hapus foto R2 secara langsung saat pengguna menghapus gambar terunggah.
  router.delete('/media/*key', async (req, res, next) => {
    try {
      if (!req.staff) return unauth(res);
      const raw = Array.isArray(req.params.key)
        ? req.params.key.join('/')
        : String(req.params.key ?? '');
      let key = raw;
      try {
        key = decodeURIComponent(raw);
      } catch {
        // Validasi regex di bawah menolak nilai mentah yang tidak valid.
      }
      if (!/^(resep|avatars)\/[A-Za-z0-9-]+\.webp$/.test(key)) {
        res.status(404).json({ error: { code: 'not_found', message: 'Foto tidak ditemukan.' } });
        return;
      }
      const role = String(req.staff.role ?? '').toLowerCase();
      const isAdmin = role === 'superadmin';
      if (key.startsWith('resep/') && !isAdmin && role !== 'apoteker') {
        forbidden(res);
        return;
      }
      const deleted = await deleteR2Object(key);
      if (!deleted.ok) {
        const detail = {
          code: deleted.code,
          message: deleted.message,
          ...(deleted.developerMessage ? { developerMessage: deleted.developerMessage } : {}),
        };
        res.status(deleted.code === 'upload_not_configured' ? 503 : 502).json({ error: detail });
        return;
      }
      const url = `/api/media/${key}`;
      await apply((draft) => {
        if (key.startsWith('avatars/')) {
          for (const member of draft.staff ?? []) {
            if (member.avatarUrl === url) delete member.avatarUrl;
          }
        } else {
          for (const booking of draft.bookings ?? []) {
            if (booking.prescription?.photo === url) {
              delete booking.prescription.photo;
              delete booking.prescription.photoName;
            }
          }
        }
      });
      res.locals.auditDetail = `Hapus media ${key}`;
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  /** Sumber data tunggal nota: dipakai front desk dan apoteker. */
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
    const invoiceNo =
      String(payment?.invoiceNo ?? invoice?.invoiceNo ?? payment?.id ?? invoice?.id ?? '').trim() ||
      '—';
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
    const patient = booking?.rm
      ? (state.patients ?? []).find((row) => row.rm === booking.rm)
      : undefined;
    const handledBy = booking?.handledBy === 'therapist' ? 'therapist' : 'doctor';
    const memberNo = patient?.memberNo ?? booking?.memberNo;
    return {
      invoiceNo,
      ref:
        String(
          payment?.gatewayInvoiceNo?.trim() || invoice?.invoiceNo?.trim() || invoiceNo,
        ).trim() || invoiceNo,
      patient:
        String(payment?.patient ?? invoice?.patient ?? '—').trim() || '—',
      rm: booking?.rm,
      identifierLabel: handledBy === 'therapist' ? 'ID Member' : 'No. RM',
      identifier:
        handledBy === 'therapist'
          ? memberNo || booking?.rm || invoice?.invoiceNo || '—'
          : booking?.rm || memberNo || '—',
      doctor: DOCTOR.name,
      code: code || '—',
      method:
        String(invoice?.method ?? '').trim() ||
        (payment ? paymentMethodLabel(payment.method) : '') ||
        '—',
      paidAt: invoice?.paidAt ?? payment?.paidAt ?? null,
      items,
      subtotal,
      discount,
      discountType: invoice?.discountType ?? 'percent',
      discountValue:
        invoice?.discountValue ??
        (invoice?.discountType === 'nominal'
          ? discount
          : invoice?.discountPercent ?? 0),
      discountAmount: discount,
      total,
      tendered: Number.isFinite(Number(invoice?.tendered)) ? Number(invoice.tendered) : total,
      cashier: String(cashier ?? 'Kasir').trim() || 'Kasir',
      edcReference: String(invoice?.edcReference ?? '').trim() || undefined,
      sip: state.settings?.sip,
    };
  };

  const sendNotaPdf = async (req, res, next, cashierFallback) => {
    if (!requirePdfService(res)) return;
    let id = String(req.params.invoiceId ?? '').trim();
    try {
      id = decodeURIComponent(id);
    } catch {
      // Nilai mentah akan ditolak saat pencarian.
    }
    const state = await readState();
    const wanted = id.toUpperCase();
    const upper = (value) => String(value ?? '').trim().toUpperCase();
    const invoices = Array.isArray(state.invoices) ? state.invoices : [];
    const invoice =
      invoices.find((row) => upper(row.id) === wanted) ??
      invoices.find((row) => upper(row.invoiceNo) === wanted) ??
      null;
    if (!invoice) {
      res.status(404).json({ error: { code: 'not_found', message: 'Invoice tidak ditemukan.' } });
      return;
    }
    if (invoice.status !== 'Paid') {
      res.status(409).json({
        error: { code: 'not_paid', message: 'Nota hanya tersedia untuk invoice yang sudah lunas.' },
      });
      return;
    }
    const data = buildNotaData({
      invoice,
      state,
      cashier: invoice.cashier || cashierFallback || 'Kasir',
    });
    const html = buildReceiptDocumentHtml(data);
    const result = await pdf.renderPdf(html, { title: `Nota ${data.invoiceNo}` });
    sendPdfResponse(res, result.bytes, `Nota-${data.invoiceNo}.pdf`);
  };

  router.post(
    '/invoices/:id/receipt-link',
    allow('apoteker', 'register', 'superadmin'),
    async (req, res, next) => {
      try {
        const id = decodeURIComponent(String(req.params.id ?? '').trim());
        const state = await readState();
        const wanted = id.toUpperCase();
        const upper = (value) => String(value ?? '').trim().toUpperCase();
        const invoices = Array.isArray(state.invoices) ? state.invoices : [];
        const invoice =
          invoices.find((row) => upper(row.id) === wanted) ??
          invoices.find((row) => upper(row.invoiceNo) === wanted) ??
          null;
        if (!invoice) {
          res.status(404).json({ error: { code: 'not_found', message: 'Invoice tidak ditemukan.' } });
          return;
        }
        if (invoice.status !== 'Paid') {
          res.status(409).json({
            error: { code: 'not_paid', message: 'Nota hanya tersedia untuk invoice yang sudah lunas.' },
          });
          return;
        }
        const canonical = String(invoice.id ?? id);
        const exp = Date.now() + PDF_LINK_TTL_MS;
        const token = signPdfLink(canonical, exp);
        res.json({
          url: `/api/pdf/nota-link/${encodeURIComponent(canonical)}?exp=${exp}&token=${encodeURIComponent(token)}`,
          expiresAt: new Date(exp).toISOString(),
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/pdf/nota-link/:invoiceId', async (req, res, next) => {
    try {
      const rawId = String(req.params.invoiceId ?? '').trim();
      let decoded = rawId;
      try {
        decoded = decodeURIComponent(rawId);
      } catch {
        // Nilai mentah akan ditolak saat pencarian.
      }
      if (!verifyPdfLink(decoded, req.query.exp, req.query.token)) {
        res.status(403).json({ error: { code: 'invalid_link', message: 'Tautan nota tidak valid atau kedaluwarsa.' } });
        return;
      }
      await sendNotaPdf(req, res, next, 'Kasir');
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.get('/pdf/nota/:invoiceId', allow('apoteker', 'register', 'superadmin'), async (req, res, next) => {
    try {
      await sendNotaPdf(req, res, next, req.staff?.name || 'Kasir');
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      console.error('[pdf/nota] gagal membuat nota', {
        invoiceId: req.params?.invoiceId,
        message: error?.message,
        code: error?.code,
        stack: error?.stack,
      });
      if (!res.headersSent) {
        res.status(500).json({
          error: {
            code: 'pdf_render_failed',
            message: 'Nota PDF gagal dibuat di server.',
          },
        });
        return;
      }
      next(error);
    }
  });

  router.get('/pdf/kartu-stok/:name', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePdfService(res)) return;
      let name = String(req.params.name ?? '').trim();
      try {
        name = decodeURIComponent(name);
      } catch {
        // Nilai mentah dipakai apa adanya.
      }
      const state = await readState();
      const stockItem = (state.stock ?? []).find((row) => row.name === name);
      const catalogItem = (state.catalog ?? []).find((row) => row.name === name);
      if (!stockItem && !catalogItem) {
        res.status(404).json({ error: { code: 'not_found', message: 'Obat tidak ditemukan.' } });
        return;
      }
      const from = String(req.query.from ?? '').trim();
      const to = String(req.query.to ?? '').trim();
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
      const lang = String(req.query.lang ?? '') === 'en' ? 'en' : 'id';
      const html = buildKartuStokDocumentHtml({
        medicineName: name,
        packaging: stockItem?.unit ? `${stockItem.unit} · ${stockItem.code ?? catalogItem?.code ?? ''}`.trim() : catalogItem?.code,
        code: stockItem?.code ?? catalogItem?.code,
        from,
        to,
        lang,
        rows,
      });
      const result = await pdf.renderPdf(html, {
        title: `${lang === 'en' ? 'Stock Card' : 'Kartu Stok'} ${name}`,
        footerTemplate: recordFooterTemplate({
          footer: `${lang === 'en' ? 'Stock Card' : 'Kartu Stok'} ${name}`,
          footerNote: `${CLINIC.name} · Apotek — ${lang === 'en' ? 'printed' : 'dicetak'} ${new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'id-ID')}`,
        }),
        margin: { top: '15mm', bottom: '18mm', left: '12mm', right: '12mm' },
      });
      const safeName = safePdfFilename(name);
      const stamp = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }).replace(/-/g, '');
      sendPdfResponse(res, result.bytes, `Kartu-Stok-${safeName}-${stamp}.pdf`);
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      console.error('[pdf/kartu-stok] gagal membuat kartu stok', {
        name: req.params?.name,
        message: error?.message,
        code: error?.code,
      });
      if (!res.headersSent) {
        res.status(500).json({ error: { code: 'pdf_render_failed', message: 'Kartu stok PDF gagal dibuat di server.' } });
        return;
      }
      next(error);
    }
  });

  router.get('/pdf/medical-record/:id', allow('dokter', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePdfService(res)) return;
      let id = String(req.params.id ?? '').trim();
      try {
        id = decodeURIComponent(id);
      } catch {
        // Nilai mentah akan ditolak saat pencarian.
      }
      const wanted = id.toUpperCase();
      if (!wanted) {
        res.status(404).json({ error: { code: 'not_found', message: 'Rekam medis tidak ditemukan.' } });
        return;
      }
      const state = await readState();
      let booking = state.bookings.find((row) => String(row.code ?? '').toUpperCase() === wanted);
      let historyVisit = null;
      if (!booking) {
        booking = state.bookings.find((row) =>
          (row.history ?? []).some((visit) => String(visit.code ?? '').toUpperCase() === wanted),
        );
        if (booking) {
          historyVisit =
            (booking.history ?? []).find(
              (visit) => String(visit.code ?? '').toUpperCase() === wanted,
            ) ?? null;
        }
      }

      let record;
      let visit;
      if (booking) {
        const visitCode = historyVisit?.code ?? booking.code;
        record = state.medicalRecords[visitCode] ?? state.medicalRecords[booking.code];
        visit = {
          date: historyVisit?.date ?? '',
          diagnosis:
            record?.primaryDiagnosis || historyVisit?.diagnosis || booking.concern || '—',
          note: record?.therapy || historyVisit?.note || '',
          code: visitCode,
        };
      } else {
        const patient = state.patients.find((row) => String(row.rm ?? '').toUpperCase() === wanted);
        if (!patient) {
          res.status(404).json({ error: { code: 'not_found', message: 'Rekam medis tidak ditemukan.' } });
          return;
        }
        const date = patient.createdAt ? String(patient.createdAt).slice(0, 10) : '';
        record = state.medicalRecords[patient.rm];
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
        ? state.patients.find((row) => String(row.rm ?? '').toUpperCase() === String(booking.rm).toUpperCase())
        : undefined;
      const footer = booking.rm ?? booking.code;
      const footerNote = 'Dokumen rahasia medis — jaga kerahasiaan dan akses sesuai ketentuan.';
      const pdfRecord = await embedClinicalRecordPhotos(record);
      const html = buildMedicalRecordDocumentHtml(booking, visit, pdfRecord, {
        patient,
        footer,
        footerNote,
        title: `${booking.name} - Rekam Medis`,
        sip: state.settings?.sip || DOCTOR.sip,
      });
      const result = await pdf.renderPdf(html, {
        title: `${booking.name} - Rekam Medis`,
        footerTemplate: recordFooterTemplate({ footer, footerNote }),
        margin: { top: '15mm', bottom: '18mm', left: '15mm', right: '15mm' },
      });
      sendPdfResponse(res, result.bytes, recordPdfFilename(booking.rm ?? booking.code, booking.name));
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.get('/auth/me', async (req, res, next) => {
    try {
      // Tamu tanpa sesi dan tanpa cookie refresh bukan galat: balas 200
      // { staff: null } agar halaman login tidak memicu 401 di konsol.
      // Bila cookie refresh masih ada, tetap 401 supaya klien mencoba refresh.
      const session = auth.get(req);
      if (!session) {
        res.setHeader('Cache-Control', 'no-store');
        if (auth.verifyRefresh(req)) {
          res.status(401).json({ error: { code: 'unauthorized' } });
          return;
        }
        res.json({ staff: null });
        return;
      }
      // Sesi harus cocok dengan data staf terbaru (aktif, peran, password,
      // perangkat). Token basi dijawab 401 agar klien login ulang.
      const checked = await verifySession(session, req);
      if (checked.status) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(checked.status).json({ error: { code: 'unauthorized' } });
        return;
      }
      const member = checked.member;
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        staff: {
          id: session.staffId,
          uuid: member.uuid ?? null,
          name: member.name ?? session.name,
          role: member.role,
          avatarUrl: member.avatarUrl ?? null,
          mustChangePassword: needsOnboarding(member),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/password', authGate, async (req, res, next) => {
    try {
      if (!req.staff) return forbidden(res);
      const password = String(req.body?.password ?? '');
      if (password.length < 6) {
        bad(res, 'Password minimal 6 karakter.');
        return;
      }
      const rawName = req.body?.name;
      const name = rawName === undefined ? undefined : String(rawName).trim();
      if (name !== undefined && (name.length < 3 || name.length > 120)) {
        bad(res, 'Nama lengkap 3–120 karakter.');
        return;
      }
      const rawUsername = req.body?.username;
      const username = rawUsername === undefined ? undefined : normalizeUsername(rawUsername);
      if (username !== undefined && !USERNAME_PATTERN.test(username)) {
        bad(res, 'Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
        return;
      }
      const rawAvatar = req.body?.avatarUrl;
      const avatarUrl =
        rawAvatar === undefined || rawAvatar === null || rawAvatar === ''
          ? undefined
          : String(rawAvatar);
      if (avatarUrl !== undefined && !/^\/api\/media\/avatars\/[A-Za-z0-9-]+\.webp$/.test(avatarUrl)) {
        bad(res, 'Foto profil tidak valid.');
        return;
      }
      const staffId = req.staff.staffId;
      const current = await readState();
      const currentMember = current.staff.find((row) => row.id === staffId);
      if (!currentMember) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      const wasOnboarding = needsOnboarding(currentMember);
      if (wasOnboarding && (!name || name.length < 3)) {
        bad(res, 'Nama lengkap wajib diisi minimal 3 karakter.');
        return;
      }
      if (
        name !== undefined &&
        !wasOnboarding &&
        String(currentMember.name ?? '').trim() &&
        name !== String(currentMember.name).trim()
      ) {
        bad(res, 'Nama lengkap hanya dapat diisi satu kali dan tidak dapat diubah.');
        return;
      }
      if (verifyPassword(password, currentMember).ok) {
        res.status(409).json({
          error: {
            code: 'same_password',
            message: 'Password baru tidak boleh sama dengan password lama.',
          },
        });
        return;
      }
      const previousAvatar = currentMember.avatarUrl;
      await apply((draft) => {
        const target = draft.staff.find((row) => row.id === staffId);
        if (!target) throw new Error('not_found');
        if (
          username &&
          draft.staff.some(
            (row) => row.id !== staffId && normalizeUsername(row.username) === username,
          )
        ) {
          throw reject(409, 'Username sudah dipakai staf lain.', 'username_taken');
        }
        target.passwordHash = hashPassword(password);
        if (name !== undefined) target.name = name;
        if (username !== undefined) target.username = username;
        if (rawAvatar !== undefined) {
          if (avatarUrl) target.avatarUrl = avatarUrl;
          else delete target.avatarUrl;
        }
        delete target.password;
        delete target.mustChangePassword;
      });
      if (rawAvatar !== undefined && previousAvatar && previousAvatar !== avatarUrl) {
        void deleteR2Object(String(previousAvatar).replace(/^\/api\/media\//, ''));
      }
      // Password berubah: seluruh sesi lama mati, lalu terbitkan sesi baru agar
      // staf (termasuk saat onboarding login pertama) tidak dilempar keluar.
      auth.revokeStaff(staffId);
      const refreshed = await readState();
      const updatedMember = refreshed.staff.find((row) => row.id === staffId);
      if (updatedMember) {
        const token = auth.create(updatedMember);
        res.setHeader('Set-Cookie', [
          auth.cookie(token, req),
          auth.refreshCookie(auth.createRefresh(updatedMember, true), req, true),
        ]);
        res.locals.auditActor = updatedMember;
      }
      res.locals.auditDetail = `Staff ID ${staffId} · ganti password`;
      const device = String(req.headers[DEVICE_HEADER] ?? '').trim();
      const desktopToken =
        updatedMember &&
        String(req.headers[APP_HEADER] ?? '').trim().toLowerCase() === 'tauri-desktop' &&
        device.length >= 16
          ? auth.create(updatedMember, 12 * 60 * 60 * 1000, {
              device: deviceKeyOf(device),
            })
          : null;
      res.json({ ok: true, ...(desktopToken ? { desktopToken } : {}) });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({
          error: { code: error.code ?? 'rejected', message: error.message },
        });
        return;
      }
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  // Perbarui foto profil sendiri tanpa mengubah password.
  router.patch('/auth/profile', authGate, async (req, res, next) => {
    try {
      if (!req.staff) return forbidden(res);
      const rawAvatar = req.body?.avatarUrl;
      if (rawAvatar === undefined) {
        bad(res, 'Tidak ada perubahan profil.');
        return;
      }
      const avatarUrl = rawAvatar === '' || rawAvatar === null ? '' : String(rawAvatar);
      if (avatarUrl && !/^\/api\/media\/avatars\/[A-Za-z0-9-]+\.webp$/.test(avatarUrl)) {
        bad(res, 'Foto profil tidak valid.');
        return;
      }
      const staffId = req.staff.staffId;
      const beforeState = await readState();
      const previousAvatar = beforeState.staff.find((row) => row.id === staffId)?.avatarUrl;
      await apply((draft) => {
        const target = draft.staff.find((row) => row.id === staffId);
        if (!target) throw new Error('not_found');
        if (avatarUrl) target.avatarUrl = avatarUrl;
        else delete target.avatarUrl;
      });
      if (previousAvatar && previousAvatar !== avatarUrl) {
        void deleteR2Object(String(previousAvatar).replace(/^\/api\/media\//, ''));
      }
      res.locals.auditDetail = `Staff ID ${staffId} · perbarui foto profil`;
      res.json({ ok: true, avatarUrl: avatarUrl || null });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  // Riwayat sesi login milik staf yang sedang masuk (semua peran).
  router.get('/auth/sessions', authGate, async (req, res, next) => {
    try {
      if (!req.staff) return unauth(res);
      const staffId = String(req.staff.staffId ?? req.staff.id ?? '');
      const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
      const all = audit ? await audit.list({ limit: 500 }) : [];
      const items = all
        .filter(
          (item) =>
            (item.action === 'Login' || item.action === 'Logout') &&
            String(item.actor?.id ?? '') === staffId,
        )
        .slice(0, limit);
      res.json({ items });
    } catch (error) {
      next(error);
    }
  });

  router.get('/keys', allow('superadmin'), async (_req, res, next) => {
    try {
      res.json({ items: keys ? await keys.list() : [] });
    } catch (error) {
      next(error);
    }
  });

  router.post('/keys', allow('superadmin'), async (req, res, next) => {
    try {
      if (!keys) {
        forbidden(res);
        return;
      }
      const name = String(req.body?.name ?? '').trim();
      if (name.length < 3) {
        bad(res, 'Nama integrasi minimal 3 karakter.');
        return;
      }
      const created = await keys.create({ name, createdBy: req.staff.staffId });
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/keys/:id', allow('superadmin'), async (req, res, next) => {
    try {
      if (!keys) {
        forbidden(res);
        return;
      }
      const revoked = await keys.revoke(req.params.id);
      if (!revoked) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      res.json({ key: revoked });
    } catch (error) {
      next(error);
    }
  });

  router.get('/audit', allow('superadmin'), async (req, res, next) => {
    try {
      if (!audit) {
        res.json({ items: [], total: 0 });
        return;
      }
      const items = await audit.list({ limit: req.query.limit });
      res.json({ items, total: items.length });
    } catch (error) {
      next(error);
    }
  });

  const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/;
  const normalizeUsername = (value) => String(value ?? '').trim().toLowerCase();

  router.get('/staff', allow('superadmin'), async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).staff.map(sanitizeStaff) });
    } catch (error) {
      next(error);
    }
  });

  router.get('/staff/username-check', allow('register', 'dokter', 'apoteker', 'terapis', 'superadmin'), async (req, res, next) => {
    try {
      const username = normalizeUsername(req.query?.username);
      const ignore = String(req.query?.ignore ?? '').trim();
      if (!username) {
        res.json({ valid: false, available: false, message: 'Username wajib diisi.' });
        return;
      }
      if (!USERNAME_PATTERN.test(username)) {
        res.json({
          valid: false,
          available: false,
          message: 'Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.',
        });
        return;
      }
      const state = await readState();
      const taken = state.staff.some(
        (row) => row.id !== ignore && normalizeUsername(row.username) === username,
      );
      res.json({ valid: true, available: !taken, message: taken ? 'Username sudah dipakai.' : 'Username tersedia.' });
    } catch (error) {
      next(error);
    }
  });

  router.post('/staff', allow('superadmin'), async (req, res, next) => {
    try {
      const incoming = req.body?.staff;
      if (!incoming?.id) {
        bad(res, 'staff.id wajib diisi');
        return;
      }
      const staffId = String(incoming.id).trim();
      if (staffId.length > 32 || !/^[A-Za-z0-9-]+$/.test(staffId)) {
        bad(res, 'staff.id tidak valid');
        return;
      }
      incoming.id = staffId;
      if (!['register', 'dokter', 'apoteker', 'terapis', 'superadmin'].includes(incoming.role)) {
        bad(res, 'Peran staf tidak dikenal.');
        return;
      }
      const staffName = String(incoming.name ?? '').trim();
      // Nama boleh kosong saat dibuat: staf mengisinya sendiri saat onboarding.
      if (staffName !== '' && (staffName.length < 3 || staffName.length > 120)) {
        bad(res, 'Nama staf 3–120 karakter.');
        return;
      }
      if (staffName === '') incoming.name = '';
      if (incoming.password !== undefined && String(incoming.password).length < 6) {
        bad(res, 'Password minimal 6 karakter.');
        return;
      }
      if (incoming.active !== undefined && typeof incoming.active !== 'boolean') {
        bad(res, 'Status aktif staf tidak valid.');
        return;
      }
      const username = normalizeUsername(incoming.username);
      if (username && !USERNAME_PATTERN.test(username)) {
        bad(res, 'Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
        return;
      }
      incoming.username = username || undefined;
      let revoke = false;
      const state = await apply((draft) => {
        if (
          username &&
          draft.staff.some(
            (row) => row.id !== incoming.id && normalizeUsername(row.username) === username,
          )
        ) {
          throw reject(409, 'Username sudah dipakai staf lain.', 'username_taken');
        }
        const previous = draft.staff.find((row) => row.id === incoming.id);
        if (previous) {
          const passwordChanged = Boolean(incoming.password);
          const roleChanged = incoming.role !== previous.role;
          const activeChanged = incoming.active !== undefined && incoming.active !== previous.active;
          if (passwordChanged || roleChanged || activeChanged) revoke = true;
        }
        const member = { ...previous, ...incoming, id: incoming.id };
        const usedUuids = new Set(draft.staff.map((row) => row.uuid).filter(Boolean));
        if (!member.uuid || (previous && member.uuid !== previous.uuid && usedUuids.has(member.uuid))) {
          member.uuid = previous?.uuid || randomUUID();
        }
        if (usedUuids.has(member.uuid) && previous?.uuid !== member.uuid) member.uuid = randomUUID();
        if (member.active === undefined) member.active = true;
        if (incoming.password) member.passwordHash = hashPassword(incoming.password);
        else if (previous?.passwordHash) member.passwordHash = previous.passwordHash;
        else if (previous?.password) member.passwordHash = hashPassword(previous.password);
        else if (!previous) member.passwordHash = hashPassword(staffId);
        if (!previous) member.mustChangePassword = true;
        delete member.password;
        upsert(draft.staff, 'id', member);
      });
      // Password, peran, atau status aktif berubah: semua sesi lama harus mati.
      if (revoke) auth.revokeStaff(staffId);
      res.status(201).json({ staff: sanitizeStaff(state.staff.find((row) => row.id === incoming.id)) });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.patch('/staff/:id', allow('superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? req.body ?? {};
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        bad(res, 'patch staf tidak valid.');
        return;
      }
      if (patch.role !== undefined && !['register', 'dokter', 'apoteker', 'terapis', 'superadmin'].includes(patch.role)) {
        bad(res, 'Peran staf harus register, dokter, apoteker, atau superadmin.');
        return;
      }
      if (patch.name !== undefined && (String(patch.name).trim().length < 3 || String(patch.name).trim().length > 120)) {
        bad(res, 'Nama staf 3–120 karakter.');
        return;
      }
      if (patch.password !== undefined && String(patch.password).length < 6) {
        bad(res, 'Password minimal 6 karakter.');
        return;
      }
      if (patch.active !== undefined && typeof patch.active !== 'boolean') {
        bad(res, 'Status aktif staf tidak valid.');
        return;
      }
      if (patch.username !== undefined) {
        const clean = normalizeUsername(patch.username);
        if (clean && !USERNAME_PATTERN.test(clean)) {
          bad(res, 'Username 3–32 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
          return;
        }
        patch.username = clean || undefined;
      }
      let revoke = patch.active === false || Boolean(patch.password);
      const state = await apply((draft) => {
        const index = draft.staff.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        const before = draft.staff[index];
        if (
          patch.username &&
          draft.staff.some(
            (row) => row.id !== before.id && normalizeUsername(row.username) === patch.username,
          )
        ) {
          throw reject(409, 'Username sudah dipakai staf lain.', 'username_taken');
        }
        if (patch.role !== undefined && patch.role !== before.role) revoke = true;
        const member = { ...before, ...patch, id: before.id };
        if (patch.password) {
          member.passwordHash = hashPassword(patch.password);
          delete member.password;
        }
        draft.staff[index] = member;
      });
      if (revoke) auth.revokeStaff(req.params.id);
      res.json({ staff: sanitizeStaff(state.staff.find((row) => row.id === req.params.id)) });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  router.delete('/staff/:id', allow('superadmin'), async (req, res, next) => {
    try {
      const targetId = String(req.params.id ?? '').trim();
      if (!targetId) {
        bad(res, 'Staff ID wajib diisi.');
        return;
      }
      if (String(req.staff?.staffId ?? '') === targetId) {
        res.status(400).json({
          error: { code: 'self_delete', message: 'Tidak dapat menghapus akun sendiri.' },
        });
        return;
      }
      await apply((draft) => {
        const index = draft.staff.findIndex((row) => row.id === targetId);
        if (index < 0) throw new Error('not_found');
        draft.staff.splice(index, 1);
      });
      // Akun hilang: semua sesi dan token perangkat staf itu harus mati.
      auth.revokeStaff(targetId);
      res.json({ ok: true });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  router.get('/patients', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const query = String(req.query.q ?? '').trim().toLowerCase();
      const includeDeleted = req.query.includeDeleted === '1' && req.staff?.role === 'superadmin';
      const items = (await readState()).patients.filter((patient) => {
        if (patient.deletedAt && !includeDeleted) return false;
        if (!query) return true;
        const digits = query.replace(/\D/g, '');
        return (
          String(patient.name ?? '').toLowerCase().includes(query) ||
          String(patient.rm ?? '').toLowerCase().includes(query) ||
          String(patient.nik ?? '').includes(query) ||
          String(patient.birthDate ?? '').includes(query) ||
          String(patient.birthPlace ?? '').toLowerCase().includes(query) ||
          String(patient.address ?? '').toLowerCase().includes(query) ||
          (digits.length >= 3 && String(patient.phone ?? '').replace(/\D/g, '').includes(digits))
        );
      });
      res.json({ items, total: items.length });
    } catch (error) {
      next(error);
    }
  });

  router.post('/patients', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const patient = req.body?.patient;
      if (!patient?.rm) {
        bad(res, 'patient.rm wajib diisi');
        return;
      }
      if (req.body?.frontDesk === true) {
        const message = frontDeskPatientError(patient);
        if (message) {
          bad(res, message);
          return;
        }
      }
      if (patient.name !== undefined && (String(patient.name).trim().length < 3 || String(patient.name).trim().length > 120)) {
        bad(res, 'Nama pasien 3–120 karakter.');
        return;
      }
      if (patient.nik !== undefined && String(patient.nik).trim() && nikKey(patient.nik).length !== 16) {
        bad(res, 'NIK harus 16 digit.');
        return;
      }
      if (patient.phone !== undefined && patient.phone !== '') {
        const normalized = normalizePhone(patient.phone);
        if (!normalized) {
          unprocessable(res, 'Nomor HP tidak valid untuk negara yang dipilih.');
          return;
        }
        patient.phone = normalized;
      }
      let conflict = null;
      await apply((state) => {
        // Pendaftaran pasien baru dari Front Desk ditolak pada hari tutup/libur.
        if (req.body?.frontDesk === true) {
          const settings = settingsOf(state);
          const clock = clinicClockOf(settings);
          if (isClinicClosedDate(settings, clock.date)) {
            throw reject(
              422,
              'Praktik sedang tutup atau libur hari ini. Pendaftaran pasien baru dinonaktifkan.',
              'clinic_closed',
            );
          }
        }
        const samePhone = state.patients.find(
          (row) =>
            row.rm !== patient.rm &&
            patient.phone &&
            normalizePhone(row.phone) === normalizePhone(patient.phone),
        );
        const wantedNik = nikKey(patient.nik);
        const sameNik =
          wantedNik.length >= 6
            ? state.patients.find(
                (row) => row.rm !== patient.rm && nikKey(row.nik) === wantedNik,
              )
            : null;
        conflict = samePhone ?? sameNik ?? null;
        if (conflict) throw new Error('patient_exists');
        upsert(state.patients, 'rm', patient);
      });
      res.status(201).json({ patient });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      if (error?.status) {
        res.status(error.status).json({
          error: { code: error.code ?? 'rejected', message: error.message },
        });
        return;
      }
      if (error.message === 'patient_exists') {
        res.status(409).json({
          error: {
            code: 'patient_exists',
            message: 'NIK atau Nomor HP sudah terdaftar. Buka data pasien yang ada.',
          },
        });
        return;
      }
      next(error);
    }
  });

  router.patch('/patients/:rm', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? {};
      if (req.body?.frontDesk === true) {
        const message = frontDeskPatientError(patch);
        if (message) {
          bad(res, message);
          return;
        }
      }
      if (patch.name !== undefined && (String(patch.name).trim().length < 3 || String(patch.name).trim().length > 120)) {
        bad(res, 'Nama pasien 3–120 karakter.');
        return;
      }
      if (patch.nik !== undefined && String(patch.nik).trim() && nikKey(patch.nik).length !== 16) {
        bad(res, 'NIK harus 16 digit.');
        return;
      }
      if (patch.phone !== undefined && patch.phone !== '') {
        const normalized = normalizePhone(patch.phone);
        if (!normalized) {
          unprocessable(res, 'Nomor HP tidak valid untuk negara yang dipilih.');
          return;
        }
        patch.phone = normalized;
      }
      let nextRm;
      const state = await apply((draft) => {
        const index = draft.patients.findIndex((row) => row.rm === req.params.rm);
        if (index < 0) throw new Error('not_found');
        const current = draft.patients[index];
        nextRm = String(patch.rm ?? '').trim() || current.rm;
        if (nextRm !== current.rm && draft.patients.some((row) => row.rm === nextRm)) {
          throw new Error('rm_taken');
        }
        if (
          (patch.phone && phoneTaken(draft.patients, patch.phone, current.rm)) ||
          (patch.nik && nikTaken(draft.patients, patch.nik, current.rm))
        ) {
          throw new Error('phone_taken');
        }
        draft.patients[index] = { ...current, ...patch, rm: nextRm };
      });
      res.json({ patient: state.patients.find((row) => row.rm === nextRm) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (error.message === 'rm_taken') {
        res.status(409).json({ error: { code: 'rm_taken' } });
        return;
      }
      if (error.message === 'phone_taken') {
        res.status(409).json({
          error: {
            code: 'patient_exists',
            message: 'NIK atau Nomor HP sudah dipakai pasien lain.',
          },
        });
        return;
      }
      next(error);
    }
  });

  router.delete('/patients/:rm', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
      const actorId = req.staff?.staffId ?? req.staff?.id ?? '-';
      await apply((draft) => {
        const target = draft.patients.find((row) => row.rm === req.params.rm);
        if (!target) throw reject(404, 'Pasien tidak ditemukan.', 'not_found');
        target.deletedAt = new Date().toISOString();
        target.deletedBy = actorId;
        if (reason) target.deletedReason = reason; else delete target.deletedReason;
      });
      res.locals.auditAction = 'Hapus pasien';
      res.locals.auditDetail = `${req.params.rm}${reason ? ` · ${reason}` : ''}`;
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/patients/:rm/restore', allow('superadmin'), async (req, res, next) => {
    try {
      await apply((draft) => {
        const target = draft.patients.find((row) => row.rm === req.params.rm);
        if (!target) throw reject(404, 'Pasien tidak ditemukan.', 'not_found');
        delete target.deletedAt;
        delete target.deletedBy;
        delete target.deletedReason;
      });
      res.locals.auditAction = 'Pulihkan pasien';
      res.locals.auditDetail = req.params.rm;
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.get('/bookings', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const date = req.query.date;
      const status = req.query.status;
      const items = (await readState()).bookings.filter(
        (booking) =>
          (!date || booking.date === date) && (!status || booking.status === status),
      );
      res.json({ items, total: items.length });
    } catch (error) {
      next(error);
    }
  });

  router.get('/bookings/:code', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const booking = (await readState()).bookings.find((row) => row.code === req.params.code);
      if (!booking) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      res.json({ booking });
    } catch (error) {
      next(error);
    }
  });

  const reject = (status, message, code) => {
    const error = new Error(message);
    error.status = status;
    if (code) error.code = code;
    return error;
  };

  // Aturan ubah jadwal: hanya sekali per tiket, status masih Booked, dan slot
  // tujuan harus valid (tidak lewat, bukan hari libur/tutup, masih ada kursi).
  // Dipakai juga saat front desk menyimpan booking lewat API.
  const guardSlotChange = (state, existing, next) => {
    const nextDate = next.date ?? existing.date;
    const nextTime = next.time ?? existing.time;
    const changed = nextDate !== existing.date || nextTime !== existing.time;
    if (!changed) return { ...existing, ...next };
    if ((existing.rescheduleCount ?? 0) >= 1) {
      throw reject(
        422,
        'Tiket ini sudah pernah dijadwalkan ulang. Silakan buat booking baru.',
      );
    }
    if (existing.status !== 'Booked') {
      throw reject(422, 'Jadwal hanya bisa diubah selama status masih Booked.');
    }
    if (!isIsoDate(nextDate) || !isClock(nextTime)) {
      throw reject(400, 'Tanggal atau jam tujuan tidak valid.');
    }
    const settings = settingsOf(state);
    const clock = clinicClockOf(settings);
    const maxDate = new Date(`${clock.date}T00:00:00Z`);
    maxDate.setUTCDate(maxDate.getUTCDate() + 6);
    const latestDate = maxDate.toISOString().slice(0, 10);
    if (nextDate < clock.date || nextDate > latestDate) {
      throw reject(400, 'Tanggal di luar rentang booking yang tersedia.');
    }
    if (isClinicClosedDate(settings, nextDate)) {
      throw reject(400, 'Praktik tutup pada tanggal tersebut.');
    }
    const category = next.category ?? existing.category;
    if (category !== 'Resep') {
      const consultDay = consultationDayForDate(settings, nextDate);
      if (!consultDay || !consultDay.active) {
        throw reject(422, 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.');
      }
    }
    if (!slotTimesForDate(settings, nextDate, category).includes(nextTime)) {
      throw reject(
        422,
        category === 'Resep'
          ? 'Jam yang dipilih tidak tersedia.'
          : 'Jam yang dipilih di luar jam konsultasi dokter.',
      );
    }
    if (nextDate === clock.date && minutesOf(nextTime) < minutesOf(clock.time) + SLOT_PAST_BUFFER_MINUTES) {
      throw reject(400, 'Jam yang dipilih sudah lewat.');
    }
    const taken = state.bookings.filter(
      (row) =>
        row.code !== existing.code &&
        row.date === nextDate &&
        row.time === nextTime &&
        row.status !== 'Completed',
    ).length;
    if (taken >= quotaForDate(settings, nextDate, category)) {
      throw reject(422, 'Kuota pasien pada slot tujuan sudah penuh.');
    }
    return {
      ...existing,
      ...next,
      rescheduleCount: (existing.rescheduleCount ?? 0) + 1,
      rescheduledAt: new Date().toISOString(),
    };
  };

  router.post('/bookings/:code/therapist/start', allow('terapis', 'superadmin'), async (req, res, next) => {
    try {
      const code = String(req.params.code ?? '').trim();
      const bodyBooking = req.body?.booking;
      let updated = null;
      await apply((state) => {
        if (!Array.isArray(state.bookings)) state.bookings = [];
        let booking = state.bookings.find((row) => row.code === code);
        if (!booking) {
          if (!bodyBooking || bodyBooking.code !== code || bodyBooking.handledBy !== 'therapist') {
            throw reject(404, 'Kunjungan terapis tidak ditemukan.', 'not_found');
          }
          booking = { ...bodyBooking, code, handledBy: 'therapist' };
          state.bookings.push(booking);
        }
        if (booking.handledBy !== 'therapist') {
          throw reject(422, 'Kunjungan ini bukan layanan terapis.', 'not_therapist');
        }
        booking.rm = undefined;
        booking.therapistId = req.staff.staffId;
        booking.therapistName = req.staff.name;
        booking.therapistStartedAt = booking.therapistStartedAt || new Date().toISOString();
        if (booking.status !== 'Completed') booking.status = 'In Room';
        therapistInvoiceFor(state, booking, req.staff, 'Waiting Pharmacy');
        updated = booking;
      });
      res.json({ booking: updated });
    } catch (error) {
      if (error?.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/bookings/:code/therapist/finish', allow('terapis', 'superadmin'), async (req, res, next) => {
    try {
      const code = String(req.params.code ?? '').trim();
      const bodyBooking = req.body?.booking;
      let updated = null;
      let invoice = null;
      await apply((state) => {
        if (!Array.isArray(state.bookings)) state.bookings = [];
        let booking = state.bookings.find((row) => row.code === code);
        if (!booking) {
          if (!bodyBooking || bodyBooking.code !== code || bodyBooking.handledBy !== 'therapist') {
            throw reject(404, 'Kunjungan terapis tidak ditemukan.', 'not_found');
          }
          booking = { ...bodyBooking, code, handledBy: 'therapist' };
          state.bookings.push(booking);
        }
        if (booking.handledBy !== 'therapist') {
          throw reject(422, 'Kunjungan ini bukan layanan terapis.', 'not_therapist');
        }
        booking.rm = undefined;
        if (!booking.therapistId) booking.therapistId = req.staff.staffId;
        if (!booking.therapistName) booking.therapistName = req.staff.name;
        if (!booking.therapistStartedAt) booking.therapistStartedAt = new Date().toISOString();
        booking.therapistCompletedAt = new Date().toISOString();
        if (booking.status !== 'Completed') booking.status = 'In Room';
        invoice = therapistInvoiceFor(state, booking, req.staff, 'Ready');
        updated = booking;
      });
      res.json({ booking: updated, invoice });
    } catch (error) {
      if (error?.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/bookings', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const booking = req.body?.booking;
      if (!booking?.code) {
        bad(res, 'booking.code wajib diisi');
        return;
      }
      if (req.body?.frontDesk === true) {
        const message = frontDeskBookingError(booking);
        if (message) {
          bad(res, message);
          return;
        }
      }
      if (
        booking.name !== undefined &&
        String(booking.name).trim() &&
        (String(booking.name).trim().length < 3 || String(booking.name).trim().length > 120)
      ) {
        bad(res, 'Nama pasien 3–120 karakter.');
        return;
      }
      if (booking.nik !== undefined && String(booking.nik).trim() && nikKey(booking.nik).length !== 16) {
        bad(res, 'NIK harus 16 digit.');
        return;
      }
      if (booking.date !== undefined && !isIsoDate(booking.date)) {
        bad(res, 'Tanggal booking tidak valid.');
        return;
      }
      if (booking.time !== undefined && !isClock(booking.time)) {
        bad(res, 'Jam booking tidak valid.');
        return;
      }
      if (booking.status !== undefined && !BOOKING_STATUSES.has(booking.status)) {
        bad(res, 'Status booking tidak valid.');
        return;
      }
      if (booking.phone !== undefined && booking.phone !== '') {
        const normalized = normalizePhone(booking.phone);
        if (!normalized) {
          unprocessable(res, 'Nomor WhatsApp tidak valid untuk negara yang dipilih.');
          return;
        }
        booking.phone = normalized;
      }
      if (booking.handledBy === 'therapist') {
        // Layanan terapis memakai ID Member, bukan No. RM.
        delete booking.rm;
      }
      await apply((state) => {
        const existing = state.bookings.find((row) => row.code === booking.code);
        if (booking.handledBy === 'therapist') booking.rm = undefined;
        // Satu pasien hanya boleh punya satu antrean aktif. Nomor antrean baru
        // ditolak selama kunjungan sebelumnya belum selesai (menunggu dokter,
        // di ruang konsultasi, menunggu obat, atau menunggu pembayaran).
        if (!existing) {
          if (req.body?.frontDesk === true && booking.handledBy === 'therapist') {
            const assigned = (state.staff ?? []).find(
              (member) =>
                member.id === booking.therapistId &&
                member.role === 'terapis' &&
                member.active !== false,
            );
            if (!assigned) {
              throw reject(422, 'Terapis yang dipilih tidak aktif.', 'invalid_therapist');
            }
            booking.therapistName = assigned.name;
          }
          // Validasi jam konsultasi juga untuk booking yang dibuat staf/front desk.
          const bookingDate = booking.date;
          const bookingTime = booking.time;
          if (bookingDate && bookingTime) {
            const settings = settingsOf(state);
            const clock = clinicClockOf(settings);
            const maxDate = new Date(`${clock.date}T00:00:00Z`);
            maxDate.setUTCDate(maxDate.getUTCDate() + 6);
            const latestDate = maxDate.toISOString().slice(0, 10);
            if (bookingDate < clock.date || bookingDate > latestDate) {
              throw reject(400, 'Tanggal di luar rentang booking yang tersedia.');
            }
            if (isClinicClosedDate(settings, bookingDate)) {
              throw reject(
                req.body?.frontDesk === true ? 422 : 400,
                'Praktik tutup pada tanggal tersebut.',
                'clinic_closed',
              );
            }
            const category = booking.category;
            const isTherapist = booking.handledBy === 'therapist';
            if (category !== 'Resep' && !isTherapist) {
              const consultDay = consultationDayForDate(settings, bookingDate);
              if (!consultDay || !consultDay.active) {
                throw reject(422, 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.');
              }
            }
            const allowedTimes = isTherapist
              ? timesBetween(settings.openTime, settings.closeTime, 60)
              : slotTimesForDate(settings, bookingDate, category);
            if (!allowedTimes.includes(bookingTime)) {
              throw reject(
                422,
                category === 'Resep' || isTherapist
                  ? 'Jam yang dipilih tidak tersedia.'
                  : 'Jam yang dipilih di luar jam konsultasi dokter.',
              );
            }
            if (
              bookingDate === clock.date &&
              minutesOf(bookingTime) < minutesOf(clock.time) + SLOT_PAST_BUFFER_MINUTES
            ) {
              throw reject(400, 'Jam yang dipilih sudah lewat.');
            }
            const taken = state.bookings.filter(
              (row) =>
                row.date === bookingDate &&
                row.time === bookingTime &&
                row.status !== 'Completed',
            ).length;
            const slotQuota = isTherapist
              ? SLOT_CAPACITY
              : quotaForDate(settings, bookingDate, category);
            if (taken >= slotQuota) {
              throw reject(422, 'Kuota pasien pada slot tersebut sudah penuh.');
            }
          }
          const rm = String(booking.rm ?? '').trim().toUpperCase();
          const phone = normalizePhone(booking.phone);
          const nik = nikKey(booking.nik);
          const duplicate = state.bookings.find((row) => {
            if (!['Checked-In', 'In Room'].includes(row.status)) return false;
            if (rm && String(row.rm ?? '').toUpperCase() === rm) return true;
            if (nik.length >= 6 && nikKey(row.nik) === nik) return true;
            if (phone && normalizePhone(row.phone) === phone) return true;
            return false;
          });
          if (duplicate) {
            throw reject(
              400,
              `Pasien ini masih memiliki antrean aktif (${duplicate.code}) yang belum selesai.`,
            );
          }
        }
        if (
          booking.status === 'Completed' &&
          existing?.status !== 'Completed' &&
          !['apoteker', 'superadmin'].includes(req.staff.role)
        ) {
          throw reject(403, 'Hanya apoteker atau Super Admin yang dapat menyelesaikan kunjungan.');
        }
        if (booking.status === 'Completed' && existing?.status !== 'Completed') {
          res.locals.auditAction = 'Selesaikan kunjungan';
        }
        if (existing) {
          const next = guardSlotChange(state, existing, booking);
          Object.assign(booking, next);
          // publicId lama dipertahankan; bila kosong, buat baru yang unik.
          booking.publicId =
            String(existing.publicId ?? '').trim() ||
            String(booking.publicId ?? '').trim() ||
            uniqueTicketId(state.bookings);
        } else if (!String(booking.publicId ?? '').trim()) {
          booking.publicId = uniqueTicketId(state.bookings);
        }
        upsert(state.bookings, 'code', booking);
      });
      res.status(201).json({ booking });
    } catch (error) {
      if (error?.status) {
        res.status(error.status).json({
          error: { code: error.code ?? (error.status === 422 ? 'validation_failed' : 'rejected'), message: error.message },
        });
        return;
      }
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.patch('/bookings/:code', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? {};
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        bad(res, 'patch booking tidak valid.');
        return;
      }
      if (patch.status !== undefined && !BOOKING_STATUSES.has(patch.status)) {
        bad(res, 'Status booking tidak valid.');
        return;
      }
      if (patch.name !== undefined && String(patch.name).trim().length > 0 && (String(patch.name).trim().length < 3 || String(patch.name).trim().length > 120)) {
        bad(res, 'Nama pasien 3–120 karakter.');
        return;
      }
      if (patch.nik !== undefined && String(patch.nik).trim() && nikKey(patch.nik).length !== 16) {
        bad(res, 'NIK harus 16 digit.');
        return;
      }
      if (patch.date !== undefined && !isIsoDate(patch.date)) {
        bad(res, 'Tanggal booking tidak valid.');
        return;
      }
      if (patch.time !== undefined && !isClock(patch.time)) {
        bad(res, 'Jam booking tidak valid.');
        return;
      }
      if (patch.phone !== undefined && patch.phone !== '') {
        const normalized = normalizePhone(patch.phone);
        if (!normalized) {
          unprocessable(res, 'Nomor WhatsApp tidak valid untuk negara yang dipilih.');
          return;
        }
        patch.phone = normalized;
      }
      if (patch.concern !== undefined && String(patch.concern ?? '').length > MAX_CONCERN_CHARS) {
        bad(res, `Keluhan maksimal ${MAX_CONCERN_CHARS} karakter.`);
        return;
      }
      const state = await apply((draft) => {
        const index = draft.bookings.findIndex((row) => row.code === req.params.code);
        if (index < 0) throw new Error('not_found');
        const existing = draft.bookings[index];
        if (
          patch.status === 'Completed' &&
          existing.status !== 'Completed' &&
          !['apoteker', 'superadmin'].includes(req.staff.role)
        ) {
          throw reject(403, 'Hanya apoteker atau Super Admin yang dapat menyelesaikan kunjungan.');
        }
        if (patch.status === 'Completed' && existing.status !== 'Completed') {
          res.locals.auditAction = 'Selesaikan kunjungan';
        }
        const merged = guardSlotChange(draft, existing, patch);
        draft.bookings[index] = { ...merged, code: existing.code };
      });
      res.json({ booking: state.bookings.find((row) => row.code === req.params.code) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (error?.status) {
        res.status(error.status).json({ error: { code: 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.delete('/bookings/:code', allow('register', 'superadmin'), async (req, res, next) => {
    try {
      const state = await apply((draft) => {
        removeBy(draft.bookings, 'code', req.params.code);
      });
      res.json({ ok: true, total: state.bookings.length });
    } catch (error) {
      next(error);
    }
  });

  router.put('/bookings/:code/allergies', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const allergies = Array.isArray(req.body?.allergies) ? req.body.allergies : null;
      if (!allergies) {
        bad(res, 'allergies harus berupa array');
        return;
      }
      const state = await apply((draft) => {
        const index = draft.bookings.findIndex((row) => row.code === req.params.code);
        if (index < 0) throw new Error('not_found');
        draft.bookings[index] = { ...draft.bookings[index], allergies };
      });
      res.json({ booking: state.bookings.find((row) => row.code === req.params.code) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  router.post('/slots', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const { date, time, state: slotState } = req.body ?? {};
      if (!isIsoDate(date) || !isClock(time)) {
        bad(res, 'date dan time tidak valid');
        return;
      }
      if (slotState !== undefined && !SLOT_STATES.has(slotState)) {
        bad(res, 'state slot tidak valid');
        return;
      }
      await apply((draft) => {
        draft.slots = {
          ...draft.slots,
          [date]: { ...(draft.slots?.[date] ?? {}), [time]: slotState ?? 'available' },
        };
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/availability', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const date = String(req.query.date ?? '');
      if (!isIsoDate(date)) {
        bad(res, 'date harus YYYY-MM-DD');
        return;
      }
      const requested = String(req.query.category ?? '');
      const category = VISIT_CATEGORIES.has(requested) ? requested : 'Kulit';
      res.json(availabilityOf(await readState(), date, category));
    } catch (error) {
      next(error);
    }
  });

  router.get('/medical-records/:code', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const record = (await readState()).medicalRecords[req.params.code] ?? null;
      res.json({ record });
    } catch (error) {
      next(error);
    }
  });

  router.put('/medical-records/:code', allow('dokter', 'superadmin'), async (req, res, next) => {
    try {
      const record = req.body?.record;
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        bad(res, 'record wajib berupa objek');
        return;
      }
      const before = await readState();
      const targetBooking = (before.bookings ?? []).find((row) => row.code === req.params.code);
      if (targetBooking?.handledBy === 'therapist') {
        res.status(422).json({
          error: {
            code: 'therapist_no_medical_record',
            message: 'Layanan terapis tidak menggunakan rekam medis.',
          },
        });
        return;
      }
      await apply((state) => {
        state.medicalRecords = {
          ...state.medicalRecords,
          [req.params.code]: { ...record, updatedAt: new Date().toISOString() },
        };
      });
      res.json({ record: (await readState()).medicalRecords[req.params.code] });
    } catch (error) {
      next(error);
    }
  });

  router.put('/soap/:code', allow('dokter', 'superadmin'), async (req, res, next) => {
    try {
      const soap = req.body?.soap;
      if (!soap || typeof soap !== 'object' || Array.isArray(soap)) {
        bad(res, 'soap wajib berupa objek');
        return;
      }
      const beforeSoap = await readState();
      const soapBooking = (beforeSoap.bookings ?? []).find((row) => row.code === req.params.code);
      if (soapBooking?.handledBy === 'therapist') {
        res.status(422).json({
          error: {
            code: 'therapist_no_medical_record',
            message: 'Layanan terapis tidak menggunakan rekam medis.',
          },
        });
        return;
      }
      await apply((state) => {
        state.soap = { ...state.soap, [req.params.code]: soap };
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/prescriptions', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const status = req.query.status;
      const items = (await readState()).prescriptions.filter(
        (row) => !status || row.status === status,
      );
      res.json({ items, total: items.length });
    } catch (error) {
      next(error);
    }
  });

  router.post('/prescriptions', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const prescription = req.body?.prescription;
      if (!prescription?.id) {
        bad(res, 'prescription.id wajib diisi');
        return;
      }
      if (String(prescription.id).length > 80) {
        bad(res, 'prescription.id terlalu panjang');
        return;
      }
      if (
        prescription.patient !== undefined &&
        (String(prescription.patient).trim().length < 3 || String(prescription.patient).trim().length > 120)
      ) {
        bad(res, 'Nama pasien 3–120 karakter.');
        return;
      }
      if (String(prescription.note ?? '').length > 2000) {
        bad(res, 'Catatan resep maksimal 2000 karakter.');
        return;
      }
      if (prescription.items !== undefined && !Array.isArray(prescription.items)) {
        bad(res, 'Item resep harus berupa array.');
        return;
      }
      if (prescription.expiryDate !== undefined && String(prescription.expiryDate).trim() && !isIsoDate(prescription.expiryDate)) {
        bad(res, 'Tanggal kedaluwarsa tidak valid.');
        return;
      }
      await apply((state) => {
        upsert(state.prescriptions, 'id', prescription);
      });
      res.status(201).json({ prescription });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.patch('/prescriptions/:id', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? {};
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        bad(res, 'patch resep tidak valid.');
        return;
      }
      if (
        patch.patient !== undefined &&
        (String(patch.patient).trim().length < 3 || String(patch.patient).trim().length > 120)
      ) {
        bad(res, 'Nama pasien 3–120 karakter.');
        return;
      }
      if (String(patch.note ?? '').length > 2000) {
        bad(res, 'Catatan resep maksimal 2000 karakter.');
        return;
      }
      if (patch.items !== undefined && !Array.isArray(patch.items)) {
        bad(res, 'Item resep harus berupa array.');
        return;
      }
      if (patch.expiryDate !== undefined && String(patch.expiryDate).trim() && !isIsoDate(patch.expiryDate)) {
        bad(res, 'Tanggal kedaluwarsa tidak valid.');
        return;
      }
      const state = await apply((draft) => {
        const index = draft.prescriptions.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        const current = draft.prescriptions[index];
        if (Array.isArray(patch.checked)) {
          const previous = Array.isArray(current.checked) ? current.checked : [];
          const next = patch.checked;
          const itemsByName = new Map(
            (Array.isArray(current.items) ? current.items : []).map((item) => [item.name, item]),
          );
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
            const ingredients =
              main.isCompound && Array.isArray(main.compoundIngredients) ? main.compoundIngredients : [];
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
            // Stok tidak terbatas (null) tidak pernah dikurangi atau diblokir.
            if (step.item.count === null || step.item.count === undefined) continue;
            if (Number(step.item.count) + step.delta < 0) {
              throw reject(
                409,
                `Stok ${step.item.name} tidak mencukupi (tersisa ${step.item.count} ${step.item.unit ?? 'unit'}).`,
              );
            }
          }
          if (!Array.isArray(draft.stockMovements)) draft.stockMovements = [];
          for (const step of plan) {
            if (step.item.count !== null && step.item.count !== undefined) {
              step.item.count = Number(step.item.count) + step.delta;
            }
            if (req.staff?.role !== 'superadmin') {
              draft.stockMovements.push({
                id: `sm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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
                staffId: req.staff?.staffId,
                staffName: req.staff?.name,
                note: step.note,
              });
            }
          }
        }
        draft.prescriptions[index] = {
          ...current,
          ...patch,
          id: current.id,
        };
      });
      res.json({ prescription: state.prescriptions.find((row) => row.id === req.params.id) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (error.status) {
        res.status(error.status).json({ error: { code: 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  // Log transaksi: hanya transaksi LUNAS, terfilter dan terpaginasi. Akses
  // dibatasi ke Front Desk dan Super Admin.
  router.get('/transactions', allow('register', 'superadmin'), async (req, res, next) => {
    try {
      const from = String(req.query.from ?? '').trim();
      const to = String(req.query.to ?? '').trim();
      if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
        bad(res, 'from harus YYYY-MM-DD');
        return;
      }
      if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        bad(res, 'to harus YYYY-MM-DD');
        return;
      }
      const state = await readState();
      const result = buildTransactionPage({
        invoices: state.invoices ?? [],
        bookings: state.bookings ?? [],
        patients: state.patients ?? [],
        staff: state.staff ?? [],
        catalog: state.catalog ?? [],
        prescriptions: state.prescriptions ?? [],
        from,
        to,
        method: String(req.query.method ?? '').trim(),
        q: String(req.query.q ?? '').trim(),
        page: Number(req.query.page ?? 1),
        pageSize: Number(req.query.pageSize ?? 25),
        timezone: String(state.settings?.timezone ?? 'Asia/Jakarta'),
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // Riwayat tindakan terapis: terapis hanya melihat miliknya sendiri (dipaksa
  // dari sesi), Super Admin melihat semua dengan filter per terapis.
  router.get('/therapist-history', allow('terapis', 'superadmin'), async (req, res, next) => {
    try {
      const from = String(req.query.from ?? '').trim();
      const to = String(req.query.to ?? '').trim();
      if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return bad(res, 'from harus YYYY-MM-DD');
      if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) return bad(res, 'to harus YYYY-MM-DD');
      const state = await readState();
      const q = String(req.query.q ?? '').trim().toLowerCase();
      const isTherapist = req.staff.role === 'terapis';
      const therapistId = isTherapist
        ? String(req.staff.staffId ?? '')
        : String(req.query.therapistId ?? '').trim();
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 25));
      const invoices = state.invoices ?? [];
      const patients = state.patients ?? [];
      const staffList = state.staff ?? [];
      const therapistsMap = new Map();
      for (const row of state.bookings ?? []) {
        if (row?.handledBy !== 'therapist' || !row.therapistId) continue;
        if (!therapistsMap.has(row.therapistId)) {
          therapistsMap.set(row.therapistId, {
            id: row.therapistId,
            name: row.therapistName || staffList.find((m) => m.id === row.therapistId)?.name || row.therapistId,
          });
        }
      }
      const rows = (state.bookings ?? [])
        .filter((row) => row?.handledBy === 'therapist' && row.therapistId)
        .map((booking) => {
          const invoice =
            invoices.find((inv) => inv.code === booking.code && inv.status === 'Paid') ??
            invoices.find((inv) => inv.code === booking.code) ??
            null;
          const patient = patients.find((p) => p.rm === booking.rm || p.memberNo === booking.memberNo);
          const memberId = booking.memberNo || patient?.memberNo || booking.rm || '—';
          const items = Array.isArray(invoice?.items) ? invoice.items : [];
          const mainService =
            String(booking.serviceName ?? '').trim() ||
            items.find((item) => !item?.visitService)?.label ||
            '—';
          const addOns = items
            .filter((item) => item?.visitService)
            .map((item) => (Number(item.qty) > 1 ? `${item.label} ×${item.qty}` : item.label));
          let status = 'in_progress';
          if (invoice?.status === 'Paid') status = 'paid';
          else if (booking.status === 'Completed') status = 'done';
          else if (booking.therapistCompletedAt || invoice?.stage === 'Ready') status = 'waiting';
          const serviceDate = booking.date || '';
          return {
            code: booking.code,
            serviceDate,
            serviceTime: booking.time || '',
            memberName: booking.name || invoice?.patient || '—',
            memberId,
            mainService,
            addOns,
            status,
            therapistId: booking.therapistId,
            therapistName: booking.therapistName || booking.therapistId,
            createdAt: booking.therapistStartedAt || booking.createdAt || '',
          };
        })
        .filter((row) => {
          if (therapistId && row.therapistId !== therapistId) return false;
          if (from && (!row.serviceDate || row.serviceDate < from)) return false;
          if (to && (!row.serviceDate || row.serviceDate > to)) return false;
          if (q) {
            const hay = `${row.memberName} ${row.memberId} ${row.code} ${row.mainService}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          const dateDiff = String(b.serviceDate).localeCompare(String(a.serviceDate));
          if (dateDiff !== 0) return dateDiff;
          const timeDiff = String(b.serviceTime).localeCompare(String(a.serviceTime));
          if (timeDiff !== 0) return timeDiff;
          return String(b.createdAt).localeCompare(String(a.createdAt));
        });
      const totalCount = rows.length;
      const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
      const page = Math.min(pageCount, Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1));
      const start = (page - 1) * pageSize;
      res.json({
        items: rows.slice(start, start + pageSize),
        totalCount,
        page,
        pageSize,
        pageCount,
        therapists: Array.from(therapistsMap.values()),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/invoices', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const { status, stage } = req.query;
      const items = (await readState()).invoices.filter(
        (row) => (!status || row.status === status) && (!stage || row.stage === stage),
      );
      res.json({ items, total: items.length });
    } catch (error) {
      next(error);
    }
  });

  // Tagihan dan pembayaran hanya dibuat/diubah di meja apotek. Dokter tetap
  // boleh melihat invoice, tetapi tidak boleh membuat atau mengubah status
  // pembayaran lewat API.
  router.post('/invoices', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const invoice = req.body?.invoice;
      if (!invoice?.id) {
        bad(res, 'invoice.id wajib diisi');
        return;
      }
      let entry = invoice.transactionId
        ? { ...invoice, transactionId: String(invoice.transactionId).trim().toUpperCase() }
        : invoice;
      if (req.staff?.role === 'dokter') {
        const items = normalizeInvoiceItems(invoice.items);
        if (!items) {
          bad(res, 'items invoice tidak valid');
          return;
        }
        // Dokter hanya boleh menerbitkan tagihan terbuka; status pembayaran
        // tetap wewenang apoteker/superadmin.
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
      await apply((state) => {
        // POST hanya membuat invoice baru. Invoice yang sudah ada tidak boleh
        // ditimpa, apalagi yang sudah lunas; perubahan lewat PATCH.
        const existing = state.invoices.find((row) => row.id === entry.id);
        if (existing) {
          throw existing.status === 'Paid'
            ? reject(409, 'Invoice sudah lunas dan tidak dapat diubah.', 'invoice_locked')
            : reject(
                409,
                'Invoice dengan ID ini sudah ada. Gunakan PATCH untuk mengubah invoice terbuka.',
                'invoice_exists',
              );
        }
        state.invoices.push(entry);
      });
      res.status(201).json({ invoice: entry });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      if (error?.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.patch('/invoices/:id', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      let patch = req.body?.patch ?? {};
      if (req.staff?.role === 'dokter') {
        const keys = Object.keys(patch);
        if (keys.some((key) => key !== 'items' && key !== 'stage')) {
          bad(res, 'Dokter hanya boleh menambah item layanan atau menandai siap bayar.');
          return;
        }
        if (
          'stage' in patch &&
          patch.stage !== 'Waiting Pharmacy' &&
          patch.stage !== 'Ready'
        ) {
          bad(res, 'Stage invoice tidak valid.');
          return;
        }
      }
      if ('items' in patch) {
        let items = normalizeInvoiceItems(patch.items);
        if (!items) {
          bad(res, 'items invoice tidak valid');
          return;
        }
        if (req.staff?.role === 'terapis') {
          // Baris layanan terapis selalu membawa identitas dari sesi aktif.
          items = items.map((item) =>
            item?.visitService
              ? {
                  ...item,
                  therapistId: req.staff.staffId,
                  therapistName: req.staff.name,
                }
              : item,
          );
        }
        patch = { ...patch, items };
      }
      if ('transactionId' in patch) {
        patch = {
          ...patch,
          transactionId: String(patch.transactionId ?? '').trim().toUpperCase(),
        };
      }
      const state = await apply((draft) => {
        const index = draft.invoices.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        const current = draft.invoices[index];
        // Invoice yang sudah dibayar tidak boleh diubah nominal/statusnya lewat
        // PATCH biasa; perubahan non-finansial seperti stage tetap diizinkan.
        const lockedFields = [
          'status',
          'total',
          'items',
          'discountPercent',
          'discountApplied',
          'discountType',
          'discountValue',
          'discountAmount',
          'tendered',
          'method',
          'paidAt',
          'transactionId',
          'cashier',
          'edcReference',
        ];
        if (
          current.status === 'Paid' &&
          lockedFields.some((key) => key in patch && patch[key] !== current[key])
        ) {
          throw new Error('invoice_locked');
        }
        draft.invoices[index] = { ...current, ...patch, id: current.id };
      });
      res.json({ invoice: state.invoices.find((row) => row.id === req.params.id) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (error.message === 'invoice_locked') {
        res.status(409).json({
          error: {
            code: 'invoice_locked',
            message: 'Invoice sudah dibayar dan tidak bisa diubah. Batalkan lewat Super Admin.',
          },
        });
        return;
      }
      next(error);
    }
  });

  router.post('/invoices/:id/pay', allow('register', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const payment = req.body?.payment;
      if (!payment || typeof payment !== 'object') {
        bad(res, 'payment wajib berupa objek');
        return;
      }
      const state = await apply((draft) => {
        const index = draft.invoices.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        const existing = draft.invoices[index];
        // Hanya field pembayaran yang boleh diubah klien; field identitas dan
        // item tagihan tidak boleh ditimpa lewat endpoint ini.
        const allowed = [
          'status',
          'method',
          'total',
          'tendered',
          'discountApplied',
          'discountPercent',
          'discountType',
          'discountValue',
          'discountAmount',
          'paidAt',
          'transactionId',
          'edcReference',
        ];
        const patch = Object.fromEntries(
          Object.entries(payment).filter(([key]) => allowed.includes(key)),
        );
        if (patch.status !== 'Paid') {
          throw reject(400, 'Status pembayaran harus Paid.');
        }
        if (patch.method !== undefined && !PAYMENT_METHODS.includes(patch.method)) {
          throw reject(400, 'Metode pembayaran tidak dikenal.');
        }
        const paidMethod = patch.method ?? existing.method ?? 'Cash (Tunai)';
        const edcReference = String(patch.edcReference ?? '').trim();
        if (paidMethod !== 'Cash (Tunai)' && edcReference.length < 4) {
          throw reject(
            400,
            'Kode transaksi / approval code EDC wajib diisi untuk pembayaran QRIS atau kartu.',
            'edc_reference_required',
          );
        }
        if (edcReference) patch.edcReference = edcReference.slice(0, 80);
        else delete patch.edcReference;
        const subtotal = invoiceSubtotalOf(existing);
        if (
          patch.total !== undefined &&
          (!Number.isFinite(Number(patch.total)) || Number(patch.total) > subtotal)
        ) {
          throw reject(400, 'Nominal pembayaran tidak valid.');
        }
        // Diskon selalu dihitung ulang di server agar total tidak bisa dimanipulasi klien.
        const discountType =
          patch.discountType ?? existing.discountType ?? 'percent';
        if (discountType !== 'percent' && discountType !== 'nominal') {
          throw reject(422, 'Tipe diskon harus percent atau nominal.', 'invalid_discount_type');
        }
        const rawDiscountValue = Number(
          patch.discountValue ??
            existing.discountValue ??
            (patch.discountType || existing.discountType ? 0 : existing.discountPercent ?? 0),
        );
        if (!Number.isFinite(rawDiscountValue) || rawDiscountValue < 0) {
          throw reject(422, 'Nilai diskon tidak valid.', 'invalid_discount');
        }
        let discountAmount;
        if (discountType === 'percent') {
          if (rawDiscountValue > 100) {
            throw reject(422, 'Diskon persen harus antara 0 dan 100.', 'invalid_discount');
          }
          discountAmount = Math.round((subtotal * rawDiscountValue) / 100);
        } else {
          if (rawDiscountValue > subtotal) {
            throw reject(422, 'Diskon nominal tidak boleh melebihi subtotal.', 'invalid_discount');
          }
          discountAmount = Math.round(rawDiscountValue);
        }
        if (!Number.isFinite(discountAmount) || discountAmount < 0 || discountAmount > subtotal) {
          throw reject(422, 'Nominal diskon tidak valid.', 'invalid_discount');
        }
        const hasStructuredDiscount =
          patch.discountType !== undefined ||
          patch.discountValue !== undefined ||
          existing.discountType !== undefined ||
          existing.discountApplied === true;
        const total = hasStructuredDiscount
          ? Math.max(0, subtotal - discountAmount)
          : Math.min(
              subtotal,
              Math.max(0, Number(patch.total ?? existing.total ?? subtotal)),
            );
        patch.total = total;
        patch.discountType = discountType;
        patch.discountValue = rawDiscountValue;
        patch.discountAmount = discountAmount;
        patch.discountApplied = discountAmount > 0;
        patch.discountPercent =
          subtotal > 0 ? Math.round((discountAmount / subtotal) * 10000) / 100 : 0;
        if (patch.tendered !== undefined) {
          const tendered = Number(patch.tendered);
          if (!Number.isFinite(tendered) || tendered < total) {
            throw reject(400, 'Uang diterima kurang dari total tagihan.');
          }
          patch.tendered = tendered;
        }
        if (patch.transactionId !== undefined) {
          patch.transactionId = String(patch.transactionId).trim().toUpperCase();
        }
        const merged = { ...existing, ...patch, id: existing.id };
        const taken = new Set(
          draft.invoices
            .filter((row) => row.id !== req.params.id)
            .map((row) => String(row.transactionId ?? '').trim().toUpperCase())
            .filter(Boolean),
        );
        const requestedId = String(merged.transactionId ?? '').trim().toUpperCase();
        merged.transactionId =
          requestedId && !taken.has(requestedId)
            ? requestedId
            : nextTransactionId(draft.invoices);
        if (!merged.paidAt) merged.paidAt = new Date().toISOString();
        if (!merged.cashier && req.staff?.name) merged.cashier = req.staff.name;
        const linkedBooking = (draft.bookings ?? []).find((row) => row.code === merged.code);
        if (linkedBooking?.handledBy === 'therapist') {
          // Identitas terapis pada transaksi diambil dari kunjungan (yang dicatat
          // dari sesi terapis), bukan dari input klien.
          merged.therapistId = linkedBooking.therapistId ?? merged.therapistId;
          merged.therapistName = linkedBooking.therapistName ?? merged.therapistName;
        }
        draft.invoices[index] = merged;
      });
      const settled = state.invoices.find((row) => row.id === req.params.id);
      if (settled?.status === 'Paid') {
        void notifyCashPayment(settled, req.staff?.name ?? '');
      }
      res.locals.auditDetail = `ID: ${req.params.id} · Rp${Number(payment.total ?? 0).toLocaleString('id-ID')}`;
      res.json({ invoice: settled });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (error?.status) {
        res.status(error.status).json({ error: { code: 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.get('/calls/current', allow('register', 'dokter', 'apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      const state = await readState();
      res.json({
        call: state.activeCall ?? null,
        calledCodes: state.calledCodes ?? [],
        history: (state.callHistory ?? []).slice(0, 20),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/calls', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const call = req.body?.call;
      if (!call?.code || !call?.point) {
        bad(res, 'call.code dan call.point wajib diisi');
        return;
      }
      if (
        String(call.code).length > 80 ||
        String(call.point).length > 120 ||
        String(call.name ?? '').length > 120 ||
        (call.codes !== undefined && (!Array.isArray(call.codes) || call.codes.length > 200))
      ) {
        bad(res, 'Data panggilan terlalu panjang atau tidak valid.');
        return;
      }
      const stored = {
        ...call,
        status: call.status === 'pending' ? 'pending' : call.status === 'rejected' ? 'rejected' : 'approved',
        device: call.device || deviceOf(req),
        calledAt: Number(call.calledAt) || Date.now(),
      };
      // Idempoten: klik ganda / retry jaringan dalam 2 detik tidak menambah
      // panggilan baru atau memutar ulang pengumuman.
      const current = await readState();
      const last = (current.callHistory ?? [])[0];
      const pending = current.activeCall;
      if (
        (last &&
          last.code === stored.code &&
          last.point === stored.point &&
          Date.now() - Number(last.calledAt ?? 0) < 2000) ||
        (stored.status === 'pending' &&
          pending &&
          pending.status === 'pending' &&
          pending.code === stored.code &&
          Date.now() - Number(pending.calledAt ?? 0) < 2000)
      ) {
        res.status(200).json({ call: pending ?? last, duplicate: true });
        return;
      }
      const state = await apply((draft) => {
        draft.activeCall = stored;
        // Permintaan panggilan dari front desk belum diputar di layar antrean
        // sampai dokter memvalidasi, jadi riwayat belum dianggap panggilan.
        if (stored.status === 'approved') {
          draft.callHistory = [stored, ...(draft.callHistory ?? [])].slice(0, 20);
          const codes = stored.codes?.length ? stored.codes : [stored.code];
          draft.calledCodes = [...new Set([...codes, ...(draft.calledCodes ?? [])])].slice(0, 200);
        }
        return 'call';
      });
      // Log aktivitas: siapa (actor audit), pasien, titik panggil, perangkat.
      res.locals.auditDetail = [stored.code, stored.name, stored.point, stored.device]
        .filter(Boolean)
        .join(' · ');
      res.status(201).json({ call: state.activeCall });
    } catch (error) {
      next(error);
    }
  });
  router.delete('/calls', allow('register', 'dokter', 'apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      await apply((state) => {
        state.activeCall = null;
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/settings', allow('register', 'dokter', 'apoteker', 'terapis', 'superadmin'), async (_req, res, next) => {
    try {
      const state = await readState();
      res.json({ settings: state.settings, displayCode: state.displayCode });
    } catch (error) {
      next(error);
    }
  });

  router.put(
    '/settings',
    allow('register', 'dokter', 'superadmin'),
    async (req, res, next) => {
    try {
      const { settings, displayCode } = req.body ?? {};
      if (settings === undefined && displayCode === undefined) {
        bad(res, 'settings atau displayCode wajib diisi');
        return;
      }
      const cleanSettings = settings === undefined ? undefined : normalizeClinicSettings(settings);
      if (settings !== undefined && !cleanSettings) {
        bad(res, 'Pengaturan praktik tidak valid.');
        return;
      }
      const cleanCode = displayCode === undefined ? undefined : String(displayCode).trim();
      if (cleanCode !== undefined && !/^\d{4,12}$/.test(cleanCode)) {
        bad(res, 'Kode display harus 4–12 digit angka.');
        return;
      }
      await apply((state) => {
        if (cleanSettings !== undefined) state.settings = cleanSettings;
        if (cleanCode !== undefined) state.displayCode = cleanCode;
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/stock', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const q = String(req.query?.q ?? '').trim().toLowerCase();
      const items = (await readState()).stock;
      res.json({
        items: q
          ? items.filter((item) =>
              [item.code, item.name].some((value) =>
                String(value ?? '').toLowerCase().includes(q),
              ),
            )
          : items,
      });
    } catch (error) {
      next(error);
    }
  });

  const normalizeStockCount = (value) => {
    // null = stok tidak terbatas; angka = stok terbatas (bilangan bulat >= 0).
    if (value === null) return null;
    if (value === undefined || value === '') return null;
    const count = Number(value);
    if (!Number.isFinite(count) || count < 0 || !Number.isInteger(count)) {
      throw reject(400, 'Jumlah stok harus berupa bilangan bulat 0 atau lebih, atau null untuk tidak terbatas.');
    }
    return count;
  };

  const MEDICINE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{1,23}$/;
  const normalizeMedicineCode = (value) => String(value ?? '').trim().toUpperCase();
  const nextMedicineCodeFor = (state) => {
    const used = [
      ...(state.catalog ?? []).map((row) => row.code ?? ''),
      ...(state.stock ?? []).map((row) => row.code ?? ''),
    ];
    let highest = 0;
    for (const code of used) {
      const match = normalizeMedicineCode(code).match(/^OBT-(\d+)$/);
      const value = Number.parseInt(match?.[1] ?? '', 10);
      if (Number.isFinite(value) && value > highest) highest = value;
    }
    const set = new Set(used.map((code) => normalizeMedicineCode(code)));
    let next = highest + 1;
    let candidate = `OBT-${String(next).padStart(3, '0')}`;
    while (set.has(candidate)) {
      next += 1;
      candidate = `OBT-${String(next).padStart(3, '0')}`;
    }
    return candidate;
  };
  const assertMedicineCode = (state, rawCode, ignoreName) => {
    if (rawCode === undefined || rawCode === null) return undefined;
    const code = normalizeMedicineCode(rawCode);
    if (!code) return undefined;
    if (!MEDICINE_CODE_PATTERN.test(code)) {
      throw reject(
        400,
        'Kode obat tidak valid. Gunakan huruf/angka, titik, garis bawah, atau tanda hubung (2–24 karakter).',
      );
    }
    const ignore = String(ignoreName ?? '').trim().toLowerCase();
    const duplicate =
      (state.catalog ?? []).some(
        (row) =>
          String(row.name ?? '').trim().toLowerCase() !== ignore &&
          normalizeMedicineCode(row.code) === code,
      ) ||
      (state.stock ?? []).some(
        (row) =>
          String(row.name ?? '').trim().toLowerCase() !== ignore &&
          normalizeMedicineCode(row.code) === code,
      );
    if (duplicate) throw reject(409, 'Kode obat sudah dipakai obat lain.');
    return code;
  };

  router.post('/stock', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const incoming = req.body?.item;
      if (!incoming?.name || typeof incoming !== 'object' || Array.isArray(incoming)) {
        bad(res, 'item.name wajib diisi');
        return;
      }
      if (String(incoming.name).trim().length > 160) {
        bad(res, 'Nama item stok maksimal 160 karakter.');
        return;
      }
      const item = { ...incoming, count: normalizeStockCount(incoming.count) };
      await apply((state) => {
        const code = assertMedicineCode(state, incoming.code, incoming.name) ?? nextMedicineCodeFor(state);
        item.code = code;
        upsert(state.stock, 'name', item);
      });
      res.status(201).json({ item });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      if (error.status) {
        res.status(error.status).json({ error: { code: 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/stock-entry', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const { originalName, drug, item: incomingItem } = req.body ?? {};
      if (!originalName || !incomingItem) {
        bad(res, 'originalName dan item wajib diisi');
        return;
      }
      const item = { ...incomingItem, count: normalizeStockCount(incomingItem.count) };
      await apply((state) => {
        const code = assertMedicineCode(state, drug?.code ?? item.code, item.name ?? originalName);
        if (code) {
          item.code = code;
          if (drug) drug.code = code;
        }
        if (drug) {
          const index = state.catalog.findIndex((row) => row.name === originalName);
          if (index >= 0) state.catalog[index] = { ...state.catalog[index], ...drug };
          else state.catalog.push(drug);
        }
        const stockIndex = state.stock.findIndex((row) => row.name === originalName);
        if (stockIndex >= 0) state.stock[stockIndex] = { ...state.stock[stockIndex], ...item };
        else state.stock.push(item);
        if (item.name !== originalName) {
          state.prescriptions = state.prescriptions.map((rx) => ({
            ...rx,
            items: (rx.items ?? []).map((row) =>
              row.name === originalName ? { ...row, name: item.name } : row,
            ),
          }));
        }
      });
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.get('/drugs', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const q = String(req.query?.q ?? '').trim().toLowerCase();
      const items = (await readState()).catalog;
      res.json({
        items: q
          ? items.filter((item) =>
              [item.code, item.name].some((value) =>
                String(value ?? '').toLowerCase().includes(q),
              ),
            )
          : items,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/drugs', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const { drug, item: incomingItem } = req.body ?? {};
      if (!drug?.name || typeof drug !== 'object' || Array.isArray(drug)) {
        bad(res, 'drug.name wajib diisi');
        return;
      }
      if (String(drug.name).trim().length > 160) {
        bad(res, 'Nama obat maksimal 160 karakter.');
        return;
      }
      const item = incomingItem
        ? { ...incomingItem, count: normalizeStockCount(incomingItem.count) }
        : undefined;
      await apply((state) => {
        const code = assertMedicineCode(state, drug.code, drug.name) ?? nextMedicineCodeFor(state);
        drug.code = code;
        if (item) item.code = code;
        upsert(state.catalog, 'name', drug);
        if (item) upsert(state.stock, 'name', item);
      });
      res.status(201).json({ drug });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      if (error.status) {
        res.status(error.status).json({ error: { code: 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.delete('/stock/:name', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const name = decodeURIComponent(req.params.name);
      const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
      const actorId = req.staff?.staffId ?? req.staff?.id ?? '-';
      await apply((draft) => {
        const item = (draft.stock ?? []).find((row) => row.name === name);
        const drug = (draft.catalog ?? []).find((row) => row.name === name);
        if (!item && !drug) throw reject(404, 'Obat tidak ditemukan.', 'not_found');
        const stamp = new Date().toISOString();
        if (item) {
          item.deletedAt = stamp;
          item.deletedBy = actorId;
          if (reason) item.deletedReason = reason;
        }
        if (drug) {
          drug.deletedAt = stamp;
          drug.deletedBy = actorId;
        }
      });
      res.locals.auditAction = 'Hapus obat';
      res.locals.auditDetail = `${name}${reason ? ` · ${reason}` : ''}`;
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/stock/:name/restore', allow('superadmin'), async (req, res, next) => {
    try {
      const name = decodeURIComponent(req.params.name);
      await apply((draft) => {
        const item = (draft.stock ?? []).find((row) => row.name === name);
        const drug = (draft.catalog ?? []).find((row) => row.name === name);
        if (!item && !drug) throw reject(404, 'Obat tidak ditemukan.', 'not_found');
        for (const row of [item, drug]) {
          if (!row) continue;
          delete row.deletedAt;
          delete row.deletedBy;
          delete row.deletedReason;
        }
      });
      res.locals.auditAction = 'Pulihkan obat';
      res.locals.auditDetail = name;
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.get('/services', allow('dokter', 'apoteker', 'superadmin', 'register', 'terapis'), async (req, res, next) => {
    try {
      const includeDeleted = req.query.includeDeleted === '1' && req.staff?.role === 'superadmin';
      const items = (await readState()).services ?? [];
      res.json({ items: includeDeleted ? items : items.filter((row) => !row.deletedAt) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/services', allow('dokter', 'superadmin'), async (req, res, next) => {
    try {
      const input = req.body?.service;
      if (!input?.name || !input?.category) {
        bad(res, 'service.name dan service.category wajib diisi');
        return;
      }
      const price = Math.round(Number(input.price));
      if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
        bad(res, 'Harga layanan tidak valid');
        return;
      }
      const service = {
        id: String(input.id || `svc-${Date.now()}`).slice(0, 80),
        name: String(input.name).trim().slice(0, 160),
        category: String(input.category).trim().slice(0, 80),
        price,
        note: String(input.note ?? '').trim().slice(0, 300) || undefined,
        active: input.active !== false,
        handledBy: input.handledBy === 'therapist' ? 'therapist' : input.handledBy === 'doctor' ? 'doctor' : undefined,
      };
      await apply((state) => {
        state.services = Array.isArray(state.services) ? state.services : [];
        upsert(state.services, 'id', service);
      });
      res.status(201).json({ service });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.patch('/services/:id', allow('dokter', 'superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? {};
      const allowed = ['name', 'category', 'price', 'note', 'active', 'handledBy'];
      const clean = Object.fromEntries(
        Object.entries(patch).filter(([key]) => allowed.includes(key)),
      );
      if (Object.keys(clean).length === 0) {
        bad(res, 'Tidak ada perubahan layanan');
        return;
      }
      if ('name' in clean) clean.name = String(clean.name).trim().slice(0, 160);
      if ('category' in clean) clean.category = String(clean.category).trim().slice(0, 80);
      if ('note' in clean) clean.note = String(clean.note ?? '').trim().slice(0, 300) || undefined;
      if ('price' in clean) {
        const price = Math.round(Number(clean.price));
        if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
          bad(res, 'Harga layanan tidak valid');
          return;
        }
        clean.price = price;
      }
      if ('active' in clean) clean.active = clean.active !== false;
      if ('handledBy' in clean) {
        if (clean.handledBy !== 'doctor' && clean.handledBy !== 'therapist') {
          bad(res, 'handledBy harus doctor atau therapist');
          return;
        }
      }
      const state = await apply((draft) => {
        const index = (draft.services ?? []).findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        draft.services[index] = { ...draft.services[index], ...clean, id: req.params.id };
      });
      res.json({ service: state.services.find((row) => row.id === req.params.id) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  router.delete('/services/:id', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const reason = String(req.body?.reason ?? '').trim().slice(0, 300);
      const actorId = req.staff?.staffId ?? req.staff?.id ?? '-';
      await apply((draft) => {
        const index = (draft.services ?? []).findIndex((row) => row.id === req.params.id);
        if (index < 0) throw reject(404, 'Layanan tidak ditemukan.', 'not_found');
        const target = draft.services[index];
        target.deletedAt = new Date().toISOString();
        target.deletedBy = actorId;
        if (reason) target.deletedReason = reason;
      });
      res.locals.auditAction = 'Hapus layanan';
      res.locals.auditDetail = `${req.params.id}${reason ? ` · ${reason}` : ''}`;
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/services/:id/restore', allow('superadmin'), async (req, res, next) => {
    try {
      await apply((draft) => {
        const index = (draft.services ?? []).findIndex((row) => row.id === req.params.id);
        if (index < 0) throw reject(404, 'Layanan tidak ditemukan.', 'not_found');
        const target = draft.services[index];
        delete target.deletedAt;
        delete target.deletedBy;
        delete target.deletedReason;
      });
      res.locals.auditAction = 'Pulihkan layanan';
      res.locals.auditDetail = req.params.id;
      res.json({ ok: true });
    } catch (error) {
      if (error.status) {
        res.status(error.status).json({ error: { code: error.code ?? 'rejected', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.use((_req, res) => {
    res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.status(405).json({ error: { code: 'method_not_allowed' } });
  });

  return router;
}
