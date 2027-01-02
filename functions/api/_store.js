import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { sanitizeState } from '../../server/auth.js';
import { createSeedState, migrateState } from './_seed.js';
import {
  SCHEMA_SQL,
  TABLE_NAMES,
  assembleState,
  buildWriteStatements,
  stableStringify,
} from '../../server/normalized-tables.js';

export const SLOT_CAPACITY = 4;
export const SLOT_PAST_BUFFER_MINUTES = 15;
export const VISIT_CATEGORIES = new Set(['Kulit', 'Kelamin', 'Estetika', 'Resep']);
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const DISPLAY_TTL_MS = 12 * 60 * 60 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const REMEMBER_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const LOOKUP_TTL_MS = 10 * 60 * 1000;
export const PDF_LINK_TTL_MS = 15 * 60 * 1000;

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });

export const apiError = (status, code, message) =>
  json({ error: { code, ...(message ? { message } : {}) } }, status);


export const secretOf = (env) =>
  String(env?.SESSION_SECRET || 'dv-clinic-dev-secret-please-set-SESSION_SECRET');

export const sign = (env, payload) => {
  const mac = createHmac('sha256', secretOf(env)).update(payload).digest('base64url');
  return `${payload}.${mac}`;
};

export const unsign = (env, token) => {
  const [payload, mac] = String(token ?? '').split('.');
  if (!payload || !mac) return null;
  const expected = createHmac('sha256', secretOf(env)).update(payload).digest('base64url');
  if (expected.length !== mac.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  } catch {
    return null;
  }
  return payload;
};

export const sealJson = (env, data) => sign(env, Buffer.from(JSON.stringify(data)).toString('base64url'));
export const openJson = (env, token) => {
  const payload = unsign(env, token);
  if (!payload) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};

export const parseCookies = (header = '') =>
  String(header)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const index = part.indexOf('=');
      if (index > 0) acc[part.slice(0, index)] = decodeURIComponent(part.slice(index + 1));
      return acc;
    }, {});

export const secureCookie = (name, value, maxAgeSeconds) =>
  `${name}=${value}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAgeSeconds}; Secure`;

export const clearCookie = (name) =>
  `${name}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0; Secure`;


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
  loginCodes: [],
});

export const normalizeState = (state) => ({
  ...emptyState(),
  ...(state && typeof state === 'object' && !Array.isArray(state) ? state : {}),
});


let schemaReady = false;

const ensureSchema = async (env) => {
  if (schemaReady) return;
  try {
    await env.DB.exec(SCHEMA_SQL);
  } catch {
    
    for (const statement of SCHEMA_SQL.split(';').map((part) => part.trim()).filter(Boolean)) {
      await env.DB.prepare(statement).run();
    }
  }
  schemaReady = true;
};

const readAllRows = async (env) => {
  const results = await env.DB.batch(
    TABLE_NAMES.map((table) => env.DB.prepare(`SELECT * FROM "${table}"`)),
  );
  const rowsByTable = {};
  TABLE_NAMES.forEach((table, index) => {
    rowsByTable[table] = results?.[index]?.results ?? [];
  });
  return rowsByTable;
};

const writeState = async (env, state, version, meta = {}) => {
  const statements = buildWriteStatements(state, version, meta).map(({ sql, params }) =>
    env.DB.prepare(sql).bind(...params),
  );
  
  for (let index = 0; index < statements.length; index += 100) {
    await env.DB.batch(statements.slice(index, index + 100));
  }
};

const loadLegacyOrSeed = async (env) => {
  let version = 0;
  let next = null;
  let legacyVersion;
  try {
    const row = await env.DB.prepare('SELECT version, json FROM ClinicState WHERE id = 1').first();
    if (row?.json) {
      const parsed = JSON.parse(row.json);
      next = migrateState(parsed, env);
      version = Number(row.version) || 0;
      legacyVersion = version;
    }
  } catch {
    
  }
  if (!next) {
    next = createSeedState(env);
    version = 0;
  }
  return {
    version: version || 1,
    state: normalizeState(next),
    meta: legacyVersion === undefined ? {} : { legacyVersion },
  };
};

