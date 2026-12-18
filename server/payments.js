import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Penyimpanan pembayaran DOKU di file terpisah dari state klinik. QRIS content
 * harus tetap ada setelah reload halaman, dan record pembayaran tidak ikut
 * disiarkan lewat SSE state pasien.
 */
export function createPaymentStore({ file, logger = console } = {}) {
  if (!file) throw new Error('createPaymentStore: file wajib diisi');
  let records = [];
  let loaded = false;
  let queue = Promise.resolve();

  const load = async () => {
    if (loaded) return;
    loaded = true;
    try {
      const raw = await readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      records = Array.isArray(parsed?.payments) ? parsed.payments : [];
    } catch (error) {
      if (error.code !== 'ENOENT') logger.warn(`[payments] gagal membaca ${file}: ${error.message}`);
      records = [];
    }
  };

  const replaceFile = async (temp, target) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await rename(temp, target);
        return;
      } catch (error) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
      }
    }
  };

  const persist = async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify({ payments: records }, null, 2), 'utf8');
    await replaceFile(temp, file);
  };

  return {
    async list({ invoiceId, status, limit = 50 } = {}) {
      await load();
      return records
        .filter((row) => (!invoiceId || row.invoiceId === invoiceId) && (!status || row.status === status))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, limit);
    },
    async get(id) {
      await load();
      return records.find((row) => row.id === id) ?? null;
    },
    async findByToken(token) {
      await load();
      const wanted = String(token ?? '').trim();
      if (!wanted) return null;
      const payment = records.find((row) => row.publicToken === wanted) ?? null;
      if (!payment) return null;
      // Tautan pembayaran yang sudah LUNAS tetap dapat dibuka untuk mengunduh
      // struk meskipun masa berlaku tautan bayarnya sudah lewat.
      if (payment.status === 'paid') return payment;
      const exp = Date.parse(payment.publicTokenExp ?? '');
      if (!Number.isFinite(exp) || exp <= Date.now()) return null;
      return payment;
    },
    async create(record) {
      await load();
      records = [record, ...records.filter((row) => row.id !== record.id)];
      queue = queue.then(persist, persist);
      await queue;
      return record;
    },
    async update(id, patch) {
      await load();
      const index = records.findIndex((row) => row.id === id);
      if (index < 0) return null;
      const current = records[index];
      const { source = 'system', ...rest } = patch ?? {};
      const next = { ...current, ...rest, id };
      // Log transisi status (pending → paid/expired/cancelled) supaya perubahan
      // dari webhook, polling, atau simulasi bisa ditelusuri.
      if (rest.status && rest.status !== current.status) {
        next.events = [
          ...(current.events ?? []),
          { status: rest.status, at: new Date().toISOString(), source },
        ];
      }
      records[index] = next;
      queue = queue.then(persist, persist);
      await queue;
      return records[index];
    },
  };
}
