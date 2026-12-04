// Router JSON untuk seluruh operasi yang dipakai UI.
//
// Semua endpoint menulis ke satu dokumen state (server/store.js). Penulisan
// bersifat upsert berdasarkan kunci alami (rm, code, id, nama obat) sehingga
// aman bila UI juga mendorong snapshot state lewat PUT /state.
//
// CORS dibuka agar halaman yang dibuka dari perangkat lain di jaringan lokal
// (mis. layar antrean) tetap bisa memanggil API ini. Jangan dibuka ke internet
// tanpa autentikasi; saat deploy, pindahkan endpoint ini ke Cloudflare Pages
// Functions dengan sesi staf dan D1.
import express from 'express';
import { hashPassword, sanitizeStaff, sanitizeState, verifyPassword } from './auth.js';

const SLOT_CAPACITY = 4;
const VISIT_CATEGORIES = new Set(['Kulit', 'Kelamin', 'Estetika', 'Resep']);

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''));
const isClock = (value) => /^\d{2}:\d{2}$/.test(String(value ?? ''));
const digitsOf = (value) => String(value ?? '').replace(/\D/g, '');

/** Samarkan nama untuk layar publik/layar antrean. */
const maskName = (value) =>
  String(value ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) =>
      index === 0 ? `${word.charAt(0)}${'*'.repeat(Math.max(1, word.length - 1))}` : `${word.charAt(0)}${'*'.repeat(Math.max(1, word.length - 1))}`,
    )
    .join(' ');

