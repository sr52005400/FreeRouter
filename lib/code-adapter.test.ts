import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FREEROUTER_USE_MEMORY_DB = '1';

import {
  buildCodePlaceholderContext,
  executeCodeAdapterToResponse,
  extractDirectInputFromBody,
  extractSystemPromptFromBody,
  validateCodeAdapterSource,
} from './code-adapter';
import {
  CODE_ADAPTER_TEMPLATES,
  MAX_CODE_ADAPTER_BYTES,
  analyzeCodeAdapterSource,
  getBaseNpmPackageName,
  isValidNpmPackageSpecifier,
} from './code-adapter-meta';
import { resetMemoryStoreForTests } from './db';
import type { VerifiedUser } from './firebase-admin';
import { createVaultProvider, getVaultStateForUser, probeVaultProvider, updateVaultProvider } from './vault-service';

const ALICE: VerifiedUser = {
  uid: 'uid-alice-code',
  email: 'alice@example.com',
  emailVerified: true,
  name: 'Alice',
};

test('validateCodeAdapterSource accepts allowed NPM imports and rejects unsafe patterns', () => {
  const validGenAi = validateCodeAdapterSource(`
    import { GoogleGenAI } from '@google/genai';
    const ai = new GoogleGenAI({ apiKey: $apiKey });
    return $input;
  `);
  assert.equal(validGenAi.ok, true);
  if (validGenAi.ok) {
    assert.deepEqual(validGenAi.packages, ['@google/genai']);
  }

  const validAnthropic = validateCodeAdapterSource(`
    import Anthropic from '@anthropic-ai/sdk';
    const client = new Anthropic({ apiKey: $apiKey });
    return $input;
  `);
  assert.equal(validAnthropic.ok, true);
  if (validAnthropic.ok) {
    assert.deepEqual(validAnthropic.packages, ['@anthropic-ai/sdk']);
  }

  const validAxios = validateCodeAdapterSource(`import axios from 'axios'; return axios.get('https://example.com');`);
  assert.equal(validAxios.ok, true);
  if (validAxios.ok) {
    assert.deepEqual(validAxios.packages, ['axios']);
  }

  const blockedFs = validateCodeAdapterSource(`import fs from 'node:fs'; return fs.readFileSync('/etc/passwd');`);
  assert.equal(blockedFs.ok, false);

  const blockedBareFs = validateCodeAdapterSource(`import fs from 'fs'; return fs.readFileSync('/etc/passwd');`);
  assert.equal(blockedBareFs.ok, false);

  const blockedRelative = validateCodeAdapterSource(`import secret from '../lib/crypto'; return secret;`);
  assert.equal(blockedRelative.ok, false);

  assert.equal(getBaseNpmPackageName('@scope/pkg/sub/path'), '@scope/pkg');
  assert.equal(getBaseNpmPackageName('lodash/camelCase'), 'lodash');
  assert.equal(isValidNpmPackageSpecifier('openai/helpers').ok, true);
  assert.equal(isValidNpmPackageSpecifier('node:path').ok, false);
  assert.equal(isValidNpmPackageSpecifier('child_process').ok, false);
  assert.equal(isValidNpmPackageSpecifier('./local-file').ok, false);

  const blockedProcess = validateCodeAdapterSource(`return process.env.FREEROUTER_AES_KEY;`);
  assert.equal(blockedProcess.ok, false);

  const blockedEval = validateCodeAdapterSource(`return eval('1 + 1');`);
  assert.equal(blockedEval.ok, false);

  const blockedDynamicImport = validateCodeAdapterSource(`const m = await import('fs'); return m;`);
  assert.equal(blockedDynamicImport.ok, false);

  const blockedProto = validateCodeAdapterSource(`return ({}).constructor.constructor('return 1')();`);
  assert.equal(blockedProto.ok, false);

  const badSyntax = validateCodeAdapterSource(`const broken = (; return broken;`);
  assert.equal(badSyntax.ok, false);
});

