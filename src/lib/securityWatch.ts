/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The security watch as /admin shows it (migration 073). Pure, unit tested.
 * The words live with the edge function that emails them.
 */
import { alertCopy } from '../../supabase/functions/security-watch/alerts';

export { alertCopy, alertEmail, alertPath, ALERT_COPY } from '../../supabase/functions/security-watch/alerts';

export interface SecurityReading { kind: string; reading: number; limit: number }
export interface SecurityAlert extends SecurityReading {
  id: string; createdAt: string; emailedAt: string | null; emailError: string | null;
}
export interface SecurityStatus {
  on: boolean; lastRun: string | null; readings: SecurityReading[]; alerts: SecurityAlert[];
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function reading(v: unknown): SecurityReading | null {
  const o = obj(v);
  const kind = str(o.kind);
  const r = Number(o.reading ?? NaN);
  const l = Number(o.limit ?? NaN);
  return kind !== null && Number.isFinite(r) && Number.isFinite(l) ? { kind, reading: r, limit: l } : null;
}

/** security_status()'s answer, or null when it is not one. */
export function readSecurityStatus(raw: unknown): SecurityStatus | null {
  const o = obj(raw);
  if (!Array.isArray(o.readings)) return null;
  return {
    on: o.on === true,
    lastRun: str(o.lastRun),
    readings: o.readings.map(reading).filter((r) => r !== null),
    alerts: (Array.isArray(o.alerts) ? o.alerts : []).flatMap((a) => {
      const r = reading(a);
      const id = str(obj(a).id);
      const createdAt = str(obj(a).created_at);
      return r && id && createdAt
        ? [{ ...r, id, createdAt, emailedAt: str(obj(a).emailed_at), emailError: str(obj(a).email_error) }]
        : [];
    }),
  };
}

/** It looks every five minutes; three missed looks means it has stopped. */
export const STALE_MS = 16 * 60 * 1000;

export type WatchState = 'off' | 'stopped' | 'alert' | 'calm';

export function watchState(s: SecurityStatus, now: number): WatchState {
  if (!s.on) return 'off';
  const last = s.lastRun === null ? NaN : Date.parse(s.lastRun);
  if (!(now - last < STALE_MS)) return 'stopped';
  return s.readings.some((r) => r.reading >= r.limit) ? 'alert' : 'calm';
}

export function watchHeadline(s: SecurityStatus, now: number): string {
  switch (watchState(s, now)) {
    case 'off': return 'The watch is off. Nobody is told when something looks wrong.';
    case 'stopped': return 'The watch has stopped looking. Check the security-watch job in Supabase.';
    case 'alert': {
      const over = s.readings.filter((r) => r.reading >= r.limit).map((r) => alertCopy(r.kind).label.toLowerCase());
      return `Above its limit right now: ${over.join(', ')}.`;
    }
    case 'calm': return 'Nothing unusual in the last hour.';
  }
}

/** What became of an alert's email, in the admin's words. */
export function emailLine(a: SecurityAlert): string {
  if (a.emailedAt !== null) return 'Emailed';
  return a.emailError === null ? 'Email on its way' : `Email failed (${a.emailError}), trying again`;
}

/** Closest to its limit first. */
export function byPressure(rs: readonly SecurityReading[]): SecurityReading[] {
  const share = (r: SecurityReading) => (r.limit > 0 ? r.reading / r.limit : 1);
  return [...rs].sort((a, b) => share(b) - share(a));
}
