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

const SLOT_CAPACITY = 4;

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

export function createApiRouter({ store }) {
  if (!store) throw new Error('createApiRouter: store wajib diisi');

  const router = express.Router();

  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.use(express.json({ limit: '8mb' }));

  const readState = async () => normalize((await store.get()).state);

  /** Baca state, jalankan mutasi, lalu simpan. Mengembalikan state hasil. */
  const apply = async (mutate) => {
    const state = await readState();
    await mutate(state);
    await store.put(state);
    return state;
  };

  // ---------------------------------------------------------------------------
  // State penuh (dipakai sinkronisasi klien)
  // ---------------------------------------------------------------------------

  router.get('/state', async (_req, res, next) => {
    try {
      res.json(await store.get());
    } catch (error) {
      next(error);
    }
  });

  router.get('/bootstrap', async (_req, res, next) => {
    try {
      const data = await store.get();
      res.json({ version: data.version, state: normalize(data.state) });
    } catch (error) {
      next(error);
    }
  });

  router.put('/state', async (req, res, next) => {
    try {
      const data = await store.put(req.body?.state);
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
  // Auth & staf
  // ---------------------------------------------------------------------------

  router.post('/auth/login', async (req, res, next) => {
    try {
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
      if (member.password !== password) {
        res.status(401).json({ ok: false, code: 'password' });
        return;
      }
      res.json({ ok: true, id: member.id, name: member.name, role: member.role });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/logout', (_req, res) => {
    // Sesi staf masih disimpan di perangkat; endpoint ini disediakan agar
    // pemanggilan logout tetap tercatat saat backend produksi ditambahkan.
    res.json({ ok: true });
  });

  router.get('/staff', async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).staff });
    } catch (error) {
      next(error);
    }
  });

  router.post('/staff', async (req, res, next) => {
    try {
      const member = req.body?.staff;
      if (!member?.id) {
        bad(res, 'staff.id wajib diisi');
        return;
      }
      const state = await apply((draft) => {
        upsert(draft.staff, 'id', member);
      });
      res.status(201).json({ staff: state.staff.find((row) => row.id === member.id) });
    } catch (error) {
      if (error instanceof TypeError) {
        bad(res, error.message);
        return;
      }
      next(error);
    }
  });

  router.patch('/staff/:id', async (req, res, next) => {
    try {
      const patch = req.body ?? {};
      const state = await apply((draft) => {
        const index = draft.staff.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        draft.staff[index] = { ...draft.staff[index], ...patch, id: draft.staff[index].id };
      });
      res.json({ staff: state.staff.find((row) => row.id === req.params.id) });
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

  router.get('/patients', async (req, res, next) => {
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

  router.post('/patients', async (req, res, next) => {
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

  router.patch('/patients/:rm', async (req, res, next) => {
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

  router.get('/bookings', async (req, res, next) => {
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

  router.get('/bookings/:code', async (req, res, next) => {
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

  router.post('/bookings', async (req, res, next) => {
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

  router.patch('/bookings/:code', async (req, res, next) => {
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

  router.delete('/bookings/:code', async (req, res, next) => {
    try {
      const state = await apply((draft) => {
        removeBy(draft.bookings, 'code', req.params.code);
      });
      res.json({ ok: true, total: state.bookings.length });
    } catch (error) {
      next(error);
    }
  });

  router.put('/bookings/:code/allergies', async (req, res, next) => {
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

  router.post('/slots', async (req, res, next) => {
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

  router.get('/availability', async (req, res, next) => {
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

  router.get('/medical-records/:code', async (req, res, next) => {
    try {
      const record = (await readState()).medicalRecords[req.params.code] ?? null;
      res.json({ record });
    } catch (error) {
      next(error);
    }
  });

  router.put('/medical-records/:code', async (req, res, next) => {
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

  router.put('/soap/:code', async (req, res, next) => {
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

  router.get('/prescriptions', async (req, res, next) => {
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

  router.post('/prescriptions', async (req, res, next) => {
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

  router.patch('/prescriptions/:id', async (req, res, next) => {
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

  router.get('/invoices', async (req, res, next) => {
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

  router.post('/invoices', async (req, res, next) => {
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

  router.patch('/invoices/:id', async (req, res, next) => {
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

  router.post('/invoices/:id/pay', async (req, res, next) => {
    try {
      const payment = req.body?.payment;
      if (!payment || typeof payment !== 'object') {
        bad(res, 'payment wajib berupa objek');
        return;
      }
      const state = await apply((draft) => {
        const index = draft.invoices.findIndex((row) => row.id === req.params.id);
        if (index < 0) throw new Error('not_found');
        draft.invoices[index] = { ...draft.invoices[index], ...payment, id: draft.invoices[index].id };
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

  // ---------------------------------------------------------------------------
  // Panggilan pasien
  // ---------------------------------------------------------------------------

  router.get('/calls/current', async (_req, res, next) => {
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

  router.post('/calls', async (req, res, next) => {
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

  router.delete('/calls', async (_req, res, next) => {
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

  router.get('/settings', async (_req, res, next) => {
    try {
      const state = await readState();
      res.json({ settings: state.settings, displayCode: state.displayCode });
    } catch (error) {
      next(error);
    }
  });

  router.put('/settings', async (req, res, next) => {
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

  router.get('/stock', async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).stock });
    } catch (error) {
      next(error);
    }
  });

  router.post('/stock', async (req, res, next) => {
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

  router.post('/stock-entry', async (req, res, next) => {
    try {
      const { originalName, input, drug, item } = req.body ?? {};
      if (!originalName || !input || !item) {
        bad(res, 'originalName, input, dan item wajib diisi');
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

  router.get('/drugs', async (_req, res, next) => {
    try {
      res.json({ items: (await readState()).catalog });
    } catch (error) {
      next(error);
    }
  });

  router.post('/drugs', async (req, res, next) => {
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

  router.post('/reset', async (req, res, next) => {
    try {
      const next = req.body?.state;
      if (next) await store.put(normalize(next));
      else await store.put(emptyState());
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
