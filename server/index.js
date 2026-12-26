import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';
import { openLocalDatabase, createSqliteAudit } from './sqlite-store.js';
import { createApiRouter } from './api.js';
import { createStatelessAuth } from './local-auth.js';
import { createKeyStore } from './keys.js';
import { createSeedState, migrateState } from './seed.js';
import { checkR2AtStartup } from './r2.js';
import { createPdfService } from './pdf.js';
import { createChatService } from './chat.js';

/**
 * Entry point local-first (dermave.exe / `node server/index.js`).
 * - SQLite WAL di %APPDATA%\DermaVe\data\dermave.db (Windows) atau ./data (lainnya)
 * - Media lokal di <data>/media
 * - Auth cookie HMAC stateless
 * - Listen 0.0.0.0:3000 agar bisa diakses dari LAN
 */
const PACKAGED = Boolean(process.pkg);
const APP_DIR = PACKAGED ? path.dirname(process.execPath) : process.cwd();
const DIST = process.env.DERMAVE_DIST || path.join(APP_DIR, 'dist');
const DATA_DIR =
  process.env.DERMAVE_DATA_DIR ||
  (process.platform === 'win32'
    ? path.join(process.env.APPDATA || os.homedir(), 'DermaVe', 'data')
    : path.join(APP_DIR, 'data'));
const PORT = Number(process.env.PORT) || 3000;
// Mode desktop (Tauri): LAN mati secara default, host dibaca dari ClinicSettings.
const DESKTOP = process.env.DERMAVE_DESKTOP === '1';
const DEFAULT_HOST = '0.0.0.0';
const TRUST_PROXY = ['1', 'true', 'yes'].includes(
  String(process.env.TRUST_PROXY ?? '').toLowerCase(),
);

fs.mkdirSync(path.join(DATA_DIR, 'media'), { recursive: true });
process.env.LOCAL_MEDIA_DIR = process.env.LOCAL_MEDIA_DIR || path.join(DATA_DIR, 'media');

const loadSecret = () => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(DATA_DIR, 'session-secret');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {
    // Belum ada; buat baru.
  }
  const secret = randomBytes(32).toString('base64url');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
};

const { db, store, init, close, getSetting, setSetting } = openLocalDatabase({
  file: path.join(DATA_DIR, 'dermave.db'),
});
init(createSeedState, migrateState);
const lanSettingOn = () => getSetting('lan') === '1';
let currentHost = process.env.HOST || (DESKTOP ? (lanSettingOn() ? '0.0.0.0' : '127.0.0.1') : DEFAULT_HOST);
let activePort = PORT;
const audit = createSqliteAudit({ db });
const auth = createStatelessAuth({ secret: loadSecret(), trustProxy: TRUST_PROXY });
const keys = createKeyStore({ file: path.join(DATA_DIR, 'api-keys.json') });
const pdf = createPdfService({ dataDir: DATA_DIR });
const chat = createChatService({ db });
void chat.start();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', TRUST_PROXY ? 1 : false);

app.use((req, res, next) => {
  const reqPath = req.path || '';
  if (
    /^\/api\/(pdf|media|receipts)\//.test(reqPath) ||
    /^\/api\/(recipe-photos|upload)(\/|$)/.test(reqPath)
  ) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  }
  next();
});

const localSession = (req, res) => {
  const session = auth.get(req);
  if (!session) {
    res.status(401).json({ error: { code: 'unauthorized' } });
    return null;
  }
  if (!['register', 'dokter', 'superadmin'].includes(session.role)) {
    res.status(403).json({ error: { code: 'forbidden' } });
    return null;
  }
  return session;
};

const lanUrlsFor = (port) => {
  const urls = [];
  for (const rows of Object.values(os.networkInterfaces())) {
    for (const row of rows ?? []) {
      if (row.family === 'IPv4' && !row.internal) urls.push(`http://${row.address}:${port}`);
    }
  }
  return urls;
};

const localRouter = express.Router();
localRouter.get('/settings', (req, res) => {
  if (!localSession(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    local: true,
    desktop: DESKTOP,
    lan: lanSettingOn(),
    host: currentHost,
    port: activePort,
    lanUrls: lanUrlsFor(activePort),
  });
});
localRouter.put('/settings', express.json({ limit: '1024' }), (req, res) => {
  if (!localSession(req, res)) return;
  const lan = req.body?.lan;
  if (typeof lan !== 'boolean') {
    res.status(400).json({ error: { code: 'invalid_lan', message: 'Nilai lan harus boolean.' } });
    return;
  }
  setSetting('lan', lan ? '1' : '0');
  const nextHost = lan ? '0.0.0.0' : '127.0.0.1';
  res.json({
    ok: true,
    local: true,
    desktop: DESKTOP,
    lan,
    host: nextHost,
    port: activePort,
    lanUrls: lanUrlsFor(activePort),
    restartRequired: nextHost !== currentHost && !DESKTOP,
  });
  if (nextHost !== currentHost) {
    setTimeout(() => rebindHost(nextHost), 150);
  }
});

