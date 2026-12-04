/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Live "ends in 36d 4h 12m" for a time-boxed deal. Ticks once a minute (the
 * smallest unit shown), and returns null once the deal is over so the caller
 * drops the countdown rather than showing zeros. The maths is the pure, tested
 * plans.ts saleCountdown().
 */
import { useEffect, useState } from 'react';
import { saleCountdown } from '../../lib/plans';

export function formatCountdown(c: { days: number; hours: number; minutes: number }): string {
  return c.days > 0 ? `${c.days}d ${c.hours}h ${c.minutes}m` : `${c.hours}h ${c.minutes}m`;
}

export function useSaleCountdown(endsAtIso: string | null | undefined): string | null {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (endsAtIso == null) return;
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, [endsAtIso]);
  if (endsAtIso == null) return null;
  const c = saleCountdown(now, new Date(endsAtIso));
  return c === null ? null : formatCountdown(c);
}
