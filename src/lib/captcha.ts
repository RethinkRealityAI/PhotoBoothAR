/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The robot check on sign-up, sign-in, password reset and "send it again"
 * (Cloudflare Turnstile). lib/auth.ts asks for a token before each of those
 * calls, so every page is covered and no page knows about it. Supabase checks
 * the token on its server; a script that skips this page is refused there.
 *
 * Most people see nothing. When Cloudflare wants a tap, a small card opens over
 * the page. Off (no token, no script) until VITE_TURNSTILE_SITE_KEY is set.
 *
 * Google sign-in needs no token, and the guest booth never uses any of this.
 */
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** How long to wait when Cloudflare says nothing at all (blocked, offline). */
export const QUIET_TIMEOUT_MS = 12_000;

export const CAPTCHA_MESSAGE =
  'We couldn’t check that you’re a person. Turn off any ad blocker for this page, refresh, and try again.';

interface RenderOptions {
  sitekey: string;
  action?: string;
  theme?: 'auto' | 'light' | 'dark';
  appearance?: 'always' | 'execute' | 'interaction-only';
  retry?: 'auto' | 'never';
  callback?: (token: string) => void;
  'error-callback'?: (code?: string) => boolean | void;
  'timeout-callback'?: () => void;
  'before-interactive-callback'?: () => void;
  'after-interactive-callback'?: () => void;
}
export interface Turnstile {
  render: (el: HTMLElement, options: RenderOptions) => string | null | undefined;
  remove: (id: string) => void;
}

/** What the check draws on. The page in the app, a stand-in in tests. */
export interface CaptchaStage {
  load: () => Promise<Turnstile>;
  /** A holder for the widget; `ask` shows it, because a tap is needed. */
  open: () => { el: HTMLElement; ask: () => void; close: () => void };
}

/**
 * One token, or undefined when the check could not run. Never rejects: without
 * a token Supabase refuses the call and friendlyCaptchaError says why.
 */
export async function solve(siteKey: string, action: string, stage: CaptchaStage, quietMs = QUIET_TIMEOUT_MS): Promise<string | undefined> {
  let api: Turnstile;
  try {
    api = await stage.load();
  } catch {
    return undefined;
  }
  const view = stage.open();
  return new Promise((resolve) => {
    let id: string | null | undefined;
    let done = false;
    const finish = (token?: string) => {
      if (done) return;
      done = true;
      clearTimeout(quiet);
      if (typeof id === 'string') {
        try { api.remove(id); } catch { /* already gone */ }
      }
      view.close();
      resolve(token);
    };
    const quiet = setTimeout(() => finish(), quietMs);
    try {
      id = api.render(view.el, {
        sitekey: siteKey,
        action,
        theme: 'dark',
        appearance: 'interaction-only',
        retry: 'never',
        callback: (token) => finish(token),
        'error-callback': () => { finish(); return true; },
        'timeout-callback': () => finish(),
        // A person is reading and tapping now: no clock of ours runs.
        'before-interactive-callback': () => { clearTimeout(quiet); view.ask(); },
      });
    } catch {
      finish();
    }
  });
}

let script: Promise<Turnstile> | null = null;
function loadScript(): Promise<Turnstile> {
  const ready = () => (window as unknown as { turnstile?: Turnstile }).turnstile;
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const have = ready();
    if (have) { resolve(have); return; }
    const s = document.createElement('script');
    const late = setTimeout(() => s.onerror?.(new Event('error')), QUIET_TIMEOUT_MS);
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => {
      clearTimeout(late);
      const t = ready();
      if (t) resolve(t); else reject(new Error('turnstile_missing'));
    };
    s.onerror = () => { clearTimeout(late); s.remove(); reject(new Error('turnstile_unreachable')); };
    document.head.appendChild(s);
  }).catch((e) => { script = null; throw e; }); // the next try loads it again
  return script;
}

function openOnPage() {
  const shade = document.createElement('div');
  shade.setAttribute('role', 'dialog');
  shade.setAttribute('aria-modal', 'true');
  shade.setAttribute('aria-label', 'Quick check');
  const hidden = 'position:fixed;left:0;bottom:0;width:0;height:0;overflow:hidden;';
  shade.style.cssText = hidden;
  const card = document.createElement('div');
  card.style.cssText = 'display:grid;gap:14px;justify-items:center;padding:24px;border-radius:24px;background:#1b1a4a;color:#fff;'
    + 'font:500 15px/1.4 Geist,system-ui,sans-serif;text-align:center;max-width:calc(100vw - 32px);box-shadow:0 24px 90px rgba(0,0,0,.6)';
  const words = document.createElement('p');
  words.style.margin = '0';
  words.textContent = 'One quick check that you’re a person.';
  const el = document.createElement('div');
  el.style.minWidth = '300px';
  card.append(words, el);
  shade.append(card);
  document.body.append(shade);
  let before: Element | null = null;
  return {
    el,
    ask: () => {
      before = document.activeElement;
      shade.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(8,8,30,.72);';
    },
    close: () => {
      shade.remove();
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    },
  };
}

/** A token for one auth call. Undefined while the check is not set up. */
export function captchaToken(action: string): Promise<string | undefined> {
  const key = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim();
  if (!key) return Promise.resolve(undefined);
  return solve(key, action, { load: loadScript, open: openOnPage });
}

/**
 * Supabase's own words for a refused check ("captcha protection: request
 * disallowed (no captcha_token found)") reach the form as they are. Say what
 * the person can do instead.
 */
export function friendlyCaptchaError<T extends { error: unknown }>(res: T): T {
  const e = res.error as { code?: unknown; message?: unknown } | null;
  if (e && (e.code === 'captcha_failed' || /captcha/i.test(String(e.message ?? '')))) {
    e.message = CAPTCHA_MESSAGE;
  }
  return res;
}
