import type { APIRoute } from 'astro';

// Crawler pencarian & asisten (boleh membaca halaman publik).
const SEARCH_AGENTS = [
  '*',
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-User',
  'Claude-SearchBot',
  'PerplexityBot',
  'Perplexity-User',
  'DuckAssistBot',
  'YouBot',
  'MistralAI-User',
  'GrokBot',
  'DeepSeekBot',
  'Applebot',
];

// Crawler pelatihan model AI (diblokir total).
const TRAINING_AGENTS = [
  'GPTBot',
  'Google-Extended',
  'CCBot',
  'ClaudeBot',
  'anthropic-ai',
  'Bytespider',
  'Meta-ExternalAgent',
  'meta-externalagent',
  'Applebot-Extended',
  'cohere-ai',
  'Diffbot',
  'Amazonbot',
];

const PRIVATE_PATHS = [
  '/workspace/',
  '/staff-portal/',
  '/api/',
  '/bayar/',
  '/invoice/',
  '/booking/tiket',
  '/booking/data',
  '/uploads/',
  '/storage/',
  '/media/',
  '/files/',
  '/documents/',
  '/signatures/',
  '/receipts/',
  '/*.pdf$',
];

const PRODUCTION_ORIGIN = 'https://klinik-system.pages.dev';

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured && !/localhost/i.test(configured) ? configured : PRODUCTION_ORIGIN;
  const lines = [
    ...SEARCH_AGENTS.map((agent) => `User-agent: ${agent}`),
    'Allow: /',
    ...PRIVATE_PATHS.map((path) => `Disallow: ${path}`),
    '',
    ...TRAINING_AGENTS.map((agent) => `User-agent: ${agent}`),
    'Disallow: /',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ];
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
