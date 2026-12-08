import dns from 'node:dns/promises';
import net from 'node:net';
import { containsControlChars } from './security';

export interface UrlValidationResult {
  ok: true;
  baseUrl: string;
  origin: string;
  hostname: string;
}

export interface UrlValidationError {
  ok: false;
  error: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'metadata.aws.internal',
  'instance-data',
]);

const ENDPOINT_SUFFIXES = [
  '/chat/completions',
  '/completions',
  '/embeddings',
  '/responses',
  '/images/generations',
  '/images/edits',
  '/images',
  '/api/v1/messages',
  '/v1/messages',
  '/messages',
  '/models',
];

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8 ("this host")
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved / broadcast
  return false;
}

function parseIpv4FromHexWords(highHex: string, lowHex: string): string | null {
  const hi = Number.parseInt(highHex, 16);
  const lo = Number.parseInt(lowHex, 16);
  if (!Number.isInteger(hi) || !Number.isInteger(lo) || hi < 0 || hi > 0xffff || lo < 0 || lo > 0xffff) {
    return null;
  }
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isBlockedIpv6(rawIp: string): boolean {
  const withoutZone = rawIp.toLowerCase().split('%')[0];
  if (!withoutZone) return true;

  // Unspecified (::), Loopback (::1)
  if (withoutZone === '::' || withoutZone === '::1' || /^0{0,4}(:0{0,4})*:0{0,3}[01]$/.test(withoutZone)) {
    return true;
  }

  // IPv4-mapped IPv6 in dotted form (e.g. ::ffff:127.0.0.1) or compatible (::127.0.0.1)
  const dottedMapped = withoutZone.match(/^(?:::ffff:|::)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dottedMapped) {
    return isPrivateOrBlockedIpv4(dottedMapped[1]);
  }

  // IPv4-mapped IPv6 in normalized hex form produced by URL parser (e.g. ::ffff:7f00:1)
  const hexMapped = withoutZone.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const ipv4 = parseIpv4FromHexWords(hexMapped[1], hexMapped[2]);
    return ipv4 ? isPrivateOrBlockedIpv4(ipv4) : true;
  }

  // NAT64 prefix 64:ff9b::/96 with dotted or hex tail
  const nat64Hex = withoutZone.match(/^64:ff9b::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (nat64Hex) {
    const ipv4 = parseIpv4FromHexWords(nat64Hex[1], nat64Hex[2]);
    return ipv4 ? isPrivateOrBlockedIpv4(ipv4) : true;
  }

  // 6to4 prefix 2002::/16 (embeds IPv4 in hextets 1 and 2)
  const sixToFour = withoutZone.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4})(?::|$)/);
  if (sixToFour) {
    const ipv4 = parseIpv4FromHexWords(sixToFour[1], sixToFour[2]);
    return ipv4 ? isPrivateOrBlockedIpv4(ipv4) : true;
  }

  // Link-local fe80::/10, Unique local fc00::/7, Multicast ff00::/8, Teredo 2001::/32, Doc 2001:db8::/32, Discard 100::/64
  if (
    /^fe[89ab][0-9a-f]?:/.test(withoutZone) ||
    /^f[cd][0-9a-f]{2}:/.test(withoutZone) ||
    withoutZone.startsWith('ff') ||
    withoutZone.startsWith('2001:0:') ||
    withoutZone.startsWith('2001::') ||
    withoutZone.startsWith('2001:db8:') ||
    withoutZone.startsWith('100::')
  ) {
    return true;
  }

  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateOrBlockedIpv4(clean);
  }
  if (version === 6) {
    return isBlockedIpv6(clean);
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!lower) return true;
  if (BLOCKED_HOSTNAMES.has(lower)) return true;
  if (
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.arpa') ||
    lower.endsWith('.home') ||
    lower.endsWith('.lan')
  ) {
    return true;
  }

  const ipVersion = net.isIP(lower.split('%')[0]);
  if (ipVersion === 4) {
    return isPrivateOrBlockedIpv4(lower);
  }
  if (ipVersion === 6) {
    return isBlockedIpv6(lower);
  }

  return false;
}

