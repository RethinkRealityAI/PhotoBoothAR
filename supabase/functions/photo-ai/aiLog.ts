/**
 * One row in `public.ai_calls` (migration 068) per AI call, whatever the
 * feature. Pure and Deno-free apart from the insert at the bottom, so it runs
 * under vitest (src/lib/photoAi/aiLog.test.ts) and can be copied into any other
 * edge function as it stands.
 *
 * NEVER put guest words, names or picture data in `meta`: this table is for
 * size, time, cost and outcome only.
 */

export type AiFeature =
  | 'photo_check' | 'caption' | 'trip_story'
  | 'challenge_check' | 'find_place' | 'event_designer' | 'image' | 'model_3d' | 'analytics_agent';

/** US dollars per million tokens. A model that is not here logs cost null, never 0. */
export const MODEL_PRICES: Readonly<Record<string, { input: number; output: number }>> = {
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
};

export interface TokenUsage {
  input: number | null;
  output: number | null;
  /** Thinking tokens: billed as output, counted apart by Gemini. */
  thought: number | null;
}

export const NO_USAGE: TokenUsage = { input: null, output: null, thought: null };

function count(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}

/** The token counts of a Gemini `generateContent` answer. */
export function geminiUsage(body: unknown): TokenUsage {
  const u = (body as { usageMetadata?: Record<string, unknown> } | null)?.usageMetadata;
  if (!u) return NO_USAGE;
  return { input: count(u.promptTokenCount), output: count(u.candidatesTokenCount), thought: count(u.thoughtsTokenCount) };
}

/** Dollars for one call, or null when the model or its token counts are unknown. */
export function costUsd(model: string, usage: TokenUsage): number | null {
  const price = Object.hasOwn(MODEL_PRICES, model) ? MODEL_PRICES[model] : undefined;
  if (!price || usage.input === null) return null;
  const out = (usage.output ?? 0) + (usage.thought ?? 0);
  return Math.round(usage.input * price.input + out * price.output) / 1_000_000;
}

export interface AiCall {
  feature: AiFeature;
  model: string;
  ok: boolean;
  /** Short and machine-like: 'timeout', 'http_429', 'bad_json'. */
  errorCode?: string | null;
  eventSlug?: string | null;
  orgId?: string | null;
  provider?: string;
  latencyMs?: number | null;
  usage?: TokenUsage;
  meta?: Record<string, string | number | boolean | null>;
}

export function aiCallRow(call: AiCall): Record<string, unknown> {
  const usage = call.usage ?? NO_USAGE;
  const meta = call.meta && JSON.stringify(call.meta).length <= 1500 ? call.meta : null;
  return {
    feature: call.feature,
    event_id: call.eventSlug ?? null,
    org_id: call.orgId ?? null,
    provider: call.provider ?? 'google',
    model: call.model.slice(0, 80),
    ok: call.ok,
    error_code: call.ok ? null : (call.errorCode ?? 'unknown').slice(0, 60),
    latency_ms: call.latencyMs == null ? null : Math.round(call.latencyMs),
    input_tokens: usage.input,
    output_tokens: usage.output,
    thought_tokens: usage.thought,
    cost_usd: costUsd(call.model, usage),
    meta,
  };
}

interface InsertClient {
  from(table: string): { insert(row: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }> };
}

/** Writes the row. Resolves whatever happens: a log must never fail the work it describes. */
export async function logAiCall(client: unknown, call: AiCall): Promise<void> {
  try {
    const { error } = await (client as InsertClient).from('ai_calls').insert(aiCallRow(call));
    if (error) console.warn('[ai_calls] insert failed', error.message);
  } catch (e) {
    console.warn('[ai_calls] insert failed', e);
  }
}
