import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAPTCHA_MESSAGE, captchaToken, friendlyCaptchaError, solve, type CaptchaStage, type Turnstile } from './captcha';

type Opts = Parameters<Turnstile['render']>[1];
function stage(onRender: (o: Opts) => void) {
  const seen = { asked: 0, closed: 0, removed: 0 };
  const s: CaptchaStage = {
    load: async () => ({
      render: (_el, o) => { queueMicrotask(() => onRender(o)); return 'w1'; },
      remove: () => { seen.removed += 1; },
    }),
    open: () => ({ el: {} as HTMLElement, ask: () => { seen.asked += 1; }, close: () => { seen.closed += 1; } }),
  };
  return { s, seen };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('the robot check', () => {
  it('does nothing until a site key is set', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    await expect(captchaToken('signin')).resolves.toBeUndefined();
  });
  it('hands over the token without showing anything, and cleans up once', async () => {
    const { s, seen } = stage((o) => { o.callback?.('tok'); o.callback?.('again'); });
    await expect(solve('k', 'signin', s)).resolves.toBe('tok');
    expect(seen).toEqual({ asked: 0, closed: 1, removed: 1 });
  });
  it('gives up, without an error, when it is refused or blocked', async () => {
    const { s, seen } = stage((o) => o['error-callback']?.('300010'));
    await expect(solve('k', 'signin', s)).resolves.toBeUndefined();
    expect(seen.closed).toBe(1);
    await expect(solve('k', 'signin', { ...s, load: () => Promise.reject(new Error('blocked')) })).resolves.toBeUndefined();
  });
  it('stops waiting when nothing answers, but never while a person is tapping', async () => {
    vi.useFakeTimers();
    const quiet = solve('k', 'signin', stage(() => {}).s, 1000);
    await vi.advanceTimersByTimeAsync(1001);
    await expect(quiet).resolves.toBeUndefined();

    let opts: Opts | undefined;
    const { s, seen } = stage((o) => { opts = o; o['before-interactive-callback']?.(); });
    const slow = solve('k', 'signin', s, 1000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(seen).toMatchObject({ asked: 1, closed: 0 });
    opts?.callback?.('tok');
    await expect(slow).resolves.toBe('tok');
  });
  it('says what to do when Supabase refuses the check, and leaves other errors alone', () => {
    const refused = friendlyCaptchaError({ error: { code: 'captcha_failed', message: 'captcha protection: request disallowed' } });
    expect(refused.error.message).toBe(CAPTCHA_MESSAGE);
    expect(friendlyCaptchaError({ error: { message: 'Invalid login credentials' } }).error.message).toBe('Invalid login credentials');
    expect(friendlyCaptchaError({ error: null }).error).toBeNull();
  });
  it('is asked for by every auth call Supabase checks', () => {
    const auth = readFileSync('src/lib/auth.ts', 'utf8');
    const calls = auth.match(/supabase\.auth\.(signUp|resend|signInWithPassword|resetPasswordForEmail|signInWithOtp)\(/g) ?? [];
    expect(calls).toHaveLength(4);
    expect(auth.match(/captchaToken: await captchaToken\(/g)).toHaveLength(calls.length);
  });
});
