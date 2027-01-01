import express from "express";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { brotliCompressSync, gzipSync, constants } from "node:zlib";
import { createStore } from "./server/store.js";
import { createApiRouter } from "./server/api.js";
import { createAuth } from "./server/auth.js";
import { createKeyStore } from "./server/keys.js";
import { createSeedState, migrateState } from "./server/seed.js";
import { createAuditLog } from "./server/audit.js";
import { checkR2AtStartup } from "./server/r2.js";
import { createPdfService } from "./server/pdf.js";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const PORT = Number(process.env.PORT) || 2314;
const HOST = process.env.HOST || "0.0.0.0";
const STATE_FILE =
  process.env.CLINIC_STATE_FILE ||
  path.join(ROOT, ".data", "clinic-state.json");

const TRUST_PROXY = ["1", "true", "yes"].includes(
  String(process.env.TRUST_PROXY ?? "").toLowerCase(),
);

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", TRUST_PROXY ? 1 : false);
// Secret refresh harus bertahan setelah server restart; simpan di .data bila
// env AUTH_REFRESH_SECRET tidak diisi.
const refreshSecret = (() => {
  if (process.env.AUTH_REFRESH_SECRET) return process.env.AUTH_REFRESH_SECRET;
  const file = path.join(path.dirname(STATE_FILE), "auth-refresh-secret");
  try {
    const saved = fs.readFileSync(file, "utf8").trim();
    if (saved) return saved;
  } catch {}
  const secret = randomBytes(32).toString("base64url");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
})();

const store = createStore({
  file: STATE_FILE,
  seed: createSeedState,
  migrate: migrateState,
});
const auth = createAuth({ trustProxy: TRUST_PROXY, refreshSecret });
const keys = createKeyStore({
  file: path.join(path.dirname(STATE_FILE), "api-keys.json"),
});
const audit = createAuditLog({
  file: path.join(path.dirname(STATE_FILE), "audit-log.json"),
});
const pdf = createPdfService({ dataDir: path.dirname(STATE_FILE) });

// Endpoint media & dokumen sensitif harus diberi X-Robots-Tag sebelum stream dimulai.
// Middleware ini dipasang sebelum router API agar berlaku untuk semua respons.
app.use((req, res, next) => {
  const path = req.path || "";
  if (
    /^\/api\/(pdf|media|receipts)\//.test(path) ||
    /^\/api\/(recipe-photos|upload)(\/|$)/.test(path)
  ) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  next();
});

app.use(
  "/api",
  createApiRouter({ store, auth, keys, audit, pdf }),
);

// Kompresi response statis tanpa dependency tambahan. Tanpa ini CSS/HTML/JS
// dikirim apa adanya (CSS ~48 KB, HTML ~31 KB), yang terasa lambat lewat tunnel.
const COMPRESSIBLE =
  /^(text\/|application\/(javascript|json|xml|manifest)|image\/svg)/i;
const MIN_COMPRESS_BYTES = 1024;

const compression = (req, res, next) => {
  const accept = String(req.headers["accept-encoding"] ?? "");
  const encoding = /\bbr\b/.test(accept)
    ? "br"
    : /\bgzip\b/.test(accept)
      ? "gzip"
      : "";
  if (!encoding || req.method === "HEAD" || res.getHeader("Content-Encoding")) {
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
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk, encodingName || "utf8");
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
    if (typeof callback === "function") callback();
    return true;
  };

  res.end = (chunk, encodingName, callback) => {
    if (typeof chunk === "function") {
      callback = chunk;
      chunk = undefined;
    } else if (typeof encodingName === "function") {
      callback = encodingName;
      encodingName = undefined;
    }
    if (passthrough) return end(chunk, encodingName, callback);
    collect(chunk, encodingName);

    const type = String(res.getHeader("Content-Type") ?? "");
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
    // Kualitas 11 paling kecil tapi mahal; pakai hanya untuk payload kecil.
    const quality = body.length > 64 * 1024 ? 6 : 11;
    const compressed =
      encoding === "br"
        ? brotliCompressSync(body, {
            params: { [constants.BROTLI_PARAM_QUALITY]: quality },
          })
        : gzipSync(body, { level: quality === 11 ? 9 : 6 });
    res.setHeader("Content-Encoding", encoding);
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("Content-Length", String(compressed.length));
    return end(compressed, callback);
  };

  next();
};

