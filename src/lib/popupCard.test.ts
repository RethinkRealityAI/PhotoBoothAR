import { describe, expect, it } from 'vitest';
import { CARD_DESIGN_IDS } from './cardDesigns';
import {
  inkBounds,
  waveformPeaks,
  DEFAULT_POPUP_DESIGN,
  NOTES_PER_SPREAD,
  NOTE_MAX_TILT_DEG,
  PANEL_SLOTS,
  POPUP_FALLBACK,
  POPUP_OCCASIONS,
  POPUP_SHOWPIECE_DESIGNS,
  SIGN_FONTS,
  SIGN_INKS,
  attachmentKinds,
  availableInks,
  effectiveInk,
  normalizeSignStyle,
  popupDesignFor,
  popupDesignTier,
  popupLift,
  openPose,
  OPEN_SECONDS,
  liftPeakSeconds,
  signatureLine,
  spreadCount,
  spreadOf,
  spreadPlacements,
} from './popupCard';

describe('occasions and designs', () => {
  it('offers six included occasions, each with a distinct design', () => {
    expect(POPUP_OCCASIONS).toHaveLength(6);
    expect(new Set(POPUP_OCCASIONS.map((o) => o.design)).size).toBe(6);
    for (const o of POPUP_OCCASIONS) expect(popupDesignTier(o.design)).toBe('included');
  });

  it('every other design is a showpiece whose fallback is included', () => {
    expect(POPUP_SHOWPIECE_DESIGNS.length + POPUP_OCCASIONS.length).toBe(CARD_DESIGN_IDS.length);
    for (const id of POPUP_SHOWPIECE_DESIGNS) {
      expect(popupDesignTier(id)).toBe('showpiece');
      expect(popupDesignTier(POPUP_FALLBACK[id])).toBe('included');
    }
  });

  it('a locked showpiece renders its fallback; unlocked or included renders itself', () => {
    expect(popupDesignFor('none', false)).toBe(DEFAULT_POPUP_DESIGN);
    expect(popupDesignFor('owambe', false)).toBe('garden-gate');
    expect(popupDesignFor('owambe', true)).toBe('owambe');
    expect(popupDesignFor('cloud-nine', false)).toBe('cloud-nine');
  });
});

describe('signature style', () => {
  it('normalizes junk to the default and keeps valid choices', () => {
    expect(normalizeSignStyle(null)).toEqual({ v: 1, kind: 'type', ink: 'midnight', font: 'caveat' });
    expect(normalizeSignStyle({ kind: 'ink', ink: 'gold', font: 'sacramento' })).toEqual({
      v: 1,
      kind: 'ink',
      ink: 'gold',
      font: 'sacramento',
    });
    expect(normalizeSignStyle({ kind: 'x', ink: 'neon', font: 'comic' }).ink).toBe('midnight');
    expect(normalizeSignStyle([1, 2]).kind).toBe('type');
  });

  it('foil inks are showpiece-only and fall back to plain ink when locked', () => {
    expect(availableInks(false).every((i) => !i.foil)).toBe(true);
    expect(availableInks(true)).toHaveLength(SIGN_INKS.length);
    const gold = normalizeSignStyle({ ink: 'gold' });
    expect(effectiveInk(gold, false).id).toBe('midnight');
    expect(effectiveInk(gold, true).id).toBe('gold');
  });

  it('every font has a family and a sane scale', () => {
    for (const f of SIGN_FONTS) {
      expect(f.family).toMatch(/cursive$/);
      expect(f.scale).toBeGreaterThan(0.5);
      expect(f.scale).toBeLessThan(2);
    }
  });
});

describe('what a signer left', () => {
  it('lists photo, video and voice icons in a fixed order', () => {
    expect(attachmentKinds({ mediaType: 'text' })).toEqual([]);
    expect(attachmentKinds({ mediaType: 'photo', url: 'u', voiceUrl: 'v' })).toEqual(['photo', 'voice']);
    expect(attachmentKinds({ mediaType: 'video', url: 'u' })).toEqual(['video']);
    // A photo row whose media failed to sign shows no camera icon.
    expect(attachmentKinds({ mediaType: 'photo', url: null })).toEqual([]);
  });

  it('clips the handwritten line at a word boundary', () => {
    expect(signatureLine('Happy birthday!')).toEqual({ line: 'Happy birthday!', clipped: false });
    const long = 'word '.repeat(60);
    const { line, clipped } = signatureLine(long, 40);
    expect(clipped).toBe(true);
    expect(line.endsWith('…')).toBe(true);
    expect(line.length).toBeLessThanOrEqual(41);
    expect(line).not.toMatch(/ …$/);
    expect(signatureLine(null)).toEqual({ line: '', clipped: false });
  });
});

