import assert from 'node:assert/strict';
import test from 'node:test';
import { requestGeminiJson } from '../src/services/aiService.js';

function geminiResponse(text, { finishReason = 'STOP', blockReason } = {}) {
  return {
    ok: true,
    async json() {
      return {
        ...(blockReason ? { promptFeedback: { blockReason } } : {}),
        candidates: [{
          finishReason,
          content: { parts: [{ text }] }
        }]
      };
    }
  };
}

test('requests provider-supported structured JSON and parses fenced JSON safely', async (context) => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-key';
  context.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    globalThis.fetch = previousFetch;
  });

  const schema = { type: 'OBJECT', properties: { result: { type: 'STRING' } }, required: ['result'] };
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return geminiResponse('```json\n{"result":"ok"}\n```');
  };

  assert.deepEqual(await requestGeminiJson('prompt', 'empty', { responseSchema: schema }), { result: 'ok' });
  assert.equal(requestBody.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(requestBody.generationConfig.responseSchema, schema);
});

test('rejects prose-wrapped, malformed, and truncated JSON distinctly', async (context) => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-key';
  context.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = async () => geminiResponse('Here is the result: {"result":"not strict JSON"}');
  await assert.rejects(
    () => requestGeminiJson('prompt'),
    (error) => error.code === 'GEMINI_INVALID_RESPONSE'
      && error.diagnostic.stage === 'gemini-json-parse'
      && error.diagnostic.path === '$'
      && error.diagnostic.expected === 'valid JSON object'
      && !JSON.stringify(error.diagnostic).includes('not strict JSON')
  );
  globalThis.fetch = async () => geminiResponse('{"result":', { finishReason: 'MAX_TOKENS' });
  await assert.rejects(() => requestGeminiJson('prompt'), { code: 'GEMINI_TRUNCATED_RESPONSE' });
});

test('identifies safety-blocked responses and network timeouts without exposing response content', async (context) => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-key';
  context.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    globalThis.fetch = previousFetch;
  });

  globalThis.fetch = async () => geminiResponse('', { finishReason: 'SAFETY' });
  await assert.rejects(() => requestGeminiJson('prompt'), { code: 'GEMINI_SAFETY_BLOCKED' });
  globalThis.fetch = async () => { throw new Error('secret transport details'); };
  await assert.rejects(
    () => requestGeminiJson('prompt'),
    (error) => error.code === 'GEMINI_UNAVAILABLE' && !error.message.includes('secret transport details')
  );
});
