import { describe, it, expect } from 'vitest';
import { destinationPatch, readDestination, readMapWall, PHOTO_DESTINATIONS } from './photoDestination';

describe('readDestination', () => {
  it('is the live wall unless the map is switched on', () => {
    for (const cfg of [undefined, null, 'map', [], {}, { enabled: 'true' }, { enabled: false, mode: 'map' }]) {
      expect(readDestination(cfg)).toBe('wall');
    }
  });
  it('is both for a switched-on map, and the map alone only when asked', () => {
    expect(readDestination({ enabled: true })).toBe('both');
    expect(readDestination({ enabled: true, mode: 'both' })).toBe('both');
    expect(readDestination({ enabled: true, mode: 'nonsense' })).toBe('both');
    expect(readDestination({ enabled: true, mode: 'map' })).toBe('map');
  });
});

describe('readMapWall', () => {
  it('names another event\'s map, never its own or a malformed one', () => {
    expect(readMapWall({ wall: 'wanderwall' }, 'solstice-voyage')).toBe('wanderwall');
    expect(readMapWall({ wall: ' Wanderwall ' }, 'solstice-voyage')).toBe('wanderwall');
    expect(readMapWall({ wall: 'wanderwall' }, 'wanderwall')).toBeNull();
    for (const wall of [undefined, null, 3, '', '../x', 'a b', 'x?pin=1', '-lead']) {
      expect(readMapWall({ wall }, 'solstice-voyage')).toBeNull();
    }
    expect(readMapWall(null, 'solstice-voyage')).toBeNull();
  });
});

describe('destinationPatch', () => {
  const saved = { enabled: true, mode: 'map', wall: 'wanderwall', route: [{ name: 'Singapore' }], tagline: 'Seven ports' };
  it('round-trips every destination', () => {
    for (const d of PHOTO_DESTINATIONS) expect(readDestination(destinationPatch(saved, d.id))).toBe(d.id);
    for (const d of PHOTO_DESTINATIONS) expect(readDestination(destinationPatch(undefined, d.id))).toBe(d.id);
  });
  it('keeps the route, the words and the link when the map is switched off and on', () => {
    const off = destinationPatch(saved, 'wall');
    expect(off).toEqual({ enabled: false, wall: 'wanderwall', route: saved.route, tagline: 'Seven ports' });
    expect(destinationPatch(off, 'both')).toEqual({ enabled: true, wall: 'wanderwall', route: saved.route, tagline: 'Seven ports' });
  });
});
