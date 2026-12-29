import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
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

// ── Konfigurasi pembaruan aplikasi (SQLite, khusus Super Admin + desktop) ──
const APP_CONFIG_KEYS = {
  endpoint: 'update_endpoint',
  secret: 'update_api_secret',
  header: 'update_api_header',
  headerFormat: 'update_api_header_format',
  autoCheck: 'update_auto_check',
  lastCheck: 'update_last_check',
};
const updateSecretKey = createHash('sha256').update(loadSecret()).digest();

const encryptSecret = (plain) => {
  if (!plain) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', updateSecretKey, iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `enc:v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${data.toString('base64url')}`;
};

const decryptSecret = (token) => {
  const parts = String(token ?? '').split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') return '';
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      updateSecretKey,
      Buffer.from(parts[2], 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(parts[3], 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[4], 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return '';
  }
};

const readUpdateConfig = () => {
  const endpoint = String(getSetting(APP_CONFIG_KEYS.endpoint) ?? '').trim();
  const secretStored = String(getSetting(APP_CONFIG_KEYS.secret) ?? '');
  const header = String(getSetting(APP_CONFIG_KEYS.header) ?? 'Authorization').trim() || 'Authorization';
  const headerFormat =
    String(getSetting(APP_CONFIG_KEYS.headerFormat) ?? 'Bearer {{secret}}').trim() || 'Bearer {{secret}}';
  return {
    endpoint,
    secretStored,
    header,
    headerFormat,
    autoCheck: getSetting(APP_CONFIG_KEYS.autoCheck) === '1',
    lastCheck: Number(getSetting(APP_CONFIG_KEYS.lastCheck) || 0) || 0,
  };
};

const publicUpdateConfig = (cfg) => ({
  configured: Boolean(cfg.endpoint),
  endpoint: cfg.endpoint,
  hasSecret: Boolean(cfg.secretStored),
  header: cfg.header,
  headerFormat: cfg.headerFormat,
  autoCheck: cfg.autoCheck,
  lastCheck: cfg.lastCheck,
});

/** Hanya Super Admin + aplikasi desktop (header X-Derma-App). */
const appConfigSession = (req, res) => {
  const session = localSession(req, res);
  if (!session) return null;
  if (session.role !== 'superadmin') {
    res.status(403).json({
      error: { code: 'forbidden', message: 'Hanya Super Admin yang dapat mengelola pembaruan aplikasi.' },
    });
    return null;
  }
  if (String(req.get('x-derma-app') ?? '') !== 'tauri-desktop') {
    res.status(403).json({
      error: { code: 'app_only', message: 'Fitur ini hanya tersedia di aplikasi desktop DERMA VE.' },
    });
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
// Cek cepat "apakah ada internet" (bukan hanya LAN). Dipakai badge status di
// aplikasi desktop, jadi tidak butuh sesi dan tidak memuat data klinik. Hasil
// di-cache singkat agar tidak membanjiri jaringan saat banyak tab terbuka.
let internetProbe = { at: 0, online: true };
localRouter.get('/internet', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (Date.now() - internetProbe.at < 15_000) {
    res.json({ online: internetProbe.online, cached: true });
    return;
  }
  let online = false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    const response = await fetch('https://cp.cloudflare.com/', { signal: controller.signal });
    clearTimeout(timer);
    online = response.ok;
  } catch {
    online = false;
  }
  internetProbe = { at: Date.now(), online };
  res.json({ online, cached: false });
});

localRouter.get('/app-config/update', (req, res) => {
  if (!appConfigSession(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  res.json(publicUpdateConfig(readUpdateConfig()));
});

localRouter.put('/app-config/update', express.json({ limit: '4096' }), (req, res) => {
  if (!appConfigSession(req, res)) return;
  const body = req.body ?? {};
  const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
  if (endpoint) {
    try {
      const parsed = new URL(endpoint);
      if (!/^https?:$/.test(parsed.protocol)) throw new Error('protocol');
    } catch {
      res.status(400).json({
        error: { code: 'invalid_endpoint', message: 'Endpoint harus berupa URL http/https yang valid.' },
      });
      return;
    }
  }
  const rawHeader = typeof body.header === 'string' ? body.header.trim() : '';
  const header = (rawHeader || 'Authorization').replace(/[^A-Za-z0-9-]/g, '').slice(0, 64) || 'Authorization';
  const rawFormat = typeof body.headerFormat === 'string' ? body.headerFormat.trim() : '';
  const headerFormat = (rawFormat || 'Bearer {{secret}}').slice(0, 200);
  const autoCheck = body.autoCheck === true || body.autoCheck === 'true';
  setSetting(APP_CONFIG_KEYS.endpoint, endpoint);
  setSetting(APP_CONFIG_KEYS.header, header);
  setSetting(APP_CONFIG_KEYS.headerFormat, headerFormat);
  setSetting(APP_CONFIG_KEYS.autoCheck, autoCheck ? '1' : '0');
  if (body.clearSecret === true) {
    setSetting(APP_CONFIG_KEYS.secret, '');
  } else if (typeof body.secret === 'string' && body.secret.trim()) {
    setSetting(APP_CONFIG_KEYS.secret, encryptSecret(body.secret.trim()));
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, ...publicUpdateConfig(readUpdateConfig()) });
});

localRouter.post('/app-config/update/check', async (req, res) => {
  if (!appConfigSession(req, res)) return;
  const cfg = readUpdateConfig();
  if (!cfg.endpoint) {
    res.json({ ok: false, error: 'not_configured' });
    return;
  }
  const secret = decryptSecret(cfg.secretStored);
  const headers = { Accept: 'application/json' };
  if (secret) headers[cfg.header] = cfg.headerFormat.replaceAll('{{secret}}', secret);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    let response;
    try {
      response = await fetch(cfg.endpoint, { headers, signal: controller.signal, cache: 'no-store' });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      res.json({ ok: false, error: 'http_error', status: response.status });
      return;
    }
    let manifest;
    try {
      manifest = await response.json();
    } catch {
      res.json({ ok: false, error: 'invalid_manifest' });
      return;
    }
    if (!manifest || typeof manifest.version !== 'string') {
      res.json({ ok: false, error: 'invalid_manifest' });
      return;
    }
    setSetting(APP_CONFIG_KEYS.lastCheck, String(Date.now()));
    res.json({
      ok: true,
      manifest: {
        version: manifest.version,
        notes: typeof manifest.notes === 'string' ? manifest.notes : '',
        pub_date: manifest.pub_date ?? null,
      },
    });
  } catch {
    res.json({ ok: false, error: 'network' });
  }
});

const parseVersion = (value) =>
  String(value ?? '')
    .replace(/^v/i, '')
    .split(/[.\-+]/)
    .map((part) => Number.parseInt(part, 10) || 0);

const isNewerVersion = (candidate, current) => {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
};

/** Header siap pakai untuk plugin updater Tauri (Super Admin + desktop). */
localRouter.post('/app-config/update/prepare', (req, res) => {
  if (!appConfigSession(req, res)) return;
  const cfg = readUpdateConfig();
  if (!cfg.endpoint) {
    res.status(400).json({ error: { code: 'not_configured', message: 'Endpoint pembaruan belum diatur.' } });
    return;
  }
  const headers = [];
  const secret = decryptSecret(cfg.secretStored);
  if (secret) headers.push([cfg.header, cfg.headerFormat.replaceAll('{{secret}}', secret)]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, endpoint: cfg.endpoint, headers });
});

