/**
 * Pure readers for Stripe webhook payloads, shared contract with
 * supabase/functions/stripe-webhook/index.ts (Deno cannot import src/, so the
 * function MIRRORS these three functions byte-for-byte in behaviour and this
 * file's test is the contract both halves are written against — the same
 * idiom as postDelete.ts / mediaUrl.ts).
 *
 * Why they exist (Dec 2026 audit): a NEW live Stripe webhook endpoint takes
 * the account's latest API version, and since 2025-03-31 ("basil") an
 * invoice no longer carries `subscription` at the top level — it lives at
 * `invoice.parent.subscription_details.subscription`. Reading only the old
 * field would silently skip every Plus renewal credit grant.
 */

/** The subscription id an invoice belongs to, from either API shape. */
export function invoiceSubscriptionId(invoice: Record<string, unknown>): string | null {
  const legacy = invoice.subscription;
  if (typeof legacy === 'string' && legacy) return legacy;
  if (legacy && typeof legacy === 'object' && typeof (legacy as { id?: unknown }).id === 'string') {
    return (legacy as { id: string }).id;
  }
  const parent = invoice.parent as { subscription_details?: { subscription?: unknown } } | null | undefined;
  const nested = parent?.subscription_details?.subscription;
  if (typeof nested === 'string' && nested) return nested;
  if (nested && typeof nested === 'object' && typeof (nested as { id?: unknown }).id === 'string') {
    return (nested as { id: string }).id;
  }
  return null;
}

/**
 * Should a checkout session grant what was bought now?
 * 'unpaid' = a delayed payment method (bank debit etc.) whose money has not
 * arrived; Stripe sends `checkout.session.async_payment_succeeded` when it
 * does. 'paid' and 'no_payment_required' (100% promo) grant. Anything missing
 * or unknown grants too, matching the behaviour before this check existed.
 */
export function checkoutShouldGrant(session: Record<string, unknown>): boolean {
  return session.payment_status !== 'unpaid';
}

/**
 * orders.status after `charge.dispute.closed`: a won dispute returns the order
 * to 'paid'; a lost one means the money went back, so 'refunded'. Any other
 * status (e.g. 'warning_closed') leaves the row as it is (null).
 */
export function disputeClosedOrderStatus(dispute: Record<string, unknown>): 'paid' | 'refunded' | null {
  if (dispute.status === 'won') return 'paid';
  if (dispute.status === 'lost') return 'refunded';
  return null;
}

/**
 * Does this event belong to the mode of the configured secret key?
 * A test-mode event reaching a live deployment (or the reverse) is ignored.
 * Unknown either side → true (never drop an event on missing information).
 */
export function eventMatchesKeyMode(event: Record<string, unknown>, secretKey: string | undefined | null): boolean {
  if (typeof event.livemode !== 'boolean' || !secretKey) return true;
  const keyLive = secretKey.startsWith('sk_live_') || secretKey.startsWith('rk_live_');
  const keyTest = secretKey.startsWith('sk_test_') || secretKey.startsWith('rk_test_');
  if (!keyLive && !keyTest) return true;
  return event.livemode === keyLive;
}
