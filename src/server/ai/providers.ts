import type { ChatInput, ChatResult, ProviderConfig } from './types';

interface ProviderResponse {
  choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string };
}

function requiredRate(name: string): number | null {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function trustedProviderBaseUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new Error('AI provider endpoints must use HTTPS, except loopback development endpoints.');
  }
  if (url.username || url.password || url.hash) throw new Error('AI provider URL must not contain credentials or fragments.');
  return url.toString().replace(/\/$/, '');
}

export function getProviderConfigs(): ProviderConfig[] {
  const order = (process.env.AI_PROVIDER_ORDER || 'glm').split(',').map((item) => item.trim()).filter(Boolean);
  const glmInput = requiredRate('GLM_INPUT_USD_PER_MILLION');
  const glmOutput = requiredRate('GLM_OUTPUT_USD_PER_MILLION');
  const fallbackInput = requiredRate('AI_FALLBACK_INPUT_USD_PER_MILLION');
  const fallbackOutput = requiredRate('AI_FALLBACK_OUTPUT_USD_PER_MILLION');

  const configs: Partial<Record<ProviderConfig['name'], ProviderConfig>> = {
    glm: process.env.GLM_API_KEY && glmInput !== null && glmOutput !== null ? {
      name: 'glm',
      baseUrl: trustedProviderBaseUrl(process.env.GLM_BASE_URL || 'https://api.z.ai/api/paas/v4'),
      apiKey: process.env.GLM_API_KEY,
      model: process.env.GLM_MODEL || 'glm-5.2',
      inputCostPerMillion: glmInput,
      outputCostPerMillion: glmOutput,
    } : undefined,
    'openai-compatible': process.env.AI_FALLBACK_API_KEY && fallbackInput !== null && fallbackOutput !== null ? {
      name: 'openai-compatible',
      baseUrl: trustedProviderBaseUrl(process.env.AI_FALLBACK_BASE_URL || 'https://api.openai.com/v1'),
      apiKey: process.env.AI_FALLBACK_API_KEY,
      model: process.env.AI_FALLBACK_MODEL || 'gpt-4.1-mini',
      inputCostPerMillion: fallbackInput,
      outputCostPerMillion: fallbackOutput,
    } : undefined,
  };

  return order.map((name) => configs[name as ProviderConfig['name']])
    .filter((config): config is ProviderConfig => Boolean(config));
}

function numberEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export async function completeWithProvider(config: ProviderConfig, input: ChatInput): Promise<ChatResult> {
  const startedAt = Date.now();
  const maxTokens = Math.min(input.maxTokens ?? 1024, numberEnv('AI_MAX_OUTPUT_TOKENS', 2048));
  const response = await fetch(config.baseUrl + '/chat/completions', {
    method: 'POST',
    redirect: 'error',
    headers: { authorization: 'Bearer ' + config.apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: config.model, messages: input.messages, max_tokens: maxTokens,
      temperature: input.temperature ?? 0.2, stream: false,
    }),
    signal: AbortSignal.timeout(numberEnv('AI_PROVIDER_TIMEOUT_MS', 30_000)),
  });
  const body = (await response.json().catch(() => ({}))) as ProviderResponse;
  if (!response.ok) {
    throw new Error('Provider ' + config.name + ' returned HTTP ' + response.status + ': ' + (body.error?.message || 'request failed'));
  }
  const rawContent = body.choices?.[0]?.message?.content;
  const content = typeof rawContent === 'string' ? rawContent :
    Array.isArray(rawContent) ? rawContent.map((part) => part.text || '').join('') : '';
  if (!content) throw new Error('Provider ' + config.name + ' returned an empty response');

  const inputTokens = body.usage?.prompt_tokens ?? estimateTokens(input.messages);
  const outputTokens = body.usage?.completion_tokens ?? estimateTokens([{ role: 'assistant', content }]);
  if (!Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens) ||
      inputTokens < 0 || outputTokens < 0) throw new Error('Provider returned invalid token usage.');

  return {
    content, provider: config.name, model: body.model || config.model,
    usage: { inputTokens, outputTokens, totalTokens: body.usage?.total_tokens ?? inputTokens + outputTokens },
    latencyMs: Date.now() - startedAt,
  };
}

export function estimateTokens(messages: Array<{ content: string }>): number {
  return Math.ceil(messages.reduce((sum, message) => sum + message.content.length, 0) / 2);
}