export async function getDoc(env) {
  await ensureSchema(env);
  const rowsByTable = await readAllRows(env);
  const loaded = assembleState(rowsByTable);
  const hasRows =
    loaded.version > 0 ||
    (loaded.state.staff?.length ?? 0) > 0 ||
    (loaded.state.services?.length ?? 0) > 0 ||
    Object.keys(loaded.state.settings ?? {}).length > 0;
  if (!hasRows) {
    
    const seeded = await loadLegacyOrSeed(env);
    await writeState(env, seeded.state, seeded.version, seeded.meta);
    return seeded;
  }
  
  
  if (loaded.meta?.legacyVersion !== undefined) {
    try {
      const legacy = await env.DB.prepare('SELECT version, json FROM ClinicState WHERE id = 1').first();
      if (legacy && Number(legacy.version) !== Number(loaded.meta.legacyVersion) && legacy.json) {
        const migrated = normalizeState(migrateState(JSON.parse(legacy.json), env));
        const version = loaded.version + 1;
        const meta = { legacyVersion: Number(legacy.version) || 0 };
        await writeState(env, migrated, version, meta);
        return { version, state: migrated, meta };
      }
    } catch {
      
    }
  }
  const before = normalizeState(loaded.state);
  const after = normalizeState(migrateState(before, env));
  if (stableStringify(before) !== stableStringify(after)) {
    const version = loaded.version + 1;
    await writeState(env, after, version, loaded.meta);
    return { version, state: after };
  }
  return { version: loaded.version, state: after };
}

export async function putDoc(env, state) {
  await ensureSchema(env);
  const row = await env.DB.prepare("SELECT value FROM ClinicMeta WHERE key = 'version'").first();
  let current = 0;
  try {
    current = row?.value ? Number(JSON.parse(row.value)) || 0 : 0;
  } catch {
    current = 0;
  }
  const version = current + 1;
  await writeState(env, normalizeState(state), version);
  return version;
}

export const STATE_KEYS_BY_ROLE = {
  register: [
    'bookings', 'slots', 'patients', 'prescriptions', 'invoices', 'services', 'catalog', 'stock',
    'stockMovements', 'staff', 'activeCall', 'callHistory', 'calledCodes', 'settings', 'displayCode',
  ],
  terapis: [
    'bookings', 'slots', 'patients', 'invoices', 'services', 'stock', 'stockMovements', 'catalog',
    'staff', 'activeCall', 'callHistory', 'calledCodes', 'settings', 'displayCode',
  ],
  dokter: [
    'bookings', 'slots', 'patients', 'prescriptions', 'invoices', 'soap', 'medicalRecords',
    'rxDrafts', 'catalog', 'stock', 'stockMovements', 'services', 'staff', 'activeCall',
    'callHistory', 'calledCodes', 'settings', 'displayCode',
  ],
  apoteker: [
    'bookings', 'patients', 'prescriptions', 'invoices', 'stock', 'stockMovements', 'catalog',
    'services', 'soap', 'medicalRecords', 'staff', 'activeCall', 'callHistory', 'calledCodes',
    'settings', 'displayCode',
  ],
};

export const stateForRole = (state, role) => {
  const safe = sanitizeState(state);
  const keys = STATE_KEYS_BY_ROLE[role];
  if (!keys) return safe;
  const scoped = keys.reduce((acc, key) => {
    if (key in safe) acc[key] = safe[key];
    return acc;
  }, {});
  if (role === 'dokter' && Array.isArray(scoped.bookings)) {
    scoped.bookings = scoped.bookings.filter((row) => row?.handledBy !== 'therapist');
  }
  return scoped;
};

