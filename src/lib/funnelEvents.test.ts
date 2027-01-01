import { describe, it, expect } from 'vitest';
import {
  GUEST_FUNNEL, HOST_FUNNEL, safeCode, safeMs,
  photoCaptured, postSendStarted, postSent, postSendFailed,
  captureDownloaded, captureShared, albumOptinShown, albumOptinSubmitted,
  postHandoffOpened, hostSignedUp, eventCreated, eventWentLive,
  checkoutStarted, checkoutReturned, keepOffered, keepStarted, keepSaved, type FunnelCall,
} from './funnelEvents';

/** Every value a builder can put on the wire, flattened. */
function values(call: FunnelCall): unknown[] {
  return Object.values(call[1]);
}

describe('funnelEvents', () => {
  it('names are unique and snake_case', () => {
    const all = [...GUEST_FUNNEL, ...HOST_FUNNEL];
    expect(new Set(all).size).toBe(all.length);
    for (const n of all) expect(n).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it('every builder emits a registered name', () => {
    const calls: FunnelCall[] = [
      photoCaptured('photo'), postSendStarted('video'), postSent('photo', 10), postSendFailed('network', 'photo'),
      captureDownloaded('photo', 'file'), captureShared('video', 'share_sheet'),
      albumOptinShown('sent'), albumOptinSubmitted('sent', true), postHandoffOpened('ready'),
      keepOffered(true), keepStarted(), keepSaved('asked', true, 3, 0),
      hostSignedUp('email'), eventCreated('wedding'), eventWentLive(),
      checkoutStarted('credit_pack'), checkoutReturned('success', 'billing'),
    ];
    const registered = new Set<string>([...GUEST_FUNNEL, ...HOST_FUNNEL]);
    for (const c of calls) expect(registered.has(c[0])).toBe(true);
    // ...and between them they cover the whole registry.
    expect(new Set(calls.map((c) => c[0]))).toEqual(registered);
  });

  it('photo_captured carries a duration only for video', () => {
    expect(photoCaptured('photo', 1234)).toEqual(['photo_captured', { media: 'photo' }]);
    expect(photoCaptured('strip')).toEqual(['photo_captured', { media: 'strip' }]);
    expect(photoCaptured('video', 4200.6)).toEqual(['photo_captured', { media: 'video', duration_ms: 4201 }]);
    expect(photoCaptured('video', Number.NaN)).toEqual(['photo_captured', { media: 'video' }]);
  });

  it('post_sent rounds and floors its timing', () => {
    expect(postSent('strip', 812.4)).toEqual(['post_sent', { media: 'strip', ms: 812, pending_approval: false }]);
    expect(postSent('photo', -5, true)).toEqual(['post_sent', { media: 'photo', ms: 0, pending_approval: true }]);
  });

  it('album_optin_submitted adds an error code only on failure', () => {
    expect(albumOptinSubmitted('welcome', true)).toEqual(['album_optin_submitted', { surface: 'welcome', ok: true }]);
    expect(albumOptinSubmitted('me', false, 'invalid_email'))
      .toEqual(['album_optin_submitted', { surface: 'me', ok: false, error: 'invalid_email' }]);
    expect(albumOptinSubmitted('sent', false, null)).toEqual(['album_optin_submitted', { surface: 'sent', ok: false }]);
  });

  it('event_created sends the template as a code, or nothing', () => {
    expect(eventCreated()).toEqual(['event_created', {}]);
    expect(eventCreated('')).toEqual(['event_created', {}]);
    expect(eventCreated('Wedding')).toEqual(['event_created', { template: 'wedding' }]);
  });

  describe('privacy', () => {
    it('safeCode refuses anything that could be an email, a name or a URL', () => {
      expect(safeCode('guest@example.com')).toBe('other');
      expect(safeCode('Jane Doe')).toBe('other');
      expect(safeCode('https://x.y/z')).toBe('other');
      expect(safeCode('x'.repeat(41))).toBe('other');
      expect(safeCode(42)).toBe('other');
      expect(safeCode('')).toBe('other');
      expect(safeCode(' Network ')).toBe('network');
      expect(safeCode('event_closed')).toBe('event_closed');
    });

    it('a mis-passed email never reaches the wire', () => {
      const leaks = [
        postSendFailed('someone@mail.com', 'photo'),
        albumOptinSubmitted('sent', false, 'someone@mail.com'),
        eventCreated('a@b.co'),
        checkoutStarted('a@b.co'),
        checkoutReturned('success', 'a@b.co'),
      ];
      for (const c of leaks) {
        for (const v of values(c)) expect(String(v)).not.toContain('@');
      }
    });

    it('props are flat primitives only', () => {
      for (const c of [postSent('video', 3), albumOptinSubmitted('handoff', false, 'failed'), photoCaptured('video', 9)]) {
        for (const v of values(c)) expect(['string', 'number', 'boolean']).toContain(typeof v);
      }
    });
  });

  it('safeMs', () => {
    expect(safeMs(1.5)).toBe(2);
    expect(safeMs(-1)).toBe(0);
    expect(safeMs(Infinity)).toBeNull();
    expect(safeMs('5')).toBeNull();
  });
});