app.use(compression);

const securityHeaders = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=()",
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      // googletagmanager: Google Tag Manager; *.clarity.ms & c.bing.com: Microsoft Clarity.
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.clarity.ms https://cdn.jsdelivr.net https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.clarity.ms https://cdn.jsdelivr.net",
      "img-src 'self' data: blob: https://dermave.id https://assets.dermave.id https://i.ibb.co https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com https://cdn.jsdelivr.net",
      "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
      // http://ipc.localhost: IPC Tauri (command aplikasi); https://dermave.id:
      // backend produksi Cloudflare Pages + D1 untuk aplikasi desktop.
      "connect-src 'self' http://ipc.localhost ws://ipc.localhost https://dermave.id https://assets.dermave.id wss://dermave.id https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com https://cdn.jsdelivr.net https://challenges.cloudflare.com",
      "frame-src https://maps.google.com https://www.google.com https://www.googletagmanager.com https://*.clarity.ms https://challenges.cloudflare.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  if (/^\/(workspace|staff-portal|bayar|login\/token)(\/|$)/.test(_req.path || "")) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  if (TRUST_PROXY)
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  next();
};

app.use(securityHeaders);

// Origin publik diambil dari Host request, bukan domain hardcode. Placeholder
// yang sama dipakai PublicLayout.astro untuk canonical, OG, dan JSON-LD.
const SITE_ORIGIN_PLACEHOLDER = "__SITE_ORIGIN__";
const HOST_PATTERN = /^[A-Za-z0-9.\-:[\]]{1,255}$/;
const requestOrigin = (req) => {
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const forwardedHost = String(req.headers["x-forwarded-host"] ?? "")
    .split(",")[0]
    .trim();
  const proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : req.secure
        ? "https"
        : "http";
  const host =
    forwardedHost ||
    String(req.headers.host ?? "")
      .split(",")[0]
      .trim();
  if (HOST_PATTERN.test(host)) return `${proto}://${host}`;
  return (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
};

const renderHtml = async (file, origin) => {
  // Jangan cache isi HTML di memori: setelah rebuild/deploy file di dist berubah,
  // cache lama bisa merujuk ke aset CSS/JS yang sudah tidak ada (CSS "hilang").
  const template = await fs.promises.readFile(file, "utf8");
  return template.includes(SITE_ORIGIN_PLACEHOLDER)
    ? template.split(SITE_ORIGIN_PLACEHOLDER).join(origin)
    : template;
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
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(body);
    } catch (error) {
      next(error);
    }
  });
};

sendOriginText("/robots.txt", "robots.txt", "text/plain; charset=utf-8");
sendOriginText("/sitemap.xml", "sitemap.xml", "application/xml; charset=utf-8");
sendOriginText("/llms.txt", "llms.txt", "text/plain; charset=utf-8");

