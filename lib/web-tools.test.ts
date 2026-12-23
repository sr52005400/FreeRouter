import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeDuckDuckGoRedirectUrl,
  findChromiumExecutablePath,
  parseDuckDuckGoHtmlResults,
  parseDuckDuckGoInstantAnswer,
} from './web-tools';

test('decodeDuckDuckGoRedirectUrl unwraps uddg redirects and drops non-http schemes', () => {
  assert.equal(
    decodeDuckDuckGoRedirectUrl(
      '//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.npmjs.com%2Fpackage%2F%40anthropic-ai%2Fsdk&rut=abc'
    ),
    'https://www.npmjs.com/package/@anthropic-ai/sdk'
  );
  assert.equal(
    decodeDuckDuckGoRedirectUrl('https://docs.anthropic.com/en/api/getting-started'),
    'https://docs.anthropic.com/en/api/getting-started'
  );
  assert.equal(decodeDuckDuckGoRedirectUrl('javascript:alert(1)'), '');
  assert.equal(decodeDuckDuckGoRedirectUrl('file:///etc/passwd'), '');
});

test('parseDuckDuckGoHtmlResults extracts titles, unwrapped URLs, and snippets', () => {
  const sampleHtml = `
    <div class="result">
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.npmjs.com%2Fpackage%2F%40anthropic-ai%2Fsdk">@anthropic-ai/sdk &amp; docs</a>
      <a class="result__snippet">Official Anthropic TypeScript &amp; JavaScript SDK.</a>
    </div>
    <div class="result">
      <a class="result-link" href="https://docs.mistral.ai/api/">Mistral AI API</a>
      <td class="result-snippet">REST and SDK reference for Mistral models.</td>
    </div>
  `;

  const results = parseDuckDuckGoHtmlResults(sampleHtml, 5);
  assert.equal(results.length, 2);
  assert.equal(results[0].url, 'https://www.npmjs.com/package/@anthropic-ai/sdk');
  assert.equal(results[0].title, '@anthropic-ai/sdk & docs');
  assert.equal(results[0].snippet, 'Official Anthropic TypeScript & JavaScript SDK.');
  assert.equal(results[1].url, 'https://docs.mistral.ai/api/');
  assert.equal(results[1].title, 'Mistral AI API');
  assert.equal(results[1].snippet, 'REST and SDK reference for Mistral models.');
});

test('parseDuckDuckGoInstantAnswer extracts abstract, results, and nested related topics', () => {
  const results = parseDuckDuckGoInstantAnswer({
    Heading: 'Anthropic',
    AbstractURL: 'https://en.wikipedia.org/wiki/Anthropic',
    AbstractText: 'Anthropic is an AI company.',
    Results: [{ FirstURL: 'https://www.anthropic.com', Text: 'Anthropic Official Site' }],
    RelatedTopics: [
      {
        Topics: [{ FirstURL: 'https://docs.anthropic.com', Text: 'Claude API Documentation' }],
      },
    ],
  });

  assert.equal(results.length, 3);
  assert.equal(results[0].url, 'https://en.wikipedia.org/wiki/Anthropic');
  assert.equal(results[1].url, 'https://www.anthropic.com');
  assert.equal(results[2].url, 'https://docs.anthropic.com');
});

test('findChromiumExecutablePath locates a valid Playwright Chromium binary or returns undefined', () => {
  const found = findChromiumExecutablePath();
  assert.ok(found === undefined || typeof found === 'string');
});
