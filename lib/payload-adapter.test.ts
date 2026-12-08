import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptUpstreamPayload,
  isModelNotFoundError,
  stripUnsupportedParamsFromError,
} from './payload-adapter';

test('adaptUpstreamPayload translates reasoning and cross-provider parameters safely', () => {
  const adaptedToLlama = adaptUpstreamPayload(
    {
      model: 'o3-mini',
      messages: [
        { role: 'developer', content: 'Be brief.' },
        { role: 'user', content: 'Hi' },
      ],
      reasoning_effort: 'high',
      max_completion_tokens: 512,
      stream_options: { include_usage: true },
    },
    'llama-3.3-70b-versatile',
    '/chat/completions'
  );

  assert.equal(adaptedToLlama.model, 'llama-3.3-70b-versatile');
  assert.equal(adaptedToLlama.max_tokens, 512);
  assert.equal('max_completion_tokens' in adaptedToLlama, false);
  assert.equal('reasoning_effort' in adaptedToLlama, false);
  assert.equal('stream_options' in adaptedToLlama, false);
  assert.deepEqual((adaptedToLlama.messages as Array<{ role: string }>)[0].role, 'system');

  const adaptedToO3 = adaptUpstreamPayload(
    {
      model: 'my-custom-reasoning-bot',
      messages: [{ role: 'user', content: 'Solve this' }],
      max_tokens: 1024,
      temperature: 0.7,
    },
    'o3-mini',
    '/chat/completions'
  );

  assert.equal(adaptedToO3.model, 'o3-mini');
  assert.equal(adaptedToO3.max_completion_tokens, 1024);
  assert.equal('max_tokens' in adaptedToO3, false);
  assert.equal('temperature' in adaptedToO3, false);
});

test('isModelNotFoundError and stripUnsupportedParamsFromError detect and repair upstream 400/404 errors', () => {
  assert.equal(isModelNotFoundError(404, '{"error":{"message":"Model not found"}}'), true);
  assert.equal(
    isModelNotFoundError(400, '{"error":{"message":"The model `foo` does not exist"}}'),
    true
  );
  assert.equal(
    isModelNotFoundError(400, '{"error":{"message":"Unsupported parameter: temperature"}}'),
    false
  );

  const repair = stripUnsupportedParamsFromError(
    {
      model: 'gpt-4o',
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.2,
      reasoning_effort: 'medium',
    },
    JSON.stringify({
      error: {
        message: "Unsupported parameter: 'reasoning_effort' is not supported with this model.",
        param: 'reasoning_effort',
      },
    })
  );

  assert.ok(repair);
  assert.ok(repair.removedFields.includes('reasoning_effort'));
  assert.equal('reasoning_effort' in repair.repairedPayload, false);
  assert.equal(repair.repairedPayload.temperature, 0.2);

  const adaptedImage = adaptUpstreamPayload(
    { model: 'gpt-image-1', prompt: 'sunset pavilion', size: '1024x1024', quality: 'hd' },
    'dall-e-3',
    '/images/generations'
  );
  assert.equal(adaptedImage.model, 'dall-e-3');
  assert.equal(adaptedImage.prompt, 'sunset pavilion');
  assert.equal('max_tokens' in adaptedImage, false);

  const repairedImage = stripUnsupportedParamsFromError(
    adaptedImage,
    JSON.stringify({ error: { message: 'Unsupported parameter: quality', param: 'quality' } })
  );
  assert.ok(repairedImage);
  assert.equal('quality' in repairedImage.repairedPayload, false);
});
