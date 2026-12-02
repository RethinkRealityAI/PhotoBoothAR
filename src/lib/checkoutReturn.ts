/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Stripe's return to the host app. Checkout sends the host back to the page
 * they started from with `?checkout=success|cancelled` (UpgradeModal and
 * Billing pass the current URL as `returnUrl`). Three pages read it: Billing,
 * the events list and the event studio. They used to parse it three times,
 * with three slightly different toasts; this is the one reading of it.
 *
 * Pure: no React, no router, no supabase.
 */

export type CheckoutOutcome = 'success' | 'cancelled';

/** Which page the host returned to: it decides what the copy can promise. */
export type CheckoutScope = 'billing' | 'events' | 'event';

/**
 * The outcome in the query string, plus the params without it (to write back
 * with `replace`, so a refresh does not announce it again). null when there
 * is nothing to announce: no param, or a value Stripe does not send. The
 * input is never mutated.
 */
export function readCheckoutReturn(params: URLSearchParams): { outcome: CheckoutOutcome; rest: URLSearchParams } | null {
  const raw = params.get('checkout');
  if (raw !== 'success' && raw !== 'cancelled') return null;
  const rest = new URLSearchParams(params);
  rest.delete('checkout');
  return { outcome: raw, rest };
}

/**
 * The sentence a screen reader hears. These are the toasts the three pages
 * showed before the celebration replaced them, kept word for word.
 */
export function checkoutAnnouncement(outcome: CheckoutOutcome, scope: CheckoutScope): string {
  if (outcome === 'cancelled') return 'Checkout cancelled — nothing was charged.';
  if (scope === 'billing') return 'Payment received — your plan and credits update within a minute of Stripe confirming. Refresh if you don’t see them yet.';
  if (scope === 'event') return 'Payment received — your plan updates within a minute of Stripe confirming.';
  return 'Payment received — your plan and credits update within a minute of Stripe confirming.';
}

export interface CheckoutCopy {
  /** Beamy's bubble. */
  line: string;
  title: string;
  body: string;
}

/**
 * What the celebration card says. Honest about timing: Stripe's redirect
 * means the payment went through, but the plan and credits only change when
 * its webhook lands, so the card never says they are already active.
 */
export function checkoutCopy(outcome: CheckoutOutcome, scope: CheckoutScope): CheckoutCopy {
  if (outcome === 'cancelled') {
    return {
      line: 'No worries at all.',
      title: 'Checkout cancelled',
      body: 'Nothing was charged. Your plan is just as it was, and you can upgrade any time.',
    };
  }
  const what = scope === 'event' ? 'Your new plan shows' : 'Your plan and credits show';
  return {
    line: 'Thank you so much!',
    title: 'Payment received',
    body: `${what} up within about a minute, once Stripe confirms. Refresh if you don’t see ${scope === 'event' ? 'it' : 'them'} yet.`,
  };
}
