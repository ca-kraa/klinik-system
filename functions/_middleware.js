const ORIGIN_TEXT_PATHS = new Set(['/robots.txt', '/sitemap.xml', '/llms.txt']);
const PLACEHOLDER = '__SITE_ORIGIN__';
const PRIVATE_PREFIX = /^\/(workspace|staff-portal|bayar)(\/|$)/;
const SENSITIVE_PREFIX = /^\/api\/(pdf|media|receipts|recipe-photos|upload)(\/|$)/;

/**
 * Ganti placeholder origin dengan host request saat runtime di Cloudflare Pages,
 * dan tambahkan X-Robots-Tag pada rute privat. Server lokal (server.js) sudah
 * melakukan hal yang sama untuk HTML/XML/TXT.
 */
export async function onRequest(context) {
  const { request, next } = context;
  const response = await next();
  if (request.method === 'HEAD') return response;

  const pathname = new URL(request.url).pathname;
  const contentType = response.headers.get('content-type') || '';
  const isHtml = /^text\/html/i.test(contentType);
  const isPrivate = PRIVATE_PREFIX.test(pathname);
  const isSensitive = SENSITIVE_PREFIX.test(pathname);
  const needsOrigin = ORIGIN_TEXT_PATHS.has(pathname) || isHtml;
  if (!needsOrigin && !isPrivate && !isSensitive) return response;

  const body = await response.text();
  const headers = new Headers(response.headers);
  let nextBody = body;

  if (body.includes(PLACEHOLDER)) {
    headers.delete('content-encoding');
    headers.delete('content-length');
    headers.delete('etag');
    const origin = new URL(request.url).origin;
    nextBody = body.split(PLACEHOLDER).join(origin);
  }

  if (isSensitive) headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  else if (isPrivate) headers.set('X-Robots-Tag', 'noindex, nofollow');

  if (nextBody === body && !isPrivate && !isSensitive) {
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  return new Response(nextBody, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
