import type { APIRoute } from 'astro';

// Daftar crawler AI ini pernah aktif di riwayat git (commit 97a90a8) dan
// dikembalikan apa adanya. Jangan menambah agent baru tanpa aturan yang jelas.
const AI_AGENTS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot',
  'Applebot-Extended',
  'CCBot',
  'meta-externalagent',
  'Bytespider',
  'Amazonbot',
  'cohere-ai',
  'Diffbot',
  'YouBot',
  'DuckAssistBot',
  'MistralAI-User',
  'GrokBot',
  'DeepSeekBot',
];

const RULES = [
  'Allow: /',
  'Disallow: /workspace/',
  'Disallow: /staff-portal/',
  'Disallow: /api/',
  'Disallow: /bayar/',
  'Disallow: /booking/tiket',
  'Disallow: /booking/data',
  'Disallow: /uploads/',
  'Disallow: /storage/',
  'Disallow: /media/',
  'Disallow: /files/',
  'Disallow: /documents/',
  'Disallow: /signatures/',
  'Disallow: /receipts/',
  'Disallow: /*.pdf$',
];

export const GET: APIRoute = () => {
  // Origin mengikuti env PUBLIC_SITE_URL (pola yang sama dengan sitemap/canonical).
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured || '__SITE_ORIGIN__';
  const lines = [
    'User-agent: *',
    ...RULES,
    '',
    ...AI_AGENTS.map((agent) => `User-agent: ${agent}`),
    ...RULES,
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ];
  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
