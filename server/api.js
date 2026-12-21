import express from 'express';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { hashPassword, sanitizeStaff, sanitizeState, verifyPassword } from './auth.js';
import { nikTaken, normalizePhone, phoneTaken } from './phone.js';
import { envValue } from './env.js';
import multer from 'multer';
import sharp from 'sharp';
import { deleteR2Object, getR2Object, listR2Objects, r2Configured, uploadR2Object } from './r2.js';
import { discordConfigured, notifyCashPayment, notifyPayment } from './discord.js';
import QRCode from 'qrcode';
import { buildReceiptDocumentHtml } from '../src/lib/receiptDoc.ts';
import { buildMedicalRecordDocumentHtml } from '../src/lib/medicalRecordDoc.ts';
import { buildTicketDocumentHtml } from '../src/lib/ticketDoc.ts';
import { escapeHtml } from '../src/lib/escapeHtml.ts';
import { uniqueTicketId } from './ticket.js';
import { recordPdfFilename, safePdfFilename } from '../src/lib/pdfFilename.ts';
import { CLINIC, DOCTOR } from '../src/lib/clinicConfig.ts';
import {
  createCheckoutPayment,
  createQrisPayment,
  dokuCheckoutConfigured,
  dokuMode,
  dokuQrisConfigured,
  queryCheckoutStatus,
  queryQrisPayment,
  verifyDokuNotification,
} from './doku.js';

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
const ALLOWED_IMAGE_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif']);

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

/** Jam konsultasi bawaan mengikuti jam operasional klinik. */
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

