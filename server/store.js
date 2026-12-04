// Penyimpanan state klinik untuk backend lokal.
//
// Satu dokumen JSON berisi seluruh state aplikasi (booking, pasien, resep,
// panggilan, staf, pengaturan). Versi dinaikkan pada setiap penulisan sehingga
// klien bisa mendeteksi perubahan dari perangkat lain tanpa saling menimpa
// state yang sama berulang-ulang.
//
// Catatan: ini backend lokal/prototype. Saat pindah ke Cloudflare Pages + D1,
// bentuk JSON ini dipetakan ke tabel D1 (lihat docs/BACKEND.md, docs/DATABASE.md).
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export function createStore({ file, logger = console, seed } = {}) {
  if (!file) throw new Error('createStore: file wajib diisi');

  let state = null;
  let version = 0;
  let loaded = false;
  let writeQueue = Promise.resolve();

  const load = async () => {
    if (loaded) return;
    loaded = true;
    try {
      const raw = await readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        state = parsed.state ?? null;
        version = Number.isFinite(parsed.version) ? Number(parsed.version) : 0;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        logger.warn(`[store] gagal membaca ${file}: ${error.message}`);
      }
    }
    // Store baru/kosong: isi dengan state seeder (mis. akun Super Admin awal).
    if (state === null && typeof seed === 'function') state = seed();
  };

  const replaceFile = async (temp, target) => {
    // Windows/antivirus kadang mengunci file sesaat sehingga rename gagal EPERM.
    // Coba beberapa kali sebelum menyerah agar satu permintaan tidak ikut gagal.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await rename(temp, target);
        return;
      } catch (error) {
        const retryable = ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
        if (!retryable || attempt === 4) throw error;
        await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
      }
    }
  };

  const persist = async () => {
    await mkdir(path.dirname(file), { recursive: true });
    // Tulis ke file sementara lalu rename supaya file state tidak pernah setengah jadi.
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify({ version, state }), 'utf8');
    await replaceFile(temp, file);
  };

  return {
    async get() {
      await load();
      return { version, state };
    },
    async put(next) {
      if (!next || typeof next !== 'object' || Array.isArray(next)) {
        throw new TypeError('state harus berupa objek');
      }
      await load();
      state = next;
      version += 1;
      writeQueue = writeQueue.then(persist, persist);
      await writeQueue;
      return { version, state };
    },
  };
}
