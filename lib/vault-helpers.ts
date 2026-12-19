import type { RateLimitUnit } from './types';

export const PROVIDER_TEMPLATES = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
  { label: 'Together AI', baseUrl: 'https://api.together.xyz/v1' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
  { label: 'Fireworks AI', baseUrl: 'https://api.fireworks.ai/inference/v1' },
  {
    label: 'Google Gemini (OpenAI)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
] as const;

export function formatRateLimitSummary(
  rateLimitCount: number | null | undefined,
  rateLimitUnit: RateLimitUnit | null | undefined
): string {
  if (rateLimitCount === null || rateLimitCount === undefined) {
    return 'Native rate limit (exp. backoff)';
  }
  if (rateLimitCount === 0) {
    return 'No rate limit (0)';
  }
  return `${rateLimitCount} req / ${rateLimitUnit ?? 'minute'}`;
}

export function parseRateLimitInput(
  enabled: boolean,
  countRaw: string,
  unit: RateLimitUnit
):
  | { ok: true; count: number | null; unit: RateLimitUnit | null }
  | { ok: false; error: string } {
  if (!enabled) {
    return { ok: true, count: null, unit: null };
  }

  const trimmed = countRaw.trim();
  const parsed = Number(trimmed);
  if (trimmed === '' || !Number.isInteger(parsed) || parsed < 0) {
    return {
      ok: false,
      error:
        'Rate limit must be a whole number (0 for no rate limits, or a positive request cap).',
    };
  }

  return { ok: true, count: parsed, unit };
}
