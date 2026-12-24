import { describe, expect, it, vi } from 'vitest';
import { NO_USAGE, aiCallRow, costUsd, geminiUsage, logAiCall } from '../../../supabase/functions/photo-ai/aiLog.ts';

describe('ai_calls row', () => {
  it('reads Gemini token counts and prices thinking as output', () => {
    const usage = geminiUsage({ usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 100 } });
    expect(usage).toEqual({ input: 1000, output: 200, thought: 100 });
    // 1000 * 0.30 + 300 * 2.50 = 1050 per million
    expect(costUsd('gemini-3.5-flash-lite', usage)).toBe(0.00105);
  });

  it('says null, never 0, for a model or usage it does not know', () => {
    expect(costUsd('some-model', { input: 10, output: 10, thought: 0 })).toBeNull();
    expect(costUsd('toString', { input: 10, output: 10, thought: 0 })).toBeNull();
    expect(costUsd('gemini-3.5-flash-lite', NO_USAGE)).toBeNull();
    expect(geminiUsage(null)).toEqual(NO_USAGE);
  });

  it('keeps an error code only on a failed call and drops oversized meta', () => {
    expect(aiCallRow({ feature: 'caption', model: 'm', ok: true, errorCode: 'x' }).error_code).toBeNull();
    expect(aiCallRow({ feature: 'caption', model: 'm', ok: false }).error_code).toBe('unknown');
    expect(aiCallRow({ feature: 'caption', model: 'm', ok: true, meta: { a: 'x'.repeat(2000) } }).meta).toBeNull();
    expect(aiCallRow({ feature: 'caption', model: 'm', ok: true, latencyMs: 0 }).latency_ms).toBe(0);
  });

  it('never throws when the log cannot be written', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await logAiCall({ from: () => { throw new Error('down'); } }, { feature: 'caption', model: 'm', ok: true });
    await logAiCall({ from: () => ({ insert: async () => ({ error: { message: 'no table' } }) }) }, { feature: 'caption', model: 'm', ok: true });
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
