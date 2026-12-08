/**
 * How an event page keeps the host's branding overrides current.
 *
 * Supabase Realtime counts SOCKETS, not channels, against the plan's
 * concurrent-connection cap (500 on Pro with the spend cap on), and
 * realtime-js closes the socket once a page holds no channels. A guest phone
 * on the booth used to keep a socket open for one reason only: to hear a
 * branding edit that almost never happens mid-party. On a busy night that is
 * one connection per guest.
 *
 *  - 'live'      → postgres_changes subscription, as before. The projected
 *                  wall (a host fixing a typo on the big screen must see it
 *                  land), host studio previews, and legacy builds (unchanged).
 *  - 'on-return' → read once, then read again when the tab comes back into
 *                  view (at most every REFRESH_MIN_MS). 52% of booth sessions
 *                  background mid-visit (Dec 2026 PostHog), so a guest picks
 *                  up an edit the next time they look at the page.
 */
export type BrandingSync = 'live' | 'on-return';

export const BRANDING_REFRESH_MIN_MS = 30_000;

export function brandingSyncMode(o: {
  source: 'code' | 'db';
  /** EventProvider was given an explicit slug: a host studio preview. */
  hostPreview: boolean;
  pathname: string;
}): BrandingSync {
  if (o.source !== 'db' || o.hostPreview) return 'live';
  return /\/wall\/?$/.test(o.pathname) ? 'live' : 'on-return';
}

/** True when a visible tab should re-read branding now. */
export function shouldRefreshBranding(lastReadAt: number | null, now: number): boolean {
  return lastReadAt === null || now - lastReadAt >= BRANDING_REFRESH_MIN_MS;
}
