import { describe, expect, it } from 'vitest';
import { nextFrame } from './nextFrame';
import type { LookItem } from './lookStrip';

const item = (id: string, category = 'frame') => ({ category, tab: 'frames', title: id, exp: { id, name: id } }) as unknown as LookItem;
const strip = [item('a'), item('b'), item('hat', 'prop'), item('c')];

describe('nextFrame', () => {
  it('walks the Frames in the guest\'s order and wraps round', () => {
    expect(nextFrame(strip, 'a')?.exp.id).toBe('b');
    expect(nextFrame(strip, 'b')?.exp.id).toBe('c');
    expect(nextFrame(strip, 'c')?.exp.id).toBe('a');
  });
  it('starts at the first Frame when none is on, or when the one on is not in the row', () => {
    expect(nextFrame(strip, null)?.exp.id).toBe('a');
    expect(nextFrame(strip, 'gone')?.exp.id).toBe('a');
  });
  it('passes over a Frame that would interrupt the guest', () => {
    expect(nextFrame(strip, 'a', (i) => i.exp.id === 'b')?.exp.id).toBe('c');
  });
  it('has nowhere to go with one Frame, or none', () => {
    expect(nextFrame([item('a')], 'a')).toBeNull();
    expect(nextFrame([item('hat', 'prop')], null)).toBeNull();
    expect(nextFrame(strip, 'a', () => true)).toBeNull();
  });
});