const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Cek otomatis saat aplikasi desktop dibuka (tanpa sesi, header desktop wajib). */
localRouter.post('/app-config/update/auto-check', express.json({ limit: '1024' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (String(req.get('x-derma-app') ?? '') !== 'tauri-desktop') {
    res.status(403).json({
      error: { code: 'app_only', message: 'Fitur ini hanya tersedia di aplikasi desktop DERMA VE.' },
    });
    return;
  }
  const cfg = readUpdateConfig();
  if (!cfg.autoCheck || !cfg.endpoint) {
    res.json({ ok: true, enabled: false, update: null });
    return;
  }
  const now = Date.now();
  if (cfg.lastCheck > 0 && now - cfg.lastCheck < AUTO_CHECK_INTERVAL_MS) {
    res.json({ ok: true, enabled: true, due: false, update: null });
    return;
  }
  const currentVersion = typeof req.body?.version === 'string' ? req.body.version.trim() : '';
  const secret = decryptSecret(cfg.secretStored);
  const headers = { Accept: 'application/json' };
  if (secret) headers[cfg.header] = cfg.headerFormat.replaceAll('{{secret}}', secret);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    let response;
    try {
      response = await fetch(cfg.endpoint, { headers, signal: controller.signal, cache: 'no-store' });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      res.json({ ok: true, enabled: true, due: true, update: null });
      return;
    }
    const manifest = await response.json();
    const version = typeof manifest?.version === 'string' ? manifest.version : '';
    if (!version) {
      res.json({ ok: true, enabled: true, due: true, update: null });
      return;
    }
    setSetting(APP_CONFIG_KEYS.lastCheck, String(now));
    if (currentVersion && !isNewerVersion(version, currentVersion)) {
      res.json({ ok: true, enabled: true, due: true, update: null });
      return;
    }
    res.json({
      ok: true,
      enabled: true,
      due: true,
      update: {
        version,
        notes: typeof manifest.notes === 'string' ? manifest.notes : '',
      },
    });
  } catch {
    // Gagal diam-diam: jangan menampilkan error saat cek otomatis.
    res.json({ ok: true, enabled: true, due: true, update: null });
  }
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
      "img-src 'self' data: blob: https://dermave.id https://i.ibb.co https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com https://cdn.jsdelivr.net",
      "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
      // http://ipc.localhost: IPC Tauri (command aplikasi); https://dermave.id:
      // backend produksi Cloudflare Pages + D1 untuk aplikasi desktop.
      "connect-src 'self' http://ipc.localhost ws://ipc.localhost https://dermave.id wss://dermave.id https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com https://cdn.jsdelivr.net",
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
  // Cek penanda yang benar-benar disuntikkan: halaman login juga memuat teks
  // `win.__DERMAVE_DESKTOP__` di skrip splash, jadi cek string itu saja keliru.
  const flag = '<script>window.__DERMAVE_DESKTOP__=true;</script>';
  if (DESKTOP && file.endsWith('.html') && !html.includes(flag)) {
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
    // Login lewat browser (`?from=desktop`) dan handoff deep link (`?desktop_auth=`)
    // wajib tetap dirender sebagai halaman login, walau cookie sesi browser ada.
    if (req.query.from === 'desktop' || req.query.desktop_auth) {
      next();
      return;
    }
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