app.use('/api/local', localRouter);
app.use('/api', createApiRouter({ store, auth, keys, audit, pdf, chat }));

const COMPRESSIBLE =
  /^(text\/|application\/(javascript|json|xml|manifest)|image\/svg)/i;
const MIN_COMPRESS_BYTES = 1024;

const compression = (req, res, next) => {
  const accept = String(req.headers['accept-encoding'] ?? '');
  const encoding = /\bbr\b/.test(accept)
    ? 'br'
    : /\bgzip\b/.test(accept)
      ? 'gzip'
      : '';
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
    if (
      total < MIN_COMPRESS_BYTES ||
      status === 204 ||
      status === 304 ||
      !COMPRESSIBLE.test(type)
    ) {
      flushUncompressed();
      return end(callback);
    }
    const body = Buffer.concat(chunks);
    chunks.length = 0;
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

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.clarity.ms https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.clarity.ms https://cdn.jsdelivr.net",
      "img-src 'self' data: blob: https://i.ibb.co https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com https://cdn.jsdelivr.net",
      "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
      "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com https://cdn.jsdelivr.net",
      'frame-src https://maps.google.com https://www.google.com https://www.googletagmanager.com https://*.clarity.ms',
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  );
  if (/^\/(workspace|staff-portal|bayar)(\/|$)/.test(_req.path || '')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  if (TRUST_PROXY) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

const SITE_ORIGIN_PLACEHOLDER = '__SITE_ORIGIN__';
const HOST_PATTERN = /^[A-Za-z0-9.\-:[\]]{1,255}$/;
const htmlCache = new Map();

const requestOrigin = (req) => {
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const forwardedHost = String(req.headers['x-forwarded-host'] ?? '')
    .split(',')[0]
    .trim();
  const proto =
    forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : req.secure
        ? 'https'
        : 'http';
  const host =
    forwardedHost ||
    String(req.headers.host ?? '')
      .split(',')[0]
      .trim();
  if (HOST_PATTERN.test(host)) return `${proto}://${host}`;
  return (process.env.APP_URL || `http://localhost:${activePort}`).replace(/\/$/, '');
};

const renderHtml = async (file, origin) => {
  let template = htmlCache.get(file);
  if (template === undefined) {
    template = await fs.promises.readFile(file, 'utf8');
    htmlCache.set(file, template);
  }
  let html = template.includes(SITE_ORIGIN_PLACEHOLDER)
    ? template.split(SITE_ORIGIN_PLACEHOLDER).join(origin)
    : template;
  // Aplikasi desktop: tandai halaman agar frontend tahu berjalan di Tauri
  // (dipakai untuk mode native dan deteksi aplikasi tanpa IPC).
  if (DESKTOP && file.endsWith('.html') && !html.includes('__DERMAVE_DESKTOP__')) {
    const flag = '<script>window.__DERMAVE_DESKTOP__=true;</script>';
    html = html.includes('</head>') ? html.replace('</head>', `${flag}</head>`) : `${flag}${html}`;
  }
  return html;
};

const sendOriginText = (route, file, contentType) => {
  app.get(route, async (req, res, next) => {
    try {
      const full = path.join(DIST, file);
      if (!fs.existsSync(full)) {
        next();
        return;
      }
      const body = await renderHtml(full, requestOrigin(req));
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(body);
    } catch (error) {
      next(error);
    }
  });
};

sendOriginText('/robots.txt', 'robots.txt', 'text/plain; charset=utf-8');
sendOriginText('/sitemap.xml', 'sitemap.xml', 'application/xml; charset=utf-8');
sendOriginText('/llms.txt', 'llms.txt', 'text/plain; charset=utf-8');

const sendHtmlFile = async (req, res, file, status = 200) => {
  const html = await renderHtml(file, requestOrigin(req));
  res.status(status);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.send(html);
};

const htmlFileFor = (pathname) => {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const rel = decoded.replace(/^\/+/, '');
  const candidates = [];
  if (!rel) candidates.push('index.html');
  else if (rel.endsWith('.html')) candidates.push(rel);
  else {
    candidates.push(`${rel}.html`);
    candidates.push(path.join(rel, 'index.html'));
  }
  for (const candidate of candidates) {
    const full = path.resolve(DIST, candidate);
    if (full !== DIST && !full.startsWith(DIST + path.sep)) continue;
    try {
      if (fs.statSync(full).isFile()) return full;
    } catch {
      // Coba kandidat berikutnya.
    }
  }
  return null;
};

const STAFF_ROLE_HOME = {
  register: '/workspace/register',
  dokter: '/workspace/dokter',
  apoteker: '/workspace/apoteker',
  superadmin: '/workspace/staf',
};

app.get('/staff-portal', async (req, res, next) => {
  try {
    const session = auth.get(req);
    if (!session) {
      next();
      return;
    }
    const data = await store.get();
    const member = (data?.state?.staff ?? []).find((row) => row.id === session.staffId);
    if (!member || member.active === false) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    const needsOnboarding =
      member.mustChangePassword === true || !String(member.name ?? '').trim();
    if (needsOnboarding) {
      res.redirect(302, '/staff-portal/ganti-password');
      return;
    }
    res.redirect(302, STAFF_ROLE_HOME[member.role] ?? '/workspace/register');
  } catch (error) {
    next(error);
  }
});

const serveStaticHtml = (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    next();
    return;
  }
  if (req.path.startsWith('/api/')) {
    next();
    return;
  }
  const file = htmlFileFor(req.path);
  if (!file) {
    next();
    return;
  }
  sendHtmlFile(req, res, file).catch(next);
};

