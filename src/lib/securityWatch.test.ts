import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  alertCopy, alertEmail, alertPath, ALERT_COPY, byPressure, emailLine, readSecurityStatus, watchHeadline, watchState,
} from './securityWatch';

const sql = readFileSync('supabase/migrations/073_security_watch.sql', 'utf8');
const readingKinds = [...sql.slice(sql.indexOf('function public.security_readings'), sql.indexOf('function public.security_watch_run')).matchAll(/^ {4}select '([a-z_]+)'/gm)].map((m) => m[1]);

const now = Date.parse('2027-01-01T12:00:00Z');
const raw = (over: Record<string, unknown> = {}) => ({
  on: true, lastRun: '2027-01-01T11:57:00+00:00',
  readings: [{ kind: 'signups', reading: 2, limit: 15 }, { kind: 'errors', reading: 300, limit: 400 }], alerts: [], ...over,
});
const status = (over: Record<string, unknown> = {}) => readSecurityStatus(raw(over))!;

describe('the words and the SQL agree', () => {
  it('has words for every reading the database takes, and no spare ones', () => {
    expect(readingKinds.length).toBeGreaterThan(10);
    expect(Object.keys(ALERT_COPY).sort()).toEqual([...readingKinds, 'test'].sort());
  });
  it('sends every alert to an admin page', () => {
    for (const k of readingKinds) expect(alertPath(k)).toMatch(/^\/admin\/[a-z/-]+$/);
  });
});

describe('the watch on /admin', () => {
  it('is calm, alert, off or stopped', () => {
    expect(watchState(status(), now)).toBe('calm');
    expect(watchState(status({ on: false }), now)).toBe('off');
    expect(watchState(status({ readings: [{ kind: 'signups', reading: 15, limit: 15 }] }), now)).toBe('alert');
  });
  it('never calls a watch that stopped looking calm', () => {
    expect(watchState(status({ lastRun: '2027-01-01T11:30:00Z' }), now)).toBe('stopped');
    expect(watchState(status({ lastRun: null }), now)).toBe('stopped');
  });
  it('names what is over its limit', () => {
    expect(watchHeadline(status({ readings: [{ kind: 'signups', reading: 40, limit: 15 }] }), now)).toContain('new accounts');
  });
  it('puts the reading closest to its limit first', () => {
    expect(byPressure(status().readings).map((r) => r.kind)).toEqual(['errors', 'signups']);
  });
  it('refuses an answer that is not one, and keeps a zero', () => {
    expect(readSecurityStatus(null)).toBeNull();
    expect(readSecurityStatus({ error: 'x' })).toBeNull();
    expect(status({ readings: [{ kind: 'photos', reading: 0, limit: 1200 }] }).readings).toHaveLength(1);
  });
  it('says what became of the email', () => {
    const a = { id: '1', kind: 'test', reading: 1, limit: 1, created_at: '2027-01-01T11:00:00Z', emailed_at: null, email_error: 'resend_429' };
    expect(emailLine(status({ alerts: [a] }).alerts[0])).toContain('resend_429');
  });
});

describe('the email', () => {
  it('puts everything due in one email', () => {
    const m = alertEmail([{ kind: 'signups', reading: 56, limit: 15 }, { kind: 'ai_calls', reading: 1500, limit: 700 }]);
    expect(m.subject).toBe('Beamwall: Many new accounts in one hour (and 1 more)');
    expect(m.html).toContain('<b>56</b>');
    expect(m.html).toContain('1,500');
    expect(m.html).toContain('https://beamwall.app/admin/users');
  });
  it('still says something about a kind it has no words for', () => {
    expect(alertCopy('brand_new').title).toContain('brand_new');
    expect(alertEmail([{ kind: '<b>', reading: 1, limit: 1 }]).html).not.toContain('kind: <b>');
  });
});
