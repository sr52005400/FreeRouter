import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { containsControlChars, readResponseTextLimited } from './security';
import { assertSafeOutboundUrl } from './url-safety';

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface DuckDuckGoSearchResponse {
  ok: boolean;
  provider: 'duckduckgo_html' | 'duckduckgo_lite' | 'duckduckgo_instant_answer' | 'duckduckgo';
  query: string;
  results: SearchResultItem[];
  note?: string;
}

export interface PlaywrightCrawlResponse {
  ok: boolean;
  url: string;
  title?: string;
  text?: string;
  links?: Array<{ text: string; url: string }>;
  error?: string;
}

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DEFAULT_SEARCH_TIMEOUT_MS = 10_000;
const DEFAULT_CRAWL_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_CRAWL_CHARS = 12_000;
const MAX_SEARCH_HTML_BYTES = 2 * 1024 * 1024;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function decodeDuckDuckGoRedirectUrl(rawHref: string): string {
  const clean = decodeHtmlEntities(rawHref).trim();
  if (!clean) return '';

  const normalized = clean.startsWith('//') ? `https:${clean}` : clean;
  try {
    const parsed = new URL(normalized);
    if (
      (parsed.hostname === 'duckduckgo.com' || parsed.hostname.endsWith('.duckduckgo.com')) &&
      parsed.pathname === '/l/'
    ) {
      const uddg = parsed.searchParams.get('uddg');
      if (uddg) {
        const target = new URL(uddg);
        if (target.protocol === 'http:' || target.protocol === 'https:') {
          return target.toString();
        }
      }
      return '';
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function parseDuckDuckGoHtmlResults(html: string, maxResults = 6): SearchResultItem[] {
  const limit = Math.max(1, Math.min(maxResults, 12));
  const results: SearchResultItem[] = [];
  const seen = new Set<string>();

  // Matches both DuckDuckGo HTML (class="result__a") and Lite (class="result-link")
  const linkRegex =
    /<a\b[^>]*class=["'][^"']*(?:result__a|result-link)[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex =
    /<(?:a|div|td)\b[^>]*class=["'][^"']*(?:result__snippet|result-snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|td)>/gi;

  const snippets: Array<{ index: number; text: string }> = [];
  let sMatch: RegExpExecArray | null;
  while ((sMatch = snippetRegex.exec(html)) !== null) {
    snippets.push({ index: sMatch.index, text: stripTags(sMatch[1]) });
  }

  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const url = decodeDuckDuckGoRedirectUrl(match[1]);
    const title = stripTags(match[2]);
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);

    // Pair with the nearest snippet appearing after this result link
    const nextSnippet = snippets.find((s) => s.index > match!.index && s.index - match!.index < 4000);
    results.push({
      title: title.slice(0, 200),
      url,
      snippet: (nextSnippet?.text ?? '').slice(0, 400),
    });
    if (results.length >= limit) break;
  }

  return results;
}

export function parseDuckDuckGoInstantAnswer(data: unknown, maxResults = 6): SearchResultItem[] {
  if (!data || typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;
  const limit = Math.max(1, Math.min(maxResults, 12));
  const results: SearchResultItem[] = [];
  const seen = new Set<string>();

  const push = (title: unknown, url: unknown, snippet: unknown) => {
    if (results.length >= limit) return;
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    if (seen.has(url)) return;
    const cleanTitle = typeof title === 'string' && title.trim() ? title.trim() : url;
    const cleanSnippet = typeof snippet === 'string' ? snippet.trim() : '';
    seen.add(url);
    results.push({
      title: cleanTitle.slice(0, 200),
      url,
      snippet: cleanSnippet.slice(0, 400),
    });
  };

  if (obj.AbstractURL && (obj.AbstractText || obj.Abstract)) {
    push(obj.Heading, obj.AbstractURL, obj.AbstractText || obj.Abstract);
  }

  if (Array.isArray(obj.Results)) {
    for (const item of obj.Results) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      push(r.Text, r.FirstURL, r.Text);
    }
  }

  const walkTopics = (topics: unknown) => {
    if (!Array.isArray(topics)) return;
    for (const topic of topics) {
      if (results.length >= limit) break;
      if (!topic || typeof topic !== 'object') continue;
      const t = topic as Record<string, unknown>;
      if (Array.isArray(t.Topics)) {
        walkTopics(t.Topics);
      } else {
        push(t.Text, t.FirstURL, t.Text);
      }
    }
  };
  walkTopics(obj.RelatedTopics);

  return results;
}

export function findChromiumExecutablePath(): string | undefined {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (envPath && existsSync(envPath)) {
    return envPath;
  }

  const staticCandidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const candidate of staticCandidates) {
    if (existsSync(candidate)) return candidate;
  }

  // Search standard Playwright browser cache roots for pre-installed Chromium / headless shell
  const cacheRoots = ['/ms-playwright', path.join(process.env.HOME || '/root', '.cache', 'ms-playwright')];
  for (const root of cacheRoots) {
    if (!existsSync(root)) continue;
    let entries: string[];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.startsWith('chromium_headless_shell-') || entry.startsWith('chrome-headless-shell')) {
        const subPaths = [
          path.join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
          path.join(root, entry, 'chrome-linux', 'headless_shell'),
          path.join(root, entry, 'chrome-headless-shell'),
        ];
        for (const p of subPaths) {
          if (existsSync(p)) return p;
        }
      }
      if (entry.startsWith('chromium-')) {
        const subPaths = [
          path.join(root, entry, 'chrome-linux', 'chrome'),
          path.join(root, entry, 'chrome-linux64', 'chrome'),
        ];
        for (const p of subPaths) {
          if (existsSync(p)) return p;
        }
      }
    }
  }

  return undefined;
}

