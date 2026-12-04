// Autentikasi staf untuk backend lokal.
//
// Sesi disimpan di memori server dan dirujuk lewat cookie httpOnly, jadi token
// tidak pernah bisa dibaca JavaScript di browser. Password disimpan sebagai
// hash scrypt; akun lama yang masih plaintext otomatis di-upgrade saat login.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'dv_session';
export const DISPLAY_COOKIE = 'dv_display';
export const SESSION_TTL_MS = 30 * 60 * 1000;
export const DISPLAY_TTL_MS = 12 * 60 * 60 * 1000;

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
  // Akun demo lama masih menyimpan password plaintext; cocokkan lalu hash.
  if (typeof member.password === 'string') {
    return { ok: member.password === String(password), legacy: true };
  }
  return { ok: false, legacy: false };
};

/** Buang semua materi rahasia sebelum state dikirim ke browser. */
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

const isSecure = (req, trustProxy) =>
  req.secure === true ||
  (trustProxy === true &&
    String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https');

export function createAuth({ trustProxy = false } = {}) {
  // token -> { staffId, name, role, expiresAt }
  const sessions = new Map();
  // token -> { expiresAt } untuk layar antrean tanpa login staf.
  const displays = new Map();

  const prune = () => {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(token);
    }
    for (const [token, session] of displays) {
      if (session.expiresAt <= now) displays.delete(token);
    }
  };

  return {
    create(member) {
      prune();
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, {
        staffId: member.id,
        name: member.name,
        role: member.role,
        expiresAt: Date.now() + SESSION_TTL_MS,
      });
      return token;
    },

    /** Ambil sesi dari cookie, sekaligus memperpanjang masa aktif (sliding). */
    get(req) {
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (!token) return null;
      const session = sessions.get(token);
      if (!session) return null;
      if (session.expiresAt <= Date.now()) {
        sessions.delete(token);
        return null;
      }
      session.expiresAt = Date.now() + SESSION_TTL_MS;
      return { token, ...session };
    },

    destroy(req) {
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (token) sessions.delete(token);
    },

    /** Cabut semua sesi milik satu staf (mis. dinonaktifkan/ganti password). */
    revokeStaff(staffId) {
      for (const [token, session] of sessions) {
        if (session.staffId === staffId) sessions.delete(token);
      }
    },

    cookie(token, req) {
      const secure = isSecure(req, trustProxy) ? '; Secure' : '';
      return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${
        SESSION_TTL_MS / 1000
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