const sendHtmlFile = async (req, res, file, status = 200) => {
  const html = await renderHtml(file, requestOrigin(req));
  res.status(status);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  if (req.method === "HEAD") {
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
  if (decoded.includes("\0")) return null;
  const rel = decoded.replace(/^\/+/, "");
  const candidates = [];
  if (!rel) candidates.push("index.html");
  else if (rel.endsWith(".html")) candidates.push(rel);
  else {
    candidates.push(`${rel}.html`);
    candidates.push(path.join(rel, "index.html"));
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

// Semua halaman HTML statis melewati sini agar origin OG/canonical mengikuti
// host request. Aset statis tetap ditangani express.static di bawahnya.
// Auto-redirect /staff-portal ketika cookie sesi staf masih sah, sesuai peran.
// Staf yang masih wajib onboarding diarahkan ke halaman ganti password.
const STAFF_ROLE_HOME = {
  register: "/workspace/register",
  dokter: "/workspace/dokter",
  apoteker: "/workspace/apoteker",
  superadmin: "/workspace/staf",
};

app.get("/staff-portal", async (req, res, next) => {
  try {
    // Login lewat browser (`?from=desktop`) dan handoff deep link (`?desktop_auth=`)
    // wajib tetap dirender sebagai halaman login, walau cookie sesi browser ada.
    if (req.query.from === "desktop" || req.query.desktop_auth) {
      next();
      return;
    }
    const session = auth.get(req);
    if (!session) {
      next();
      return;
    }
    const data = await store.get();
    const member = (data?.state?.staff ?? []).find(
      (row) => row.id === session.staffId,
    );
    if (!member || member.active === false) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    const needsOnboarding =
      member.mustChangePassword === true || !String(member.name ?? "").trim();
    if (needsOnboarding) {
      res.redirect(302, "/staff-portal/ganti-password");
      return;
    }
    res.redirect(302, STAFF_ROLE_HOME[member.role] ?? "/workspace/register");
  } catch (error) {
    next(error);
  }
});

const serveStaticHtml = (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    next();
    return;
  }
  if (req.path.startsWith("/api/")) {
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

app.get("/booking/tiket/:token", (req, res, next) => {
  sendHtmlFile(
    req,
    res,
    path.join(DIST, "booking", "tiket", "index.html"),
  ).catch(next);
});

// Halaman pembayaran publik: /bayar/<token> memakai shell statis yang sama
// dan membaca token dari URL di sisi klien.
app.get("/bayar/:trxId/selesai", (req, res, next) => {
  sendHtmlFile(
    req,
    res,
    path.join(DIST, "bayar", "selesai", "index.html"),
  ).catch(next);
});

app.get("/bayar/:trxId", (req, res, next) => {
  sendHtmlFile(req, res, path.join(DIST, "bayar", "index.html")).catch(next);
});

// Halaman pembayaran workspace dengan path bersih: /workspace/pembayaran/<id>.
app.get("/workspace/pembayaran/:id", (req, res, next) => {
  sendHtmlFile(
    req,
    res,
    path.join(DIST, "workspace", "pembayaran", "index.html"),
  ).catch(next);
});

// Detail profil staf berbasis UUID: /workspace/staf/<uuid> dan /workspace/profil/<uuid>.
app.get("/workspace/staf/:uuid", (req, res, next) => {
  sendHtmlFile(
    req,
    res,
    path.join(DIST, "workspace", "staf", "index.html"),
  ).catch(next);
});
app.get("/workspace/profil/:uuid", (req, res, next) => {
  sendHtmlFile(
    req,
    res,
    path.join(DIST, "workspace", "profil", "index.html"),
  ).catch(next);
});

// Tanpa garis miring di akhir agar /booking/reschedule?ticket=… tetap URL-nya
// (bukan dialihkan 301 ke versi bertrailing slash).
app.get("/booking/reschedule", (req, res, next) => {
  sendHtmlFile(
    req,
    res,
    path.join(DIST, "booking", "reschedule", "index.html"),
  ).catch(next);
});

app.use(serveStaticHtml);

app.use(
  express.static(DIST, {
    index: "index.html",
    extensions: ["html"],
    setHeaders: (res, filePath) => {
      if (path.basename(filePath) === "index.html") {
        res.setHeader("Cache-Control", "no-cache");
      } else {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }),
);

app.use((req, res) => {
  sendHtmlFile(req, res, path.join(DIST, "404.html"), 404).catch(() => {
    if (!res.headersSent) res.status(404).type("text/plain").send("Not found");
  });
});

app.use((error, req, res, _next) => {
  console.error("[server]", error);
  if (res.headersSent) return;
  if (req.path.startsWith("/api/")) {
    res.status(500).json({ error: { code: "server_error" } });
    return;
  }
  sendHtmlFile(req, res, path.join(DIST, "500.html"), 500).catch(() => {
    if (!res.headersSent) {
      res.status(500).type("text/plain").send("Terjadi gangguan pada layanan.");
    }
  });
});

app.listen(PORT, HOST, () => {
  console.log(`Praktik lokal berjalan di http://localhost:${PORT}`);
  console.log(`State tersimpan di ${STATE_FILE}`);
  // Validasi env R2 dan bucket saat mulai agar kesalahan token langsung terlihat
  // di log, bukan baru muncul saat pasien mengunggah foto resep.
  void checkR2AtStartup();
});