function isDuckDuckGoBotChallenge(status: number, body: string): boolean {
  if (status === 202 || status === 403 || status === 429) return true;
  const lower = body.toLowerCase();
  return lower.includes('anomaly') && lower.includes('captcha')
    ? true
    : lower.includes('unfortunately, bots use duckduckgo');
}

export async function duckDuckGoSearch(
  rawQuery: string,
  maxResults = 6
): Promise<DuckDuckGoSearchResponse> {
  const query = rawQuery.trim();
  if (!query || query.length > 300 || containsControlChars(query)) {
    return {
      ok: false,
      provider: 'duckduckgo',
      query,
      results: [],
      note: 'Search query must be 1–300 printable characters.',
    };
  }

  const limit = Math.max(1, Math.min(maxResults, 10));
  let sawChallenge = false;

  // 1. DuckDuckGo HTML endpoint
  try {
    const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(htmlUrl, {
      method: 'GET',
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(DEFAULT_SEARCH_TIMEOUT_MS),
    });
    const textRead = await readResponseTextLimited(res, MAX_SEARCH_HTML_BYTES);
    if (textRead.ok) {
      if (isDuckDuckGoBotChallenge(res.status, textRead.text)) {
        sawChallenge = true;
      } else if (res.ok) {
        const parsed = parseDuckDuckGoHtmlResults(textRead.text, limit);
        if (parsed.length > 0) {
          return {
            ok: true,
            provider: 'duckduckgo_html',
            query,
            results: parsed,
          };
        }
      }
    }
  } catch {
    // continue to Lite endpoint
  }

  // 2. DuckDuckGo Lite endpoint
  try {
    const liteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
    const res = await fetch(liteUrl, {
      method: 'GET',
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(DEFAULT_SEARCH_TIMEOUT_MS),
    });
    const textRead = await readResponseTextLimited(res, MAX_SEARCH_HTML_BYTES);
    if (textRead.ok) {
      if (isDuckDuckGoBotChallenge(res.status, textRead.text)) {
        sawChallenge = true;
      } else if (res.ok) {
        const parsed = parseDuckDuckGoHtmlResults(textRead.text, limit);
        if (parsed.length > 0) {
          return {
            ok: true,
            provider: 'duckduckgo_lite',
            query,
            results: parsed,
          };
        }
      }
    }
  } catch {
    // continue to Instant Answer JSON API
  }

  // 3. DuckDuckGo Instant Answer JSON API
  try {
    const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1&no_html=1`;
    const res = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        'User-Agent': DEFAULT_BROWSER_UA,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(DEFAULT_SEARCH_TIMEOUT_MS),
    });
    if (res.ok) {
      const textRead = await readResponseTextLimited(res, 1024 * 1024);
      if (textRead.ok) {
        const data = JSON.parse(textRead.text) as unknown;
        const parsed = parseDuckDuckGoInstantAnswer(data, limit);
        if (parsed.length > 0) {
          return {
            ok: true,
            provider: 'duckduckgo_instant_answer',
            query,
            results: parsed,
          };
        }
      }
    }
  } catch {
    // fall through
  }

  return {
    ok: true,
    provider: 'duckduckgo',
    query,
    results: [],
    note: sawChallenge
      ? 'DuckDuckGo returned a bot challenge on this server IP. Use crawl_page directly on official documentation, npmjs.com package pages, or https://registry.npmjs.org/-/v1/search?text=<query>&size=5.'
      : 'No DuckDuckGo results were returned. Try a broader query or use crawl_page directly on an official docs or npmjs.com URL.',
  };
}

export async function crawlUrlWithPlaywright(
  rawUrl: string,
  options?: { maxChars?: number; timeoutMs?: number }
): Promise<PlaywrightCrawlResponse> {
  const cleanUrl = rawUrl.trim();
  if (!cleanUrl || containsControlChars(cleanUrl)) {
    return { ok: false, url: cleanUrl, error: 'URL is empty or contains invalid characters.' };
  }

  const safetyCheck = await assertSafeOutboundUrl(cleanUrl);
  if (!safetyCheck.ok) {
    return {
      ok: false,
      url: cleanUrl,
      error: `Blocked unsafe URL: ${safetyCheck.error}`,
    };
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(cleanUrl);
  } catch {
    return { ok: false, url: cleanUrl, error: 'Malformed URL.' };
  }
  if (parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:') {
    return { ok: false, url: cleanUrl, error: 'Only HTTP/HTTPS URLs can be crawled.' };
  }

  const maxChars = Math.max(500, Math.min(options?.maxChars ?? DEFAULT_MAX_CRAWL_CHARS, 24_000));
  const timeoutMs = Math.max(5_000, Math.min(options?.timeoutMs ?? DEFAULT_CRAWL_TIMEOUT_MS, 30_000));
  const executablePath = findChromiumExecutablePath();

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });

    const context = await browser.newContext({
      userAgent: DEFAULT_BROWSER_UA,
      locale: 'en-US',
      javaScriptEnabled: true,
    });

    const page = await context.newPage();

    // Enforce SSRF protection on every outbound navigation & request, and drop heavy assets for speed
    await page.route('**/*', async (route) => {
      const req = route.request();
      const resourceType = req.resourceType();
      if (resourceType === 'image' || resourceType === 'media' || resourceType === 'font') {
        await route.abort();
        return;
      }

      const reqUrl = req.url();
      let parsedReq: URL;
      try {
        parsedReq = new URL(reqUrl);
      } catch {
        await route.abort();
        return;
      }

      if (parsedReq.protocol !== 'http:' && parsedReq.protocol !== 'https:') {
        await route.abort();
        return;
      }

      // Check safety strictly on document navigations and API/script fetches
      const check = await assertSafeOutboundUrl(reqUrl);
      if (!check.ok) {
        await route.abort();
        return;
      }

      await route.continue();
    });

    await page.goto(parsedTarget.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });

    // Brief wait for client-rendered docs pages without risking timeout
    await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});

    const extracted = await page.evaluate((limitChars: number) => {
      const docTitle = (document.title || '').trim();
      const rawText = (document.body?.innerText || document.body?.textContent || '')
        .replace(/\r/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      const seenLinks = new Set<string>();
      const outLinks: Array<{ text: string; url: string }> = [];
      for (const anchor of Array.from(document.querySelectorAll('a[href]'))) {
        const href = (anchor as HTMLAnchorElement).href;
        if (!href || !/^https?:\/\//i.test(href) || seenLinks.has(href)) continue;
        const label = (anchor.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!label) continue;
        seenLinks.add(href);
        outLinks.push({ text: label, url: href });
        if (outLinks.length >= 12) break;
      }

      return {
        finalUrl: window.location.href,
        title: docTitle.slice(0, 200),
        text: rawText.slice(0, limitChars),
        links: outLinks,
      };
    }, maxChars);

    await context.close();

    return {
      ok: true,
      url: extracted.finalUrl,
      title: extracted.title,
      text: extracted.text,
      links: extracted.links,
    };
  } catch (err) {
    return {
      ok: false,
      url: cleanUrl,
      error: (err instanceof Error ? err.message : 'Playwright crawl failed.').slice(0, 300),
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
