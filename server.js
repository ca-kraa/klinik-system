import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { createStore } from './server/store.js';
import { createApiRouter } from './server/api.js';
import { createAuth } from './server/auth.js';
import { createKeyStore } from './server/keys.js';
import { createSeedState, migrateState } from './server/seed.js';
import { createAuditLog } from './server/audit.js';
import { createPaymentStore } from './server/payments.js';
import { checkR2AtStartup } from './server/r2.js';
import { createPdfService } from './server/pdf.js';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '0.0.0.0';
const STATE_FILE = process.env.CLINIC_STATE_FILE || path.join(ROOT, '.data', 'clinic-state.json');

const TRUST_PROXY = ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY ?? '').toLowerCase());

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', TRUST_PROXY ? 1 : false);
// Secret refresh harus bertahan setelah server restart; simpan di .data bila
// env AUTH_REFRESH_SECRET tidak diisi.
const refreshSecret = (() => {
  if (process.env.AUTH_REFRESH_SECRET) return process.env.AUTH_REFRESH_SECRET;
  const file = path.join(path.dirname(STATE_FILE), 'auth-refresh-secret');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {
  }
  const secret = randomBytes(32).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
})();

// Secret tautan pembayaran publik juga harus stabil antar-restart.
const linkSecret = (() => {
  if (process.env.PAYMENT_LINK_SECRET) return process.env.PAYMENT_LINK_SECRET;
  const file = path.join(path.dirname(STATE_FILE), 'payment-link-secret');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {
  }
  const secret = randomBytes(32).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
})();

const store = createStore({ file: STATE_FILE, seed: createSeedState, migrate: migrateState });
const auth = createAuth({ trustProxy: TRUST_PROXY, refreshSecret });
const keys = createKeyStore({ file: path.join(path.dirname(STATE_FILE), 'api-keys.json') });
const audit = createAuditLog({ file: path.join(path.dirname(STATE_FILE), 'audit-log.json') });
const payments = createPaymentStore({ file: path.join(path.dirname(STATE_FILE), 'payments.json') });
const pdf = createPdfService({ dataDir: path.dirname(STATE_FILE) });

app.use('/api', createApiRouter({ store, auth, keys, audit, payments, pdf, linkSecret }));

// Kompresi response statis tanpa dependency tambahan. Tanpa ini CSS/HTML/JS
// dikirim apa adanya (CSS ~48 KB, HTML ~31 KB), yang terasa lambat lewat tunnel.
const COMPRESSIBLE = /^(text\/|application\/(javascript|json|xml|manifest)|image\/svg)/i;
const MIN_COMPRESS_BYTES = 1024;

const compression = (req, res, next) => {
  const accept = String(req.headers['accept-encoding'] ?? '');
  const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
  if (!encoding || req.method === 'HEAD' || res.getHeader('Content-Encoding')) {
    next();
    return;
  }

  const chunks = [];
  let total = 0;
  let passthrough = false;
  const write = res.write.bind(res);
  const end = res.end.bind(res);

  const flushUncompressed = () => {
    if (chunks.length === 0) return;
    write(Buffer.concat(chunks));
    chunks.length = 0;
  };

  const collect = (chunk, encodingName) => {
    if (!chunk || chunk.length === 0) return;
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encodingName || 'utf8');
    total += buffer.length;
    chunks.push(buffer);
  };

  res.write = (chunk, encodingName, callback) => {
    if (passthrough) return write(chunk, encodingName, callback);
    collect(chunk, encodingName);
    if (total > 1024 * 1024) {
      passthrough = true;
      flushUncompressed();
    }
    if (typeof callback === 'function') callback();
    return true;
  };

  res.end = (chunk, encodingName, callback) => {
    if (typeof chunk === 'function') {
      callback = chunk;
      chunk = undefined;
    } else if (typeof encodingName === 'function') {
      callback = encodingName;
      encodingName = undefined;
    }
    if (passthrough) return end(chunk, encodingName, callback);
    collect(chunk, encodingName);

    const type = String(res.getHeader('Content-Type') ?? '');
    const status = res.statusCode;
    if (total < MIN_COMPRESS_BYTES || status === 204 || status === 304 || !COMPRESSIBLE.test(type)) {
      flushUncompressed();
      return end(callback);
    }

    const body = Buffer.concat(chunks);
    chunks.length = 0;
    // Kualitas 11 paling kecil tapi mahal; pakai hanya untuk payload kecil.
    const quality = body.length > 64 * 1024 ? 6 : 11;
    const compressed =
      encoding === 'br'
        ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } })
        : gzipSync(body, { level: quality === 11 ? 9 : 6 });
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Content-Length', String(compressed.length));
    return end(compressed, callback);
  };

  next();
};

app.use(compression);

const securityHeaders = (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      // googletagmanager: Google Tag Manager; *.clarity.ms & c.bing.com: Microsoft Clarity.
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.clarity.ms",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https://i.ibb.co https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com",
      "frame-src https://maps.google.com https://www.google.com https://www.googletagmanager.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  );
  if (TRUST_PROXY) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
};

app.use(securityHeaders);

app.get('/booking/tiket/:token', (_req, res) => {
  res.sendFile(path.join(DIST, 'booking', 'tiket', 'index.html'));
});

// Halaman pembayaran publik: /bayar/<trxId> memakai shell statis yang sama
// dan membaca ID transaksi dari URL di sisi klien.
app.get('/bayar/:trxId', (_req, res) => {
  res.sendFile(path.join(DIST, 'bayar', 'index.html'));
});

// Tanpa garis miring di akhir agar /booking/reschedule?ticket=… tetap URL-nya
// (bukan dialihkan 301 ke versi bertrailing slash).
app.get('/booking/reschedule', (_req, res) => {
  res.sendFile(path.join(DIST, 'booking', 'reschedule', 'index.html'));
});

app.use(
  express.static(DIST, {
    index: 'index.html',
    extensions: ['html'],
    setHeaders: (res, filePath) => {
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

app.use((error, req, res, _next) => {
  console.error('[server]', error);
  if (res.headersSent) return;
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: { code: 'server_error' } });
    return;
  }
  res.status(500).sendFile(path.join(DIST, '500.html'), (sendError) => {
    if (sendError && !res.headersSent) res.status(500).type('text/plain').send('Terjadi gangguan pada layanan.');
  });
});

app.listen(PORT, HOST, () => {
  console.log(`Klinik lokal berjalan di http://localhost:${PORT}`);
  console.log(`State tersimpan di ${STATE_FILE}`);
  // Validasi env R2 dan bucket saat mulai agar kesalahan token langsung terlihat
  // di log, bukan baru muncul saat pasien mengunggah foto resep.
  void checkR2AtStartup();
});
