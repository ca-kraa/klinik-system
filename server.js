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
import { createSeedState } from './server/seed.js';
import { createAuditLog } from './server/audit.js';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '0.0.0.0';
const STATE_FILE = process.env.CLINIC_STATE_FILE || path.join(ROOT, '.data', 'clinic-state.json');

// Aktifkan hanya bila server berada di belakang reverse proxy tepercaya, supaya
// req.ip dan header X-Forwarded-Proto tidak bisa dipalsukan klien.
const TRUST_PROXY = ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY ?? '').toLowerCase());

const app = express();
app.set('trust proxy', TRUST_PROXY ? 1 : false);
// Seed idempoten: akun Super Admin awal dibuat saat store masih kosong.
const store = createStore({ file: STATE_FILE, seed: createSeedState });
const auth = createAuth({ trustProxy: TRUST_PROXY });
const keys = createKeyStore({ file: path.join(path.dirname(STATE_FILE), 'api-keys.json') });
const audit = createAuditLog({ file: path.join(path.dirname(STATE_FILE), 'audit-log.json') });

app.use('/api', createApiRouter({ store, auth, keys, audit }));

app.use(
  express.static(DIST, {
    index: 'index.html',
    extensions: ['html'],
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Frame-Options', 'DENY');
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
