import { describe, it, expect } from 'vitest';
import {
  CAMERA_HINT_KEY,
  FROM_WELCOME_STATE,
  cameraHintSeen,
  markCameraHintSeen,
  sendOffFooterLines,
  sentMessage,
  skipBoothSplash,
  linkedMapHref,
  mapHref,
  pinHref,
  mapPhotoHref,
  mapPendingMessage,
  BOOTH_ENTERED_KEY,
  boothEnteredThisVisit,
  markBoothEntered,
  challengeLinkState,
  challengeFromRouterState,
  nextChallenge,
  pointsLabel,
} from './guestFlow';

function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k); },
    setItem: (k, v) => { m.set(k, String(v)); },
  };
}

const throwing = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};

describe('mapHref', () => {
  it('gives the wanderwall event the bare address and every other event its own', () => {
    expect(mapHref('wanderwall')).toBe('/wanderwall');
    expect(mapHref('solstice-voyage')).toBe('/wanderwall/solstice-voyage');
  });
  it('sends a linked event to the shared map and says where the guest came from', () => {
    expect(mapHref('solstice-voyage', 'wanderwall')).toBe('/wanderwall?from=solstice-voyage');
    expect(mapHref('city-break', 'asia-trip')).toBe('/wanderwall/asia-trip?from=city-break');
    expect(mapHref('wanderwall', 'wanderwall')).toBe('/wanderwall');
    expect(mapHref('wanderwall', null)).toBe('/wanderwall');
  });
  it('opens the place picker on a photo', () => {
    expect(pinHref('wanderwall', 'abc')).toBe('/wanderwall?pin=abc');
    expect(pinHref('solstice-voyage', 'abc', 'wanderwall')).toBe('/wanderwall?from=solstice-voyage&pin=abc');
  });
  it('names the photo or video while hosts review a map-only send', () => {
    expect(mapPendingMessage(false)).toContain('photo goes on the map');
    expect(mapPendingMessage(true)).toContain('video goes on the map');
  });
});

describe('skipBoothSplash', () => {
  it('skips only for a platform event reached from the welcome CTA', () => {
    expect(skipBoothSplash(true, FROM_WELCOME_STATE)).toBe(true);
    expect(skipBoothSplash(true, { fromWelcome: true, other: 1 })).toBe(true);
  });
  it('legacy events always keep the splash', () => {
    expect(skipBoothSplash(false, FROM_WELCOME_STATE)).toBe(false);
  });
  it('opening /booth directly keeps the splash', () => {
    for (const s of [null, undefined, '', 0, 'fromWelcome', {}, { fromWelcome: 'true' }, { fromWelcome: 1 }]) {
      expect(skipBoothSplash(true, s)).toBe(false);
    }
  });
});

describe('camera hint storage', () => {
  it('unseen → mark → seen', () => {
    const s = memStorage();
    expect(cameraHintSeen(s)).toBe(false);
    markCameraHintSeen(s);
    expect(cameraHintSeen(s)).toBe(true);
    expect(s.getItem(CAMERA_HINT_KEY)).toBe('1');
  });
  it('missing or throwing storage reads as unseen and never throws', () => {
    expect(cameraHintSeen(null)).toBe(false);
    expect(cameraHintSeen(throwing)).toBe(false);
    expect(() => markCameraHintSeen(null)).not.toThrow();
    expect(() => markCameraHintSeen(throwing)).not.toThrow();
  });
});

describe('sendOffFooterLines', () => {
  it('the default platform eyebrow (= the name) renders once', () => {
    expect(sendOffFooterLines('Maya & Leo', 'Maya & Leo')).toEqual(['Maya & Leo']);
    expect(sendOffFooterLines(' maya  &  LEO ', 'Maya & Leo')).toEqual(['maya  &  LEO']);
  });
  it('a distinct eyebrow keeps both lines', () => {
    expect(sendOffFooterLines('Hosted by Acme', 'Summer Party')).toEqual(['Hosted by Acme', 'Summer Party']);
  });
  it('drops blanks', () => {
    expect(sendOffFooterLines('', 'Summer Party')).toEqual(['Summer Party']);
    expect(sendOffFooterLines('Acme', '  ')).toEqual(['Acme']);
    expect(sendOffFooterLines('', '')).toEqual([]);
  });
});

describe('challenge hand-off', () => {
  const chals = [
    { id: 'b', active: true, sort_order: 2, points: 10 },
    { id: 'a', active: true, sort_order: 1, points: 25 },
    { id: 'off', active: false, sort_order: 0, points: 5 },
    { id: 'c', active: true, sort_order: 2, points: 0 },
  ];

  it('builds router state carrying only the id', () => {
    expect(challengeLinkState('a')).toEqual({ challengeId: 'a' });
  });

  it('preselects only a live, unfinished challenge on a platform event', () => {
    expect(challengeFromRouterState(true, { challengeId: 'b' }, chals, [], true)?.id).toBe('b');
    expect(challengeFromRouterState(false, { challengeId: 'b' }, chals, [], true)).toBeNull();
    expect(challengeFromRouterState(true, { challengeId: 'b' }, chals, [], false)).toBeNull();
    expect(challengeFromRouterState(true, { challengeId: 'b' }, chals, ['b'], true)).toBeNull();
    expect(challengeFromRouterState(true, { challengeId: 'off' }, chals, [], true)).toBeNull();
    expect(challengeFromRouterState(true, { challengeId: 'nope' }, chals, [], true)).toBeNull();
    for (const s of [null, undefined, 'b', 1, {}, { challengeId: 7 }, { challengeId: '' }]) {
      expect(challengeFromRouterState(true, s, chals, [], true)).toBeNull();
    }
  });

  it('suggests the next open challenge in host order, never the one just done', () => {
    expect(nextChallenge(chals, [], null)?.id).toBe('a');
    expect(nextChallenge(chals, [], 'a')?.id).toBe('b');
    expect(nextChallenge(chals, ['a'], 'b')?.id).toBe('c');
    expect(nextChallenge(chals, ['a', 'b'], 'c')).toBeNull();
    expect(nextChallenge([], [], null)).toBeNull();
  });

  it('labels points, and says nothing for none', () => {
    expect(pointsLabel(25)).toBe('+25 pts');
    expect(pointsLabel(1)).toBe('+1 pt');
    expect(pointsLabel(2.6)).toBe('+3 pts');
    for (const p of [0, -4, NaN, Infinity, null, undefined]) expect(pointsLabel(p as number)).toBeNull();
  });
});

