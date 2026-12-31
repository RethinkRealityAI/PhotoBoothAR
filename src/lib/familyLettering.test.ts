import { describe, expect, it } from 'vitest';
import { cleanFamilyName, familyLine, familyWords, guessThe, parseLetteringBox, parseLetteringFinish, FAMILY_NAME_MAX } from './familyLettering';
import { normalizeGuestLettering } from './letteringFit';
import { letteringText } from './uploadFrames';
import type { Experience } from '../types';

describe('family lettering', () => {
  it('reads as the family would say it', () => {
    expect(familyWords(familyLine('Filgianos', true))).toEqual({ lead: 'from the', name: 'Filgianos' });
    expect(familyWords(familyLine('Ada & Sam', false))).toEqual({ lead: 'from', name: 'Ada & Sam' });
    expect(familyWords('')).toEqual({ lead: 'from', name: 'All of Us' });
  });
  it('drops a typed "from the", squeezes spaces and caps the length', () => {
    expect(cleanFamilyName('  from  the   Filgianos ')).toBe('Filgianos');
    expect(cleanFamilyName('Theodorou')).toBe('Theodorou');
    expect(cleanFamilyName('x'.repeat(80))).toHaveLength(FAMILY_NAME_MAX);
  });
  it('guesses "the" for a family, not for first names', () => {
    expect(guessThe('Filgianos')).toBe(true);
    expect(guessThe('Nguyen family')).toBe(true);
    expect(guessThe('the Okafor')).toBe(true);
    expect(guessThe('Ada & James')).toBe(false);
    expect(guessThe('Okafor')).toBe(false);
  });
  it('accepts a box only inside the picture, and only known finishes', () => {
    expect(parseLetteringBox({ x: 0.1, y: 0.8, w: 0.8, h: 0.1 })).toEqual({ x: 0.1, y: 0.8, w: 0.8, h: 0.1 });
    expect(parseLetteringBox({ x: 0.5, y: 0.8, w: 0.8, h: 0.1 })).toBeNull();
    expect(parseLetteringBox({ x: 0, y: 0, w: '1', h: 1 })).toBeNull();
    expect(parseLetteringBox(null)).toBeNull();
    expect(parseLetteringFinish('gold')).toBe('gold');
    expect(parseLetteringFinish('neon')).toBeNull();
  });
  it('survives the config reader with its box and finish, and adds neither to other tokens', () => {
    const cfg = { token: 'familyName', style: 'serif', color: '#fff', placement: 'bottom', box: { x: 0.1, y: 0.8, w: 0.8, h: 0.1 }, finish: 'marquee' };
    expect(normalizeGuestLettering(cfg)).toEqual({ ...cfg, text: '' });
    expect(normalizeGuestLettering({ ...cfg, token: 'guestName' })).toEqual({ token: 'guestName', style: 'serif', color: '#fff', placement: 'bottom', text: '' });
    // A broken box is not fatal: the name falls back to the usual band, in gold.
    expect(normalizeGuestLettering({ ...cfg, box: 'x', finish: 'x' })).toMatchObject({ token: 'familyName', finish: 'gold' });
  });
  it('gives the upload page the family name, never the guest’s own', () => {
    const spec = normalizeGuestLettering({ token: 'familyName', style: 'serif', placement: 'bottom' })!;
    expect(letteringText(spec, {} as Experience, { guestName: 'Ada', familyName: 'the Filgianos', frameText: null, eventName: 'NYE' })).toBe('the Filgianos');
  });
});
