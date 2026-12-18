import path from 'node:path';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { createStore } from './server/store.js';
import { createApiRouter } from './server/api.js';
import { createAuth } from './server/auth.js';
import { createKeyStore } from './server/keys.js';
import { createSeedState, migrateState } from './server/seed.js';
import { createAuditLog } from './server/audit.js';
import { createPaymentStore } from './server/payments.js';

const stateFile =
  process.env.CLINIC_STATE_FILE || path.resolve(process.cwd(), '.data', 'clinic-state.json');
const trustProxy = ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY ?? '').toLowerCase());
const store = createStore({ file: stateFile, seed: createSeedState, migrate: migrateState });
const auth = createAuth({ trustProxy });
const keys = createKeyStore({ file: path.join(path.dirname(stateFile), 'api-keys.json') });
const audit = createAuditLog({ file: path.join(path.dirname(stateFile), 'audit-log.json') });
const payments = createPaymentStore({ file: path.join(path.dirname(stateFile), 'payments.json') });

const apiApp = express();
apiApp.set('trust proxy', trustProxy ? 1 : false);
apiApp.use('/api', createApiRouter({ store, auth, keys, audit, payments }));
apiApp.use((_req, res) => res.status(404).json({ error: { code: 'not_found' } }));

const handleApi = (req, res, next) => {
  if (!req.url || !req.url.startsWith('/api/')) {
    next();
    return;
  }
  apiApp(req, res, next);
};

const handleTicketPath = (req, _res, next) => {
  if (req.url) {
    const match = req.url.match(/^\/booking\/tiket\/[^/?#]+/);
    if (match) req.url = match[0].replace(/\/[^/?#]+$/, '');
    if (/^\/workspace\/pembayaran\/[^/?#]+/.test(req.url)) req.url = '/workspace/pembayaran';
    if (/^\/bayar\/[^/?#]+\/selesai(?:[?#]|$)/.test(req.url)) req.url = '/bayar/selesai';
    else if (/^\/bayar\/[^/?#]+/.test(req.url)) req.url = '/bayar';
    if (/^\/workspace\/staf\/[^/?#]+/.test(req.url)) req.url = '/workspace/staf';
    if (/^\/workspace\/profil\/[^/?#]+/.test(req.url)) req.url = '/workspace/profil';
  }
  next();
};

// Astro/Vite dev menyajikan file apa pun di bawah root proyek. Tanpa guard ini,
// siapa pun yang membuka dev server (termasuk lewat tunnel publik) bisa mengunduh
// `.data/clinic-state.json`, `.data/api-keys.json`, dan source server.
const ALLOWED_FS_SEGMENTS = ['/src/', '/public/', '/node_modules/'];
const INTERNAL_FILES = new Set([
  '/package.json',
  '/package-lock.json',
  '/tsconfig.json',
  '/astro.config.mjs',
  '/server.js',
  '/agents.md',
  '/prd.md',
]);
const INTERNAL_PREFIXES = ['/server/', '/prisma/', '/docs/'];

const pathOf = (url) => {
  try {
    return new URL(url ?? '/', 'http://localhost').pathname.toLowerCase();
  } catch {
    return '';
  }
};

const isBlockedRequest = (url) => {
  const pathname = pathOf(url);
  if (!pathname) return false;

  if (pathname.startsWith('/@fs/')) {
    let target = pathname.slice('/@fs/'.length);
    try {
      target = decodeURIComponent(target).replace(/\\/g, '/');
    } catch {
      return true;
    }
    return !ALLOWED_FS_SEGMENTS.some((segment) => target.includes(segment));
  }

  if (pathname.startsWith('/.')) return true;
  if (INTERNAL_FILES.has(pathname)) return true;
  return INTERNAL_PREFIXES.some((prefix) => pathname.startsWith(prefix));
};

const blockInternalPaths = (req, res, next) => {
  if (!isBlockedRequest(req.url)) {
    next();
    return;
  }
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Not found');
};

const listFiles = async (folder) => {
  const files = [];
  const walk = async (current) => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(target);
      else files.push(target);
    }
  };
  await walk(folder);
  return files;
};

// Rollup entry/chunk naming tidak berlaku untuk island dan script Astro yang
// dibangkitkan terpisah. Ganti semua nama JS hasil build menjadi app.<hash>.js
// (entri yang dirujuk HTML) atau vendor.<hash>.js (chunk) agar nama komponen
// internal tidak muncul di URL publik.
const cleanBuildOutput = {
  name: 'clean-build-output',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const root = fileURLToPath(dir);
      const files = await listFiles(root);
      const htmlFiles = files.filter((file) => path.extname(file).toLowerCase() === '.html');
      const entryNames = new Set();
      for (const htmlFile of htmlFiles) {
        const html = await readFile(htmlFile, 'utf8');
        for (const match of html.matchAll(/(?:src|href)="\/assets\/([^"\/]+\.js)"/g)) {
          entryNames.add(match[1]);
        }
      }

      const renames = new Map();
      const used = new Set();
      for (const file of files) {
        if (path.extname(file).toLowerCase() !== '.js') continue;
        const base = path.basename(file);
        const hashMatch = base.match(/([A-Za-z0-9_-]{6,})\.js$/);
        const hash = hashMatch ? hashMatch[1] : 'chunk';
        const prefix = entryNames.has(base) ? 'app' : 'vendor';
        let next = `${prefix}.${hash}.js`;
        for (let index = 2; used.has(next); index += 1) {
          next = `${prefix}.${hash}-${index}.js`;
        }
        used.add(next);
        if (next === base) continue;
        renames.set(base, next);
      }

      for (const file of files) {
        const to = renames.get(path.basename(file));
        if (to) await rename(file, path.join(path.dirname(file), to));
      }

      const textFiles = /^(js|mjs|cjs|html|css|json|xml|txt|webmanifest|svg)$/i;
      for (const file of await listFiles(root)) {
        if (!textFiles.test(path.extname(file).slice(1))) continue;
        const original = await readFile(file, 'utf8');
        let cleaned = original;
        for (const [from, to] of renames) cleaned = cleaned.split(from).join(to);
        if (cleaned !== original) await writeFile(file, cleaned, 'utf8');
      }

      if (renames.size > 0) {
        logger.info(`Nama aset dibersihkan: ${renames.size} berkas JS`);
      }
    },
  },
};

const localApiPlugin = {
  name: 'clinic-local-api',
  configureServer(server) {
    server.middlewares.use(blockInternalPaths);
    server.middlewares.use(handleTicketPath);
    server.middlewares.use(handleApi);
  },
  configurePreviewServer(server) {
    server.middlewares.use(blockInternalPaths);
    server.middlewares.use(handleTicketPath);
    server.middlewares.use(handleApi);
  },
};

export default defineConfig({
  integrations: [react(), cleanBuildOutput],
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  build: { assets: 'assets', inlineStylesheets: 'always' },
  vite: {
    plugins: [tailwindcss(), localApiPlugin],
    build: {
      sourcemap: false,
      reportCompressedSize: false,
      // Astro meng-inline script kecil ke HTML. Matikan agar kode seperti
      // boot-lang tidak lagi muncul saat melihat source halaman.
      assetsInlineLimit: 0,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/app.[hash].js',
          chunkFileNames: 'assets/vendor.[hash].js',
          assetFileNames: 'assets/[name].[hash][extname]',
        },
      },
    },
  },
});
