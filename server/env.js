import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

let loaded = false;

const parseLine = (line) => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const index = trimmed.indexOf('=');
  if (index <= 0) return null;
  const key = trimmed.slice(0, index).trim();
  let value = trimmed.slice(index + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return key ? [key, value.replace(/\\n/g, '\n')] : null;
};

/**
 * Muat `.env`/`.env.local` tanpa dependency tambahan. Vite hanya menyuntikkan
 * variabel PUBLIC_*, sedangkan kredensial server (DOKU, Cloudflare R2) harus dibaca
 * process.env saat `npm start`.
 */
export const loadEnv = (root = process.cwd()) => {
  if (loaded) return;
  loaded = true;
  for (const file of ['.env', '.env.local']) {
    const target = path.join(root, file);
    if (!existsSync(target)) continue;
    try {
      const raw = readFileSync(target, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const parsed = parseLine(line);
        if (!parsed) continue;
        const [key, value] = parsed;
        if (process.env[key] === undefined) process.env[key] = value;
      }
    } catch {
      // File env opsional: abaikan bila tidak bisa dibaca.
    }
  }
};

export const envValue = (key, fallback = '') => {
  loadEnv();
  const value = process.env[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
};
