import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PARTIES, REAL_ALBUM, REAL_WALL, TRIP, WILD_COPY } from './realMoments';
import { EMOJI_RE } from './brandLanding';

const pub = (p: string) => resolve(__dirname, '../../public', `.${p}`);

describe('realMoments', () => {
  const all = [...TRIP.flatMap((t) => t.moments), ...PARTIES];

  it('ships every photo, clip and sticker, light enough for a phone', () => {
    for (const t of TRIP) expect(existsSync(pub(t.sticker)), t.sticker).toBe(true);
    for (const u of [...REAL_WALL, ...REAL_ALBUM]) expect(existsSync(pub(u)), u).toBe(true);
    for (const m of all) {
      expect(statSync(pub(m.photo)).size, m.photo).toBeLessThan(110_000);
      if (m.clip !== undefined) expect(statSync(pub(m.clip)).size, m.clip).toBeLessThan(520_000);
    }
  });

  it('shows each shot once, says what it is, and opens every city on a shot of its own', () => {
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    for (const m of all) expect(m.alt.length, m.id).toBeGreaterThan(12);
    expect(new Set(TRIP.map((t) => t.id)).size).toBe(TRIP.length);
    // Enough for a wall of its own, and the keepsake step's six cells.
    expect(new Set(REAL_WALL).size).toBe(REAL_WALL.length);
    expect(REAL_WALL.length).toBeGreaterThan(9);
    expect(REAL_ALBUM).toHaveLength(6);
  });

  it('never shows a private event or names a guest', () => {
    const text = JSON.stringify([TRIP, PARTIES, WILD_COPY]);
    expect(text).not.toMatch(/brendan|ash-35|new-year-2027|dapo|mariba|philip|detola|wuyi/i);
    for (const l of Object.values(WILD_COPY)) { expect(l).not.toMatch(EMOJI_RE); expect(l).not.toMatch(/—|–/); }
  });
});