const sendDistPage = (route, file) => {
  app.get(route, (req, res, next) => {
    sendHtmlFile(req, res, path.join(DIST, file)).catch(next);
  });
};

app.get('/booking/tiket/:token', (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, 'booking', 'tiket', 'index.html')).catch(next);
});
app.get('/bayar/:trxId/selesai', (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, 'bayar', 'selesai', 'index.html')).catch(next);
});
app.get('/bayar/:trxId', (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, 'bayar', 'index.html')).catch(next);
});
app.get('/workspace/pembayaran/:id', (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, 'workspace', 'pembayaran', 'index.html')).catch(next);
});
app.get('/workspace/staf/:uuid', (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, 'workspace', 'staf', 'index.html')).catch(next);
});
app.get('/workspace/profil/:uuid', (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, 'workspace', 'profil', 'index.html')).catch(next);
});
sendDistPage('/booking/reschedule', path.join('booking', 'reschedule', 'index.html'));

app.use(serveStaticHtml);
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

app.use((req, res) => {
  sendHtmlFile(req, res, path.join(DIST, '404.html'), 404).catch(() => {
    if (!res.headersSent) res.status(404).type('text/plain').send('Not found');
  });
});

app.use((error, req, res, _next) => {
  console.error('[server]', error);
  if (res.headersSent) return;
  if (req.path.startsWith('/api/')) {
    res.status(500).json({ error: { code: 'server_error' } });
    return;
  }
  sendHtmlFile(req, res, path.join(DIST, '500.html'), 500).catch(() => {
    if (!res.headersSent) {
      res.status(500).type('text/plain').send('Terjadi gangguan pada layanan.');
    }
  });
});

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.warn(`[peringatan] Frontend belum dibangun: ${DIST} (jalankan npm run build).`);
}

let server = null;
let shuttingDown = false;
let announced = false;

const announceListening = () => {
  // Baris ini dibaca proses induk Tauri untuk mengetahui port yang dipakai.
  console.log(`LISTENING_PORT=${activePort}`);
  console.log(`DERMA VE lokal berjalan di http://localhost:${activePort}`);
  if (currentHost === '0.0.0.0') {
    const lan = lanUrlsFor(activePort);
    if (lan.length) console.log(`Akses dari perangkat LAN: ${lan.join('  ')}`);
  }
  if (!announced) {
    announced = true;
    console.log(`Database SQLite (WAL): ${path.join(DATA_DIR, 'dermave.db')}`);
    console.log(`Media lokal: ${process.env.LOCAL_MEDIA_DIR}`);
    void checkR2AtStartup();
  }
};

const listenWithRetry = (requestedPort, attempt = 0) => {
  const srv = app.listen(requestedPort, currentHost);
  server = srv;
  srv.once('listening', () => {
    activePort = requestedPort;
    announceListening();
  });
  srv.once('error', (error) => {
    if (error.code === 'EADDRINUSE' && attempt < 20) {
      try {
        srv.close();
      } catch {
        // Abaikan; server belum mendengarkan.
      }
      listenWithRetry(requestedPort + 1, attempt + 1);
      return;
    }
    console.error(`[server] gagal mendengarkan di ${currentHost}:${requestedPort}: ${error.message}`);
    process.exit(1);
  });
};

const rebindHost = (nextHost) => {
  if (!server || nextHost === currentHost) return;
  const previous = server;
  previous.closeAllConnections?.();
  previous.close(() => {
    currentHost = nextHost;
    listenWithRetry(activePort);
  });
};

listenWithRetry(PORT);

const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${signal}] menutup server dan database...`);
  try {
    chat.stop();
    server?.close(() => {
      close();
      process.exit(0);
    });
    server?.closeAllConnections?.();
  } catch {
    close();
    process.exit(0);
  }
  setTimeout(() => {
    close();
    process.exit(0);
  }, 5000).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
