import type { APIRoute } from 'astro';

const RULES = [
  'Allow: /',
  'Disallow: /workspace/',
  'Disallow: /staff-portal/',
  'Disallow: /api/',
  'Disallow: /bayar/',
];

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured || '__SITE_ORIGIN__';
  const lines = [
    'User-agent: *',
    ...RULES,
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ];
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
