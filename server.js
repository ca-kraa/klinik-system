// Server lokal: menyajikan hasil build (dist/) dan API sinkronisasi state.
//
//   npm run build
//   npm start
//
// Buka http://localhost:4321 dari beberapa perangkat di jaringan yang sama
// supaya layar antrean dan meja register memakai state yang sama.
import express from 'express';
import path from 'node:path';
import { createStore } from './server/store.js';
import { createApiRouter } from './server/api.js';
import { createAuth } from './server/auth.js';
import { createKeyStore } from './server/keys.js';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '0.0.0.0';
const STATE_FILE = process.env.CLINIC_STATE_FILE || path.join(ROOT, '.data', 'clinic-state.json');

const app = express();
const store = createStore({ file: STATE_FILE });
const auth = createAuth();
const keys = createKeyStore({ file: path.join(path.dirname(STATE_FILE), 'api-keys.json') });

app.use('/api', createApiRouter({ store, auth, keys }));

app.use(
  express.static(DIST, {
    index: 'index.html',
    extensions: ['html'],
    setHeaders: (res, filePath) => {
      // Aset ber-hash aman di-cache lama; halaman HTML selalu dicek ulang.
      if (path.basename(filePath) === 'index.html') {
        res.setHeader('Cache-Control', 'no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    },
  }),
);

app.use((_req, res) => {
  res.status(404).sendFile(path.join(DIST, '404.html'), (error) => {
    if (error && !res.headersSent) res.status(404).type('text/plain').send('Not found');
  });
});

// eslint-disable-next-line no-unused-vars -- Express butuh empat argumen untuk error handler.
app.use((error, _req, res, _next) => {
  console.error('[server]', error);
  if (res.headersSent) return;
  res.status(500).json({ error: { code: 'server_error' } });
});

app.listen(PORT, HOST, () => {
  console.log(`Klinik lokal berjalan di http://localhost:${PORT}`);
  console.log(`State tersimpan di ${STATE_FILE}`);
});
