import { describe, expect, it, vi } from 'vitest';
import {
  CHAT_ENDPOINT,
  DEFAULT_MODEL,
  FALLBACK_MODELS,
  PollinationsError,
  chatCompletion,
  describeError,
  estimateCost,
  fetchTextModels,
  formatUsd,
  freeModels,
  type TextModel,
} from './api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const okBody = {
  id: 'chatcmpl-1',
  model: 'openai/gpt-5.4-nano',
  choices: [{ message: { role: 'assistant', content: '{"ok":true}' } }],
  usage: { prompt_tokens: 120, completion_tokens: 30 },
};

describe('chatCompletion', () => {
  it('sends the documented request shape to the Pollinations chat endpoint', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(okBody));
    const result = await chatCompletion({
      apiKey: 'sk_test_123',
      model: DEFAULT_MODEL,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      temperature: 0,
      maxTokens: 900,
      reasoningEffort: 'none',
      seed: 42,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(CHAT_ENDPOINT);
    expect(url).toBe('https://gen.pollinations.ai/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk_test_123',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: 'openai/gpt-5.4-nano',
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
      temperature: 0,
      max_tokens: 900,
      reasoning_effort: 'none',
      seed: 42,
    });
    expect(result.content).toBe('{"ok":true}');
    expect(result.usage).toEqual({ promptTokens: 120, completionTokens: 30 });
    expect(result.model).toBe('openai/gpt-5.4-nano');
  });

  it('omits optional fields that are not set', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(okBody));
    await chatCompletion({
      apiKey: 'sk_x',
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(Object.keys(JSON.parse(String(init.body))).sort()).toEqual(['messages', 'model']);
  });

  it('maps auth, balance, permission, model, and rate errors', async () => {
    const cases: Array<[number, string, string]> = [
      [401, 'auth', 'nope'],
      [402, 'balance', '{"error":{"message":"Insufficient pollen"}}'],
      [403, 'permission', 'forbidden'],
      [404, 'model', 'missing'],
      [400, 'unknown', 'bad'],
    ];
    for (const [status, kind, body] of cases) {
      const fetchImpl = vi.fn(async () => new Response(body, { status }));
      await expect(
        chatCompletion({
          apiKey: 'sk_x',
          model: 'm',
          messages: [{ role: 'user', content: 'x' }],
          fetchImpl: fetchImpl as unknown as typeof fetch,
        }),
      ).rejects.toMatchObject({ kind, status });
    }
  });

  it('retries once on 429 and then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(jsonResponse(okBody));
    const result = await chatCompletion({
      apiKey: 'sk_x',
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.content).toBe('{"ok":true}');
  });

  it('fails with a rate error when both attempts are rate limited', async () => {
    const fetchImpl = vi.fn(async () => new Response('slow down', { status: 429 }));
    await expect(
      chatCompletion({
        apiKey: 'sk_x',
        model: 'm',
        messages: [{ role: 'user', content: 'x' }],
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'rate' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('rejects empty model replies after one retry', async () => {
    const empty = { choices: [{ message: { content: '' } }], usage: { prompt_tokens: 1, completion_tokens: 0 } };
    const fetchImpl = vi.fn(async () => jsonResponse(empty));
    await expect(
      chatCompletion({
        apiKey: 'sk_x',
        model: 'm',
        messages: [{ role: 'user', content: 'x' }],
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(PollinationsError);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries a length-truncated reply with a doubled max_tokens and a different body', async () => {
    const truncated = {
      choices: [{ message: { role: 'assistant', content: '{"partial":' }, finish_reason: 'length' }],
      usage: { prompt_tokens: 100, completion_tokens: 900 },
    };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(truncated))
      .mockResolvedValueOnce(jsonResponse(okBody));
    const result = await chatCompletion({
      apiKey: 'sk_x',
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
      maxTokens: 900,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.content).toBe('{"ok":true}');
    const bodies = (fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>).map(([, init]) => String(init.body));
    expect(JSON.parse(bodies[0]).max_tokens).toBe(900);
    expect(JSON.parse(bodies[1]).max_tokens).toBe(1800);
    expect(bodies[0]).not.toBe(bodies[1]);
  });

  it('reports a truncated error when both replies hit the token limit', async () => {
    const truncated = { choices: [{ message: { content: '{"partial":' }, finish_reason: 'length' }] };
    const fetchImpl = vi.fn(async () => jsonResponse(truncated));
    await expect(
      chatCompletion({
        apiKey: 'sk_x',
        model: 'm',
        messages: [{ role: 'user', content: 'x' }],
        maxTokens: 4000,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'truncated' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const bodies = (fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>).map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies[1].max_tokens).toBe(8000);
  });

  it('maps HTTP 400 output_token_limit_exceeded to a retryable truncated error', async () => {
    const body = JSON.stringify({ success: false, error: { message: 'output_token_limit_exceeded', code: 'BAD_REQUEST' } });
    const fetchImpl = vi.fn(async () => new Response(body, { status: 400 }));
    await expect(
      chatCompletion({
        apiKey: 'sk_x',
        model: 'm',
        messages: [{ role: 'user', content: 'x' }],
        maxTokens: 700,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'truncated', status: 400 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const bodies = (fetchImpl.mock.calls as unknown as Array<[string, RequestInit]>).map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies[1].max_tokens).toBe(1400);
  });

  it('times out a stalled request and reports a retryable timeout error', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation timed out', 'TimeoutError')));
        }),
    );
    await expect(
      chatCompletion({
        apiKey: 'sk_x',
        model: 'm',
        messages: [{ role: 'user', content: 'x' }],
        timeoutMs: 15,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ kind: 'timeout', retryable: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('reports a caller cancellation as aborted, not as a timeout', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const pending = chatCompletion({
      apiKey: 'sk_x',
      model: 'm',
      messages: [{ role: 'user', content: 'x' }],
      signal: controller.signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'aborted' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('models and cost', () => {
  it('loads and filters the text model list', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse([
        {
          name: 'openai/gpt-5.4-nano',
          title: 'GPT-5.4 Nano',
          category: 'text',
          paid_only: false,
          pricing: { promptTextTokens: '0.00000015', completionTextTokens: '0.0000009375' },
          context_length: 400000,
          supported_endpoints: ['/v1/chat/completions', '/text'],
        },
        {
          name: 'paid/model',
          title: 'Paid Model',
          category: 'text',
          paid_only: true,
          pricing: { promptTextTokens: '0.00001', completionTextTokens: '0.00002' },
          supported_endpoints: ['/v1/chat/completions'],
        },
        { name: 'image/model', title: 'Image', category: 'image', paid_only: false, supported_endpoints: ['/v1/chat/completions'] },
        { name: 'media/model', title: 'Media', category: 'text', paid_only: false, supported_endpoints: ['/v1/messages'] },
      ]),
    );
    const models = await fetchTextModels(fetchImpl as unknown as typeof fetch);
    expect(models.map((m) => m.name)).toEqual(['openai/gpt-5.4-nano', 'paid/model']);
    expect(models[0]).toMatchObject({ title: 'GPT-5.4 Nano', paidOnly: false, promptPrice: 0.00000015, completionPrice: 0.0000009375 });
    expect(models[1].paidOnly).toBe(true);
  });

  it('puts the default model first among quest-credit models', () => {
    const list: TextModel[] = [
      { name: 'z/model', title: 'A Model', paidOnly: false, promptPrice: null, completionPrice: null, contextLength: null },
      { name: 'paid/model', title: 'Paid', paidOnly: true, promptPrice: null, completionPrice: null, contextLength: null },
      { name: DEFAULT_MODEL, title: 'Default', paidOnly: false, promptPrice: null, completionPrice: null, contextLength: null },
    ];
    const free = freeModels(list);
    expect(free.map((m) => m.name)).toEqual([DEFAULT_MODEL, 'z/model']);
  });

  it('has only non-paid fallback models', () => {
    expect(FALLBACK_MODELS.length).toBeGreaterThan(1);
    expect(FALLBACK_MODELS.every((m) => !m.paidOnly)).toBe(true);
    expect(FALLBACK_MODELS[0].name).toBe(DEFAULT_MODEL);
  });

  it('estimates cost from usage and prices', () => {
    const model = FALLBACK_MODELS[0];
    const cost = estimateCost(model, { promptTokens: 1_000_000, completionTokens: 1_000_000 });
    expect(cost).toBeCloseTo(0.15 + 0.9375, 10);
    expect(estimateCost(model, null)).toBeNull();
    expect(estimateCost(undefined, { promptTokens: 1, completionTokens: 1 })).toBeNull();
    expect(formatUsd(0)).toBe('$0');
    expect(formatUsd(0.00312)).toBe('$0.0031');
    expect(formatUsd(1.5)).toBe('$1.50');
  });

  it('describes errors with an action', () => {
    expect(describeError(new PollinationsError('auth', 'x')).action).toBe('reconnect');
    expect(describeError(new PollinationsError('rate', 'x')).action).toBe('retry');
    expect(describeError(new PollinationsError('truncated', 'x')).action).toBe('retry');
    expect(describeError(new PollinationsError('timeout', 'x')).action).toBe('retry');
    expect(describeError(new Error('weird')).action).toBe('retry');
  });
});