test('placeholder extraction derives $input, $system, $prompt, $tools, and edge-case fields', () => {
  const body = {
    model: 'custom-model',
    messages: [
      { role: 'system', content: 'Be concise.' },
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: 'First answer' },
      { role: 'user', content: [{ type: 'text', text: 'Final user prompt' }] },
    ],
    tools: [{ type: 'function', function: { name: 'lookup', parameters: {} } }],
    tool_choice: 'auto',
    temperature: 0.3,
    max_completion_tokens: 512,
    stream: false,
  };

  assert.equal(extractDirectInputFromBody(body), 'Final user prompt');
  assert.equal(extractSystemPromptFromBody(body), 'Be concise.');

  const ctx = buildCodePlaceholderContext({
    model: 'custom-model',
    body,
    apiKey: 'sk-test-secret-123456',
    baseUrl: 'https://api.example.com/v1',
    safeFetch: globalThis.fetch,
  });

  assert.equal(ctx.$model, 'custom-model');
  assert.equal(ctx.$input, 'Final user prompt');
  assert.equal(ctx.$system, 'Be concise.');
  assert.equal(Array.isArray(ctx.$prompt), true);
  assert.equal((ctx.$prompt as unknown[]).length, 4);
  assert.equal(Array.isArray(ctx.$tools), true);
  assert.equal((ctx.$tools as unknown[]).length, 1);
  assert.equal(ctx.$toolChoice, 'auto');
  assert.equal(ctx.$temperature, 0.3);
  assert.equal(ctx.$maxTokens, 512);
  assert.equal(ctx.$stream, false);
  assert.equal(ctx.$apiKey, 'sk-test-secret-123456');
  assert.equal(ctx.$baseUrl, 'https://api.example.com/v1');
});

