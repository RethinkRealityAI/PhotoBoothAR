import { describe, expect, it } from 'vitest';
import { handedPack, rememberedPack, rememberPack, wizardLook } from './wizardTheme';

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
}

describe('wizardLook', () => {
  it('wears the event theme pack', () => {
    expect(wizardLook({ theme: { pack: 'christmas-village' } }).theme).toEqual({ pack: 'christmas-village' });
  });

  it('keeps the host colour overrides', () => {
    expect(wizardLook({ theme: { pack: 'garden-romance', colors: { accent: '#112233' } } }).theme)
      .toEqual({ pack: 'garden-romance', colors: { accent: '#112233' } });
  });

  it('falls back to the kit pack only when the config has no theme key', () => {
    expect(wizardLook({ kit: 'wedding' }).theme).toEqual({ pack: 'garden-romance' });
    // The host cleared the theme: the kit does not bring it back.
    expect(wizardLook({ kit: 'wedding', theme: null }).theme).toBeUndefined();
  });

  it('has no pack for the general kit, an unknown kit or an empty config', () => {
    expect(wizardLook({ kit: 'general' }).theme).toBeUndefined();
    expect(wizardLook({ kit: 'nope' }).theme).toBeUndefined();
    expect(wizardLook({}).theme).toBeUndefined();
    expect(wizardLook(null).theme).toBeUndefined();
  });

  it('ignores an unknown pack', () => {
    expect(wizardLook({ theme: { pack: 'no-such-pack' } }).theme).toBeUndefined();
  });

  it('keeps only valid accent hexes', () => {
    expect(wizardLook({ accentHexes: ['#FFAA00', 'red', 7, '#12345', '#abcdef'] }).accents).toEqual(['#FFAA00', '#abcdef']);
    expect(wizardLook({ accentHexes: 'nope' }).accents).toEqual([]);
  });
});

describe('remembered pack', () => {
  it('round-trips per event and clears on null', () => {
    const s = memStorage();
    expect(rememberedPack('e1', s)).toBeNull();
    rememberPack('e1', 'christmas-village', s);
    expect(rememberedPack('e1', s)).toBe('christmas-village');
    expect(rememberedPack('e2', s)).toBeNull();
    rememberPack('e1', null, s);
    expect(rememberedPack('e1', s)).toBeNull();
  });

  it('reads a pack handed over in router state', () => {
    expect(handedPack({ wizardPack: 'garden-romance' })).toBe('garden-romance');
    expect(handedPack({ wizardPack: '' })).toBeNull();
    expect(handedPack({ wizardPack: 3 })).toBeNull();
    expect(handedPack(null)).toBeNull();
    expect(handedPack('garden-romance')).toBeNull();
  });

  it('treats missing or throwing storage as none', () => {
    expect(rememberedPack('e1', null)).toBeNull();
    expect(rememberedPack(undefined, memStorage())).toBeNull();
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(rememberedPack('e1', throwing)).toBeNull();
    expect(() => rememberPack('e1', 'x', throwing)).not.toThrow();
  });
});
