import { describe, expect, it } from 'vitest';
import {
  FRAME_TEXT_MAX, cleanFrameText, frameTextConfigPatch, normalizeFrameText, resolveFrameText, wantsEventText,
} from './frameText';

const ID = 'c0ffee00-0000-4000-8000-000000000001';
const lettering = (token: string) => ({ lettering: { token, style: 'label', color: '#fff', placement: 'top' } });

describe('frameText', () => {
  it('cleans a typed line: trims, collapses spaces, caps the length', () => {
    expect(cleanFrameText('  ACME   Corp  ')).toBe('ACME Corp');
    expect(cleanFrameText(42)).toBe('');
    expect(cleanFrameText('x'.repeat(200))).toHaveLength(FRAME_TEXT_MAX);
  });

  it('normalizes the stored map, dropping junk', () => {
    expect(normalizeFrameText(null)).toEqual({});
    expect(normalizeFrameText(['a'])).toEqual({});
    expect(normalizeFrameText({ [ID]: '  Northwind ', blank: '  ', num: 3, ['k'.repeat(80)]: 'too long id' })).toEqual({ [ID]: 'Northwind' });
  });

  it('resolves the host line, then the event name, then the sample', () => {
    expect(resolveFrameText({ [ID]: 'ACME Corp' }, ID, 'Office Party', 'Your Company')).toBe('ACME Corp');
    expect(resolveFrameText({}, ID, '  Office Party ', 'Your Company')).toBe('Office Party');
    expect(resolveFrameText(undefined, ID, '', 'Your Company')).toBe('Your Company');
    expect(resolveFrameText(undefined, null, null)).toBe('');
    // Another frame's line is never borrowed.
    expect(resolveFrameText({ other: 'Nope' }, ID, 'Gala')).toBe('Gala');
  });

  it('knows which frames ask for the host line', () => {
    expect(wantsEventText(lettering('eventText'))).toBe(true);
    expect(wantsEventText(lettering('guestName'))).toBe(false);
    expect(wantsEventText({})).toBe(false);
    expect(wantsEventText(null)).toBe(false);
  });

  it('patches arContent without losing its other keys, and clears empty lines', () => {
    const cfg = { name: 'x', arContent: { borderIds: ['a'], covers: [{ template: 'christmas' }] } };
    const set = frameTextConfigPatch(cfg, ID, ' ACME  Corp ');
    expect(set).toEqual({ arContent: { borderIds: ['a'], covers: [{ template: 'christmas' }], frameText: { [ID]: 'ACME Corp' } } });
    // The input config is not mutated.
    expect(cfg.arContent).not.toHaveProperty('frameText');
    const cleared = frameTextConfigPatch({ arContent: set.arContent as Record<string, unknown> }, ID, '   ');
    expect(cleared).toEqual({ arContent: { borderIds: ['a'], covers: [{ template: 'christmas' }] } });
    expect(frameTextConfigPatch(null, ID, 'Hi')).toEqual({ arContent: { frameText: { [ID]: 'Hi' } } });
  });
});