test('executeCodeAdapterToResponse handles JSON text, async streaming, $fetch Response, and secret redaction', async () => {
  const resText = await executeCodeAdapterToResponse({
    code: `return \`model=\${$model}|input=\${$input}|tools=\${$tools.length}\`;`,
    apiKey: 'sk-secret-value-123456',
    model: 'demo-chat',
    body: {
      model: 'demo-chat',
      messages: [{ role: 'user', content: 'hello world' }],
      tools: [{ type: 'function', function: { name: 'ping' } }],
    },
    endpointPath: '/chat/completions',
    isStreaming: false,
  });
  assert.equal(resText.status, 200);
  const json = (await resText.json()) as {
    object: string;
    choices: Array<{ message: { content: string } }>;
  };
  assert.equal(json.object, 'chat.completion');
  assert.equal(json.choices[0].message.content, 'model=demo-chat|input=hello world|tools=1');

  const resStream = await executeCodeAdapterToResponse({
    code: `
      return (async function* () {
        yield 'Hello ';
        yield $input;
      })();
    `,
    apiKey: 'sk-secret-value-123456',
    model: 'demo-stream',
    body: {
      model: 'demo-stream',
      messages: [{ role: 'user', content: 'Stream!' }],
      stream: true,
    },
    endpointPath: '/chat/completions',
    isStreaming: true,
  });
  const sseText = await resStream.text();
  assert.match(sseText, /"content":"Hello "/);
  assert.match(sseText, /"content":"Stream!"/);
  assert.match(sseText, /data: \[DONE\]/);

  const resFetch = await executeCodeAdapterToResponse({
    code: `return await $fetch('https://example.com/test', { method: 'POST', body: JSON.stringify({ input: $input }) });`,
    apiKey: 'sk-secret-value-123456',
    model: 'demo-fetch',
    body: { model: 'demo-fetch', messages: [{ role: 'user', content: 'via fetch' }] },
    endpointPath: '/chat/completions',
    isStreaming: false,
    customFetch: async () =>
      new Response(JSON.stringify({ id: 'custom-1', choices: [{ index: 0, message: { role: 'assistant', content: 'from mock fetch' }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const fetchJson = (await resFetch.json()) as { choices: Array<{ message: { content: string } }> };
  assert.equal(fetchJson.choices[0].message.content, 'from mock fetch');

  await assert.rejects(
    () =>
      executeCodeAdapterToResponse({
        code: `throw new Error('upstream failed with ' + $apiKey);`,
        apiKey: 'sk-top-secret-999999',
        model: 'demo-err',
        body: { model: 'demo-err', messages: [{ role: 'user', content: 'hi' }] },
        endpointPath: '/chat/completions',
        isStreaming: false,
      }),
    (err: Error) => {
      assert.equal(err.message.includes('sk-top-secret-999999'), false);
      assert.match(err.message, /REDACTED/);
      return true;
    }
  );
});

test('vault service creates, probes, updates, and hides encrypted code adapter source', async () => {
  resetMemoryStoreForTests();

  const created = await createVaultProvider(ALICE, '198.51.100.10', {
    label: 'Zod Adapter Node',
    providerType: 'code',
    apiKey: 'sk-alice-code-secret-123456',
    adapterCode: `
      import { z } from 'zod';
      const schema = z.string();
      return schema.parse($input);
    `,
    models: ['custom-echo-1'],
    tosAccepted: true,
  });

  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.provider.providerType, 'code');
  assert.equal(created.provider.hasCode, true);
  assert.deepEqual(created.provider.codePackages, ['zod']);
  // Owner view must never leak apiKey or adapterCode
  assert.equal('adapterCode' in created.provider, false);
  assert.equal('apiKey' in created.provider, false);

  const probe = await probeVaultProvider(ALICE, '198.51.100.10', created.provider.id);
  assert.equal(probe.ok, true);
  if (probe.ok) {
    assert.equal(probe.probeOk, true);
  }

  const updated = await updateVaultProvider(ALICE, '198.51.100.10', created.provider.id, {
    adapterCode: `return 'updated: ' + $input;`,
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.deepEqual(updated.provider.codePackages, []);
  }

  const anon = await getVaultStateForUser(null);
  assert.equal(anon.providers.length, 0);
  assert.equal(anon.stats.totalProviders, 1);
});

test('analyzeCodeAdapterSource reports exact line/column diagnostics for Monaco markers', () => {
  for (const tpl of CODE_ADAPTER_TEMPLATES) {
    const res = analyzeCodeAdapterSource(tpl.code);
    assert.equal(res.ok, true, `template ${tpl.id} should be valid`);
    assert.deepEqual(res.packages, tpl.packages);
    assert.equal(res.issues.length, 0);
  }

  const anyNpmOk = analyzeCodeAdapterSource(
    `\nimport axios from 'axios';\nreturn process.env.SECRET;`
  );
  assert.equal(anyNpmOk.ok, false);
  assert.deepEqual(anyNpmOk.packages, ['axios']);
  assert.equal(
    anyNpmOk.issues.some((i) => i.message.includes('axios')),
    false
  );
  const procIssue = anyNpmOk.issues.find((i) => i.message.includes('process'));
  assert.ok(procIssue);
  assert.equal(procIssue.startLineNumber, 3);

  const badBuiltin = analyzeCodeAdapterSource(`\nimport os from 'os';\nreturn os.hostname();`);
  assert.equal(badBuiltin.ok, false);
  const osIssue = badBuiltin.issues.find((i) => i.message.includes('os'));
  assert.ok(osIssue);
  assert.equal(osIssue.startLineNumber, 2);

  const sideEffect = analyzeCodeAdapterSource(`import 'zod';\nreturn $input;`);
  assert.equal(sideEffect.ok, false);
  assert.match(sideEffect.issues[0].message, /Side-effect/);

  const largeButValid = analyzeCodeAdapterSource(`return '${'a'.repeat(40_000)}';`);
  assert.equal(largeButValid.ok, true, 'Previously blocked 32 KB snippet should now be allowed');

  const tooLarge = analyzeCodeAdapterSource(`return '${'a'.repeat(MAX_CODE_ADAPTER_BYTES + 10)}';`);
  assert.equal(tooLarge.ok, false);
  assert.ok(tooLarge.issues.some((i) => i.message.includes('maximum allowed size')));
});

