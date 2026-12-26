import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOSTED_SANDBOX_CSP,
  buildHostedAssetHeaders,
  computeHostedBaseHref,
  rewriteHostedCss,
  rewriteHostedHtml,
} from './public-hosting';

test('HOSTED_SANDBOX_CSP never grants allow-same-origin or allow-top-navigation', () => {
  assert.match(HOSTED_SANDBOX_CSP, /sandbox allow-scripts/);
  assert.doesNotMatch(HOSTED_SANDBOX_CSP, /allow-same-origin/);
  assert.doesNotMatch(HOSTED_SANDBOX_CSP, /allow-top-navigation/);
});

test('buildHostedAssetHeaders enables CORS for opaque-origin modules and fetch without credentials', () => {
  const headers = buildHostedAssetHeaders('text/javascript; charset=utf-8');
  assert.equal(headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(headers.get('Cross-Origin-Resource-Policy'), 'cross-origin');
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headers.get('Cache-Control'), 'no-store');
  assert.match(headers.get('Content-Security-Policy') || '', /sandbox allow-scripts/);
});

test('computeHostedBaseHref preserves nested asset directories accurately', () => {
  assert.equal(computeHostedBaseHref('/apps/public/demo', 'index.html'), '/apps/public/demo/');
  assert.equal(
    computeHostedBaseHref('/apps/public/demo', 'about/index.html'),
    '/apps/public/demo/about/'
  );
  assert.equal(
    computeHostedBaseHref('/api/freeagent/preview/abc-123', 'games/arcade/play.html'),
    '/api/freeagent/preview/abc-123/games/arcade/'
  );
});

test('rewriteHostedHtml injects base href, storage fallback shim, and rewrites local root-relative assets only', () => {
  const input =
    '<!DOCTYPE html><html><head><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="//cdn.example.com/a.css"><a href="https://example.com">Ex</a><a href="/apps/public/other">Other</a></head><body><script type="module" src="/main.js"></script></body></html>';
  const out = rewriteHostedHtml(input, '/apps/public/demo', 'about/index.html');

  assert.match(out, /<base href="\/apps\/public\/demo\/about\/" \/>/);
  assert.match(out, /href="\/apps\/public\/demo\/style\.css"/);
  assert.match(out, /src="\/apps\/public\/demo\/main\.js"/);
  assert.match(out, /href="\/\/cdn\.example\.com\/a\.css"/);
  assert.match(out, /href="https:\/\/example\.com"/);
  assert.match(out, /href="\/apps\/public\/other"/);
  assert.match(out, /localStorage/);
});

test('rewriteHostedHtml scopes existing root-relative base tag under app prefix without duplicating it', () => {
  const input = '<html><head><base href="/custom/" /></head><body>ok</body></html>';
  const out = rewriteHostedHtml(input, '/apps/public/demo', 'index.html');
  assert.equal((out.match(/<base\s/gi) || []).length, 1);
  assert.match(out, /<base href="\/apps\/public\/demo\/custom\/" \/>/);
});

test('rewriteHostedCss rewrites root-relative url() paths while leaving external and data URLs untouched', () => {
  const input =
    'body { background: url(/img/bg.png); } .a { background: url("/fonts/x.woff2"); } .b { background: url(https://cdn.example.com/a.png); } .c { background: url(//cdn.example.com/b.png); } .d { background: url(data:image/png;base64,abc); }';
  const out = rewriteHostedCss(input, '/apps/public/demo');
  assert.match(out, /url\(\/apps\/public\/demo\/img\/bg\.png\)/);
  assert.match(out, /url\("\/apps\/public\/demo\/fonts\/x\.woff2"\)/);
  assert.match(out, /url\(https:\/\/cdn\.example\.com\/a\.png\)/);
  assert.match(out, /url\(\/\/cdn\.example\.com\/b\.png\)/);
  assert.match(out, /url\(data:image\/png;base64,abc\)/);
});

test('rewriteHostedHtml injects base href when only base target exists and rewrites srcset', () => {
  const input =
    '<html><head><base target="_blank"></head><body><img srcset="/img/a.png 1x, https://cdn.example.com/b.png 2x, //cdn.example.com/c.png 3x"></body></html>';
  const out = rewriteHostedHtml(input, '/apps/public/demo', 'about/page.html');
  assert.match(out, /<base href="\/apps\/public\/demo\/about\/" \/>/);
  assert.match(
    out,
    /srcset="\/apps\/public\/demo\/img\/a\.png 1x, https:\/\/cdn\.example\.com\/b\.png 2x, \/\/cdn\.example\.com\/c\.png 3x"/
  );
});

test('rewriteHostedCss rewrites root-relative @import rules only', () => {
  const input =
    '@import "/styles/reset.css"; @import \'https://fonts.example.com/inter.css\'; @import "//cdn.example.com/grid.css";';
  const out = rewriteHostedCss(input, '/apps/public/demo');
  assert.match(out, /@import "\/apps\/public\/demo\/styles\/reset\.css";/);
  assert.match(out, /@import 'https:\/\/fonts\.example\.com\/inter\.css';/);
  assert.match(out, /@import "\/\/cdn\.example\.com\/grid\.css";/);
});

test('rewriteHostedHtml escapes special HTML characters in computed base href', () => {
  const out = rewriteHostedHtml('<html><head></head></html>', '/apps/public/demo', 'a"b<c/index.html');
  assert.match(out, /<base href="\/apps\/public\/demo\/a&quot;b&lt;c\/" \/>/);
});