describe('booth entered this visit (skip the splash on the way back)', () => {
  it('is false until the guest steps inside, then true for that event only', () => {
    const s = memStorage();
    expect(boothEnteredThisVisit(s, 'foreverwedo')).toBe(false);
    markBoothEntered(s, 'foreverwedo');
    expect(boothEnteredThisVisit(s, 'foreverwedo')).toBe(true);
    expect(boothEnteredThisVisit(s, 'lynxxx-birthday')).toBe(false);
    expect(s.getItem(BOOTH_ENTERED_KEY + 'foreverwedo')).toBe('1');
  });

  it('missing, blocked or keyless storage means the splash shows (never a throw)', () => {
    expect(boothEnteredThisVisit(null, 'e')).toBe(false);
    expect(boothEnteredThisVisit(throwing, 'e')).toBe(false);
    expect(() => markBoothEntered(throwing, 'e')).not.toThrow();
    expect(() => markBoothEntered(null, 'e')).not.toThrow();
    const s = memStorage();
    markBoothEntered(s, '');
    expect(s.length).toBe(0);
    expect(boothEnteredThisVisit(s, '')).toBe(false);
  });
});

describe('sentMessage', () => {
  it('says where the shot really is while Photo AI looks at it', () => {
    expect(sentMessage('Thanks for coming.', false, false, 'Your photo lands on the live wall in a moment.'))
      .toBe('Thanks for coming! Your photo lands on the live wall in a moment.');
    // the host approving every photo keeps its own words
    expect(sentMessage('', false, true, 'x')).toBe('Thanks for celebrating! Your photo joins the live wall once the hosts approve it.');
  });

  it('thanks once and mentions the wall once, with the right noun', () => {
    expect(sentMessage('Thank you for celebrating Mariba & Philip. Your photo just landed on the wall!', true, false))
      .toBe('Thank you for celebrating Mariba & Philip! Your video is on the live wall.');
    expect(sentMessage('Thank you for celebrating with us at Gala 2026!', false, false))
      .toBe('Thank you for celebrating with us at Gala 2026! Your photo is on the live wall.');
  });
  it('falls back when the thank-you is empty or only about the wall', () => {
    expect(sentMessage('', false, false)).toBe('Thanks for celebrating! Your photo is on the live wall.');
    expect(sentMessage(undefined, true, false)).toBe('Thanks for celebrating! Your video is on the live wall.');
    expect(sentMessage('Welcome to the party — see you on the wall!', false, false))
      .toBe('Thanks for celebrating! Your photo is on the live wall.');
  });
  it('never promises the wall before approval', () => {
    expect(sentMessage('Thanks for coming.', false, true)).toBe('Thanks for coming! Your photo joins the live wall once the hosts approve it.');
  });
});

describe('mapPhotoHref', () => {
  it('opens the shared map on the photo, and says which booth it came from', () => {
    expect(mapPhotoHref('solstice-voyage', 'wanderwall', 'TH:ko-samui', 'p1')).toBe('/wanderwall?from=solstice-voyage&at=TH%3Ako-samui&photo=p1');
    expect(mapPhotoHref('wanderwall', null, 'TH:ko-samui', null)).toBe('/wanderwall?at=TH%3Ako-samui');
  });
});

describe('pinHref with a Frame hint', () => {
  it('carries the Frame name to the picker, and nothing when there is none', () => {
    expect(pinHref('solstice-voyage', 'p1', 'wanderwall', 'Ha Long Bay')).toBe('/wanderwall?from=solstice-voyage&pin=p1&near=Ha%20Long%20Bay');
    expect(pinHref('wanderwall', 'p1', null, '  ')).toBe('/wanderwall?pin=p1');
    expect(pinHref('wanderwall', 'p1')).toBe('/wanderwall?pin=p1');
  });
});

describe('linkedMapHref', () => {
  it('carries what the link was opened for to the shared map', () => {
    const to = mapHref('solstice-voyage', 'wanderwall');
    expect(linkedMapHref(to, '')).toBe(to);
    expect(linkedMapHref(to, '?story=2026-12-24')).toBe('/wanderwall?from=solstice-voyage&story=2026-12-24');
    expect(linkedMapHref(to, '?pin=p1&near=Ha%20Long%20Bay&x=1')).toBe('/wanderwall?from=solstice-voyage&pin=p1&near=Ha%20Long%20Bay');
    expect(linkedMapHref('/wanderwall', '?photo=p1')).toBe('/wanderwall?photo=p1');
  });
});
