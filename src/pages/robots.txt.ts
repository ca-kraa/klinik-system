import type { APIRoute } from 'astro';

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

const PRODUCTION_ORIGIN = 'https://dermave.id';

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured || PRODUCTION_ORIGIN;
  const lines = [
    'User-agent: *',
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
