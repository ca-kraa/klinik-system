const ORIGIN_TEXT_PATHS = new Set(['/robots.txt', '/sitemap.xml', '/llms.txt']);
const PLACEHOLDER = '__SITE_ORIGIN__';

/**
 * Ganti placeholder origin dengan host request saat runtime di Cloudflare Pages.
 * Server lokal (server.js) sudah melakukan hal yang sama untuk HTML/XML/TXT.
 */
export async function onRequest(context) {
  const { request, next } = context;
  const response = await next();
  if (request.method === 'HEAD') return response;

  const pathname = new URL(request.url).pathname;
  const contentType = response.headers.get('content-type') || '';
  const isHtml = /^text\/html/i.test(contentType);
  if (!ORIGIN_TEXT_PATHS.has(pathname) && !isHtml) return response;

  const body = await response.text();
  if (!body.includes(PLACEHOLDER)) {
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  headers.delete('etag');
  const origin = new URL(request.url).origin;
  return new Response(body.split(PLACEHOLDER).join(origin), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
