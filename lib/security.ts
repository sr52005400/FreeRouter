export { CURRENT_TOS_VERSION } from './constants';

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const VALID_PROVIDER_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export function containsControlChars(value: string): boolean {
  return CONTROL_CHAR_REGEX.test(value);
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 256);
}

export function isValidProviderId(id: string): boolean {
  return typeof id === 'string' && VALID_PROVIDER_ID_REGEX.test(id);
}

/**
 * Redacts API keys, bearer tokens, query-string secrets, and high-entropy credentials
 * from any string before persisting in PostgreSQL or returning to API clients.
 */
export function redactSensitiveTokens(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';

  let cleaned = raw;

  // Authorization Bearer tokens and API key header echoes
  cleaned = cleaned.replace(/(Bearer\s+)[A-Za-z0-9._\-+=]{8,}/gi, '$1[REDACTED]');
  cleaned = cleaned.replace(/((?:x-goog-api-key|x-api-key)\s*[:=]\s*)[^\s,;'"<>]+/gi, '$1[REDACTED]');

  // Common LLM provider key prefixes (including Google AIza keys without requiring a leading word boundary)
  cleaned = cleaned.replace(
    /(?:AIza[0-9A-Za-z\-_]{16,}|\b(?:sk-(?:proj-|ant-|or-v1-|live-|test-|svcacct-)?[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9]{8,}|xai-[A-Za-z0-9]{8,}|hf_[A-Za-z0-9]{8,}|fw_[A-Za-z0-9]{8,}|r8_[A-Za-z0-9]{8,}|key-[A-Za-z0-9]{8,}|rk_[A-Za-z0-9_]{8,})\b)/g,
    '[REDACTED_KEY]'
  );

  // Query string secrets (?key=..., &api_key=..., &token=...)
  cleaned = cleaned.replace(
    /([?&](?:api_?key|key|token|secret|access_token)=)[^&\s"'<>]+/gi,
    '$1[REDACTED]'
  );

  // Masked key remnants such as sk-or-••••cdef or similar bullet sequences
  cleaned = cleaned.replace(/[A-Za-z0-9_-]{2,12}[•*]{3,}[A-Za-z0-9_-]{2,8}/g, '[REDACTED]');

  return cleaned;
}

export function sanitizeUpstreamError(statusCode: number | null, rawText: string): string {
  if (statusCode === 401 || statusCode === 403) {
    return `Upstream provider rejected authentication (HTTP ${statusCode}) and was placed in cooldown.`;
  }

  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return statusCode ? `Upstream returned HTTP ${statusCode}.` : 'Upstream request failed.';
  }

  // Never echo HTML error pages verbatim (prevents script markup propagation and noise)
  if (/^\s*<!doctype|^\s*<html/i.test(trimmed)) {
    return statusCode ? `Upstream returned an HTML error page (HTTP ${statusCode}).` : 'Upstream returned an HTML error response.';
  }

  const redacted = redactSensitiveTokens(trimmed)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .trim();

  return redacted.slice(0, 320) || (statusCode ? `Upstream returned HTTP ${statusCode}.` : 'Upstream request failed.');
}

export type BoundedJsonResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string };

export async function readJsonBodyLimited(
  req: Request,
  maxBytes: number = 2 * 1024 * 1024
): Promise<BoundedJsonResult> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request payload exceeds maximum allowed size of ${Math.round(maxBytes / 1024)} KB.`,
      };
    }
  }

  if (!req.body) {
    return { ok: false, status: 400, error: 'Request body is required.' };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          error: `Request payload exceeds maximum allowed size of ${Math.round(maxBytes / 1024)} KB.`,
        };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Unable to read request body.' };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const text = new TextDecoder().decode(merged);
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'Malformed JSON request body.' };
  }
}

export async function readResponseTextLimited(
  res: Response,
  maxBytes: number = 4 * 1024 * 1024
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        error: `Upstream response exceeds maximum allowed size (${Math.round(maxBytes / 1024)} KB).`,
      };
    }
  }

  if (!res.body) {
    return { ok: true, text: '' };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          error: `Upstream response exceeds maximum allowed size (${Math.round(maxBytes / 1024)} KB).`,
        };
      }
      chunks.push(value);
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed reading upstream response stream.',
    };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(merged) };
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return 'unknown-client';
}

export type RateLimitUnit = 'second' | 'minute' | 'day';

export function getRateLimitWindowMs(unit: RateLimitUnit): number {
  switch (unit) {
    case 'second':
      return 1_000;
    case 'minute':
      return 60_000;
    case 'day':
      return 86_400_000;
  }
}

interface RateBucket {
  timestamps?: number[];
  windowStart?: number;
  prevCount?: number;
  currCount?: number;
  expiresAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  enforced: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

declare global {
  var __freeRouterRateLimits: Map<string, RateBucket> | undefined;
}

const MAX_RATE_BUCKETS = 5000;
const EXACT_TIMESTAMP_THRESHOLD = 2000;

export function checkRateLimit(
  namespace: string,
  identifier: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(windowMs) || windowMs <= 0) {
    return {
      allowed: true,
      enforced: false,
      limit: 0,
      remaining: 0,
      retryAfterSeconds: 0,
    };
  }

  if (!globalThis.__freeRouterRateLimits) {
    globalThis.__freeRouterRateLimits = new Map();
  }
  const store = globalThis.__freeRouterRateLimits;

  if (store.size > MAX_RATE_BUCKETS) {
    for (const [key, entry] of store.entries()) {
      if (entry.expiresAt <= now) {
        store.delete(key);
      }
    }
    if (store.size > MAX_RATE_BUCKETS) {
      store.clear();
    }
  }

  const key = `${namespace}:${identifier}`;

  // Exact timestamp tracking for lower quotas (<= 2000); O(1) sliding-window counter for high daily quotas
  if (limit <= EXACT_TIMESTAMP_THRESHOLD) {
    const cutoff = now - windowMs;
    const current = store.get(key);
    const recent = current?.timestamps ? current.timestamps.filter((ts) => ts > cutoff) : [];

    if (recent.length >= limit) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      store.set(key, { timestamps: recent, expiresAt: oldest + windowMs });
      return { allowed: false, enforced: true, limit, remaining: 0, retryAfterSeconds };
    }

    recent.push(now);
    store.set(key, { timestamps: recent, expiresAt: now + windowMs });

    return {
      allowed: true,
      enforced: true,
      limit,
      remaining: Math.max(0, limit - recent.length),
      retryAfterSeconds: 0,
    };
  }

  // O(1) sliding window counter approximation for large quotas
  const currentBucketIndex = Math.floor(now / windowMs);
  const bucketWindowStart = currentBucketIndex * windowMs;
  const elapsedFraction = (now - bucketWindowStart) / windowMs;
  const current = store.get(key);

  let prevCount = 0;
  let currCount = 0;

  if (current && current.windowStart !== undefined) {
    if (current.windowStart === bucketWindowStart) {
      prevCount = current.prevCount ?? 0;
      currCount = current.currCount ?? 0;
    } else if (current.windowStart === bucketWindowStart - windowMs) {
      prevCount = current.currCount ?? 0;
      currCount = 0;
    }
  }

  const estimatedCount = prevCount * (1 - elapsedFraction) + currCount;
  if (estimatedCount >= limit) {
    const msUntilWindowEnd = Math.max(1000, bucketWindowStart + windowMs - now);
    const retryAfterSeconds = Math.max(1, Math.ceil(msUntilWindowEnd / 1000));
    store.set(key, {
      windowStart: bucketWindowStart,
      prevCount,
      currCount,
      expiresAt: bucketWindowStart + windowMs * 2,
    });
    return { allowed: false, enforced: true, limit, remaining: 0, retryAfterSeconds };
  }

  currCount += 1;
  const nextEstimated = Math.ceil(prevCount * (1 - elapsedFraction) + currCount);
  store.set(key, {
    windowStart: bucketWindowStart,
    prevCount,
    currCount,
    expiresAt: bucketWindowStart + windowMs * 2,
  });

  return {
    allowed: true,
    enforced: true,
    limit,
    remaining: Math.max(0, limit - nextEstimated),
    retryAfterSeconds: 0,
  };
}

export function checkProviderRateLimit(
  providerId: string,
  rateLimitCount: number | null | undefined,
  rateLimitUnit: RateLimitUnit | null | undefined,
  now: number = Date.now()
): RateLimitResult {
  if (
    rateLimitCount === null ||
    rateLimitCount === undefined ||
    !Number.isFinite(rateLimitCount) ||
    rateLimitCount <= 0 ||
    !rateLimitUnit
  ) {
    return {
      allowed: true,
      enforced: false,
      limit: 0,
      remaining: 0,
      retryAfterSeconds: 0,
    };
  }

  const windowMs = getRateLimitWindowMs(rateLimitUnit);
  return checkRateLimit(
    'provider-quota',
    `${providerId}:${rateLimitUnit}:${Math.floor(rateLimitCount)}`,
    Math.floor(rateLimitCount),
    windowMs,
    now
  );
}

export function buildRateLimitHeaders(rate: RateLimitResult): Record<string, string> {
  if (!rate.enforced) {
    return {};
  }
  return {
    'X-RateLimit-Limit': String(rate.limit),
    'X-RateLimit-Remaining': String(rate.remaining),
    ...(rate.allowed ? {} : { 'Retry-After': String(rate.retryAfterSeconds) }),
  };
}
