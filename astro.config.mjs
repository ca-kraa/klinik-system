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
import { createSeedState, migrateDemoState } from './server/seed.js';
import { createAuditLog } from './server/audit.js';

const stateFile =
  process.env.CLINIC_STATE_FILE || path.resolve(process.cwd(), '.data', 'clinic-state.json');
const trustProxy = ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY ?? '').toLowerCase());
const store = createStore({ file: stateFile, seed: createSeedState, migrate: migrateDemoState });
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

const handleTicketPath = (req, _res, next) => {
  if (req.url) {
    const match = req.url.match(/^\/booking\/tiket\/[^/?#]+/);
    if (match) req.url = match[0].replace(/\/[^/?#]+$/, '');
  }
  next();
};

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
    server.middlewares.use(handleTicketPath);
    server.middlewares.use(handleApi);
  },
  configurePreviewServer(server) {
    server.middlewares.use(handleTicketPath);
    server.middlewares.use(handleApi);
  },
};

export default defineConfig({
  integrations: [react(), stripHtmlComments],
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  build: { inlineStylesheets: 'auto' },
  vite: {
    plugins: [tailwindcss(), localApiPlugin],
    build: { sourcemap: false, reportCompressedSize: false },
  },
});
