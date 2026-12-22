/**
 * Pollinations API client. This is the only backend Rarebird talks to.
 * The bearer token is the user's own short-lived key from <polli-connect>.
 */

export const POLLINATIONS_ORIGIN = 'https://gen.pollinations.ai';
export const CHAT_ENDPOINT = `${POLLINATIONS_ORIGIN}/v1/chat/completions`;
export const TEXT_MODELS_ENDPOINT = `${POLLINATIONS_ORIGIN}/text/models`;

export const DEFAULT_MODEL = 'openai/gpt-5.4-nano';

/** Models used if the live model list cannot be loaded. All are non-paid (quest-credit friendly). */
export const FALLBACK_MODELS: readonly TextModel[] = [
  { name: 'openai/gpt-5.4-nano', title: 'GPT-5.4 Nano', paidOnly: false, promptPrice: 0.00000015, completionPrice: 0.0000009375, contextLength: 400000 },
  { name: 'nvidia/nemotron-3.5-lightning', title: 'Nemotron 3.5 Lightning', paidOnly: false, promptPrice: 0.000000045, completionPrice: 0.000000165, contextLength: 262144 },
  { name: 'tencent/hy4-flash', title: 'HY4 Flash', paidOnly: false, promptPrice: 0.00000007, completionPrice: 0.000000281, contextLength: 524288 },
  { name: 'z-ai/glm-5.3-flash', title: 'GLM 5.3 Flash', paidOnly: false, promptPrice: 0.0000001125, completionPrice: 0.000000375, contextLength: 1048576 },
  { name: 'openai/gpt-6-luna', title: 'GPT-6 Luna', paidOnly: false, promptPrice: 0.000000075, completionPrice: 0.000000375, contextLength: 1050000 },
];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResult {
  content: string;
  usage: ChatUsage | null;
  model: string;
}

export interface TextModel {
  name: string;
  title: string;
  paidOnly: boolean;
  promptPrice: number | null;
  completionPrice: number | null;
  contextLength: number | null;
}

export type ReasoningEffort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ErrorKind =
  | 'auth'
  | 'balance'
  | 'permission'
  | 'model'
  | 'rate'
  | 'server'
  | 'network'
  | 'truncated'
  | 'timeout'
  | 'format'
  | 'aborted'
  | 'unknown';

export class PollinationsError extends Error {
  kind: ErrorKind;
  status?: number;
  retryable: boolean;

  constructor(kind: ErrorKind, message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'PollinationsError';
    this.kind = kind;
    this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapHttpError(status: number, apiMessage: string): PollinationsError {
  const detail = apiMessage ? ` (${apiMessage})` : '';
  if (status === 401) {
    return new PollinationsError('auth', 'Your Pollinations connection is missing or has expired.', { status });
  }
  if (status === 402) {
    return new PollinationsError(
      'balance',
      `Your Pollinations balance is too low for this request.${detail} Top up or pick another model.`,
      { status },
    );
  }
  if (status === 403) {
    return new PollinationsError(
      'permission',
      `Your Pollinations key is not allowed to use this model.${detail} Reconnect and allow text models, or pick another model.`,
      { status },
    );
  }
  if (status === 404) {
    return new PollinationsError('model', `This model is not available right now.${detail} Pick another model.`, { status });
  }
  if (status === 400 && /output_token_limit_exceeded/i.test(apiMessage)) {
    return new PollinationsError('truncated', 'The model ran out of token budget before it finished its reply.', {
      status,
      retryable: true,
    });
  }
  if (status === 429) {
    return new PollinationsError('rate', 'Pollinations is busy right now (rate limit).', { status, retryable: true });
  }
  if (status >= 500) {
    return new PollinationsError('server', `The Pollinations service had a problem (HTTP ${status}).`, { status, retryable: true });
  }
  return new PollinationsError('unknown', `The request failed (HTTP ${status})${detail}.`, { status });
}

function parseApiMessage(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const err = parsed.error as Record<string, unknown> | string | undefined;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object' && typeof err.message === 'string') return err.message;
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    // Not JSON; use the raw text.
  }
  return bodyText.slice(0, 200);
}

function normalizeUsage(raw: unknown): ChatUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as Record<string, unknown>;
  const prompt = Number(u.prompt_tokens ?? u.input_tokens ?? NaN);
  const completion = Number(u.completion_tokens ?? u.output_tokens ?? NaN);
  if (!Number.isFinite(prompt) || !Number.isFinite(completion)) return null;
  return { promptTokens: Math.max(0, prompt), completionTokens: Math.max(0, completion) };
}

