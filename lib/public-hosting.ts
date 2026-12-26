export const HOSTED_SANDBOX_CSP =
  "sandbox allow-scripts allow-forms allow-pointer-lock allow-modals; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https: http:; img-src 'self' data: blob: https: http:; font-src 'self' data: blob: https: http:; media-src 'self' data: blob: https: http:; worker-src 'self' blob: data: https: http:; connect-src 'self' data: blob: https: http: ws: wss:;";

const SAFE_STORAGE_SHIM_SCRIPT = `<script>(function(){function m(){var s=Object.create(null);return{get length(){return Object.keys(s).length},key:function(i){var k=Object.keys(s);return i>=0&&i<k.length?k[i]:null},getItem:function(k){var sk=String(k);return Object.prototype.hasOwnProperty.call(s,sk)?s[sk]:null},setItem:function(k,v){s[String(k)]=String(v)},removeItem:function(k){delete s[String(k)]},clear:function(){s=Object.create(null)}}};['localStorage','sessionStorage'].forEach(function(n){try{void window[n].length}catch(_){try{Object.defineProperty(window,n,{value:m(),configurable:true})}catch(__){}}})})();</script>`;

function escapeHtmlAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normalizeRootPrefix(rootPrefix: string): string {
  const clean = `/${String(rootPrefix || '').trim().replace(/^\/+|\/+$/g, '')}`;
  return clean === '/' ? '' : clean;
}

export function buildHostedAssetHeaders(contentType: string): Headers {
  return new Headers({
    'Content-Type': contentType,
    'Content-Security-Policy': HOSTED_SANDBOX_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    Vary: 'Origin',
    'Cache-Control': 'no-store',
  });
}

export function buildHostedPreflightHeaders(): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    Vary: 'Origin',
    'Access-Control-Max-Age': '600',
  });
}

export function computeHostedBaseHref(rootPrefix: string, resolvedAssetPath: string): string {
  const root = normalizeRootPrefix(rootPrefix);
  const cleanAsset = String(resolvedAssetPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const lastSlash = cleanAsset.lastIndexOf('/');
  const dirPart = lastSlash >= 0 ? cleanAsset.slice(0, lastSlash) : '';
  if (!dirPart) {
    return `${root}/`;
  }
  return `${root}/${dirPart}/`;
}

function shouldRewriteRootRelativePath(rawValue: string): boolean {
  if (!rawValue.startsWith('/') || rawValue.startsWith('//')) return false;
  if (rawValue.startsWith('/apps/public/') || rawValue.startsWith('/api/')) return false;
  return true;
}

export function rewriteHostedHtml(
  html: string,
  rootPrefix: string,
  resolvedAssetPath: string
): string {
  const root = normalizeRootPrefix(rootPrefix);
  const baseHref = escapeHtmlAttr(computeHostedBaseHref(root, resolvedAssetPath));

  let rewritten = html.replace(
    /\b(src|href|action|poster)\s*=\s*(["'])(\/[^"']*)\2/gi,
    (match, attr: string, quote: string, rawVal: string) => {
      if (!shouldRewriteRootRelativePath(rawVal)) {
        return match;
      }
      return `${attr}=${quote}${root}${rawVal}${quote}`;
    }
  );

  rewritten = rewritten.replace(
    /\bsrcset\s*=\s*(["'])([^"']+)\1/gi,
    (_match, quote: string, rawList: string) => {
      const updated = rawList
        .split(',')
        .map((entry) => {
          const trimmed = entry.trim();
          if (!trimmed) return entry;
          const spaceIdx = trimmed.search(/\s/);
          const urlPart = spaceIdx >= 0 ? trimmed.slice(0, spaceIdx) : trimmed;
          const descPart = spaceIdx >= 0 ? trimmed.slice(spaceIdx) : '';
          if (!shouldRewriteRootRelativePath(urlPart)) return trimmed;
          return `${root}${urlPart}${descPart}`;
        })
        .join(', ');
      return `srcset=${quote}${updated}${quote}`;
    }
  );

  const hasBaseHref = /<base\b[^>]*\bhref\s*=/i.test(rewritten);
  const injectParts = [
    ...(hasBaseHref ? [] : [`<base href="${baseHref}" />`]),
    SAFE_STORAGE_SHIM_SCRIPT,
  ].join('\n  ');

  if (/<head[^>]*>/i.test(rewritten)) {
    rewritten = rewritten.replace(/<head[^>]*>/i, (match) => `${match}\n  ${injectParts}`);
  } else {
    rewritten = `${injectParts}\n${rewritten}`;
  }

  return rewritten;
}

export function rewriteHostedCss(css: string, rootPrefix: string): string {
  const root = normalizeRootPrefix(rootPrefix);
  const withUrls = css.replace(
    /url\(\s*(["']?)(\/[^)"']*)\1\s*\)/gi,
    (match, quote: string, rawVal: string) => {
      if (!shouldRewriteRootRelativePath(rawVal)) {
        return match;
      }
      return `url(${quote}${root}${rawVal}${quote})`;
    }
  );
  return withUrls.replace(
    /@import\s+(["'])(\/[^"']+)\1/gi,
    (match, quote: string, rawVal: string) => {
      if (!shouldRewriteRootRelativePath(rawVal)) {
        return match;
      }
      return `@import ${quote}${root}${rawVal}${quote}`;
    }
  );
}
