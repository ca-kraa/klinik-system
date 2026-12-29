import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'dv_session';
export const DISPLAY_COOKIE = 'dv_display';
export const REFRESH_COOKIE = 'dv_refresh';
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const DISPLAY_TTL_MS = 12 * 60 * 60 * 1000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Sesi "remember me" untuk staf (khususnya terapis) bertahan 90 hari. */
export const REMEMBER_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** Sidik versi kredensial; ganti password membuat refresh token lama gugur. */
const credentialVersion = (member) =>
  createHash('sha256')
    .update(String(member?.passwordHash ?? member?.password ?? ''))
    .digest('base64url')
    .slice(0, 16);

export const hashPassword = (password) => {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
};

export const verifyPassword = (password, member) => {
  if (!member) return { ok: false, legacy: false };
  if (typeof member.passwordHash === 'string' && member.passwordHash.startsWith('scrypt$')) {
    const [, salt, digest] = member.passwordHash.split('$');
    if (!salt || !digest) return { ok: false, legacy: false };
    const expected = Buffer.from(digest, 'hex');
    const actual = scryptSync(String(password), salt, expected.length);
    return { ok: actual.length === expected.length && timingSafeEqual(actual, expected), legacy: false };
  }
  if (typeof member.password === 'string') {
    return { ok: member.password === String(password), legacy: true };
  }
  return { ok: false, legacy: false };
};

export const sanitizeStaff = (member) => {
  if (!member || typeof member !== 'object') return member;
  const { password, passwordHash, ...safe } = member;
  return safe;
};

export const sanitizeState = (state) => {
  if (!state || typeof state !== 'object') return state;
  return {
    ...state,
    staff: Array.isArray(state.staff) ? state.staff.map(sanitizeStaff) : [],
  };
};

const parseCookies = (header = '') =>
  String(header)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const index = part.indexOf('=');
      if (index > 0) acc[part.slice(0, index)] = decodeURIComponent(part.slice(index + 1));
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

export function createAuth({ trustProxy = false, refreshSecret } = {}) {
  const sessions = new Map();
  const displays = new Map();
  // Secret harus stabil antar-restart agar refresh token tetap sah.
  const refreshKey = refreshSecret || randomBytes(32);
  const signRefresh = (payload) =>
    createHmac('sha256', refreshKey).update(payload).digest('base64url');

  const prune = () => {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(token);
    }
    for (const [token, session] of displays) {
      if (session.expiresAt <= now) displays.delete(token);
    }
  };

  const fromToken = (token) => {
    if (!token) return null;
    const session = sessions.get(token);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      sessions.delete(token);
      return null;
    }
    session.expiresAt = Date.now() + (session.ttl ?? SESSION_TTL_MS);
    return { token, ...session };
  };

  return {
    create(member, ttl = SESSION_TTL_MS, extra = {}) {
      prune();
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, {
        staffId: member.id,
        name: member.name,
        role: member.role,
        ttl,
        expiresAt: Date.now() + ttl,
        ...(extra.device ? { device: extra.device } : {}),
      });
      return token;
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
      const cookie = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (cookie) sessions.delete(cookie);
      const bearer = bearerTokenOf(req);
      if (bearer) sessions.delete(bearer);
    },

    /** Token refresh berumur panjang, ditandatangani, dan terikat versi kredensial. */
    createRefresh(member, remember = false, ttlOverride) {
      const ttl = ttlOverride ?? (remember ? REMEMBER_TTL_MS : REFRESH_TTL_MS);
      const payload = Buffer.from(
        JSON.stringify({
          sub: member.id,
          role: member.role,
          remember: !!remember,
          ttl,
          exp: Date.now() + ttl,
          pv: credentialVersion(member),
        }),
      ).toString('base64url');
      return `${payload}.${signRefresh(payload)}`;
    },

    verifyRefresh(req) {
      const token = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
      if (!token) return null;
      const [payload, mac] = String(token).split('.');
      if (!payload || !mac) return null;
      const expected = signRefresh(payload);
      if (expected.length !== mac.length) return null;
      if (!timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
      try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!data?.sub || !Number.isFinite(data?.exp) || data.exp <= Date.now()) return null;
        return data;
      } catch {
        return null;
      }
    },

    refreshVersion(member) {
      return credentialVersion(member);
    },

    refreshCookie(token, req, remember = false, ttlOverride) {
      const secure = isSecure(req, trustProxy) ? '; Secure' : '';
      const ttl = ttlOverride ?? (remember ? REMEMBER_TTL_MS : REFRESH_TTL_MS);
      return `${REFRESH_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${
        ttl / 1000
      }${secure}`;
    },

    clearRefreshCookie(req) {
      const secure = isSecure(req, trustProxy) ? '; Secure' : '';
      return `${REFRESH_COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secure}`;
    },

    revokeStaff(staffId, exceptToken = null) {
      for (const [token, session] of sessions) {
        if (session.staffId === staffId && token !== exceptToken) sessions.delete(token);
      }
    },

    cookie(token, req, ttl = SESSION_TTL_MS) {
      const secure = isSecure(req, trustProxy) ? '; Secure' : '';
      return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${
        ttl / 1000
      }${secure}`;
    },

    clearCookie(req) {
      const secure = isSecure(req, trustProxy) ? '; Secure' : '';
      return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secure}`;
    },

    createDisplay() {
      prune();
      const token = randomBytes(32).toString('base64url');
      displays.set(token, { expiresAt: Date.now() + DISPLAY_TTL_MS });
      return token;
    },

    getDisplay(req) {
      const token = parseCookies(req.headers.cookie)[DISPLAY_COOKIE];
      if (!token) return null;
      const session = displays.get(token);
      if (!session) return null;
      if (session.expiresAt <= Date.now()) {
        displays.delete(token);
        return null;
      }
      session.expiresAt = Date.now() + DISPLAY_TTL_MS;
      return { token };
    },

    displayCookie(token, req) {
      const secure = isSecure(req, trustProxy) ? '; Secure' : '';
      return `${DISPLAY_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${
        DISPLAY_TTL_MS / 1000
      }${secure}`;
    },
  };
}