export interface ChatRequest {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  seed?: number;
  /** Ask reasoning models to skip or limit thinking. "none" keeps short JSON tasks cheap and fast. */
  reasoningEffort?: ReasoningEffort;
  /** Per-attempt timeout in milliseconds. Defaults to REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** Timeout for one attempt. A second attempt doubles the worst-case wait. */
export const REQUEST_TIMEOUT_MS = 40_000;

/** Upper bound for the token budget, including the doubling done on a truncated retry. */
const MAX_TOKEN_CAP = 8_000;

/**
 * One chat-completion request to Pollinations.
 * Retries once on rate limits, server errors, network failures, timeouts, empty
 * replies, and replies cut short by the token budget. A truncated reply is
 * retried with a larger max_tokens, so the retry body is never byte-identical
 * to the one that failed.
 */
export async function chatCompletion(request: ChatRequest): Promise<ChatResult> {
  const doFetch = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let maxTokens = request.maxTokens;

  const buildPayload = (): Record<string, unknown> => {
    const payload: Record<string, unknown> = {
      model: request.model,
      messages: request.messages,
    };
    if (request.temperature !== undefined) payload.temperature = request.temperature;
    if (maxTokens !== undefined) payload.max_tokens = maxTokens;
    if (request.seed !== undefined) payload.seed = request.seed;
    if (request.reasoningEffort !== undefined) payload.reasoning_effort = request.reasoningEffort;
    return payload;
  };

  const growBudget = () => {
    if (maxTokens !== undefined) maxTokens = Math.min(maxTokens * 2, MAX_TOKEN_CAP);
  };

  let lastError: PollinationsError | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeoutSignal]) : timeoutSignal;
    let response: Response;
    try {
      response = await doFetch(CHAT_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${request.apiKey}`,
        },
        body: JSON.stringify(buildPayload()),
        signal,
      });
    } catch (error) {
      if (request.signal?.aborted) throw new PollinationsError('aborted', 'Request cancelled.');
      if (timeoutSignal.aborted) {
        lastError = new PollinationsError('timeout', 'Pollinations took too long to answer.', { retryable: true });
      } else if (isAbortError(error)) {
        throw new PollinationsError('aborted', 'Request cancelled.');
      } else {
        lastError = new PollinationsError('network', 'Could not reach Pollinations. Check your internet connection.', { retryable: true });
      }
      if (attempt === 0) {
        await sleep(600);
        continue;
      }
      throw lastError;
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      const mapped = mapHttpError(response.status, parseApiMessage(text));
      if (mapped.retryable && attempt === 0) {
        lastError = mapped;
        if (mapped.kind === 'truncated') growBudget();
        await sleep(mapped.kind === 'rate' ? 1500 : 700);
        continue;
      }
      throw mapped;
    }

    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const choices = data?.choices as Array<{ message?: { content?: unknown }; finish_reason?: unknown }> | undefined;
    const choice = choices?.[0];
    if (choice?.finish_reason === 'length') {
      lastError = new PollinationsError('truncated', 'The model ran out of token budget before it finished its reply.', {
        retryable: true,
      });
      if (attempt === 0) {
        growBudget();
        continue;
      }
      throw lastError;
    }
    const content = choice?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      lastError = new PollinationsError('server', 'The model returned an empty reply.', { retryable: true });
      if (attempt === 0) continue;
      throw lastError;
    }
    return {
      content,
      usage: normalizeUsage(data?.usage),
      model: typeof data?.model === 'string' ? data.model : request.model,
    };
  }
  throw lastError ?? new PollinationsError('unknown', 'The request failed.');
}

/** Loads the public text-model list. Filters out paid-only and non-chat models. */
export async function fetchTextModels(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<TextModel[]> {
  const response = await fetchImpl(TEXT_MODELS_ENDPOINT, { signal });
  if (!response.ok) throw new Error(`Model list failed with HTTP ${response.status}`);
  const data = (await response.json()) as unknown;
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { data?: unknown }).data)
      ? ((data as { data: unknown[] }).data)
      : [];
  const models: TextModel[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    if (typeof m.name !== 'string') continue;
    if (m.category !== undefined && m.category !== 'text') continue;
    const endpoints = m.supported_endpoints;
    if (Array.isArray(endpoints) && !endpoints.includes('/v1/chat/completions')) continue;
    const pricing = (m.pricing ?? {}) as Record<string, unknown>;
    const toPrice = (value: unknown): number | null => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    models.push({
      name: m.name,
      title: typeof m.title === 'string' && m.title.trim() ? m.title : m.name,
      paidOnly: m.paid_only === true,
      promptPrice: toPrice(pricing.promptTextTokens),
      completionPrice: toPrice(pricing.completionTextTokens),
      contextLength: typeof m.context_length === 'number' ? m.context_length : null,
    });
  }
  if (models.length === 0) throw new Error('The model list was empty.');
  return models;
}

/** Models that quest credit can pay for, default model first. */
export function freeModels(models: readonly TextModel[]): TextModel[] {
  const free = models.filter((m) => !m.paidOnly);
  return free.sort((a, b) => {
    if (a.name === DEFAULT_MODEL) return -1;
    if (b.name === DEFAULT_MODEL) return 1;
    return a.title.localeCompare(b.title) || a.name.localeCompare(b.name);
  });
}

/** Rough dollar cost of a usage report for a model. Returns null when prices are unknown. */
export function estimateCost(model: TextModel | undefined, usage: ChatUsage | null): number | null {
  if (!model || !usage) return null;
  if (model.promptPrice === null || model.completionPrice === null) return null;
  return usage.promptTokens * model.promptPrice + usage.completionTokens * model.completionPrice;
}

export function formatUsd(amount: number): string {
  if (amount <= 0) return '$0';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

/** Friendly title + body + suggested action for an error shown in the UI. */
export function describeError(error: unknown): { title: string; body: string; action: 'reconnect' | 'retry' | 'model' | null } {
  if (error instanceof PollinationsError) {
    switch (error.kind) {
      case 'auth':
        return { title: 'Connection needed', body: 'Your Pollinations connection expired or was removed. Connect again to continue.', action: 'reconnect' };
      case 'balance':
        return { title: 'Balance too low', body: error.message, action: 'model' };
      case 'permission':
        return { title: 'Model not allowed', body: error.message, action: 'reconnect' };
      case 'model':
        return { title: 'Model unavailable', body: error.message, action: 'model' };
      case 'rate':
        return { title: 'Pollinations is busy', body: 'Too many requests in a short time. Wait a moment and try again.', action: 'retry' };
      case 'network':
        return { title: 'No connection', body: error.message, action: 'retry' };
      case 'truncated':
        return {
          title: 'Reply cut short',
          body: 'The model ran out of room before it finished. Try again — the retry asks for more room.',
          action: 'retry',
        };
      case 'timeout':
        return {
          title: 'Taking too long',
          body: 'Pollinations did not answer in time. Check your connection and try again.',
          action: 'retry',
        };
      case 'format':
        return { title: 'Unclear reply', body: 'The AI reply could not be read. Try again, or pick another model.', action: 'retry' };
      case 'server':
        return { title: 'Model hiccup', body: error.message, action: 'retry' };
      case 'aborted':
        return { title: 'Cancelled', body: 'The request was cancelled.', action: null };
      default:
        return { title: 'Something went wrong', body: error.message, action: 'retry' };
    }
  }
  return { title: 'Something went wrong', body: 'An unexpected error happened. Try again.', action: 'retry' };
}
