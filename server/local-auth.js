import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'dv_session';
export const DISPLAY_COOKIE = 'dv_display';
export const REFRESH_COOKIE = 'dv_refresh';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const DISPLAY_TTL_MS = 12 * 60 * 60 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const REMEMBER_TTL_MS = 90 * 24 * 60 * 60 * 1000;

const credentialVersion = (member) =>
  createHash('sha256')
    .update(String(member?.passwordHash ?? member?.password ?? ''))
    .digest('base64url')
    .slice(0, 16);

const parseCookies = (header = '') =>
  String(header)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const index = part.indexOf('=');
      if (index > 0) {
        try {
          acc[part.slice(0, index)] = decodeURIComponent(part.slice(index + 1));
        } catch {
          acc[part.slice(0, index)] = part.slice(index + 1);
        }
      }
      return acc;
    }, {});

/** Token sesi dari header `Authorization: Bearer` (jalur aplikasi desktop). */
export const bearerTokenOf = (req) => {
  const header = String(req?.headers?.authorization ?? '').trim();
  if (!/^bearer\s+/i.test(header)) return '';
  return header.slice(7).trim();
};

const isSecure = (req, trustProxy) =>
  req.secure === true ||
  (trustProxy === true &&
    String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https');

/**
 * Auth stateless: sesi, refresh, dan display disimpan di cookie HMAC-signed.
 * Tidak ada tabel sesi; ganti password mengubah credential version (pv)
 * sehingga token lama otomatis gugur.
 */
export function createStatelessAuth({ secret, trustProxy = false } = {}) {
  const key = String(secret || '');
  if (!key) throw new Error('createStatelessAuth: secret wajib diisi');

  const sign = (payload) =>
    createHmac('sha256', key).update(payload).digest('base64url');

  const seal = (data) => {
    const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
    return `${payload}.${sign(payload)}`;
  };

  const open = (token) => {
    const [payload, mac] = String(token ?? '').split('.');
    if (!payload || !mac) return null;
    const expected = sign(payload);
    if (expected.length !== mac.length) return null;
    try {
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
      return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
  };

  const cookieAttrs = (req, maxAgeSeconds) => {
    const secure = isSecure(req, trustProxy) ? '; Secure' : '';
    return `HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
  };

  const fromToken = (token) => {
    if (!token) return null;
    const data = open(token);
    if (!data || data.kind !== 'session' || data.sub == null) return null;
    if (!Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
    return {
      token: String(token),
      staffId: data.sub,
      name: data.name,
      role: data.role,
      pv: data.pv,
      ttl: data.ttl,
      expiresAt: data.exp,
      // Sidik perangkat; hanya ada pada token handoff aplikasi desktop.
      device: typeof data.dev === 'string' && data.dev ? data.dev : undefined,
    };
  };

  return {
    create(member, ttl = SESSION_TTL_MS, extra = {}) {
      return seal({
        kind: 'session',
        sub: member.id,
        role: member.role,
        name: member.name,
        ttl,
        exp: Date.now() + ttl,
        pv: credentialVersion(member),
        ...(extra.device ? { dev: extra.device } : {}),
      });
    },

    /** Baca sesi dari token mentah (cookie, bearer, atau query SSE). */
    fromToken,

    get(req) {
      // Aplikasi desktop memakai bearer token hasil login lewat browser;
      // browser web tetap memakai cookie sesi HttpOnly.
      const token =
        bearerTokenOf(req) || parseCookies(req.headers.cookie)[SESSION_COOKIE];
      return fromToken(token);
    },

    destroy(req) {
      // Stateless: cookie dihapus oleh klien lewat clearCookie.
      void req;
    },

    createRefresh(member, remember = false, ttlOverride) {
      const ttl = ttlOverride ?? (remember ? REMEMBER_TTL_MS : REFRESH_TTL_MS);
      return seal({
        kind: 'refresh',
        sub: member.id,
        role: member.role,
        remember: !!remember,
        ttl,
        exp: Date.now() + ttl,
        pv: credentialVersion(member),
      });
    },

    verifyRefresh(req) {
      const token = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
      if (!token) return null;
      const data = open(token);
      if (!data || data.kind !== 'refresh' || !data.sub) return null;
      if (!Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
      return data;
    },

    refreshVersion(member) {
      return credentialVersion(member);
    },

    refreshCookie(token, req, remember = false, ttlOverride) {
      const ttl = ttlOverride ?? (remember ? REMEMBER_TTL_MS : REFRESH_TTL_MS);
      return `${REFRESH_COOKIE}=${token}; ${cookieAttrs(req, ttl / 1000)}`;
    },

    clearRefreshCookie(req) {
      return `${REFRESH_COOKIE}=; ${cookieAttrs(req, 0)}`;
    },

    revokeStaff() {
      // Tidak ada sesi server-side; versi kredensial/cekh aktivasi di gate cukup.
    },

    cookie(token, req, ttl = SESSION_TTL_MS) {
      return `${SESSION_COOKIE}=${token}; ${cookieAttrs(req, ttl / 1000)}`;
    },

    clearCookie(req) {
      return `${SESSION_COOKIE}=; ${cookieAttrs(req, 0)}`;
    },

    createDisplay() {
      return seal({ kind: 'display', exp: Date.now() + DISPLAY_TTL_MS });
    },

    getDisplay(req) {
      const token = parseCookies(req.headers.cookie)[DISPLAY_COOKIE];
      if (!token) return null;
      const data = open(token);
      if (!data || data.kind !== 'display') return null;
      if (!Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
      return { token };
    },

    displayCookie(token, req) {
      return `${DISPLAY_COOKIE}=${token}; ${cookieAttrs(req, DISPLAY_TTL_MS / 1000)}`;
    },
  };
}