/** Bersihkan & validasi objek pengaturan klinik; null bila ada isian tidak sah. */
const normalizeClinicSettings = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const openTime = input.openTime ?? '09:00';
  const closeTime = input.closeTime ?? '21:00';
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
  const fallbackConsultation = defaultConsultationDays(openTime, closeTime, closedDays);
  const consultation = normalizeConsultationSettings(input.consultation, fallbackConsultation);
  if (!consultation) return null;
  return {
    openTime,
    closeTime,
    slotMinutes,
    closedDays: [...new Set(closedDays)].sort(),
    holidays: [...new Set(holidays)].sort(),
    timezone,
    confidentialPrint,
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

// Jam dinding "sekarang" di zona waktu klinik (bukan zona waktu server/pasien).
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
  'POST /auth/logout': 'Logout',
  'POST /public/bookings': 'Booking publik',
  'PUT /state': 'Sinkronisasi state',
  'GET /audit': 'Buka log aktivitas',
  'POST /staff': 'Tambah staf',
  'PATCH /staff/:id': 'Ubah data staf',
  'POST /patients': 'Tambah pasien',
  'PATCH /patients/:rm': 'Ubah data pasien',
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
  'GET /services': 'Buka katalog layanan',
  'POST /services': 'Tambah layanan',
  'PATCH /services/:id': 'Ubah layanan',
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

const nextMemberNo = (patients) => {
  const taken = new Set(patients.map((patient) => patient.memberNo).filter(Boolean));
  const stamp = Date.now();
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidate = `MB-${stamp}-${randomSuffix(5)}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `MB-${stamp}-${randomSuffix(8)}`;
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

export function createApiRouter({ store, auth, keys, audit, payments, pdf, linkSecret }) {
  if (!store) throw new Error('createApiRouter: store wajib diisi');
  if (!auth) throw new Error('createApiRouter: auth wajib diisi');

  const router = express.Router();

  // Tautan pembayaran publik memakai token opaque pendek yang disimpan di
  // record pembayaran, bukan ID transaksi maupun query token panjang.
  const PAYMENT_LINK_TTL_MS = 24 * 60 * 60 * 1000;
  const requestOrigin = (req) => {
    const forwardedHost = String(req.headers['x-forwarded-host'] ?? '')
      .split(',')[0]
      .trim();
    const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = forwardedHost || String(req.headers.host ?? '').split(',')[0].trim();
    const proto =
      forwardedProto === 'https' || forwardedProto === 'http'
        ? forwardedProto
        : req.protocol || 'http';
    if (/^[A-Za-z0-9.\-:\[\]]{1,255}$/.test(host)) return `${proto}://${host}`;
    return envValue('APP_URL', `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  };
  const newPublicToken = () => randomBytes(12).toString('base64url');
  const publicPaymentUrlOf = (base, token) => `${base}/bayar/${encodeURIComponent(token)}`;
  const publicPaymentReturnUrlOf = (base, token) => `${base}/bayar/${encodeURIComponent(token)}/selesai`;
  const issuePublicLink = async (payment, base) => {
    let token = payment.publicToken;
    let exp = Date.parse(payment.publicTokenExp ?? '');
    if (!token || !Number.isFinite(exp) || exp <= Date.now() + 60_000) {
      token = newPublicToken();
      exp = Date.now() + PAYMENT_LINK_TTL_MS;
      await payments.update(payment.id, {
        publicToken: token,
        publicTokenExp: new Date(exp).toISOString(),
      });
    }
    return {
      url: publicPaymentUrlOf(base, token),
      expiresAt: new Date(exp).toISOString(),
    };
  };
  const paymentLinkKey = linkSecret || randomBytes(32);
  const verifyPaymentLink = (id, token) => {
    if (!token) return false;
    const [payload, mac] = String(token).split('.');
    if (!payload || !mac) return false;
    const expected = createHmac('sha256', paymentLinkKey)
      .update(`payment-link.${payload}`)
      .digest('base64url');
    if (expected.length !== mac.length) return false;
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return false;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data?.id || String(data.id) !== String(id) || !Number.isFinite(data?.exp)) return false;
      return data.exp > Date.now();
    } catch {
      return false;
    }
  };

  router.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host === req.headers.host) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
        }
      } catch {
      }
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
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
      // Simpan body mentah untuk verifikasi signature notifikasi DOKU.
      verify: (req, _res, buffer) => {
        req.rawBody = Buffer.from(buffer);
      },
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
      'catalog',
      'services',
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
    return keys.reduce((acc, key) => {
      if (key in safe) acc[key] = safe[key];
      return acc;
    }, {});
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
  const allow = (...roles) => (req, res, next) => {
    if (!req.staff) return unauth(res);
    if (!roles.includes(req.staff.role)) return forbidden(res);
    next();
  };

  const authGate = async (req, res, next) => {
    try {
      const session = auth.get(req);
      if (session) {
        req.staff = session;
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

  // Staf yang masih memakai password awal hanya boleh membaca sesi, mengganti
  // password, atau logout. Klien hanya pertahanan berlapis; server sumber aturan.
  const needsOnboarding = (member) =>
    member?.mustChangePassword === true || !String(member?.name ?? '').trim();
  const MUST_CHANGE_ALLOWED = new Set([
    'GET /auth/me',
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
      const state = await readState();
      const member = state.staff.find((row) => row.id === req.staff.staffId);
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

  /** Tandai invoice lunas saat pembayaran DOKU sukses (webhook/sync/simulasi). */
  const markPaymentPaid = async (payment, paidAt = new Date().toISOString()) => {
    const state = await apply((draft) => {
      const invoice = draft.invoices.find(
        (row) =>
          row.id === payment.invoiceId ||
          (row.invoiceNo === payment.invoiceNo && row.code === payment.code),
      );
      if (!invoice || invoice.status === 'Paid') return;
      const subtotal = invoiceSubtotalOf(invoice);
      const amount = Number(payment.amount ?? 0);
      invoice.status = 'Paid';
      invoice.method =
        payment.method === 'qris'
          ? 'QRIS'
          : payment.method === 'card'
            ? 'Debit / Credit Card'
            : 'Cash (Tunai)';
      invoice.total = amount;
      invoice.tendered = amount;
      invoice.discountApplied = subtotal > 0 && amount < subtotal;
      invoice.discountPercent =
        subtotal > 0 && amount < subtotal ? Math.round(((subtotal - amount) / subtotal) * 100) : 0;
      invoice.paidAt = paidAt;
      invoice.transactionId = String(payment.id).trim().toUpperCase();
      if (payment.cashier) invoice.cashier = payment.cashier;
      // Pembayaran lunas = kunjungan selesai; lakukan di server agar tetap
      // terjadi walau halaman kasir sudah ditutup saat webhook DOKU masuk.
      const booking = draft.bookings?.find((row) => row.code === invoice.code);
      if (booking && booking.status !== 'Completed') booking.status = 'Completed';
      (draft.prescriptions ?? [])
        .filter((rx) => rx.code === invoice.code && rx.status !== 'Completed')
        .forEach((rx) => {
          rx.status = 'Completed';
        });
    });
    const invoice = state.invoices?.find((row) => row.id === payment.invoiceId) ?? null;
    // Hanya kirim sekali saat transisi ke lunas (webhook + sync bisa balapan).
    if (invoice && invoice.paidAt === paidAt) {
      void notifyPayment(
        { ...payment, status: 'paid', paidAt, cashier: invoice.cashier ?? payment.cashier },
        'paid',
      );
    }
    return invoice;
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
      closeTime: '21:00',
      slotMinutes: 30,
      closedDays: [0],
      holidays: [],
      timezone: 'Asia/Jakarta',
      confidentialPrint: true,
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

  const availabilityOf = (state, date, category = 'Kulit') => {
    const settings = settingsOf(state);
    const isConsultation = category !== 'Resep';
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
    const capacity = quotaForDate(settings, date, category);
    const slots = slotTimesForDate(settings, date, category).map((time) => {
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
      res.json(availabilityOf(await readState(), date, category));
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
      const availability = availabilityOf(state, date, category);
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

      const skipPatient = category === 'Resep' && body.skipPatient === true;
      const existingByPhone = skipPatient
        ? null
        : (state.patients
            .filter((patient) => phone.length >= 6 && normalizePhone(patient.phone) === phone)
            .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ??
          null);
      const requested = requestedRm
        ? state.patients.find((patient) => patient.rm === requestedRm)
        : null;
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
          patient.memberNo = nextMemberNo(state.patients);
        }
      }

      const booking = {
        code: nextQueueCode(state.bookings, category, date),
        publicId: uniqueTicketId(state.bookings),
        rm: patient?.rm,
        name: patient?.name || name,
        phone: normalizePhone(patient?.phone) || phone,
        category,
        time,
        status: 'Booked',
        day: dayOf(date),
        date,
        online: true,
        concern: concern || undefined,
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

  // Endpoint ping sangat ringan untuk indikator latensi. Tanpa auth dan tanpa
  // baca state supaya tidak menambah beban atau membocorkan data.
  router.get('/ping', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, t: Date.now() });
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

  // Server-Sent Events: didukung staf (cookie sesi) maupun layar antrean
  // (cookie display). Proxy tunnel harus meneruskan stream tanpa buffering;
  // header X-Accel-Buffering mematikan buffer pada nginx. Bila SSE terputus,
  // klien tetap menyinkronkan state lewat polling sebagai cadangan.
  router.get('/events', authGate, mustChangePasswordGate, async (req, res, next) => {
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

  router.get('/bootstrap', authGate, mustChangePasswordGate, allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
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
      const { staffId = '', password = '' } = req.body ?? {};
      const id = String(staffId).trim().toUpperCase();
      if (loginBlocked(req, res, id)) return;
      const state = await readState();
      const member = state.staff.find((row) => String(row.id).toUpperCase() === id);
      if (!member) {
        noteLoginFailure(req, id);
        res.status(401).json({ ok: false, code: 'invalid-id' });
        return;
      }
      if (!member.active) {
        res.status(403).json({ ok: false, code: 'inactive' });
        return;
      }
      const check = verifyPassword(password, member);
      if (!check.ok) {
        noteLoginFailure(req, id);
        res.status(401).json({ ok: false, code: 'password' });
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
      const token = auth.create(member);
      res.locals.auditActor = member;
      res.locals.auditDetail = `Staff ID ${member.id} · ${clientSummary(req)}`;
      res.setHeader('Set-Cookie', [
        auth.cookie(token, req),
        auth.refreshCookie(auth.createRefresh(member), req),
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
      if (!member || !member.active || auth.refreshVersion(member) !== data.pv) {
        res.status(401).json({ ok: false });
        return;
      }
      const token = auth.create(member);
      res.setHeader('Set-Cookie', [
        auth.cookie(token, req),
        auth.refreshCookie(auth.createRefresh(member), req),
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
      let pipeline;
      try {
        const probe = sharp(file.buffer, { failOn: 'none' });
        const meta = await probe.metadata();
        if (!ALLOWED_IMAGE_FORMATS.has(String(meta.format ?? '').toLowerCase())) {
          res.status(415).json({
            error: {
              code: 'invalid_image',
              message: 'Format foto harus JPG, PNG, WEBP, atau HEIC.',
            },
          });
          return;
        }
        pipeline = probe.rotate().resize({ width: 1600, withoutEnlargement: true });
      } catch {
        res.status(415).json({
          error: { code: 'invalid_image', message: 'File yang dipilih bukan gambar yang valid.' },
        });
        return;
      }
      const webp = await pipeline.webp({ quality: 84 }).toBuffer();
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

  // Notifikasi DOKU (tanpa sesi staf). Body checkout non-SNAP maupun QRIS SNAP
  // diterima, signature diverifikasi, lalu invoice ditandai lunas bila sukses.
  const handleDokuNotification = async (req, res) => {
    try {
      if (!payments) {
        res.status(503).json({ error: { code: 'payments_disabled' } });
        return;
      }
      const originalPath = String(req.originalUrl ?? '').split('?')[0];
      const routerPath = `${req.baseUrl ?? ''}${req.path ?? ''}`;
      const headerToken = String(req.headers['x-notify-token'] ?? '');
      const notifyToken = envValue('DOKU_NOTIFY_TOKEN');
      const queryToken = String(req.query.token ?? '');
      const tokenValid = Boolean(notifyToken) && (queryToken === notifyToken || headerToken === notifyToken);
      const signature = verifyDokuNotification({
        headers: req.headers,
        rawBody: req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {})),
        paths: [originalPath, routerPath, req.path],
      });
      // Notifikasi tanpa signature valid (atau token bersama) tidak boleh
      // mengubah status pembayaran.
      if (!signature.valid && !tokenValid) {
        res.status(401).json({ error: { code: 'invalid_notification_signature' } });
        return;
      }
      const body = req.body ?? {};
      const query = req.query ?? {};
      const invoiceNo = String(
        body.order?.invoice_number ?? body.invoice_number ?? body.INVOICE ?? query.INVOICE ?? '',
      ).trim();
      const partnerRef = String(
        body.originalPartnerReferenceNo ??
          body.partnerReferenceNo ??
          body.invoice_number ??
          query.PARTNERREFERENCENO ??
          query.REFERENCEID ??
          '',
      ).trim();
      const statusRaw = String(
        body.transaction?.status ??
          body.transaction_status ??
          body.order?.status ??
          body.latestTransactionStatus ??
          body.TXNSTATUS ??
          query.TXNSTATUS ??
          '',
      ).toUpperCase();
      const success = ['SUCCESS', 'PAID', 'SETTLEMENT', 'S', '00'].includes(statusRaw);
      const notifiedAmount = Number(
        body.order?.amount ??
          body.amount?.value ??
          body.amount ??
          body.total_amount ??
          body.gross_amount ??
          query.AMOUNT ??
          NaN,
      );
      const list = await payments.list({ limit: 200 });
      const refs = new Set([partnerRef, invoiceNo].filter(Boolean));
      const matches = list.filter((row) =>
        [row.id, row.partnerReferenceNo, row.referenceNo, row.invoiceNo, row.gatewayInvoiceNo]
          .filter(Boolean)
          .some((value) => refs.has(String(value))),
      );
      const payment = matches.find((row) => row.status === 'pending') ?? matches[0];
      const amountMatches =
        !payment ||
        !Number.isFinite(notifiedAmount) ||
        Math.round(notifiedAmount) === Math.round(Number(payment.amount ?? 0));
      if (payment && success && amountMatches) {
        const paidAt = payment.paidAt ?? new Date().toISOString();
        const settled =
          payment.status === 'paid'
            ? payment
            : ((await payments.update(payment.id, {
                status: 'paid',
                paidAt,
                source: 'webhook',
              })) ?? { ...payment, status: 'paid', paidAt });
        await markPaymentPaid(settled, paidAt);
      }
      res.json({ ok: true, responseCode: '2000700', responseMessage: 'Success' });
    } catch {
      res.status(200).json({ ok: false });
    }
  };

  router.post('/doku/notification', handleDokuNotification);
  // Alias yang dipakai beberapa panduan integrasi DOKU.
  router.post('/payments/doku/webhook', handleDokuNotification);

  // Halaman pembayaran publik (/bayar/<token>) tanpa sesi staf. Token opaque
  // pendek tersimpan di server. Format lama /bayar/<id>?token=<hmac> tetap
  // diterima agar tautan yang sudah terkirim masih bisa dibuka.
  router.get('/payments/public/:id', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-payment', 120, 15 * 60 * 1000)) return;
      if (!requirePayments(req, res)) return;
      const selector = String(req.params.id ?? '').trim();
      const legacyToken = String(req.query.token ?? '');
      let payment = null;
      if (legacyToken) {
        if (!verifyPaymentLink(selector, legacyToken)) {
          res.status(404).json({ error: { code: 'not_found', message: 'Tagihan tidak ditemukan.' } });
          return;
        }
        payment = await expireIfNeeded(await payments.get(selector));
      } else {
        const found = await payments.findByToken(selector);
        payment = found ? await expireIfNeeded(found) : null;
      }
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found', message: 'Tagihan tidak ditemukan.' } });
        return;
      }
      res.json({
        payment: {
          id: payment.id,
          invoiceNo: payment.invoiceNo,
          ref: payment.gatewayInvoiceNo ?? payment.invoiceNo,
          code: payment.code,
          patient: payment.patient,
          method: payment.method,
          amount: payment.amount,
          status: payment.status,
          createdAt: payment.createdAt,
          expiresAt: payment.expiresAt,
          paidAt: payment.paidAt,
          paymentUrl: payment.paymentUrl ?? null,
          qrContent: payment.qrContent ?? null,
          mode: payment.mode,
        },
      });
    } catch (error) {
      next(error);
    }
  });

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
      sendPdfResponse(res, result.bytes, `Tiket_${booking.publicId}.pdf`);
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.use((req, res, next) => {
    // Struk PDF publik (/bayar/<token>) diakses tanpa sesi staf; token opaque
    // atau tautan HMAC lama menjadi bukti aksesnya. Tanpa pengecualian ini
    // route publik di bawah guard selalu menjawab 401.
    if (req.method === 'GET' && String(req.path ?? '').startsWith('/pdf/nota/public/')) {
      next();
      return;
    }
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
        let webp;
        try {
          const probe = sharp(file.buffer, { failOn: 'none' });
          const meta = await probe.metadata();
          if (!ALLOWED_IMAGE_FORMATS.has(String(meta.format ?? '').toLowerCase())) {
            res.status(415).json({
              error: {
                code: 'invalid_image',
                message: 'Format foto harus JPG, PNG, WEBP, atau HEIC.',
              },
            });
            return;
          }
          webp = await probe
            .rotate()
            .resize({ width: 512, height: 512, fit: 'cover', withoutEnlargement: true })
            .webp({ quality: 82 })
            .toBuffer();
        } catch {
          res.status(415).json({
            error: { code: 'invalid_image', message: 'File yang dipilih bukan gambar yang valid.' },
          });
          return;
        }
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
      res.setHeader('Content-Type', 'image/webp');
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

  /** Sumber data tunggal nota: dipakai kasir/apoteker dan halaman publik /bayar. */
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
    return {
      invoiceNo,
      ref:
        String(
          payment?.gatewayInvoiceNo?.trim() || invoice?.invoiceNo?.trim() || invoiceNo,
        ).trim() || invoiceNo,
      patient:
        String(payment?.patient ?? invoice?.patient ?? '—').trim() || '—',
      rm: booking?.rm,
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
      total,
      tendered: Number.isFinite(Number(invoice?.tendered)) ? Number(invoice.tendered) : total,
      cashier: String(cashier ?? 'Kasir').trim() || 'Kasir',
    };
  };

  router.get('/pdf/nota/:invoiceId', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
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
      const allPayments = payments ? await payments.list({ limit: 500 }) : [];
      const directInvoice =
        invoices.find((row) => upper(row.id) === wanted) ??
        invoices.find((row) => upper(row.invoiceNo) === wanted) ??
        null;
      const exactPayment =
        allPayments.find(
          (row) =>
            upper(row.id) === wanted ||
            upper(row.gatewayInvoiceNo) === wanted ||
            upper(row.invoiceId) === wanted,
        ) ?? null;

      // Invoice bisa sudah dibuat ulang/diganti, sedangkan record pembayaran
      // tetap menyimpan invoiceId lama. Utamakan invoice yang benar-benar
      // terhubung dengan pembayaran; jangan campur item kunjungan lain yang
      // kebetulan memakai nomor invoice sama.
      let invoice = directInvoice;
      if (exactPayment) {
        const linkedInvoice =
          invoices.find((row) => row.id === exactPayment.invoiceId) ??
          invoices.find(
            (row) =>
              upper(row.invoiceNo) === upper(exactPayment.invoiceNo) &&
              upper(row.code) === upper(exactPayment.code),
          ) ??
          null;
        if (linkedInvoice) {
          invoice = linkedInvoice;
        } else if (
          directInvoice &&
          directInvoice.id !== exactPayment.invoiceId &&
          upper(directInvoice.code) !== upper(exactPayment.code)
        ) {
          invoice = null;
        }
      }
      const paidPayment =
        (exactPayment?.status === 'paid' ? exactPayment : null) ??
        allPayments.find(
          (row) =>
            row.status === 'paid' &&
            (row.invoiceId === invoice?.id ||
              (invoice &&
                upper(row.invoiceNo) === upper(invoice.invoiceNo) &&
                upper(row.code) === upper(invoice.code))),
        ) ??
        null;

      if (!invoice && !paidPayment) {
        res.status(404).json({ error: { code: 'not_found', message: 'Invoice tidak ditemukan.' } });
        return;
      }
      if (invoice && invoice.status !== 'Paid' && !paidPayment) {
        res.status(409).json({
          error: { code: 'not_paid', message: 'Nota hanya tersedia untuk invoice yang sudah lunas.' },
        });
        return;
      }

      const useInvoice = Boolean(
        invoice &&
          (!paidPayment ||
            invoice.id === paidPayment.invoiceId ||
            (upper(invoice.invoiceNo) === upper(paidPayment.invoiceNo) &&
              upper(invoice.code) === upper(paidPayment.code))),
      );
      const data = buildNotaData({
        invoice: useInvoice ? invoice : null,
        payment: paidPayment,
        state,
        cashier:
          (useInvoice ? invoice?.cashier : '') ||
          paidPayment?.cashier ||
          req.staff?.name ||
          'Kasir',
      });
      const html = buildReceiptDocumentHtml(data);
      const result = await pdf.renderPdf(html, { title: `Nota ${data.invoiceNo}` });
      sendPdfResponse(res, result.bytes, `Nota-${data.invoiceNo}.pdf`);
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

  const buildNotaDataForPayment = (payment, state) => {
    const upper = (value) => String(value ?? '').trim().toUpperCase();
    const invoices = Array.isArray(state.invoices) ? state.invoices : [];
    const invoice =
      invoices.find((row) => row.id === payment.invoiceId) ??
      invoices.find(
        (row) =>
          upper(row.invoiceNo) === upper(payment.invoiceNo) &&
          upper(row.code) === upper(payment.code),
      ) ??
      null;
    return buildNotaData({
      invoice,
      payment,
      state,
      cashier: payment.cashier || invoice?.cashier || 'Kasir',
    });
  };

  // Struk PDF publik untuk halaman /bayar/<token> saat status LUNAS. Token
  // opaque atau tautan lama bertanda tangan HMAC menjadi bukti akses; tanpa sesi staf.
  router.get('/pdf/nota/public/:selector', async (req, res, next) => {
    try {
      if (!requirePdfService(res)) return;
      if (limited(req, res, 'pdf-nota-public', 60, 15 * 60 * 1000)) return;
      if (!requirePayments(req, res)) return;
      let selector = String(req.params.selector ?? '').trim();
      try {
        selector = decodeURIComponent(selector);
      } catch {
        // Nilai mentah akan ditolak saat pencarian.
      }
      const legacyToken = String(req.query.token ?? '');
      let payment = null;
      if (legacyToken) {
        if (!verifyPaymentLink(selector, legacyToken)) {
          res.status(404).json({ error: { code: 'not_found', message: 'Tagihan tidak ditemukan.' } });
          return;
        }
        payment = await payments.get(selector);
      } else {
        const rows = await payments.list({ limit: 500 });
        payment = rows.find((row) => row.publicToken === selector) ?? null;
      }
      payment = await expireIfNeeded(payment);
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found', message: 'Tagihan tidak ditemukan.' } });
        return;
      }
      if (payment.status !== 'paid') {
        res.status(409).json({
          error: { code: 'not_paid', message: 'Struk hanya tersedia untuk pembayaran yang sudah lunas.' },
        });
        return;
      }
      const state = await readState();
      const data = buildNotaDataForPayment(payment, state);
      const html = buildReceiptDocumentHtml(data);
      const result = await pdf.renderPdf(html, { title: `Nota ${data.invoiceNo}` });
      sendPdfResponse(res, result.bytes, `Nota-${data.invoiceNo}.pdf`);
    } catch (error) {
      if (error?.code === 'pdf_browser_unavailable') {
        res.status(503).json({ error: { code: 'pdf_unavailable', message: error.message } });
        return;
      }
      console.error('[pdf/nota/public] gagal membuat nota', {
        selector: req.params?.selector,
        message: error?.message,
        code: error?.code,
        stack: error?.stack,
      });
      if (!res.headersSent) {
        res.status(500).json({
          error: { code: 'pdf_render_failed', message: 'Struk PDF gagal dibuat di server.' },
        });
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
      const member = (await readState()).staff.find((row) => row.id === session.staffId);
      if (!member || member.active === false) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({ staff: null });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        staff: {
          id: session.staffId,
          uuid: member.uuid ?? null,
          name: member.name ?? session.name,
          role: session.role,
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
        target.passwordHash = hashPassword(password);
        if (name !== undefined) target.name = name;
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
      // Password berubah: seluruh sesi lama mati. Pada alur onboarding staf
      // wajib login ulang dengan password baru; sesi baru hanya diterbitkan
      // untuk perubahan password biasa di halaman profil.
      auth.revokeStaff(staffId);
      if (wasOnboarding) {
        res.setHeader('Set-Cookie', [auth.clearCookie(req), auth.clearRefreshCookie(req)]);
        res.locals.auditActor = currentMember;
        res.locals.auditDetail = `Staff ID ${staffId} · ganti password`;
        res.json({ ok: true, requireLogin: true });
        return;
      }
      const refreshed = await readState();
      const updatedMember = refreshed.staff.find((row) => row.id === staffId);
      if (updatedMember) {
        const token = auth.create(updatedMember);
        res.setHeader('Set-Cookie', [
          auth.cookie(token, req),
          auth.refreshCookie(auth.createRefresh(updatedMember), req),
        ]);
        res.locals.auditActor = updatedMember;
      }
      res.locals.auditDetail = `Staff ID ${staffId} · ganti password`;
      res.json({ ok: true });
    } catch (error) {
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

  router.get('/staff', allow('superadmin'), async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).staff.map(sanitizeStaff) });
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
      if (!['register', 'dokter', 'apoteker', 'superadmin'].includes(incoming.role)) {
        bad(res, 'Peran staf harus register, dokter, apoteker, atau superadmin.');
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
      let revoke = false;
      const state = await apply((draft) => {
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
      if (patch.role !== undefined && !['register', 'dokter', 'apoteker', 'superadmin'].includes(patch.role)) {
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
      let revoke = patch.active === false || Boolean(patch.password);
      const state = await apply((draft) => {
        const index = draft.staff.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        const before = draft.staff[index];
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
      const items = (await readState()).patients.filter((patient) => {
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
      await apply((state) => {
        const existing = state.bookings.find((row) => row.code === booking.code);
        // Satu pasien hanya boleh punya satu antrean aktif. Nomor antrean baru
        // ditolak selama kunjungan sebelumnya belum selesai (menunggu dokter,
        // di ruang konsultasi, menunggu obat, atau menunggu pembayaran).
        if (!existing) {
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
            if (category !== 'Resep') {
              const consultDay = consultationDayForDate(settings, bookingDate);
              if (!consultDay || !consultDay.active) {
                throw reject(422, 'Dokter tidak membuka jam konsultasi pada tanggal tersebut.');
              }
            }
            if (!slotTimesForDate(settings, bookingDate, category).includes(bookingTime)) {
              throw reject(
                422,
                category === 'Resep'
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
            if (taken >= quotaForDate(settings, bookingDate, category)) {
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

  router.get('/medical-records/:code', allow('dokter', 'superadmin'), async (req, res, next) => {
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
          const adjustStock = (name, delta) => {
            const stockItem = draft.stock.find((row) => row.name === name);
            // Stok tidak terbatas (null) tidak pernah dikurangi atau diblokir.
            if (!stockItem || stockItem.count === null || stockItem.count === undefined) return;
            const rxItem = itemsByName.get(name);
            const qty = Math.max(1, Math.round(Number(rxItem?.qty) || 1));
            const nextCount = stockItem.count + delta * qty;
            if (nextCount < 0) {
              throw reject(
                409,
                `Stok ${name} tidak mencukupi (tersisa ${stockItem.count} ${stockItem.unit}).`,
              );
            }
            stockItem.count = nextCount;
          };
          for (const name of next) {
            if (!previous.includes(name)) adjustStock(name, -1);
          }
          for (const name of previous) {
            if (!next.includes(name)) adjustStock(name, 1);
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

  router.get('/invoices', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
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
  router.post('/invoices', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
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

  router.patch('/invoices/:id', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      let patch = req.body?.patch ?? {};
      if (req.staff?.role === 'dokter') {
        const keys = Object.keys(patch);
        if (keys.some((key) => key !== 'items')) {
          bad(res, 'Dokter hanya boleh menambah item layanan.');
          return;
        }
      }
      if ('items' in patch) {
        const items = normalizeInvoiceItems(patch.items);
        if (!items) {
          bad(res, 'items invoice tidak valid');
          return;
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
          'tendered',
          'method',
          'paidAt',
          'transactionId',
          'cashier',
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

  router.post('/invoices/:id/pay', allow('apoteker', 'superadmin'), async (req, res, next) => {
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
          'paidAt',
          'transactionId',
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
        const subtotal = invoiceSubtotalOf(existing);
        const total = Number(patch.total ?? existing.total ?? subtotal);
        if (!Number.isFinite(total) || total < 0 || total > subtotal) {
          throw reject(400, 'Nominal pembayaran tidak valid.');
        }
        patch.total = total;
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

  router.get('/settings', allow('register', 'dokter', 'apoteker', 'superadmin'), async (_req, res, next) => {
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

  // ── Pembayaran DOKU ───────────────────────────────────────────────────────
  const requirePayments = (_req, res) => {
    if (payments) return true;
    res.status(503).json({ error: { code: 'payments_disabled', message: 'Penyimpanan pembayaran tidak aktif.' } });
    return false;
  };

  const expireIfNeeded = async (payment) => {
    if (!payment || payment.status !== 'pending') return payment;
    if (!payment.expiresAt || Date.parse(payment.expiresAt) > Date.now()) return payment;
    const expired = (await payments.update(payment.id, { status: 'expired', source: 'expiry' })) ?? payment;
    void notifyPayment(expired, 'expired');
    return expired;
  };

  const serializePayment = (payment) => {
    if (!payment) return null;
    const { publicTokenExp: _tokenExp, ...safe } = payment;
    return { ...safe, configured: true };
  };

  // URL callback untuk dashboard DOKU + status integrasi (tanpa membocorkan secret).
  router.get('/payments/config', allow('superadmin'), (req, res) => {
    const base = requestOrigin(req);
    const notifyBase = envValue('DOKU_NOTIFY_URL', `${base}/api/doku/notification`);
    const notifyToken = envValue('DOKU_NOTIFY_TOKEN');
    res.json({
      mode: dokuMode(),
      callbackUrl: notifyToken
        ? `${notifyBase}${notifyBase.includes('?') ? '&' : '?'}token=${encodeURIComponent(notifyToken)}`
        : notifyBase,
      returnUrl: `${base}/workspace/pembayaran`,
      checkoutConfigured: dokuCheckoutConfigured(),
      qrisConfigured: dokuQrisConfigured(),
      discordConfigured: discordConfigured(),
      notifyTokenConfigured: Boolean(envValue('DOKU_NOTIFY_TOKEN')),
    });
  });

  router.get('/payments', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const items = await payments.list({
        invoiceId: req.query.invoiceId ? String(req.query.invoiceId) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        limit: Math.min(100, Number(req.query.limit) || 30),
      });
      const expired = [];
      for (const item of items) {
        const next = await expireIfNeeded(item);
        if (next) expired.push(next);
      }
      res.json({ items: expired.map(serializePayment) });
    } catch (error) {
      next(error);
    }
  });

  router.get('/payments/:id', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const payment = await expireIfNeeded(await payments.get(String(req.params.id)));
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      res.json({ payment: serializePayment(payment) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/payments', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const method = String(req.body?.method ?? '').toLowerCase();
      if (!['qris', 'card'].includes(method)) {
        bad(res, 'method harus qris atau card');
        return;
      }
      const amount = Math.round(Number(req.body?.amount));
      if (!Number.isFinite(amount) || amount <= 0) {
        bad(res, 'Nominal pembayaran tidak valid.');
        return;
      }
      const state = await readState();
      const invoice = state.invoices.find((row) => row.id === String(req.body?.invoiceId ?? ''));
      if (!invoice) {
        res.status(404).json({ error: { code: 'invoice_not_found', message: 'Tagihan tidak ditemukan.' } });
        return;
      }
      if (invoice.status === 'Paid') {
        res.status(409).json({ error: { code: 'invoice_paid', message: 'Tagihan sudah lunas.' } });
        return;
      }
      const subtotal = invoiceSubtotalOf(invoice);
      if (amount > subtotal) {
        bad(res, 'Nominal pembayaran melebihi subtotal tagihan.');
        return;
      }
      // DOKU menolak nomor kosong; pakai nomor booking bila klien tidak
      // mengirimkannya, lalu fallback angka netral agar checkout tetap jalan.
      const booking = state.bookings.find((row) => row.code === invoice.code);
      const customer = {
        name: String(req.body?.customer?.name ?? invoice.patient ?? 'Pasien').trim(),
        phone:
          normalizePhone(req.body?.customer?.phone ?? booking?.phone ?? '') ||
          '080000000000',
        email: String(req.body?.customer?.email ?? 'customer@customer.com').trim(),
      };
      const reference = `DV-TRX-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;
      // Nomor order DOKU harus unik untuk setiap percobaan bayar. Invoice yang
      // sama bisa dibayar ulang setelah checkout batal/kedaluwarsa.
      const gatewayInvoiceNo = `${invoice.invoiceNo}-${reference.slice(-6)}`.slice(0, 30);
      const base = requestOrigin(req);
      const notifyBase = envValue('DOKU_NOTIFY_URL', `${base}/api/doku/notification`);
      const notifyToken = envValue('DOKU_NOTIFY_TOKEN');
      const notifyUrl = notifyToken
        ? `${notifyBase}${notifyBase.includes('?') ? '&' : '?'}token=${encodeURIComponent(notifyToken)}`
        : notifyBase;
      // Ganti metode memakai ulang token tautan publik pembayaran lama agar
      // /bayar/<token> yang sudah dikirim ke pasien tetap membuka metode terbaru.
      const previousPending = await payments.list({ invoiceId: invoice.id, status: 'pending', limit: 20 });
      const inherited = previousPending.find((row) => {
        const exp = Date.parse(row.publicTokenExp ?? '');
        return Boolean(row.publicToken) && Number.isFinite(exp) && exp > Date.now() + 60_000;
      });
      const publicToken = inherited?.publicToken ?? newPublicToken();
      const publicTokenExp =
        inherited?.publicTokenExp ?? new Date(Date.now() + PAYMENT_LINK_TTL_MS).toISOString();
      const returnUrl = publicPaymentReturnUrlOf(base, publicToken);

      if (method === 'qris' && !dokuQrisConfigured()) {
        res.status(503).json({
          error: {
            code: 'doku_qris_not_configured',
            message:
              'QRIS DOKU belum dikonfigurasi. Isi DOKU_CLIENT_ID, DOKU_SECRET_KEY, DOKU_QRIS_MERCHANT_ID, dan taruh private.pem di keys/.',
          },
        });
        return;
      }
      if (method === 'card' && !dokuCheckoutConfigured()) {
        res.status(503).json({
          error: {
            code: 'doku_not_configured',
            message: 'Kartu DOKU belum dikonfigurasi. Isi DOKU_CLIENT_ID dan DOKU_SECRET_KEY di .env.',
          },
        });
        return;
      }

      const gateway =
        method === 'qris'
          ? await createQrisPayment({ referenceNo: reference, amount })
          : await createCheckoutPayment({
              invoiceNo: gatewayInvoiceNo,
              amount,
              customer,
              notifyUrl,
              returnUrl,
            });

      if (!gateway.ok) {
        res.status(502).json({
          error: { code: gateway.code ?? 'doku_failed', message: gateway.message },
        });
        return;
      }

      const record = {
        id: reference,
        invoiceId: invoice.id,
        invoiceNo: invoice.invoiceNo,
        gatewayInvoiceNo,
        code: invoice.code,
        patient: invoice.patient,
        method,
        amount,
        status: 'pending',
        provider: 'doku',
        mode: gateway.mode ?? dokuMode(),
        customer,
        createdAt: new Date().toISOString(),
        expiresAt: gateway.expiresAt,
        paidAt: null,
        paymentUrl: gateway.paymentUrl ?? null,
        tokenId: gateway.tokenId ?? null,
        qrContent: gateway.qrContent ?? null,
        referenceNo: gateway.referenceNo ?? null,
        partnerReferenceNo: gateway.partnerReferenceNo ?? reference,
        cashier: req.staff?.name ?? null,
        publicToken,
        publicTokenExp,
      };
      // Nonaktifkan pembayaran lama pada invoice yang sama; token publiknya
      // sudah dipindahkan ke record baru sehingga tautan lama tidak menunjuk
      // ke transaksi yang sudah diganti.
      for (const old of previousPending) {
        if (old.id === record.id) continue;
        const updatedOld = await payments.update(old.id, {
          status: 'cancelled',
          source: 'replace',
          publicToken: null,
          publicTokenExp: null,
        });
        void notifyPayment(updatedOld ?? { ...old, status: 'cancelled' }, 'cancelled');
      }
      record.events = [{ status: 'pending', at: record.createdAt, source: 'create' }];
      await payments.create(record);
      void notifyPayment(record, 'created');
      res.locals.auditDetail = `${invoice.invoiceNo} · ${method.toUpperCase()} · Rp${amount.toLocaleString('id-ID')}`;
      res.status(201).json({ payment: serializePayment(record) });
    } catch (error) {
      next(error);
    }
  });

  // Tautan pembayaran publik bertanda tangan; dibuat ulang setiap kali pesan
  // tagihan dikirim ke pasien.
  router.post('/payments/:id/link', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const payment = await expireIfNeeded(await payments.get(String(req.params.id)));
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      const base = requestOrigin(req);
      res.json(await issuePublicLink(payment, base));
    } catch (error) {
      next(error);
    }
  });

  router.post('/payments/:id/sync', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const payment = await expireIfNeeded(await payments.get(String(req.params.id)));
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (payment.status !== 'pending') {
        res.json({ payment: serializePayment(payment) });
        return;
      }
      const check =
        payment.method === 'qris'
          ? await queryQrisPayment({
              referenceNo: payment.referenceNo,
              partnerReferenceNo: payment.partnerReferenceNo,
            })
          : await queryCheckoutStatus(payment.gatewayInvoiceNo ?? payment.invoiceNo);
      if (!check.ok) {
        res.json({ payment: serializePayment(payment), warning: check.message });
        return;
      }
      if (check.status === 'paid') {
        const paidAt = check.paidAt ?? new Date().toISOString();
        const updated = await payments.update(payment.id, { status: 'paid', paidAt, source: 'sync' });
        await markPaymentPaid(updated ?? payment, paidAt);
        res.json({ payment: serializePayment(updated ?? { ...payment, status: 'paid', paidAt }) });
        return;
      }
      if (check.status === 'cancelled' || check.status === 'failed') {
        // Satu percobaan gagal sebelum expiresAt bukan pembatalan transaksi:
        // DOKU masih mengizinkan pasien mengulang pada checkout yang sama.
        // Status tetap pending (MENUNGGU) dan polling terus berjalan.
        if (!payment.expiresAt || Date.parse(payment.expiresAt) > Date.now()) {
          const events = [
            ...(payment.events ?? []),
            {
              status: 'pending',
              at: new Date().toISOString(),
              source: 'sync',
              note: 'Percobaan sebelumnya gagal — dapat diulangi',
            },
          ].slice(-40);
          const updated = await payments.update(payment.id, { events, lastAttempt: 'failed' });
          res.json({ payment: serializePayment(updated ?? payment) });
          return;
        }
        const updated = await payments.update(payment.id, { status: 'expired', source: 'sync' });
        void notifyPayment(updated ?? { ...payment, status: 'expired' }, 'expired');
        res.json({ payment: serializePayment(updated) });
        return;
      }
      res.json({ payment: serializePayment(payment) });
    } catch (error) {
      next(error);
    }
  });

  // Simulasi hanya untuk sandbox; berguna mengetes alur tanpa aplikasi bank.
  router.post('/payments/:id/simulate', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      if (dokuMode() === 'production') {
        res.status(403).json({ error: { code: 'simulation_disabled', message: 'Simulasi hanya tersedia di sandbox.' } });
        return;
      }
      const payment = await payments.get(String(req.params.id));
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (payment.status === 'paid') {
        res.json({ payment: serializePayment(payment) });
        return;
      }
      if (payment.status === 'expired' || payment.status === 'cancelled') {
        res.status(409).json({ error: { code: 'payment_closed', message: 'Pembayaran sudah ditutup.' } });
        return;
      }
      const paidAt = new Date().toISOString();
      const updated = await payments.update(payment.id, { status: 'paid', paidAt, source: 'simulate' });
      await markPaymentPaid(updated ?? payment, paidAt);
      res.locals.auditDetail = `${payment.invoiceNo} · simulasi sandbox`;
      res.json({ payment: serializePayment(updated ?? { ...payment, status: 'paid', paidAt }) });
    } catch (error) {
      next(error);
    }
  });

  // Ganti metode pending ke tunai tanpa membatalkan invoice. Pembayaran lama
  // ditandai tunai dan invoice langsung lunas, sehingga kasir tidak perlu
  // membuat tagihan baru.
  router.post('/payments/:id/switch-cash', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const payment = await payments.get(String(req.params.id));
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (payment.status !== 'pending') {
        res.status(409).json({ error: { code: 'payment_closed', message: 'Pembayaran sudah ditutup.' } });
        return;
      }
      const paidAt = new Date().toISOString();
      const updated = await payments.update(payment.id, {
        method: 'cash',
        status: 'paid',
        paidAt,
        source: 'switch-cash',
      });
      await markPaymentPaid(updated ?? { ...payment, method: 'cash', status: 'paid', paidAt }, paidAt);
      res.locals.auditDetail = `${payment.invoiceNo} · TUNAI`;
      res.json({ payment: serializePayment(updated ?? { ...payment, method: 'cash', status: 'paid', paidAt }) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/payments/:id/cancel', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      if (!requirePayments(req, res)) return;
      const payment = await payments.get(String(req.params.id));
      if (!payment) {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      if (payment.status === 'paid') {
        res.status(409).json({ error: { code: 'payment_paid', message: 'Pembayaran sudah lunas.' } });
        return;
      }
      const updated = await payments.update(payment.id, { status: 'cancelled', source: 'cancel' });
      void notifyPayment(updated ?? { ...payment, status: 'cancelled' }, 'cancelled');
      res.json({ payment: serializePayment(updated) });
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

  router.get('/services', allow('dokter', 'apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).services ?? [] });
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
      const allowed = ['name', 'category', 'price', 'note', 'active'];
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

  router.use((_req, res) => {
    res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.status(405).json({ error: { code: 'method_not_allowed' } });
  });

  return router;
}