export const digitsOf = (value) => String(value ?? '').replace(/\D/g, '');
export const maskPublicName = (value) =>
  String(value ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${word.charAt(0)}${'*'.repeat(Math.max(1, word.length - 1))}`)
    .join(' ');
export const maskPhone = (value) => {
  const digits = digitsOf(value);
  if (digits.length <= 4) return '*'.repeat(digits.length);
  return `${digits.slice(0, 4)}${'*'.repeat(Math.max(2, digits.length - 8))}${digits.slice(-4)}`;
};
export const maskBirthDate = (value) => {
  const year = String(value ?? '').slice(0, 4);
  return /^\d{4}$/.test(year) ? `**-**-${year}` : '—';
};
export const maskRm = (value) => {
  const key = String(value ?? '');
  if (key.length <= 4) return '****';
  return `${key.slice(0, 3)}${'*'.repeat(Math.max(2, key.length - 6))}${key.slice(-3)}`;
};
export const hashIdentifier = (value) =>
  createHash('sha256').update(String(value ?? '')).digest('base64url').slice(0, 24);

export const publicDisplayStateOf = (state) => {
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


export const minutesOf = (time) => {
  const [hour = 0, minute = 0] = String(time).split(':').map(Number);
  return hour * 60 + minute;
};
export const timeLabel = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export const isClock = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value ?? ''));
export const isIsoDate = (value) => {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};
export const isPlausibleDob = (dob) => {
  if (!isIsoDate(dob)) return false;
  const time = Date.parse(`${dob}T00:00:00Z`);
  if (!Number.isFinite(time)) return false;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value ?? '00';
  const oldest = Date.UTC(Number(part('year')) - 120, Number(part('month')) - 1, Number(part('day')));
  return time <= Date.now() && time >= oldest;
};
export const nikKey = (value) => String(value ?? '').replace(/\D/g, '');
export const rmKey = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const normalizeRmLookup = (value) => {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw) return '';
  if (/^\d{9}$/.test(raw)) return `RM-${raw.slice(0, 6)}-${raw.slice(6)}`;
  return raw.replace(/\s+/g, '');
};

const weekdaysOf = [0, 1, 2, 3, 4, 5, 6];
export const defaultConsultationDays = (openTime, closeTime, closedDays = [0]) => {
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
    const start = raw.start === undefined ? base.start : raw.start;
    const end = raw.end === undefined ? base.end : raw.end;
    if (typeof active !== 'boolean' || !isClock(start) || !isClock(end)) return null;
    if (minutesOf(start) >= minutesOf(end)) return null;
    let slotMinutes = null;
    if (raw.slotMinutes !== undefined && raw.slotMinutes !== null && raw.slotMinutes !== '') {
      const value = Number(raw.slotMinutes);
      if (!Number.isInteger(value) || value < 5 || value > 240) return null;
      slotMinutes = value;
    }
    let quota = null;
    if (raw.quota !== undefined && raw.quota !== null && raw.quota !== '') {
      const value = Number(raw.quota);
      if (!Number.isInteger(value) || value < 1 || value > 200) return null;
      quota = value;
    }
    days[key] = { active, start, end, slotMinutes, quota };
  }
  return { days };
};

export const settingsOf = (state) => {
  const saved =
    state.settings && typeof state.settings === 'object' && !Array.isArray(state.settings)
      ? state.settings
      : {};
  const openTime = isClock(saved.openTime) ? saved.openTime : '09:00';
  const closeTime = isClock(saved.closeTime) && minutesOf(saved.closeTime) > minutesOf(openTime)
    ? saved.closeTime
    : '17:00';
  const closedDays = Array.isArray(saved.closedDays) ? saved.closedDays : [0];
  const base = {
    openTime,
    closeTime,
    slotMinutes: Number(saved.slotMinutes) > 0 ? Number(saved.slotMinutes) : 30,
    closedDays,
    holidays: Array.isArray(saved.holidays) ? saved.holidays : [],
    timezone: 'Asia/Jakarta',
    confidentialPrint: true,
    doctorName: 'dr. Nadine Kusuma, Sp.DVE',
    doctorPhoto: '/images/doctor.jpg',
    whatsapp: '+62 823-7883-1977',
    sip: '',
    ...saved,
  };
  const fallback = defaultConsultationDays(base.openTime, base.closeTime, base.closedDays);
  base.consultation = normalizeConsultationSettings(saved.consultation, fallback) ?? fallback;
  return base;
};

export const clinicClockOf = (settings) => {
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
export const isClinicClosedDate = (settings, date) => {
  const day = weekdayOfIso(date);
  if (Array.isArray(settings.closedDays) && settings.closedDays.includes(day)) return true;
  return Array.isArray(settings.holidays) && settings.holidays.includes(date);
};
const consultationDayForDate = (settings, date) =>
  settings.consultation.days[String(weekdayOfIso(date))] ?? null;
export const slotTimesForDate = (settings, date, category) => {
  if (category === 'Resep') return slotTimesOf(settings);
  const day = consultationDayForDate(settings, date);
  if (!day || !day.active) return [];
  return timesBetween(day.start, day.end, day.slotMinutes ?? settings.slotMinutes);
};
export const quotaForDate = (settings, date, category) => {
  if (category === 'Resep') return SLOT_CAPACITY;
  const day = consultationDayForDate(settings, date);
  return day?.quota ?? SLOT_CAPACITY;
};

export const availabilityOf = (state, date, category = 'Kulit', handledBy = '') => {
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
      return { date, closed: true, consultationClosed: true, capacity: SLOT_CAPACITY, slots: [] };
    }
  }
  const clock = clinicClockOf(settings);
  const nowMinutes = minutesOf(clock.time) + SLOT_PAST_BUFFER_MINUTES;
  const capacity = isTherapist ? SLOT_CAPACITY : quotaForDate(settings, date, category);
  const slotTimes = isTherapist
    ? timesBetween(settings.openTime, settings.closeTime, 60)
    : slotTimesForDate(settings, date, category);
  const slots = slotTimes.map((time) => {
    const taken = (state.bookings ?? []).filter(
      (booking) => booking.date === date && booking.time === time && booking.status !== 'Completed',
    ).length;
    const past = date < clock.date || (date === clock.date && minutesOf(time) < nowMinutes);
    return {
      time,
      taken,
      seatsLeft: Math.max(0, capacity - taken),
      state: past ? 'past' : taken >= capacity ? 'booked' : 'available',
    };
  });
  return {
    date,
    closed: false,
    consultationClosed: false,
    capacity,
    slots: slots.filter((slot) => slot.state !== 'past'),
  };
};

export const prefixOf = (category) => (category === 'Estetika' ? 'ES' : category === 'Resep' ? 'RX' : 'DV');
export const dayOf = (date) => {
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 7 * 60 * 60 * 1000 + 86400000).toISOString().slice(0, 10);
  if (date === today) return 'today';
  if (date === tomorrow) return 'tomorrow';
  return 'week';
};
export const nextRm = (patients) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value ?? '00';
  const prefix = `RM-${part('day')}${part('month')}${part('year').slice(-2)}`;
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
export const nextMemberNo = (patients, extraTaken = []) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value ?? '00';
  const ymd = `${part('year')}${part('month')}${part('day')}`;
  const prefix = `MB-${ymd}-`;
  const taken = new Set([...patients.map((patient) => patient.memberNo), ...extraTaken].filter(Boolean));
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
export const nextQueueCode = (bookings, category, date) => {
  const prefix = prefixOf(category);
  const targetDate = String(date ?? '').trim();
  const scoped = (Array.isArray(bookings) ? bookings : []).filter((booking) => {
    if (booking?.deletedAt) return false;
    if (String(booking?.status ?? '') === 'Cancelled') return false;
    if (targetDate && String(booking?.date ?? '') !== targetDate) return false;
    return String(booking?.code ?? '').startsWith(`${prefix}-`);
  });
  const taken = new Set(scoped.map((booking) => String(booking?.code ?? '').trim()));
  let highest = scoped.reduce((max, booking) => {
    const value = Number.parseInt(String(booking.code).slice(prefix.length + 1), 10);
    return Number.isNaN(value) ? max : Math.max(max, value);
  }, 0);
  let candidate = `${prefix}-${String(highest + 1).padStart(3, '0')}`;
  while (taken.has(candidate)) {
    highest += 1;
    candidate = `${prefix}-${String(highest + 1).padStart(3, '0')}`;
  }
  return candidate;
};
export const randomId = (bytes = 6) => randomBytes(bytes).toString('hex');
