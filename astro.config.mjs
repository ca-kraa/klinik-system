import path from 'node:path';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { createStore } from './server/store.js';
import { createApiRouter } from './server/api.js';
import { createAuth } from './server/auth.js';
import { createKeyStore } from './server/keys.js';
import { createSeedState } from './server/seed.js';
import { createAuditLog } from './server/audit.js';

// Backend lokal: API state yang sama dipakai saat `astro dev`, `astro preview`,
// dan server produksi (`node server.js`). State disimpan di .data/ (gitignored).
const stateFile =
  process.env.CLINIC_STATE_FILE || path.resolve(process.cwd(), '.data', 'clinic-state.json');
const trustProxy = ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY ?? '').toLowerCase());
const store = createStore({ file: stateFile, seed: createSeedState });
const auth = createAuth({ trustProxy });
const keys = createKeyStore({ file: path.join(path.dirname(stateFile), 'api-keys.json') });
const audit = createAuditLog({ file: path.join(path.dirname(stateFile), 'audit-log.json') });

const apiApp = express();
apiApp.set('trust proxy', trustProxy ? 1 : false);
apiApp.use('/api', createApiRouter({ store, auth, keys, audit }));
apiApp.use((_req, res) => res.status(404).json({ error: { code: 'not_found' } }));

const handleApi = (req, res, next) => {
  if (!req.url || !req.url.startsWith('/api/')) {
    next();
    return;
  }
  apiApp(req, res, next);
};

/** Hapus komentar HTML dari hasil build produksi (tidak tampil di view-source). */
const stripHtmlComments = {
  name: 'strip-html-comments',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const root = fileURLToPath(dir);
      const walk = async (folder) => {
        const entries = await readdir(folder, { withFileTypes: true });
        for (const entry of entries) {
          const target = path.join(folder, entry.name);
          if (entry.isDirectory()) {
            await walk(target);
          } else if (entry.name.endsWith('.html')) {
            const source = await readFile(target, 'utf8');
            // Sisakan komentar kondisional lama bila ada.
            const cleaned = source.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
            if (cleaned !== source) await writeFile(target, cleaned, 'utf8');
          }
        }
      };
      await walk(root);
      logger.info('Komentar HTML dihapus dari output produksi.');
    },
  },
};

const localApiPlugin = {
  name: 'clinic-local-api',
  configureServer(server) {
    server.middlewares.use(handleApi);
  },
  configurePreviewServer(server) {
    server.middlewares.use(handleApi);
  },
};

export default defineConfig({
  integrations: [react(), stripHtmlComments],
  // HTML, CSS, dan JS produksi selalu diminify; opsi di bawah dibuat eksplisit
  // supaya output build tidak bergantung pada default tool.
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  build: { inlineStylesheets: 'auto' },
  vite: {
    plugins: [tailwindcss(), localApiPlugin],
    // Minifier bawaan Vite/Astro aktif otomatis di build produksi dan membuang
    // komentar JS/CSS. Komentar HTML dibersihkan oleh integrasi stripHtmlComments.
    build: { sourcemap: false, reportCompressedSize: false },
  },
});
