/**
 * Hanya izinkan tujuan redirect internal. Nilai `next` berasal dari query
 * string, jadi tolak URL absolut, protocol-relative, backslash (yang dibaca
 * browser seperti slash), dan karakter kontrol untuk mencegah open redirect.
 */
export const safeNextPath = (
  raw: string | null | undefined,
  origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost',
): string | null => {
  if (!raw) return null;
  if (
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.includes('\\') ||
    /%5c/i.test(raw) ||
    /[\u0000-\u001f\u007f]/.test(raw)
  ) {
    return null;
  }
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
};
