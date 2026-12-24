import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectLanguageFromPath,
  highlightCodeToNodes,
  normalizeCodeLanguage,
} from './syntax-highlight';

test('normalizeCodeLanguage and detectLanguageFromPath resolve aliases cleanly', () => {
  assert.equal(normalizeCodeLanguage('js'), 'javascript');
  assert.equal(normalizeCodeLanguage('tsx'), 'typescript');
  assert.equal(normalizeCodeLanguage('py'), 'python');
  assert.equal(normalizeCodeLanguage('html'), 'xml');
  assert.equal(normalizeCodeLanguage('sh'), 'bash');
  assert.equal(normalizeCodeLanguage('unknown-lang-xyz'), 'plaintext');

  assert.equal(detectLanguageFromPath('src/game.ts'), 'typescript');
  assert.equal(detectLanguageFromPath('public/index.html'), 'xml');
  assert.equal(detectLanguageFromPath('styles/main.css'), 'css');
  assert.equal(detectLanguageFromPath('LICENSE'), 'plaintext');
});

test('highlightCodeToNodes emits typed syntax token elements', () => {
  const result = highlightCodeToNodes('const answer = 42;\nfunction hi() { return "ok"; }', 'ts');
  assert.equal(result.language, 'typescript');
  assert.ok(result.nodes.length > 0);
  const hasHighlightSpan = result.nodes.some(
    (n) => n.type === 'element' && n.className.some((c) => c.startsWith('hljs-'))
  );
  assert.equal(hasHighlightSpan, true);
});

test('highlightCodeToNodes handles empty input safely', () => {
  const result = highlightCodeToNodes('', 'javascript');
  assert.equal(result.language, 'javascript');
  assert.deepEqual(result.nodes, []);
});
