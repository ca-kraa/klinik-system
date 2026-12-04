// Log aktivitas staf/aktor untuk audit internal.
//
// Disimpan terpisah dari state klinik supaya penulisan log tidak pernah
// menimpa booking/pasien yang sedang ditulis endpoint lain. Yang dicatat hanya
// aksi yang mengubah data (POST/PUT/PATCH/DELETE) dan login/logout — membuka
// halaman tidak masuk log. Isi detail dibatasi pada parameter rute (No. RM,
// kode booking, id) agar data sensitif pasien tidak ikut tersalin.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export const AUDIT_LIMIT = 500;

export function createAuditLog({ file, logger = console } = {}) {
  if (!file) throw new Error('createAuditLog: file wajib diisi');

  let items = [];
  let loaded = false;
  let writeQueue = Promise.resolve();

  const load = async () => {
    if (loaded) return;
    loaded = true;
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (Array.isArray(parsed?.items)) items = parsed.items;
    } catch (error) {
      if (error.code !== 'ENOENT') logger.warn(`[audit] gagal membaca ${file}: ${error.message}`);
    }
  };

  const persist = async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify({ items }), 'utf8');
    try {
      await rename(temp, file);
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 60));
      await rename(temp, file);
    }
  };

  return {
    async add(entry) {
      await load();
      items = [{ id: randomUUID(), at: new Date().toISOString(), ...entry }, ...items].slice(
        0,
        AUDIT_LIMIT,
      );
      writeQueue = writeQueue.then(persist, persist);
      await writeQueue;
    },

    async list({ limit = 200 } = {}) {
      await load();
      const size = Math.max(1, Math.min(AUDIT_LIMIT, Number(limit) || 200));
      return items.slice(0, size);
    },

    async clear() {
      await load();
      items = [];
      writeQueue = writeQueue.then(persist, persist);
      await writeQueue;
    },
  };
}
