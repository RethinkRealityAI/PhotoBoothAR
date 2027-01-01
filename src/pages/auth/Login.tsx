/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Platform sign-in page. Neutral premium look (dark, centered glass card,
 * accent-gradient "Beamwall" wordmark) — this is the platform, not an event.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { signInWithEmail, signInWithGoogle, resendConfirmation } from '../../lib/auth';
import { usePageTitle } from '../../lib/usePageTitle';
import AuthShell from './AuthShell';
import PasswordInput from './PasswordInput';
import { safeLocalStorage } from '../../lib/guestFlow';
import { safeReturnPath } from '../../lib/authRedirect';
import { ANY_EVENT, authHref, clearKeepIntent, readKeepParam, setKeepIntent } from '../../lib/keepPhotos';

const inputClass =
  'w-full rounded-xl bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-brand-fg ' +
  'placeholder:text-brand-muted/40 outline-none transition focus:border-[color:var(--color-accent)]/60 ' +
  'focus:bg-white/[0.06]';

export default function Login() {
  usePageTitle('Sign in — Beamwall');
  const navigate = useNavigate();
  // A signed-out deep link (a setup step, billing) bounced here with its path
  // in router state; go back there, not to the dashboard.
  const location = useLocation();
  const from = (location.state as { from?: unknown } | null)?.from;
  /** A guest keeping their photos (`?keep=<event>`), or sent here by /photos. */
  const keepSlug = readKeepParam(location.search);
  const keeping = keepSlug !== null || from === '/photos';
  const returnTo = keeping ? '/photos' : safeReturnPath(from);
  // Someone else's unfinished "Keep in my account" on a shared phone must not
  // carry into this sign-in.
  useEffect(() => { if (keepSlug === null) clearKeepIntent(safeLocalStorage()); }, [keepSlug]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  /** The sign-in failed specifically because the address is unconfirmed. */
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const { error: err } = await signInWithEmail(email.trim(), password);
      if (err) {
        // Raw Supabase strings ("Invalid login credentials", "Email not
        // confirmed") were shown verbatim, naming no recovery step.
        const raw = err.message.toLowerCase();
        if (raw.includes('not confirmed')) {
          setNeedsConfirmation(true);
          setError('This email hasn’t been confirmed yet — check your inbox for the link.');
        } else if (raw.includes('invalid login')) {
          setError('That email and password don’t match. Check them, or use the “Forgot password?” link.');
        } else {
          setError(err.message);
        }
        return;
      }
      navigate(returnTo, { replace: true });
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  /** Offer a resend when the account exists but was never confirmed — there
   *  was previously no in-app way out of that state at all. */
  async function handleResend() {
    setResendState('sending');
    const { error: err } = await resendConfirmation(email.trim());
    setResendState(err ? 'error' : 'sent');
  }

  async function handleGoogle() {
    if (googleLoading) return;
    setError(null);
    setGoogleLoading(true);
    // Google comes back to /host, which reads this to go on to /photos.
    if (keeping) setKeepIntent(safeLocalStorage(), keepSlug ?? ANY_EVENT, Date.now());
    try {
      const { error: err } = await signInWithGoogle();
      if (err) {
        setError(err.message);
        setGoogleLoading(false);
      }
      // On success the browser navigates away to Google — keep the spinner.
    } catch {
      setError('Something went wrong. Please try again.');
      setGoogleLoading(false);
    }
  }

  // AuthShell scrolls and centres with my-auto (never items-center), so a
  // card taller than the viewport keeps its top in reach.
  return (
    <AuthShell page={keeping ? 'keep' : 'signin'}>
      <div className="w-full animate-rise-in">
        <div className="glass-strong rounded-3xl px-6 py-7 sm:px-8 sm:py-10 shadow-[0_24px_90px_rgba(0,0,0,0.6)]">
          <Link
            to="/"
            className="block text-center font-serif text-4xl font-semibold tracking-wide text-foil-static"
          >
            Beamwall
          </Link>
          {/* The page had no h1 at all — no title for a screen reader, and the
              first heading on the page was an h2. */}
          <h1 className="mt-2 text-center font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">
            {keeping ? 'Sign in to your photos' : 'Sign in to your events'}
          </h1>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={googleLoading}
            className="mt-8 w-full rounded-full border border-white/15 bg-white/[0.04] px-6 py-3.5 font-label uppercase tracking-luxe text-[11px] font-semibold text-brand-fg transition hover:bg-white/[0.08] active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {googleLoading ? 'Redirecting…' : 'Continue with Google'}
          </button>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="font-label uppercase tracking-luxe text-[11px] text-brand-muted/50">
              or
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">
                Email
              </span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={inputClass}
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">
                Password
              </span>
              <PasswordInput
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className={inputClass}
              />
            </label>

            {/* Standalone control (not a word inside a sentence), so it carries
                its own 44px tap height instead of its 16px line box. */}
            <Link
              to="/forgot-password"
              className="-mt-2 -mr-2 inline-flex min-h-11 items-center self-end px-2 text-xs text-brand-muted/60 underline-offset-4 transition hover:text-brand-fg hover:underline"
            >
              Forgot password?
            </Link>

            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
            {needsConfirmation && (
              <div className="rounded-xl bg-white/[0.04] px-4 py-3">
                {resendState === 'sent' ? (
                  <p role="status" className="text-sm text-brand-muted/80">
                    Sent — check {email.trim()} for a fresh confirmation link.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={resendState === 'sending'}
                    className="min-h-11 font-label uppercase tracking-luxe text-[10px] text-accent disabled:opacity-60"
                  >
                    {resendState === 'sending' ? 'Sending…' : 'Send me a new confirmation link'}
                  </button>
                )}
                {resendState === 'error' && (
                  <p role="alert" className="mt-1 text-xs text-amber-300/90">
                    That didn’t send. Try again in a moment.
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 w-full rounded-full bg-foil px-6 py-3.5 font-label uppercase tracking-luxe text-[11px] font-bold text-white glow-accent transition active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-brand-muted/70">
            New here?{' '}
            <Link to={keeping ? authHref('/signup', keepSlug ?? ANY_EVENT) : '/signup'} className="text-accent underline-offset-4 hover:underline">
              {keeping ? 'Create a free account' : 'Create your event'}
            </Link>
          </p>

          <p className="mt-4 text-center text-[11px] leading-relaxed text-brand-muted/50">
            By continuing you agree to the{' '}
            <Link to="/terms" className="underline underline-offset-2 hover:text-brand-fg">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link to="/privacy" className="underline underline-offset-2 hover:text-brand-fg">
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </div>
    </AuthShell>
  );
}
