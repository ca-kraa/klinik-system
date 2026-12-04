import path from 'node:path';
import express from 'express';
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { createStore } from './server/store.js';
import { createApiRouter } from './server/api.js';

// Backend lokal: API state yang sama dipakai saat `astro dev`, `astro preview`,
// dan server produksi (`node server.js`). State disimpan di .data/ (gitignored).
const stateFile =
  process.env.CLINIC_STATE_FILE || path.resolve(process.cwd(), '.data', 'clinic-state.json');
const store = createStore({ file: stateFile });

const apiApp = express();
apiApp.use('/api', createApiRouter({ store }));
apiApp.use((_req, res) => res.status(404).json({ error: { code: 'not_found' } }));

const handleApi = (req, res, next) => {
  if (!req.url || !req.url.startsWith('/api/')) {
    next();
    return;
  }
  apiApp(req, res, next);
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
  integrations: [react()],
  // HTML, CSS, dan JS produksi selalu diminify; opsi di bawah dibuat eksplisit
  // supaya output build tidak bergantung pada default tool.
  compressHTML: true,
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  build: { inlineStylesheets: 'auto' },
  vite: {
    plugins: [tailwindcss(), localApiPlugin],
    // Minifier bawaan Vite/Astro (aktif otomatis di build produksi).
    build: { sourcemap: false, reportCompressedSize: false },
  },
});
