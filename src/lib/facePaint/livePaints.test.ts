import { describe, expect, it } from 'vitest';
import { FACE_PAINT_DESIGNS, FACE_PAINT_DESIGN_MAP, defaultColorsFor } from './designs';
import { faceFrameFromUvs } from './features';
import { STANDARD_FACE_UVS } from './faceTopology';
import { MATERIAL_CHANNEL, paintFaceMaterial, paintFacePaint } from './painter';
import { COAT_FADE_MS, COAT_HOLD_MS, COAT_SPREAD_MS, PAINT_REACTIONS, createCoatDriver, paintReaction, paintResult, paintTriggers } from './reactions';
import type { PaintContext } from './shapes';
import { needsMediapipeExpressions } from '../faceEngine/engineSelect';

const frame = faceFrameFromUvs(STANDARD_FACE_UVS, 512);
const LIVE = FACE_PAINT_DESIGNS.filter((d) => d.live);

/** Records the colours a painter used and how much it drew. */
function recorder() {
  const colors = new Set<string>();
  let marks = 0;
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(state, {
    get: (t, p: string) => (p in t ? t[p] : () => { if (p === 'fill' || p === 'stroke' || p === 'fillRect') marks += 1; }),
    set: (t, p: string, v) => { t[p] = v; if ((p === 'fillStyle' || p === 'strokeStyle') && typeof v === 'string') colors.add(v); return true; },
  }) as unknown as PaintContext;
  return { ctx, colors, marks: () => marks };
}

describe('living paints', () => {
  it.each(LIVE.map((d) => d.id))('%s: the material map holds only the four channels', (id) => {
    for (const coat of ['rest', 'react'] as const) {
      const r = recorder();
      const has = paintFaceMaterial(r.ctx, frame, id, coat);
      expect(has).toBe(coat === 'rest' || FACE_PAINT_DESIGN_MAP[id].live!.coat !== undefined);
      for (const c of r.colors) expect(Object.values(MATERIAL_CHANNEL), `${id} ${coat}`).toContain(c);
    }
  });

  it('a paint has a second coat exactly when a gesture sets it off', () => {
    expect(LIVE.filter((d) => d.live!.coat).map((d) => d.id).sort()).toEqual(Object.keys(PAINT_REACTIONS).sort());
  });

  it('one material per colour slot', () => {
    for (const d of LIVE) expect(d.live!.slots, d.id).toHaveLength(d.slots.length);
  });

  it('a still picture (no coat asked for) shows both coats', () => {
    const paint = (coat?: 'rest' | 'react') => {
      const r = recorder();
      paintFacePaint(r.ctx, frame, { design: 'jade-scales', colors: defaultColorsFor('jade-scales'), opacity: 1 }, { coat, grain: false });
      return r.marks();
    };
    expect(paint()).toBe(paint('rest') + paint('react'));
  });

  it('gold slots name a slot the design has', () => {
    for (const d of FACE_PAINT_DESIGNS) if (d.foilSlot !== undefined) expect(d.slots[d.foilSlot], d.id).toBeDefined();
  });
});

describe('paint reactions', () => {
  it('only use expressions the light tracker reads, never the eyebrows (next Frame)', () => {
    for (const id of Object.keys(PAINT_REACTIONS)) {
      const t = paintTriggers([id]);
      expect(t).toHaveLength(1);
      expect(needsMediapipeExpressions(t), id).toBe(false);
      expect(paintResult(t[0])).toBe(PAINT_REACTIONS[id].result);
    }
  });
  it('plain paints, unknown ids and object keys react to nothing', () => {
    for (const id of ['game-day', 'nope', 'constructor', undefined]) expect(paintReaction(id)).toBeNull();
    expect(createCoatDriver('game-day')).toBeNull();
    expect(paintResult({ id: 'event-pu:smile-sparkles' })).toBeNull();
  });
  it('two paints on one gesture fire one burst', () => {
    expect(paintTriggers(['midas-gold', 'molten-lava', 'ocean-glow']).map((t) => t.id)).toEqual(['paint:midas-gold', 'paint:ocean-glow']);
  });

  it('the coat spreads on the expression, holds with it, then fades right off', () => {
    const d = createCoatDriver('midas-gold')!;
    const shut = { jawOpen: 0.02 }, open = { jawOpen: 0.85 };
    let t = 0;
    const run = (scores: Record<string, number> | null, ms: number) => { let v = 0; for (const end = t + ms; t < end; t += 33) v = d.step(scores, t); return v; };
    expect(run(shut, 600)).toBe(0);
    expect(run(open, COAT_SPREAD_MS + 500)).toBe(1);
    expect(run(open, 4000)).toBe(1);
    expect(run(shut, COAT_HOLD_MS - 300)).toBe(1);
    expect(run(shut, COAT_FADE_MS + 700)).toBe(0);
    // And again: it is not a one-shot.
    expect(run(open, COAT_SPREAD_MS + 500)).toBe(1);
    // A lost face lets it go too.
    expect(run(null, COAT_HOLD_MS + COAT_FADE_MS + 200)).toBe(0);
  });
});
