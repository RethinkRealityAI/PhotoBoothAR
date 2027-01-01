/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Thin wrappers over supabase.auth for the platform (host signup/login),
 * plus a `useSession()` hook that stays subscribed to auth state changes.
 *
 * Call these, never supabase.auth directly: the ones that take an email carry
 * the robot check (lib/captcha.ts), and Supabase refuses them without it.
 */
import { useEffect, useState } from 'react';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { invalidateProSubscriptionCache } from './host';
import { authRedirectUrl } from './authRedirect';
import { track } from './telemetry';
import { hostSignedUp } from './funnelEvents';
import { captchaToken, friendlyCaptchaError } from './captcha';

/**
 * Where confirmed / OAuth-redirected users land after auth completes.
 * Always https://beamwall.app outside local dev (see authRedirect.ts).
 */
const HOST_REDIRECT = () => authRedirectUrl('/host', window.location);

/**
 * Email + password signup. `displayName` is stored in user metadata; the
 * `handle_new_user` DB trigger copies it into public.profiles.
 * With Supabase's default email confirmation on, the returned session is null
 * until the user clicks the confirmation link.
 */
export async function signUpWithEmail(email: string, password: string, displayName: string, promoCode?: string) {
  const code = promoCode?.trim();
  const res = await supabase.auth.signUp({
    email,
    password,
    options: {
      // promo_code rides in user metadata → handle_new_user copies it to the
      // profile → handle_new_org redeems it when the org is created.
      data: { display_name: displayName, ...(code ? { promo_code: code } : {}) },
      emailRedirectTo: HOST_REDIRECT(),
      captchaToken: await captchaToken('signup'),
    },
  });
  friendlyCaptchaError(res);
  // Funnel: the method only — never the address or name.
  if (res.error === null) track(...hostSignedUp('email'));
  return res;
}

/**
 * Re-send the signup confirmation email.
 *
 * There was no resend anywhere in the app, so an account that was created but
 * never confirmed had no in-app way forward: signing up again is answered by
 * Supabase's anti-enumeration path, and signing in returns "Email not
 * confirmed". Supabase only resends when an initial signup request actually
 * exists, and its response is enumeration-safe, so this is callable from the
 * unauthenticated screens.
 */
export async function resendConfirmation(email: string) {
  return friendlyCaptchaError(await supabase.auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: HOST_REDIRECT(), captchaToken: await captchaToken('resend') },
  }));
}

/** Email + password sign-in. */
export async function signInWithEmail(email: string, password: string) {
  return friendlyCaptchaError(await supabase.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken: await captchaToken('signin') },
  }));
}

/** Google OAuth — navigates away to the provider, then back to /host. */
export function signInWithGoogle() {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: HOST_REDIRECT() },
  });
}

/**
 * Sign out of the current session.
 *
 * Clears the Pro-subscription cache on the way out. That cache is a
 * module-level Map keyed by event uuid (src/lib/host.ts), so without this it
 * outlives the session that populated it: on a shared browser the next person
 * to sign in inherits the previous viewer's Pro answer for any event already
 * looked up, until a full page reload. Pro drives an entitlement floor — the
 * watermark among them — so a stale `true` grants a non-member paid output.
 */
export function signOut() {
  invalidateProSubscriptionCache();
  return supabase.auth.signOut();
}

/**
 * Send a password-reset email. The link returns the user to /reset-password
 * with a short-lived recovery session (implicit flow, detectSessionInUrl),
 * where they set a new password via `updatePassword`.
 */
export async function sendPasswordReset(email: string) {
  return friendlyCaptchaError(await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: authRedirectUrl('/reset-password', window.location),
    captchaToken: await captchaToken('reset'),
  }));
}

/** Set a new password for the currently-authenticated (or recovery) session. */
export function updatePassword(password: string) {
  return supabase.auth.updateUser({ password });
}

/** Current session, or null when signed out. */
export async function getSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

/**
 * Subscribe to auth state changes. Returns an unsubscribe function.
 */
export function onAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void,
): () => void {
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

/**
 * React hook: the live Supabase session. `loading` is true only until the
 * initial session fetch resolves; afterwards `session` tracks auth changes.
 */
export function useSession(): { session: Session | null; loading: boolean } {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    getSession().then((s) => {
      if (active) {
        setSession(s);
        setLoading(false);
      }
    });
    const unsubscribe = onAuthStateChange((_event, s) => {
      if (active) {
        setSession(s);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { session, loading };
}
