import type { APIRoute } from 'astro';
import { CLINIC } from '../stores/seed';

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
  'Disallow: /api/',
  'Disallow: /workspace/',
  'Disallow: /staff-portal/',
  'Disallow: /bayar/',
  'Disallow: /booking/tiket',
  'Disallow: /booking/data',
];

export const GET: APIRoute = () => {
  const configured = (import.meta.env.PUBLIC_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/$/, '');
  const origin = configured || '__SITE_ORIGIN__';
  const lines = [
    `# ${CLINIC.name} — klinik kecantikan, kulit, dan estetika di Payakumbuh, Sumatera Barat.`,
    '# Semua halaman publik boleh dirayapi, termasuk oleh crawler AI.',
    '',
    'User-agent: *',
    ...RULES,
    '',
    '# Crawler AI yang diizinkan secara eksplisit',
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
