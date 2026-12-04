// API key untuk integrasi server-ke-server.
//
// Key mentah hanya dikembalikan sekali saat dibuat; yang disimpan adalah hash
// SHA-256 beserta metadata untuk daftar/revoke. Key tidak pernah masuk ke
// browser pengguna biasa dan tidak memberi akses ke state pasien penuh.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const KEY_PREFIX = 'dvk_';
const DEFAULT_SCOPES = ['bookings:read', 'availability:read'];

const digest = (value) => createHash('sha256').update(value).digest('hex');

export function createKeyStore({ file, logger = console } = {}) {
  if (!file) throw new Error('createKeyStore: file wajib diisi');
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
      if (error.code !== 'ENOENT') logger.warn(`[keys] gagal membaca ${file}: ${error.message}`);
    }
  };

  const persist = async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, JSON.stringify({ items }), 'utf8');
    try {
      await rename(temp, file);
    } catch (error) {
      // Windows/antivirus bisa mengunci file sesaat.
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 60));
      await rename(temp, file);
    }
  };

  const save = () => {
    writeQueue = writeQueue.then(persist, persist);
    return writeQueue;
  };

  return {
    async list() {
      await load();
      // Hash tidak pernah dikirim ke UI.
      return items.map(({ hash, ...meta }) => meta);
    },

    async create({ name, createdBy, scopes = DEFAULT_SCOPES }) {
      await load();
      const raw = `${KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
      const meta = {
        id: randomUUID(),
        name: String(name).trim().slice(0, 80) || 'Integrasi',
        prefix: `${raw.slice(0, 12)}…`,
        scopes: Array.isArray(scopes) && scopes.length ? scopes : DEFAULT_SCOPES,
        createdBy: createdBy ?? null,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        revokedAt: null,
      };
      items.push({ ...meta, hash: digest(raw) });
      await save();
      return { key: raw, meta };
    },

    async revoke(id) {
      await load();
      const item = items.find((row) => row.id === id);
      if (!item) return null;
      item.revokedAt = new Date().toISOString();
      await save();
      const { hash, ...meta } = item;
      return meta;
    },

    async verify(raw) {
      await load();
      if (typeof raw !== 'string' || !raw.startsWith(KEY_PREFIX)) return null;
      const hashed = digest(raw);
      const item = items.find((row) => row.hash === hashed);
      if (!item || item.revokedAt) return null;
      item.lastUsedAt = new Date().toISOString();
      await save();
      const { hash, ...meta } = item;
      return meta;
    },
  };
}
