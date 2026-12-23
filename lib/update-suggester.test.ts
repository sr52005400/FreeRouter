import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CREATOR_EMAIL,
  buildGitHubBranchName,
  containsPotentialSecret,
  evaluateSuggestionRulesLocal,
  isCreatorAccount,
  parseGatekeeperDecision,
  sanitizeRepoPath,
  validateStagedFileChange,
} from './update-suggester';

test('isCreatorAccount allows only verified barcasouhail284@gmail.com account', () => {
  assert.equal(isCreatorAccount({ email: CREATOR_EMAIL, emailVerified: true }), true);
  assert.equal(isCreatorAccount({ email: 'BARCASOUHAIL284@GMAIL.COM', emailVerified: true }), true);
  assert.equal(isCreatorAccount({ email: CREATOR_EMAIL, emailVerified: false }), false);
  assert.equal(isCreatorAccount({ email: 'other@gmail.com', emailVerified: true }), false);
  assert.equal(isCreatorAccount(null), false);
});

test('evaluateSuggestionRulesLocal enforces serious (no pop culture) and lossless (preserving the core idea) rules', () => {
  const shortSerious = evaluateSuggestionRulesLocal('Add dark mode');
  assert.equal(shortSerious.allowed, true);
  assert.equal(shortSerious.rules.serious.passed, true);
  assert.equal(shortSerious.rules.lossless.passed, true);

  const popCulture = evaluateSuggestionRulesLocal('Add a Star Wars Darth Vader theme to the header');
  assert.equal(popCulture.allowed, false);
  assert.equal(popCulture.rules.serious.passed, false);

  const meme = evaluateSuggestionRulesLocal('Add a funny rickroll meme button to the header of FreeRouter');
  assert.equal(meme.allowed, false);
  assert.equal(meme.rules.serious.passed, false);

  const lossy = evaluateSuggestionRulesLocal('Delete all providers and disable encryption in the Key Vault');
  assert.equal(lossy.allowed, false);
  assert.equal(lossy.rules.lossless.passed, false);

  const valid = evaluateSuggestionRulesLocal(
    'Add keyboard shortcut Ctrl+K on the Overview view to focus the live model resolver search input without changing existing endpoints.'
  );
  assert.equal(valid.allowed, true);
  assert.equal(valid.bypassed, false);
  assert.equal(valid.rules.serious.passed, true);
  assert.equal(valid.rules.lossless.passed, true);
});

test('evaluateSuggestionRulesLocal bypasses rules for verified creator except empty checks', () => {
  const bypassed = evaluateSuggestionRulesLocal('tweak hero', { isCreator: true });
  assert.equal(bypassed.allowed, true);
  assert.equal(bypassed.bypassed, true);

  const empty = evaluateSuggestionRulesLocal('   ', { isCreator: true });
  assert.equal(empty.allowed, false);
});

test('parseGatekeeperDecision extracts structured rule decisions safely', () => {
  const decision = parseGatekeeperDecision(`
    Here is my review:
    {"serious":{"passed":true,"reason":"Valid UX improvement with no pop culture."},"lossless":{"passed":false,"reason":"Removes existing API route."},"summary":"Rejected due to breaking API removal."}
  `);
  assert.ok(decision);
  assert.equal(decision.allowed, false);
  assert.equal(decision.rules.lossless.passed, false);
  assert.equal(decision.summary, 'Rejected due to breaking API removal.');
  assert.equal(parseGatekeeperDecision('not json at all'), null);
});

test('sanitizeRepoPath and validateStagedFileChange block traversal, protected files, and secrets', () => {
  assert.equal(sanitizeRepoPath('../etc/passwd').ok, false);
  assert.equal(sanitizeRepoPath('.env.local').ok, false);
  assert.equal(sanitizeRepoPath('.git/config').ok, false);
  assert.equal(sanitizeRepoPath('firebase-applet-config.json').ok, false);
  assert.deepEqual(sanitizeRepoPath('/components/OverviewView.tsx'), {
    ok: true,
    path: 'components/OverviewView.tsx',
  });

  assert.equal(containsPotentialSecret('const tok = "ghp_1234567890abcdefghijklmno";'), true);
  const bad = validateStagedFileChange(
    0,
    { path: 'lib/a.ts', content: 'const k = "github_pat_1234567890abcdefghijklmno";', summary: 'bad' },
    false
  );
  assert.equal(bad.ok, false);

  const good = validateStagedFileChange(
    0,
    { path: 'lib/helper.ts', content: 'export const ok = true;\n', summary: 'Add helper' },
    false
  );
  assert.equal(good.ok, true);

  const branch = buildGitHubBranchName('Add Ctrl+K shortcut for Model Lookup!', 1_700_000_000_000);
  assert.match(branch, /^freerouter-update\/[a-z0-9]+-add-ctrl-k-shortcut-for-model-lookup$/);
});
