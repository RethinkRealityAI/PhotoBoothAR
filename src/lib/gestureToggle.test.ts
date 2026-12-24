import { describe, expect, it } from 'vitest';
import {
  GESTURES_OFF_KEY,
  effectiveTriggers,
  gestureToastCopy,
  gestureToggleLabel,
  readGesturesOn,
  showGestureToggle,
  writeGesturesOn,
} from './gestureToggle';
import { gestureCoachFor } from './gestureCoach';
import type { TriggerConfig } from './studio/triggers';

function memStore() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    m,
  };
}

const SMILE: TriggerConfig = { id: 't1', source: 'smile', action: { type: 'burst', style: 'sparkles' } };

describe('gesture preference storage', () => {
  it('defaults to on, with no storage or nothing stored', () => {
    expect(readGesturesOn(null, 'ev')).toBe(true);
    expect(readGesturesOn(memStore(), 'ev')).toBe(true);
  });

  it('remembers off per event, and on clears it', () => {
    const s = memStore();
    writeGesturesOn(s, 'ev', false);
    expect(s.m.get(GESTURES_OFF_KEY + 'ev')).toBe('1');
    expect(readGesturesOn(s, 'ev')).toBe(false);
    expect(readGesturesOn(s, 'other')).toBe(true);
    writeGesturesOn(s, 'ev', true);
    expect(s.m.size).toBe(0);
    expect(readGesturesOn(s, 'ev')).toBe(true);
  });

  it('storage that throws reads as on and never throws on write', () => {
    const bad = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(readGesturesOn(bad, 'ev')).toBe(true);
    expect(() => writeGesturesOn(bad, 'ev', false)).not.toThrow();
  });
});

describe('effectiveTriggers', () => {
  it('passes the same array through when on, and none when off', () => {
    const all = [SMILE];
    expect(effectiveTriggers(all, true)).toBe(all);
    expect(effectiveTriggers(all, false)).toEqual([]);
    // Stable identity while off, so memoised booth state does not churn.
    expect(effectiveTriggers(all, false)).toBe(effectiveTriggers([], false));
  });
});

describe('showGestureToggle', () => {
  it('shows on platform booths with gestures, or whenever they are off', () => {
    expect(showGestureToggle(true, true, true)).toBe(true);
    expect(showGestureToggle(true, false, true)).toBe(false);
    expect(showGestureToggle(true, false, false)).toBe(true);
    expect(showGestureToggle(false, true, true)).toBe(false);
    expect(showGestureToggle(false, true, false)).toBe(false);
  });
});

describe('copy', () => {
  it('off toast is reassuring', () => {
    expect(gestureToastCopy(false, null).title).toBe('Gestures off');
  });
  it('on toast names the Look’s gesture and result', () => {
    const t = gestureToastCopy(true, gestureCoachFor([SMILE]));
    expect(t.title).toBe('Gestures on');
    expect(t.line).toBe('Smile big 😄 and gold glitter falls.');
  });
  it('on toast without a coach still says something useful', () => {
    expect(gestureToastCopy(true, null).line.length).toBeGreaterThan(5);
  });
  it('label says what a tap does', () => {
    expect(gestureToggleLabel(true)).toMatch(/turn off/);
    expect(gestureToggleLabel(false)).toMatch(/turn on/);
  });
});