describe('placement', () => {
  it('counts spreads', () => {
    expect(spreadCount(0)).toBe(1);
    expect(spreadCount(NOTES_PER_SPREAD)).toBe(1);
    expect(spreadCount(NOTES_PER_SPREAD + 1)).toBe(2);
    expect(spreadOf(NOTES_PER_SPREAD - 1)).toBe(0);
    expect(spreadOf(NOTES_PER_SPREAD)).toBe(1);
  });

  it('alternates panels, fills slots in order and is seeded by id', () => {
    const ids = Array.from({ length: 13 }, (_, i) => `c${i}`);
    const p0 = spreadPlacements(ids, 0);
    expect(p0).toHaveLength(NOTES_PER_SPREAD);
    expect(p0[0].panel).toBe('left');
    expect(p0[1].panel).toBe('right');
    expect(p0[2].slot).toBe(PANEL_SLOTS[1]);
    const p1 = spreadPlacements(ids, 1);
    expect(p1.map((p) => p.index)).toEqual([10, 11, 12]);
    // Same id → same tilt, wherever it sits.
    const again = spreadPlacements(['x', 'c0'], 0);
    expect(again[1].tiltDeg).toBe(p0[0].tiltDeg);
    for (const p of p0) expect(Math.abs(p.tiltDeg)).toBeLessThanOrEqual(NOTE_MAX_TILT_DEG);
  });

  it('keeps every slot clear of the pop-up at the lower crease', () => {
    for (const s of PANEL_SLOTS) {
      const nearCrease = s.u0 < 0.5;
      if (nearCrease) expect(s.v0).toBeGreaterThanOrEqual(0.6);
    }
  });
});

describe('the fold', () => {
  it('lifts from flat to upright as the card opens', () => {
    expect(popupLift(0)).toBe(0);
    expect(popupLift(160)).toBe(1);
    expect(popupLift(400)).toBe(1);
    expect(popupLift(80)).toBeGreaterThan(0.5);
  });
});

describe('waveformPeaks', () => {
  it('returns one normalised bar per slice', () => {
    const s = [0, 0.5, 0, 0.25, 0, 1, 0, 0.1];
    expect(waveformPeaks(s, 4)).toEqual([0.5, 0.25, 1, 0.1]);
  });
  it('never draws nothing: silence and empty input are a low flat line', () => {
    expect(waveformPeaks([], 3)).toEqual([0.08, 0.08, 0.08]);
    expect(waveformPeaks([0, 0, 0, 0], 2)).toEqual([0.08, 0.08]);
  });
  it('handles more bars than samples', () => {
    expect(waveformPeaks([1], 3)).toHaveLength(3);
  });
});

describe('inkBounds', () => {
  const img = (w: number, h: number, on: Array<[number, number]>) => {
    const a = new Uint8ClampedArray(w * h * 4);
    for (const [x, y] of on) a[(y * w + x) * 4 + 3] = 255;
    return a;
  };
  it('is null for an empty pad', () => {
    expect(inkBounds(img(4, 4, []), 4, 4)).toBeNull();
  });
  it('boxes every drawn pixel, padded and clamped to the image', () => {
    expect(inkBounds(img(10, 8, [[2, 3], [5, 4]]), 10, 8)).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    expect(inkBounds(img(10, 8, [[0, 0], [9, 7]]), 10, 8, 3)).toEqual({ x: 0, y: 0, w: 10, h: 8 });
  });
  it('ignores near-transparent anti-aliasing dust below the threshold', () => {
    const a = img(5, 5, [[2, 2]]);
    a[(0 * 5 + 0) * 4 + 3] = 4;
    expect(inkBounds(a, 5, 5)).toEqual({ x: 2, y: 2, w: 1, h: 1 });
  });
});

describe('openPose', () => {
  it('starts closed and flat, ends open and standing', () => {
    const a = openPose(0, 3);
    expect(a.fold).toBe(0);
    expect(a.lift).toEqual([0, 0, 0]);
    expect(a.done).toBe(false);
    const b = openPose(OPEN_SECONDS, 3);
    expect(b.fold).toBe(1);
    expect(b.lift).toEqual([1, 1, 1]);
    expect(b.done).toBe(true);
  });
  it('swings the cover before the pop-up stands, back layer first', () => {
    const early = openPose(0.5, 3);
    expect(early.fold).toBeGreaterThan(0.2);
    expect(early.lift[0]).toBe(0);
    const mid = openPose(1.0, 3);
    expect(mid.lift[0]).toBeGreaterThan(mid.lift[2]);
  });
  it('springs past standing before it settles', () => {
    const peak = Math.max(...Array.from({ length: 200 }, (_, i) => openPose((i / 200) * OPEN_SECONDS, 3).lift[0]));
    expect(peak).toBeGreaterThan(1.03);
    expect(peak).toBeLessThan(1.2);
    expect(liftPeakSeconds(0)).toBeLessThan(OPEN_SECONDS);
  });
  it('clamps time outside the timeline', () => {
    expect(openPose(-3, 2)).toEqual(openPose(0, 2));
    expect(openPose(99, 2)).toEqual(openPose(OPEN_SECONDS, 2));
  });
});
