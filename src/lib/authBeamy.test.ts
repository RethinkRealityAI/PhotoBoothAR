import { describe, expect, it } from 'vitest';
import {
  BEAMY_LINES,
  BEAT_MS,
  MOMENT_LINES,
  REDUCED_BEAT_MS,
  beatClip,
  beatMs,
  nextLineIndex,
  shellLine,
  type AuthBeamyMoment,
  type AuthBeamyPage,
} from './authBeamy';

const PAGES: AuthBeamyPage[] = ['signin', 'signup', 'reset', 'keep'];

describe('authBeamy lines', () => {
  it.each(PAGES)('%s has several lines that fit the phone bubble', (page) => {
    const lines = BEAMY_LINES[page];
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const l of lines) {
      expect(l.text.trim()).toBe(l.text);
      expect(l.text.length).toBeGreaterThan(0);
      expect(l.text.length).toBeLessThanOrEqual(60);
    }
  });

  it.each(PAGES)('%s opens with the "on board" welcome', (page) => {
    expect(BEAMY_LINES[page][0].text).toMatch(/on board/i);
  });

  it('never names a competitor app', () => {
    const all = PAGES.flatMap((p) => BEAMY_LINES[p].map((l) => l.text)).join(' ');
    expect(all).not.toMatch(/snap\s?chat|instagram|tiktok|facebook/i);
  });
});

describe('beatClip', () => {
  it('keeps every clip at full motion', () => {
    for (const c of ['Idle', 'Wave', 'Hop', 'SideEye', 'Dance'] as const) expect(beatClip(c, false)).toBe(c);
  });
  it('softens bouncy clips under reduced motion but keeps him moving', () => {
    expect(beatClip('Hop', true)).toBe('Wave');
    expect(beatClip('Dance', true)).toBe('Wave');
    expect(beatClip('SideEye', true)).toBe('SideEye');
    expect(beatClip('Wave', true)).toBe('Wave');
  });
});

describe('sent moments', () => {
  const MOMENTS: AuthBeamyMoment[] = ['signupSent', 'resetSent'];

  it.each(MOMENTS)('%s has one short happy line', (m) => {
    const l = MOMENT_LINES[m];
    expect(l.text.trim()).toBe(l.text);
    expect(l.text.length).toBeGreaterThan(0);
    expect(l.text.length).toBeLessThanOrEqual(60);
    expect(['Dance', 'Hop', 'Wave']).toContain(l.clip);
    expect(l.text).not.toMatch(/[—→]/);
  });

  it('points at the inbox after sign-up', () => {
    expect(MOMENT_LINES.signupSent.text).toMatch(/inbox/i);
  });

  it('never claims a reset email went to a real account', () => {
    // The form answers the same way for unknown addresses (anti-enumeration).
    expect(MOMENT_LINES.resetSent.text).toMatch(/^if /i);
  });

  it('shellLine shows the moment over the cycling pitch', () => {
    expect(shellLine('signup', 3, 'signupSent')).toBe(MOMENT_LINES.signupSent);
    expect(shellLine('reset', 0, 'resetSent')).toBe(MOMENT_LINES.resetSent);
    expect(shellLine('signup', 2, null)).toBe(BEAMY_LINES.signup[2]);
    expect(shellLine('signin', BEAMY_LINES.signin.length, undefined)).toBe(BEAMY_LINES.signin[0]);
  });

  it('a moment line never names a competitor app', () => {
    const all = MOMENTS.map((m) => MOMENT_LINES[m].text).join(' ');
    expect(all).not.toMatch(/snap\s?chat|instagram|tiktok|facebook/i);
  });
});

describe('timing', () => {
  it('slows the beat under reduced motion', () => {
    expect(beatMs(false)).toBe(BEAT_MS);
    expect(beatMs(true)).toBe(REDUCED_BEAT_MS);
    expect(REDUCED_BEAT_MS).toBeGreaterThan(BEAT_MS);
  });
  it('wraps the line index', () => {
    expect(nextLineIndex(0, 3)).toBe(1);
    expect(nextLineIndex(2, 3)).toBe(0);
    expect(nextLineIndex(5, 0)).toBe(0);
  });
});
