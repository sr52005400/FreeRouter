import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { APP_VERSION, CHANGELOG_ENTRIES } from './changelog';

test('APP_VERSION and latest changelog match v1.0.0-beta and package.json', () => {
  assert.equal(APP_VERSION, 'v1.0.0-beta');
  assert.ok(CHANGELOG_ENTRIES.length >= 3);
  assert.equal(CHANGELOG_ENTRIES[0].version, APP_VERSION);
  assert.ok(CHANGELOG_ENTRIES[0].changes.length >= 3);

  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  assert.equal(`v${pkg.version}`, APP_VERSION);
});