/** Data minimal untuk layar antrean (tanpa identitas lengkap). */
const displayStateOf = (state) => {
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    bookings: (state.bookings ?? [])
      .filter((booking) => booking.date === today)
      .map((booking) => ({
        code: booking.code,
        name: maskName(booking.name),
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
      patient: maskName(rx.patient),
    })),
    activeCall: state.activeCall
      ? {
          ...state.activeCall,
          name: maskName(state.activeCall.name),
          patients: (state.activeCall.patients ?? []).map((patient) => ({
            ...patient,
            name: maskName(patient.name),
          })),
        }
      : null,
    callHistory: (state.callHistory ?? []).map((entry) => ({
      ...entry,
      name: maskName(entry.name),
      patients: (entry.patients ?? []).map((patient) => ({
        ...patient,
        name: maskName(patient.name),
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
  activeCall: null,
  callHistory: [],
  calledCodes: [],
  settings: null,
  displayCode: null,
});

const normalize = (state) => ({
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

const timeLabel = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const bad = (res, message) => res.status(400).json({ error: { code: 'invalid_request', message } });

/** Label aksi yang mudah dibaca pada log aktivitas. */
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
  'POST /keys': 'Buat API key',
  'DELETE /keys/:id': 'Cabut API key',
  'POST /reset': 'Reset data demo',
};

const actorOf = (session) =>
  session
    ? { id: session.staffId ?? session.id, name: session.name, role: session.role }
    : { id: '-', name: 'Booking publik', role: 'public' };

/** Format No. Member kecantikan: MB-DDMMYY-NNN (urutan per tanggal). */
const nextMemberNo = (patients) => {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const prefix = `MB-${String(now.getUTCDate()).padStart(2, '0')}${String(
    now.getUTCMonth() + 1,
  ).padStart(2, '0')}${String(now.getUTCFullYear()).slice(-2)}`;
  let candidate = '';
  let sequence = 1;
  do {
    candidate = `${prefix}-${String(sequence).padStart(3, '0')}`;
    sequence += 1;
  } while (patients.some((patient) => patient.memberNo === candidate));
  return candidate;
};

/** ID transaksi kasir: TRX-YYMMDD-NNN, unik di antara tagihan yang sudah dibayar. */
const nextTransactionId = (invoices) => {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const prefix = `TRX-${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(
    2,
    '0',
  )}${String(now.getUTCDate()).padStart(2, '0')}`;
  const highest = invoices.reduce((max, invoice) => {
    const value = String(invoice.transactionId ?? '');
    if (!value.startsWith(`${prefix}-`)) return max;
    const parsed = Number.parseInt(value.slice(prefix.length + 1), 10);
    return Number.isNaN(parsed) ? max : Math.max(max, parsed);
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
};

export function createApiRouter({ store, auth, keys, audit }) {
  if (!store) throw new Error('createApiRouter: store wajib diisi');
  if (!auth) throw new Error('createApiRouter: auth wajib diisi');

  const router = express.Router();

  router.use((req, res, next) => {
    // Jangan buka CORS ke origin asing: cookie sesi hanya untuk origin yang sama.
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host === req.headers.host) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
        }
      } catch {
        // Origin tidak valid: biarkan tanpa header CORS.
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

  router.use(express.json({ limit: '2mb' }));

  // Catat setiap aksi yang mengubah data (login/logout ikut) ke log audit.
  // Halaman/GET tidak dicatat; detail dibatasi pada parameter rute.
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
        const detail = res.locals.auditDetail ?? params;
        void audit
          .add({
            actor: actorOf(res.locals.auditActor ?? req.staff),
            action: AUDIT_ACTIONS[key] ?? key,
            detail: detail || null,
            method: req.method,
            status: res.statusCode,
          })
          .catch(() => undefined);
      });
      next();
    });
  }

  const buckets = new Map();
  /** Rate limit sederhana per IP; cukup untuk backend lokal/prototype. */
  const limited = (req, res, key, limit, windowMs) => {
    const now = Date.now();
    const id = `${key}:${req.ip ?? req.socket?.remoteAddress ?? 'unknown'}`;
    const hits = (buckets.get(id) ?? []).filter((time) => now - time < windowMs);
    hits.push(now);
    buckets.set(id, hits);
    if (hits.length <= limit) return false;
    res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
    res.status(429).json({ error: { code: 'rate_limited', message: 'Terlalu banyak permintaan. Coba lagi nanti.' } });
    return true;
  };

  const unauth = (res) => res.status(401).json({ error: { code: 'unauthorized' } });
  const forbidden = (res) => res.status(403).json({ error: { code: 'forbidden' } });
  const allow = (...roles) => (req, res, next) => {
    if (!req.staff) return unauth(res);
    if (!roles.includes(req.staff.role)) return forbidden(res);
    next();
  };

  /** Sesi staf atau cookie layar antrean. */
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

  /** Baca state, jalankan mutasi, lalu simpan. Mengembalikan state hasil. */
  const apply = async (mutate) => {
    const state = await readState();
    await mutate(state);
    await store.put(state);
    return state;
  };

  const settingsOf = (state) => ({
    openTime: '09:00',
    closeTime: '21:00',
    slotMinutes: 30,
    closedDays: [0],
    ...(state.settings ?? {}),
  });

  const slotTimesOf = (settings) => {
    const step = settings.slotMinutes > 0 ? settings.slotMinutes : 30;
    const start = minutesOf(settings.openTime);
    const end = minutesOf(settings.closeTime);
    const times = [];
    for (let minute = start; minute + step <= end; minute += step) times.push(timeLabel(minute));
    return times;
  };

  const availabilityOf = (state, date) => {
    const settings = settingsOf(state);
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (Array.isArray(settings.closedDays) && settings.closedDays.includes(day)) {
      return { date, closed: true, capacity: SLOT_CAPACITY, slots: [] };
    }
    const nowWib = new Date(Date.now() + 7 * 60 * 60 * 1000);
    const todayIso = nowWib.toISOString().slice(0, 10);
    const nowTime = nowWib.toISOString().slice(11, 16);
    const slots = slotTimesOf(settings).map((time) => {
      const taken = (state.bookings ?? []).filter(
        (booking) => booking.date === date && booking.time === time && booking.status !== 'Completed',
      ).length;
      const past = date < todayIso || (date === todayIso && time <= nowTime);
      return {
        time,
        taken,
        seatsLeft: Math.max(0, SLOT_CAPACITY - taken),
        state: past ? 'past' : taken >= SLOT_CAPACITY ? 'booked' : 'available',
      };
    });
    return { date, closed: false, capacity: SLOT_CAPACITY, slots };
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

  const nextQueueCode = (bookings, category) => {
    const prefix = prefixOf(category);
    const highest = bookings
      .filter((booking) => String(booking.code ?? '').startsWith(`${prefix}-`))
      .reduce((max, booking) => {
        const value = Number.parseInt(String(booking.code).slice(prefix.length + 1), 10);
        return Number.isNaN(value) ? max : Math.max(max, value);
      }, 0);
    return `${prefix}-${String(highest + 1).padStart(3, '0')}`;
  };

  // ---------------------------------------------------------------------------
  // Publik (tanpa login) & layar antrean
  // ---------------------------------------------------------------------------

  router.post('/public/display/unlock', async (req, res, next) => {
    try {
      if (limited(req, res, 'display-unlock', 10, 15 * 60 * 1000)) return;
      const state = await readState();
      // Layar antrean hanya bisa dibuka bila Super Admin sudah mengatur kode;
      // jangan pakai kode default yang mudah ditebak.
      const expected = String(state.displayCode ?? '').trim();
      if (!expected) {
        res.status(403).json({ error: { code: 'display_not_configured' } });
        return;
      }
      const code = String(req.body?.code ?? '').trim();
      if (!code || code !== expected) {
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

  router.get('/public/availability', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-availability', 120, 60 * 1000)) return;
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

  router.post('/public/bookings', async (req, res, next) => {
    try {
      if (limited(req, res, 'public-booking', 8, 10 * 60 * 1000)) return;
      const body = req.body ?? {};
      // Honeypot: field tersembunyi yang hanya diisi bot.
      if (String(body.website ?? '').trim()) {
        bad(res, 'Permintaan tidak valid.');
        return;
      }
      const name = String(body.name ?? '').trim();
      const phone = digitsOf(body.phone);
      const category = String(body.category ?? 'Kulit');
      const date = String(body.date ?? '');
      const time = String(body.time ?? '');
      if (name.length < 3 || name.length > 120) {
        bad(res, 'Nama minimal 3 karakter.');
        return;
      }
      if (phone.length < 9 || phone.length > 15) {
        bad(res, 'Nomor WhatsApp tidak valid.');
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
      const prescription = body.prescription ?? null;
      if (category === 'Resep') {
        const note = String(prescription?.note ?? '').trim();
        const photoName = String(prescription?.photoName ?? '').trim();
        if (note.length < 3 || !photoName) {
          bad(res, 'Catatan dan foto resep wajib diisi.');
          return;
        }
      }

      const state = await readState();
      const availability = availabilityOf(state, date);
      const slot = availability.slots.find((row) => row.time === time);
      if (availability.closed) {
        bad(res, 'Klinik tutup pada tanggal tersebut.');
        return;
      }
      if (!slot || slot.state === 'past') {
        bad(res, 'Jam yang dipilih tidak tersedia.');
        return;
      }
      if (slot.state === 'booked') {
        res.status(409).json({ error: { code: 'slot_full', message: 'Slot sudah penuh.' } });
        return;
      }

      const existingByPhone = state.patients.find(
        (patient) => digitsOf(patient.phone).length >= 6 && digitsOf(patient.phone) === phone,
      );
      const requestedRm = String(body.rm ?? '').trim();
      const requested = requestedRm
        ? state.patients.find((patient) => patient.rm === requestedRm)
        : null;
      const normalizeName = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      // Nomor HP milik pasien lain tidak boleh dipakai untuk menebak identitas:
      // tanpa No. RM atau nama yang sama, permintaan ditolak (bukan dikembalikan
      // nama & No. RM pasien lama).
      if (
        existingByPhone &&
        digitsOf(requested?.phone ?? '') !== phone &&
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
      // Jangan izinkan memakai No. RM orang lain tanpa nomor HP yang cocok.
      const patient =
        (requested && digitsOf(requested.phone) === phone ? requested : null) ??
        existingByPhone ?? {
          rm: nextRm(state.patients),
          name,
          phone,
          nik: '',
          birthPlace: '',
          birthDate: String(body.dob ?? '').trim(),
          sex: '',
          address: '',
          occupation: '',
          maritalStatus: '',
        };
      if (!state.patients.some((row) => row.rm === patient.rm)) state.patients.push(patient);
      // Kunjungan estetika sekaligus mendaftarkan No. Member kecantikan
      // (berdampingan dengan No. RM, bukan pasien kedua).
      if (category === 'Estetika' && !patient.memberNo) {
        patient.memberNo = nextMemberNo(state.patients);
      }

      const booking = {
        code: nextQueueCode(state.bookings, category),
        rm: patient.rm,
        name: patient.name || name,
        phone: patient.phone || phone,
        category,
        time,
        status: 'Booked',
        day: dayOf(date),
        date,
        online: true,
        concern: String(body.concern ?? '').trim() || undefined,
        allergies: [],
        profileIncomplete: !patient.birthDate,
        prescription: prescription
          ? {
              doctorName: String(prescription.doctorName ?? '').trim() || undefined,
              note: String(prescription.note ?? '').trim() || undefined,
              photoName: String(prescription.photoName ?? '').trim() || undefined,
            }
          : undefined,
      };
      state.bookings.push(booking);
      await store.put(state);
      res.status(201).json({
        booking,
        patient: { rm: patient.rm, name: patient.name, memberNo: patient.memberNo ?? null },
      });
    } catch (error) {
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // State penuh (dipakai sinkronisasi klien)
  // ---------------------------------------------------------------------------

  router.get('/state', authGate, async (req, res, next) => {
    try {
      const data = await store.get();
      if (req.display) {
        res.json({ version: data.version, state: displayStateOf(normalize(data.state)) });
        return;
      }
      res.json({ ...data, state: sanitizeState(normalize(data.state)) });
    } catch (error) {
      next(error);
    }
  });

  router.get('/bootstrap', authGate, allow('register', 'dokter', 'apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      const data = await store.get();
      res.json({ version: data.version, state: sanitizeState(normalize(data.state)) });
    } catch (error) {
      next(error);
    }
  });

  router.put('/state', authGate, async (req, res, next) => {
    try {
      if (req.display || req.staff?.role !== 'superadmin') {
        forbidden(res);
        return;
      }
      const nextState = normalize(req.body?.state);
      const current = await readState();
      const previous = new Map(current.staff.map((member) => [member.id, member]));
      // Password yang datang dari snapshot klien langsung di-hash dan tidak
      // pernah disimpan plaintext.
      nextState.staff = (nextState.staff ?? []).map((member) => {
        const before = previous.get(member.id);
        const target = { ...before, ...member };
        if (member.password) target.passwordHash = hashPassword(member.password);
        else if (before?.password) target.passwordHash = hashPassword(before.password);
        else if (before?.passwordHash) target.passwordHash = before.passwordHash;
        delete target.password;
        return target;
      });
      // Staf yang dihapus, dinonaktifkan, atau ganti password kehilangan sesinya.
      const nextById = new Map(nextState.staff.map((member) => [member.id, member]));
      for (const [id, before] of previous) {
        const after = nextById.get(id);
        if (!after || after.active === false || after.passwordHash !== before.passwordHash) {
          auth.revokeStaff(id);
        }
      }
      const data = await store.put(nextState);
      res.json({ version: data.version });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Integrasi mesin-ke-mesin (API key, read-only)
  // ---------------------------------------------------------------------------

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
      const date = req.query.date;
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

  // ---------------------------------------------------------------------------
  // Auth & staf
  // ---------------------------------------------------------------------------

  router.post('/auth/login', async (req, res, next) => {
    try {
      if (limited(req, res, 'login', 10, 15 * 60 * 1000)) return;
      const { staffId = '', password = '' } = req.body ?? {};
      const state = await readState();
      const id = String(staffId).trim().toUpperCase();
      const member = state.staff.find((row) => String(row.id).toUpperCase() === id);
      if (!member) {
        res.status(401).json({ ok: false, code: 'invalid-id' });
        return;
      }
      if (!member.active) {
        res.status(403).json({ ok: false, code: 'inactive' });
        return;
      }
      const check = verifyPassword(password, member);
      if (!check.ok) {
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
      res.locals.auditDetail = `Staff ID ${member.id}`;
      res.setHeader('Set-Cookie', auth.cookie(token, req));
      res.json({ ok: true, id: member.id, name: member.name, role: member.role });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/logout', (req, res) => {
    res.locals.auditActor = auth.get(req) ?? null;
    res.locals.auditDetail = 'Keluar dari workspace';
    auth.destroy(req);
    res.setHeader('Set-Cookie', auth.clearCookie(req));
    res.json({ ok: true });
  });

  // Endpoint pengelolaan (key, staf, pasien, dan seterusnya) butuh sesi staf.
  // Layar antrean memakai cookie tampilan terpisah dengan data tersamarkan.
  router.use(authGate);

  router.get('/auth/me', authGate, (req, res) => {
    if (!req.staff) return forbidden(res);
    res.json({ staff: { id: req.staff.staffId, name: req.staff.name, role: req.staff.role } });
  });

  // API key hanya dikelola Super Admin; key mentah tidak pernah dikirim lagi
  // setelah respons pembuatan pertama.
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

  /** Log aktivitas staf (login, tambah/ubah data). Khusus Super Admin. */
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
      const state = await apply((draft) => {
        const previous = draft.staff.find((row) => row.id === incoming.id);
        const member = { ...previous, ...incoming, id: incoming.id };
        if (incoming.password) member.passwordHash = hashPassword(incoming.password);
        else if (previous?.passwordHash) member.passwordHash = previous.passwordHash;
        else if (previous?.password) member.passwordHash = hashPassword(previous.password);
        delete member.password;
        upsert(draft.staff, 'id', member);
      });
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
      // Klien mengirim { patch }, terima juga body datar untuk kompatibilitas.
      const patch = req.body?.patch ?? req.body ?? {};
      const state = await apply((draft) => {
        const index = draft.staff.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        const member = { ...draft.staff[index], ...patch, id: draft.staff[index].id };
        if (patch.password) {
          member.passwordHash = hashPassword(patch.password);
          delete member.password;
        }
        draft.staff[index] = member;
      });
      if (patch.active === false || patch.password) auth.revokeStaff(req.params.id);
      res.json({ staff: sanitizeStaff(state.staff.find((row) => row.id === req.params.id)) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Pasien
  // ---------------------------------------------------------------------------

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
      await apply((state) => {
        upsert(state.patients, 'rm', patient);
      });
      res.status(201).json({ patient });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.patch('/patients/:rm', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? {};
      const state = await apply((draft) => {
        const index = draft.patients.findIndex((row) => row.rm === req.params.rm);
        if (index < 0) throw new Error('not_found');
        draft.patients[index] = { ...draft.patients[index], ...patch, rm: draft.patients[index].rm };
      });
      res.json({ patient: state.patients.find((row) => row.rm === req.params.rm) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Booking, slot, dan ketersediaan
  // ---------------------------------------------------------------------------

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

  router.post('/bookings', allow('register', 'dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const booking = req.body?.booking;
      if (!booking?.code) {
        bad(res, 'booking.code wajib diisi');
        return;
      }
      await apply((state) => {
        upsert(state.bookings, 'code', booking);
      });
      res.status(201).json({ booking });
    } catch (error) {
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
      const state = await apply((draft) => {
        const index = draft.bookings.findIndex((row) => row.code === req.params.code);
        if (index < 0) throw new Error('not_found');
        draft.bookings[index] = { ...draft.bookings[index], ...patch, code: draft.bookings[index].code };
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
      if (!date || !time) {
        bad(res, 'date dan time wajib diisi');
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
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        bad(res, 'date harus YYYY-MM-DD');
        return;
      }
      const state = await readState();
      const settings = {
        openTime: '09:00',
        closeTime: '21:00',
        slotMinutes: 30,
        closedDays: [0],
        ...(state.settings ?? {}),
      };
      const day = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (Array.isArray(settings.closedDays) && settings.closedDays.includes(day)) {
        res.json({ date, closed: true, capacity: SLOT_CAPACITY, slots: [] });
        return;
      }
      const step = settings.slotMinutes > 0 ? settings.slotMinutes : 30;
      const start = minutesOf(settings.openTime);
      const end = minutesOf(settings.closeTime);
      const nowWib = new Date(Date.now() + 7 * 60 * 60 * 1000);
      const todayIso = nowWib.toISOString().slice(0, 10);
      const nowTime = nowWib.toISOString().slice(11, 16);
      const slots = [];
      for (let minute = start; minute + step <= end; minute += step) {
        const time = timeLabel(minute);
        const taken = state.bookings.filter(
          (booking) => booking.date === date && booking.time === time && booking.status !== 'Completed',
        ).length;
        const past = date < todayIso || (date === todayIso && time <= nowTime);
        slots.push({
          time,
          taken,
          seatsLeft: Math.max(0, SLOT_CAPACITY - taken),
          state: past ? 'past' : taken >= SLOT_CAPACITY ? 'booked' : 'available',
        });
      }
      res.json({ date, closed: false, capacity: SLOT_CAPACITY, slots });
    } catch (error) {
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Rekam medis
  // ---------------------------------------------------------------------------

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

  // ---------------------------------------------------------------------------
  // Resep & tagihan
  // ---------------------------------------------------------------------------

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
      const state = await apply((draft) => {
        const index = draft.prescriptions.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        draft.prescriptions[index] = {
          ...draft.prescriptions[index],
          ...patch,
          id: draft.prescriptions[index].id,
        };
      });
      res.json({ prescription: state.prescriptions.find((row) => row.id === req.params.id) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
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

  router.post('/invoices', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const invoice = req.body?.invoice;
      if (!invoice?.id) {
        bad(res, 'invoice.id wajib diisi');
        return;
      }
      await apply((state) => {
        upsert(state.invoices, 'id', invoice);
      });
      res.status(201).json({ invoice });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.patch('/invoices/:id', allow('dokter', 'apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const patch = req.body?.patch ?? {};
      const state = await apply((draft) => {
        const index = draft.invoices.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        draft.invoices[index] = { ...draft.invoices[index], ...patch, id: draft.invoices[index].id };
      });
      res.json({ invoice: state.invoices.find((row) => row.id === req.params.id) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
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
        const merged = { ...draft.invoices[index], ...payment, id: draft.invoices[index].id };
        const taken = new Set(
          draft.invoices
            .filter((row) => row.id !== req.params.id)
            .map((row) => row.transactionId)
            .filter(Boolean),
        );
        // ID transaksi menjadi dasar log kasir; server memastikan unik.
        merged.transactionId =
          merged.transactionId && !taken.has(merged.transactionId)
            ? merged.transactionId
            : nextTransactionId(draft.invoices);
        if (!merged.paidAt) merged.paidAt = new Date().toISOString();
        if (!merged.cashier && req.staff?.name) merged.cashier = req.staff.name;
        draft.invoices[index] = merged;
      });
      res.locals.auditDetail = `ID: ${req.params.id} · Rp${Number(payment.total ?? 0).toLocaleString('id-ID')}`;
      res.json({ invoice: state.invoices.find((row) => row.id === req.params.id) });
    } catch (error) {
      if (error.message === 'not_found') {
        res.status(404).json({ error: { code: 'not_found' } });
        return;
      }
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Panggilan pasien
  // ---------------------------------------------------------------------------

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
      const state = await apply((draft) => {
        draft.activeCall = call;
        draft.callHistory = [call, ...(draft.callHistory ?? [])].slice(0, 20);
        const codes = call.codes?.length ? call.codes : [call.code];
        draft.calledCodes = [...new Set([...codes, ...(draft.calledCodes ?? [])])].slice(0, 200);
      });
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

  // ---------------------------------------------------------------------------
  // Pengaturan
  // ---------------------------------------------------------------------------

  router.get('/settings', allow('register', 'dokter', 'apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      const state = await readState();
      res.json({ settings: state.settings, displayCode: state.displayCode });
    } catch (error) {
      next(error);
    }
  });

  router.put('/settings', allow('superadmin'), async (req, res, next) => {
    try {
      const { settings, displayCode } = req.body ?? {};
      await apply((state) => {
        if (settings !== undefined) state.settings = settings;
        if (displayCode !== undefined) state.displayCode = displayCode;
      });
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Stok & katalog obat
  // ---------------------------------------------------------------------------

  router.get('/stock', allow('apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).stock });
    } catch (error) {
      next(error);
    }
  });

  router.post('/stock', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const item = req.body?.item;
      if (!item?.name) {
        bad(res, 'item.name wajib diisi');
        return;
      }
      await apply((state) => {
        upsert(state.stock, 'name', item);
      });
      res.status(201).json({ item });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.post('/stock-entry', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const { originalName, drug, item } = req.body ?? {};
      if (!originalName || !item) {
        bad(res, 'originalName dan item wajib diisi');
        return;
      }
      await apply((state) => {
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
      next(error);
    }
  });

  router.get('/drugs', allow('apoteker', 'superadmin'), async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).catalog });
    } catch (error) {
      next(error);
    }
  });

  router.post('/drugs', allow('apoteker', 'superadmin'), async (req, res, next) => {
    try {
      const { drug, item } = req.body ?? {};
      if (!drug?.name) {
        bad(res, 'drug.name wajib diisi');
        return;
      }
      await apply((state) => {
        upsert(state.catalog, 'name', drug);
        if (item) upsert(state.stock, 'name', item);
      });
      res.status(201).json({ drug });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  // ---------------------------------------------------------------------------
  // Reset demo
  // ---------------------------------------------------------------------------

  router.post('/reset', allow('superadmin'), async (req, res, next) => {
    try {
      const next = req.body?.state;
      if (next) await store.put(normalize(next));
      else await store.put(emptyState());
      if (audit) await audit.clear();
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  router.use((_req, res) => {
    res.setHeader('Allow', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.status(405).json({ error: { code: 'method_not_allowed' } });
  });

  return router;
}
