import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import {
  ART, ART_IDS, buildEmail, dueEmail, emailCopy, firstName, normalizeSettings, partyOverAt, sampleEvent, STEP_IDS,
  type JourneyEvent, type JourneyHost,
} from '.';

const NOW = Date.parse('2027-01-20T15:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const SINCE = ago(24 * 90);
const ev = (o: Partial<JourneyEvent> = {}): JourneyEvent => ({
  id: 'e1', slug: 'ada-40', name: 'Ada’s 40th', status: 'live', createdAt: ago(30), startsAt: null, endsAt: null, posts: 0, lastPostAt: null, ...o,
});
const host = (o: Partial<JourneyHost> = {}): JourneyHost => ({
  userId: 'u1', email: 'ada@host.co', name: 'Ada Obi', confirmedAt: ago(1), sent: [], events: [], ...o,
});
const step = (h: JourneyHost, now = NOW, since = SINCE) => dueEmail(h, now, since)?.step ?? null;

describe('who gets which email', () => {
  it('welcomes at any hour, minutes after sign-up, and only once', () => {
    const night = Date.parse('2027-01-20T03:00:00Z');
    expect(step(host({ confirmedAt: new Date(night - 10 * 60_000).toISOString() }), night)).toBe('welcome');
    expect(step(host({ confirmedAt: new Date(NOW - 60_000).toISOString() }))).toBeNull();
    expect(step(host({ sent: [{ step: 'welcome', eventId: null, at: ago(25) }], confirmedAt: ago(30) }))).toBeNull();
  });
  it('never writes to anyone from before it was switched on', () => {
    expect(step(host({ confirmedAt: ago(30), events: [ev({ createdAt: ago(29) })] }), NOW, ago(10))).toBeNull();
    // ...but an old host's NEW event gets its event emails.
    expect(step(host({ confirmedAt: ago(9000), events: [ev({ createdAt: ago(5), startsAt: ago(-48), posts: 3 })] }), NOW, ago(10))).toBe('big_day');
  });
  it('nudges in order of what is missing', () => {
    const w = [{ step: 'welcome', eventId: null, at: ago(60) }];
    expect(step(host({ confirmedAt: ago(60), sent: w }))).toBe('first_event');
    expect(step(host({ confirmedAt: ago(60), sent: w, events: [ev({ status: 'draft', createdAt: ago(55) })] }))).toBe('go_live');
    expect(step(host({ confirmedAt: ago(60), sent: w, events: [ev()] }))).toBe('first_photo');
    expect(step(host({ confirmedAt: ago(60), sent: w, events: [ev({ posts: 1, lastPostAt: ago(2) })] }))).toBeNull();
  });
  it('leaves archived events alone, and does not call their host new', () => {
    expect(step(host({ confirmedAt: ago(60), events: [ev({ status: 'archived', startsAt: ago(-24) })] }))).toBeNull();
  });
  it('sends one email at a time, 20 hours apart', () => {
    expect(step(host({ confirmedAt: ago(60), sent: [{ step: 'welcome', eventId: null, at: ago(19) }], events: [ev()] }))).toBeNull();
  });
  it('writes once per event about the big day, not to an event that ended', () => {
    const soon = ev({ startsAt: ago(-40) });
    expect(step(host({ confirmedAt: ago(500), events: [soon] }))).toBe('big_day');
    expect(step(host({ confirmedAt: ago(500), events: [soon], sent: [{ step: 'big_day', eventId: 'e1', at: ago(30) }] }))).not.toBe('big_day');
    expect(step(host({ confirmedAt: ago(500), events: [ev({ startsAt: ago(-40), status: 'ended' })] }))).toBeNull();
    expect(step(host({ confirmedAt: ago(500), events: [ev({ startsAt: ago(-100) , posts: 1 })] }))).toBeNull();
  });
  it('follows up after the party, with or without a date', () => {
    expect(step(host({ confirmedAt: ago(500), events: [ev({ startsAt: ago(40), posts: 4 })] }))).toBe('after_event');
    expect(step(host({ confirmedAt: ago(500), events: [ev({ startsAt: ago(20), posts: 4 })] }))).toBeNull();
    expect(step(host({ confirmedAt: ago(500), events: [ev({ posts: 40, lastPostAt: ago(40) })] }))).toBe('after_event');
    // Two test shots are not a party.
    expect(step(host({ confirmedAt: ago(500), events: [ev({ posts: 2, lastPostAt: ago(40) })] }))).toBeNull();
    // Too late to say "what a night".
    expect(step(host({ confirmedAt: ago(500), events: [ev({ startsAt: ago(24 * 9), posts: 40 })] }))).toBeNull();
  });
  it('asks about the next event three weeks on, unless there is one', () => {
    const old = ev({ createdAt: ago(24 * 30), startsAt: ago(24 * 25), posts: 40 });
    expect(step(host({ confirmedAt: ago(24 * 40), events: [old] }))).toBe('next_event');
    expect(step(host({ confirmedAt: ago(24 * 40), events: [old, ev({ id: 'e2', createdAt: ago(3) })] }))).toBeNull();
  });
  it('keeps everything but the welcome inside decent hours', () => {
    const night = Date.parse('2027-01-20T04:00:00Z');
    expect(step(host({ confirmedAt: ago(500), events: [ev({ startsAt: ago(-40) })] }), night)).toBeNull();
  });
  it('a party that is not over has no end', () => {
    expect(partyOverAt(ev({ startsAt: ago(10) }), NOW)).toBeNull();
    expect(partyOverAt(ev({ startsAt: ago(40), endsAt: ago(5) }), NOW)).toBeNull();
  });
});

describe('settings', () => {
  it('is off unless it was switched on with a date and an address', () => {
    for (const raw of [undefined, null, [], 'on', { on: 'true' }, { on: true }, { on: true, since: SINCE }, { on: true, address: 'x' }, { on: true, since: 'soon', address: 'x' }]) {
      expect(normalizeSettings(raw).on).toBe(false);
    }
    expect(normalizeSettings({ on: true, since: SINCE, address: '1 King St' })).toMatchObject({ on: true, dailyMax: 40 });
    expect(normalizeSettings({ dailyMax: 0 }).dailyMax).toBe(0);
  });
});

describe('the emails', () => {
  const opts = { unsubUrl: 'https://beamwall.app/email-preferences?t=abc', address: '1 King St, Toronto' };
  it('every one has its picture, a stop link, an address and one button', () => {
    for (const id of ART_IDS) expect(existsSync(`public/email/journey/${ART.version}/${id}.jpg`)).toBe(true);
    for (const id of STEP_IDS) {
      const m = buildEmail(id, { ...opts, name: 'Ada', event: sampleEvent(id, NOW) });
      for (const part of [m.html, m.text]) {
        expect(part).toContain(opts.unsubUrl);
        expect(part).toContain('1 King St, Toronto');
        expect(part).not.toMatch(/undefined|null|NaN/);
        expect(part).not.toMatch(/—/);
      }
      expect(m.subject.length).toBeLessThanOrEqual(70);
    }
  });
  it('escapes what hosts typed', () => {
    const m = buildEmail('first_photo', { ...opts, name: '<b>x</b>', event: ev({ name: '<img src=x onerror=alert(1)>' }) });
    expect(m.html).not.toContain('<img src=x');
    expect(m.subject).toContain('<img');
  });
  it('greets by a real first name only', () => {
    expect(firstName('Zoë  Adé')).toBe('Zoë');
    for (const bad of [null, '', 'a', 'x@y.com', 'http://spam', '1234']) expect(firstName(bad)).toBeNull();
  });
  it('does not tell a live host to go live', () => {
    expect(emailCopy('big_day', null, ev()).steps.join()).not.toContain('Go live');
    expect(emailCopy('big_day', null, ev({ status: 'draft' })).steps[0]).toContain('Go live');
  });
});