export function validateAndNormalizeBaseUrl(
  rawUrl: string,
  options?: { allowInsecureHttpForTesting?: boolean }
): UrlValidationResult | UrlValidationError {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { ok: false, error: 'Base URL is required.' };
  }

  if (rawUrl.length > 1024 || containsControlChars(rawUrl)) {
    return { ok: false, error: 'Base URL contains invalid characters or exceeds maximum length.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: 'Base URL contains invalid characters or exceeds maximum length.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Base URL must be a valid URL (e.g., https://api.openai.com/v1).' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Base URL must not embed credentials.' };
  }

  const allowHttp =
    Boolean(options?.allowInsecureHttpForTesting) || process.env.ALLOW_HTTP_UPSTREAM === 'true';

  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    return { ok: false, error: 'Base URL must use HTTPS.' };
  }

  if (!options?.allowInsecureHttpForTesting && isBlockedHostname(parsed.hostname)) {
    return { ok: false, error: 'Private, loopback, and internal network hosts are not permitted.' };
  }

  // Strip query/hash and trailing slash
  parsed.search = '';
  parsed.hash = '';
  let pathname = parsed.pathname.replace(/\/+$/, '');
  for (const suffix of ENDPOINT_SUFFIXES) {
    if (pathname.endsWith(suffix)) {
      pathname = pathname.slice(0, -suffix.length);
      break;
    }
  }
  const normalizedBase = `${parsed.origin}${pathname}`;

  return {
    ok: true,
    baseUrl: normalizedBase,
    origin: parsed.origin,
    hostname: parsed.hostname,
  };
}

interface DnsCacheEntry {
  safe: boolean;
  expiresAt: number;
}

declare global {
  var __freeRouterDnsSafetyCache: Map<string, DnsCacheEntry> | undefined;
}

const DNS_CACHE_TTL_MS = 30_000;

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: { allowInsecureHttpForTesting?: boolean; skipDnsLookup?: boolean }
): Promise<UrlValidationResult | UrlValidationError> {
  const staticCheck = validateAndNormalizeBaseUrl(rawUrl, options);
  if (!staticCheck.ok) {
    return staticCheck;
  }

  if (options?.allowInsecureHttpForTesting || options?.skipDnsLookup) {
    return staticCheck;
  }

  const host = staticCheck.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(host.split('%')[0]) !== 0) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, error: 'Private, loopback, and internal IP addresses are not permitted.' };
    }
    return staticCheck;
  }

  if (!globalThis.__freeRouterDnsSafetyCache) {
    globalThis.__freeRouterDnsSafetyCache = new Map();
  }
  const cache = globalThis.__freeRouterDnsSafetyCache;
  const now = Date.now();
  const cached = cache.get(host);
  if (cached && cached.expiresAt > now) {
    return cached.safe
      ? staticCheck
      : { ok: false, error: 'Host resolves to a private, loopback, or restricted network address.' };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) {
      return { ok: false, error: 'Unable to resolve upstream provider hostname.' };
    }

    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        cache.set(host, { safe: false, expiresAt: now + DNS_CACHE_TTL_MS });
        return {
          ok: false,
          error: 'Host resolves to a private, loopback, or restricted network address.',
        };
      }
    }

    if (cache.size > 1000) {
      cache.clear();
    }
    cache.set(host, { safe: true, expiresAt: now + DNS_CACHE_TTL_MS });
    return staticCheck;
  } catch {
    return { ok: false, error: 'Unable to resolve upstream provider hostname.' };
  }
}

export function buildUpstreamEndpoint(baseUrl: string, endpointPath: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;

  try {
    const parsed = new URL(cleanBase);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    if (!pathname || pathname === '') {
      return `${cleanBase}/v1${cleanPath}`;
    }
    return `${cleanBase}${cleanPath}`;
  } catch {
    return `${cleanBase}${cleanPath}`;
  }
}
