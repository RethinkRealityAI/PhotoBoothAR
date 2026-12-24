import { describe, expect, it } from 'vitest';
import { bringsGestures, gestureNoteKey, gestureNoteSeen, gestureNudge, markGestureNoteSeen } from './gestureHint';
import { gestureCoachFor } from './gestureCoach';
import type { TriggerConfig, TriggerSource } from './studio/triggers';

const t = (source: TriggerSource): TriggerConfig => ({ id: source, source, action: { type: 'burst', style: 'hearts' } });
const known = (...s: TriggerSource[]) => new Set<TriggerSource>(s);

describe('the one-time note', () => {
  it('is remembered per event', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    expect(gestureNoteSeen(s, 'a')).toBe(false);
    markGestureNoteSeen(s, 'a');
    expect(m.has(gestureNoteKey('a'))).toBe(true);
    expect(gestureNoteSeen(s, 'a')).toBe(true);
    expect(gestureNoteSeen(s, 'b')).toBe(false);
  });
  it('blocked storage never throws', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(gestureNoteSeen(bad, 'a')).toBe(false);
    expect(gestureNoteSeen(null, 'a')).toBe(false);
    expect(() => markGestureNoteSeen(bad, 'a')).not.toThrow();
  });
});

describe('gestureNudge', () => {
  const coach = gestureCoachFor([t('smile'), t('wink')]);
  it('names one gesture and keeps the result a surprise', () => {
    expect(gestureNudge(coach, known())).toEqual({ source: 'smile', glyph: '😄', text: 'Smile big for a surprise' });
  });
  it('says what raising the eyebrows does when it changes the Frame', () => {
    const brow = gestureCoachFor([{ id: 'n', source: 'browRaise', action: { type: 'nextFrame' } }]);
    expect(gestureNudge(brow, known())?.text).toBe('Raise your eyebrows to change Frame');
  });
  it('moves on to a gesture the guest does not know, then goes quiet', () => {
    expect(gestureNudge(coach, known('smile'))?.source).toBe('wink');
    expect(gestureNudge(coach, known('smile', 'wink'))).toBeNull();
    expect(gestureNudge(null, known())).toBeNull();
  });
});

describe('bringsGestures', () => {
  it('only a newly picked reacting Look counts', () => {
    expect(bringsGestures([], ['a'])).toBe(true);
    expect(bringsGestures(['a'], ['b'])).toBe(true);
    expect(bringsGestures(['a'], ['a', 'b'])).toBe(true);
    expect(bringsGestures(['a', 'b'], ['a'])).toBe(false);
    expect(bringsGestures(['a'], ['a'])).toBe(false);
    expect(bringsGestures(['a'], [])).toBe(false);
  });
});
