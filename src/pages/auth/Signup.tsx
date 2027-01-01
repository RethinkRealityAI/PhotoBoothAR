/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Platform signup page. On success shows a "check your email" state
 * (Supabase default email confirmation); confirmed users land at /host.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { signUpWithEmail, signInWithGoogle, resendConfirmation } from '../../lib/auth';
import { safeLocalStorage } from '../../lib/guestFlow';
import { usePageTitle } from '../../lib/usePageTitle';
import AuthShell from './AuthShell';
import PasswordInput from './PasswordInput';
import { authHref, clearKeepIntent, readKeepParam, setKeepIntent } from '../../lib/keepPhotos';
import { holdEvent } from '../../lib/keepPhotosClient';

const inputClass =
  'w-full rounded-xl bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-brand-fg ' +
  'placeholder:text-brand-muted/40 outline-none transition focus:border-[color:var(--color-accent)]/60 ' +
  'focus:bg-white/[0.06]';

export default function Signup() {
  usePageTitle('Create your account — Beamwall');
  const navigate = useNavigate();
  /** A guest keeping their photos (`?keep=<event>`), not a host. */
  const keepSlug = readKeepParam(useLocation().search);
  const keeping = keepSlug !== null;
  const loginHref = authHref('/login', keepSlug);
  // See Login: nobody else's unfinished "Keep in my account" comes along.
  useEffect(() => { if (keepSlug === null) clearKeepIntent(safeLocalStorage()); }, [keepSlug]);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [promoCode, setPromoCode] = useState('');
  /** Most hosts have no code, so the field waits behind a small text button. */
  const [showPromo, setShowPromo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [googleLoading, setGoogleLoading] = useState(false);

  /** Same handler as Login: Supabase OAuth creates the account on first use,
   *  so "Continue with Google" is a signup path too. */
  async function handleGoogle() {
    if (googleLoading) return;
    setError(null);
    setGoogleLoading(true);
    // Google comes back to /host, which reads this to go on to /photos.
    if (keepSlug !== null) setKeepIntent(safeLocalStorage(), keepSlug, Date.now());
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const guest = keepSlug === null ? undefined : { code: await holdEvent(keepSlug) };
      const { data, error: err } = await signUpWithEmail(email.trim(), password, displayName.trim(), promoCode, guest);
      if (err) {
        setError(err.message);
        return;
      }
      // Supabase's anti-enumeration behavior: signing up again with an email
      // that already has a CONFIRMED account returns 200/no error but an
      // obfuscated user object with an empty `identities` array, and sends
      // no email. A populated `identities` array means a real new signup.
      if (data.user && data.user.identities?.length === 0) {
        setAlreadyRegistered(true);
      } else if (keeping && data.session) {
        navigate('/photos', { replace: true }); // no confirmation needed
      } else {
        setSubmitted(true);
      }
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  /** Same three-state resend as Login: confirmation emails go missing, and
   *  the "check your email" screen was previously a dead end when they did. */
  async function handleResend() {
    setResendState('sending');
    const { error: err } = await resendConfirmation(email.trim());
    setResendState(err ? 'error' : 'sent');
  }

  // AuthShell scrolls and centres with my-auto (never items-center), so a
  // card taller than the viewport keeps its top in reach.
  return (
    <AuthShell page={keeping ? 'keep' : 'signup'} moment={submitted ? 'signupSent' : null}>
      <div className="w-full animate-rise-in">
        <div className="glass-strong rounded-3xl px-6 py-7 sm:px-8 sm:py-10 shadow-[0_24px_90px_rgba(0,0,0,0.6)]">
          <Link
            to="/"
            className="block text-center font-serif text-4xl font-semibold tracking-wide text-foil-static"
          >
            Beamwall
          </Link>

          {alreadyRegistered ? (
            <div className="mt-8 text-center">
              <p className="font-label uppercase tracking-luxe text-[10px] text-accent">
                Already have an account
              </p>
              <h2 className="mt-3 font-serif text-2xl text-brand-fg">
                That email&rsquo;s already confirmed
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-brand-muted/80">
                <span className="text-brand-fg">{email.trim()}</span> already has an account —
                we didn&rsquo;t send a new email. Sign in below, or reset your password if you
                don&rsquo;t remember it.
              </p>
              {/* Standalone stacked actions — each carries its own 44px tap
                  height rather than sitting at its 16px line box. */}
              <div className="mt-6 flex flex-col items-center gap-1 text-sm">
                <Link
                  to={loginHref}
                  className="inline-flex min-h-11 items-center px-3 text-accent underline-offset-4 hover:underline"
                >
                  Sign in
                </Link>
                <Link
                  to="/forgot-password"
                  className="inline-flex min-h-11 items-center px-3 text-brand-muted/60 underline-offset-4 hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
            </div>
          ) : submitted ? (
            <div className="mt-8 text-center">
              <p className="font-label uppercase tracking-luxe text-[10px] text-accent">
                One last step
              </p>
              <h2 className="mt-3 font-serif text-2xl text-brand-fg">Check your email</h2>
              <p className="mt-3 text-sm leading-relaxed text-brand-muted/80">
                We sent a confirmation link to{' '}
                <span className="text-brand-fg">{email.trim()}</span>. Click it to activate your{' '}
                {keeping
                  ? <>account, and your photos will be waiting there.</>
                  : <>account — once confirmed, you&rsquo;ll go straight to your events.</>}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-brand-muted/80">
                Not there after a minute? Check spam or promotions — it comes from Beamwall.
              </p>
              {promoCode.trim() !== '' && (
                <p className="mt-3 text-sm leading-relaxed text-brand-muted/80">
                  Promo code <span className="text-accent">{promoCode.trim()}</span> will be
                  applied when you create your first event.
                </p>
              )}
              <div className="mt-6 rounded-xl bg-white/[0.04] px-4 py-3">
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
              <p className="mt-6 text-sm text-brand-muted/60">
                Already confirmed?{' '}
                <Link to={loginHref} className="text-accent underline-offset-4 hover:underline">
                  Sign in
                </Link>
              </p>
            </div>
          ) : (
            <>
              {/* The page had no h1; its first heading was an h2. The wording
                  also matches the CTA that brings people here — this action was
                  called four different things across the funnel. */}
              <h1 className="mt-2 text-center font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">
                {keeping ? 'Keep your photos' : 'Create your event'}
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
                    Your name
                  </span>
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rivera"
                    className={inputClass}
                  />
                </label>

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
                    minLength={8}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={inputClass}
                  />
                  {/* Same requirement ResetPassword enforces (MIN_LENGTH 8) —
                      stated up front instead of discovered on submit. */}
                  <span
                    className={`font-sans text-[10px] ${
                      password.length > 0 && password.length < 8 ? 'text-amber-300/90' : 'text-brand-muted/40'
                    }`}
                  >
                    Use at least 8 characters.
                  </span>
                </label>

                {keeping ? null : showPromo ? (
                  <label className="flex flex-col gap-1.5">
                    <span className="font-label uppercase tracking-luxe text-[11px] text-brand-muted/70">
                      Promo code <span className="text-brand-muted/40">(optional)</span>
                    </span>
                    <input
                      type="text"
                      autoFocus
                      autoComplete="off"
                      maxLength={40}
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value)}
                      placeholder="Have a code? Enter it for bonus credits"
                      className={inputClass}
                    />
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowPromo(true)}
                    aria-expanded={false}
                    className="-my-1 inline-flex min-h-11 items-center self-start text-sm text-brand-muted/70 underline-offset-4 hover:text-brand-fg hover:underline"
                  >
                    Have a code?
                  </button>
                )}

                {error && (
                  <p role="alert" className="text-sm text-red-400">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-1 w-full rounded-full bg-foil px-6 py-3.5 font-label uppercase tracking-luxe text-[11px] font-bold text-white glow-accent transition active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Creating account…' : 'Create account'}
                </button>
              </form>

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

              <p className="mt-5 text-center text-sm text-brand-muted/70">
                Already have an account?{' '}
                <Link to={loginHref} className="text-accent underline-offset-4 hover:underline">
                  Sign in
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </AuthShell>
  );
}
