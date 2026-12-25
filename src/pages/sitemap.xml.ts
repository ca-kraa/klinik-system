import type { APIRoute } from 'astro';

// Path final (dengan garis miring) agar sesuai canonical dan tidak terkena
// redirect 308 dari Cloudflare Pages.
const PAGES = [
  { path: '/', changefreq: 'weekly', priority: '1.0' },
  { path: '/booking/', changefreq: 'weekly', priority: '0.9' },
  { path: '/booking/resep/', changefreq: 'monthly', priority: '0.7' },
  { path: '/booking/reschedule/', changefreq: 'monthly', priority: '0.6' },
  { path: '/cek-status/', changefreq: 'monthly', priority: '0.5' },
  { path: '/privasi/', changefreq: 'yearly', priority: '0.4' },
];

const escapeXml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin =
    configured && !/localhost/i.test(configured) ? configured : 'https://klinik-system.pages.dev';
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = PAGES.map(
    (page) =>
      `  <url>\n    <loc>${escapeXml(`${origin}${page.path}`)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${page.changefreq}</changefreq>\n    <priority>${page.priority}</priority>\n  </url>`,
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=UTF-8' },
  });
};
