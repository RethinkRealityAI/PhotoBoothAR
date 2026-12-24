import { describe, expect, it } from 'vitest';
import { dashboardNote, standingOf, waitingLine, whyNot } from './moderation';

const post = (p: Partial<{ approved: boolean; hidden: boolean }> = {}) => ({ id: 'a', approved: false, hidden: false, ...p });
const checks = (held: string[], checking: string[] = []) => ({ held: new Set(held), checking: new Set(checking) });

describe('where a photo stands', () => {
  it('never calls an unapproved photo live', () => {
    expect(standingOf(post())).toBe('approval');
    expect(standingOf(post(), checks([], ['a']))).toBe('checking');
    expect(standingOf(post(), checks(['a']))).toBe('held');
  });
  it('believes the photo over an old check, and hidden over all', () => {
    expect(standingOf(post({ approved: true }), checks(['a'], ['a']))).toBe('live');
    expect(standingOf(post({ approved: true, hidden: true }))).toBe('hidden');
    expect(standingOf(post({ hidden: true }), checks(['a']))).toBe('hidden');
  });
});

describe('dashboard', () => {
  it('puts held photos first, even after the hello was dismissed', () => {
    expect(dashboardNote({ offered: true, dismissed: true, waiting: 2 })).toBe('waiting');
    expect(dashboardNote({ offered: false, dismissed: false, waiting: 1 })).toBe('waiting');
  });
  it('says hello once, and only where it is offered', () => {
    expect(dashboardNote({ offered: true, dismissed: false, waiting: 0 })).toBe('hello');
    expect(dashboardNote({ offered: true, dismissed: true, waiting: 0 })).toBeNull();
    expect(dashboardNote({ offered: false, dismissed: false, waiting: 0 })).toBeNull();
  });
  it('counts in plain words', () => {
    expect(waitingLine(1)).toBe('1 photo is waiting for you');
    expect(waitingLine(3)).toBe('3 photos are waiting for you');
  });
});

describe('why a switch does nothing', () => {
  const on = { hostOn: true, effective: true, mapEnabled: true, mapWall: null };
  it('is quiet when it runs or the host turned it off', () => {
    expect(whyNot('safety', on)).toBeNull();
    expect(whyNot('safety', { ...on, hostOn: false, effective: false })).toBeNull();
  });
  it('explains the story by its map first', () => {
    expect(whyNot('story', { ...on, mapEnabled: false, effective: false })).toBe('no_map');
    expect(whyNot('story', { ...on, mapWall: 'other' })).toBe('elsewhere');
    expect(whyNot('search', { ...on, mapEnabled: false })).toBeNull();
  });
  it('says so when the platform paused it', () => {
    expect(whyNot('captions', { ...on, effective: false })).toBe('paused');
  });
});
