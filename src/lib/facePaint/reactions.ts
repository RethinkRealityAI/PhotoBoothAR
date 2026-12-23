/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Paints that answer a face: which expression spreads the second coat, what
 * bursts out with it, and what the booth's "Try this" card says. PURE and tiny,
 * because the booth reads it; the drawing lives in livePaints.ts, which only the
 * lazily loaded paint layer pulls in.
 *
 * Only `smile` and `mouthOpen`: every tracker sees those (engineSelect.ts
 * XR8_CALIBRATED_SOURCES), and raised eyebrows are the event's "next Frame".
 */
import type { BurstStyle, TriggerConfig, TriggerEngine } from '../studio/triggers';
import { createTriggerEngine, sourceSignal } from '../studio/triggers';
import type { FacePaintSpec } from './spec';

export interface PaintReaction {
  source: 'smile' | 'mouthOpen';
  burst: BurstStyle;
  /** The card's result line: "Open your mouth wide" → this. */
  result: string;
}

export const PAINT_REACTIONS: Readonly<Record<string, PaintReaction>> = {
  'midas-gold': { source: 'mouthOpen', burst: 'goldDust', result: 'You turn to gold' },
  'galaxy-veil': { source: 'smile', burst: 'starfall', result: 'Your stars light up' },
  'molten-lava': { source: 'mouthOpen', burst: 'fire', result: 'You erupt' },
  'jack-frost': { source: 'mouthOpen', burst: 'snow', result: 'You freeze over' },
  'light-the-tree': { source: 'smile', burst: 'bells', result: 'Your lights switch on' },
  'midnight-clock': { source: 'mouthOpen', burst: 'fireworks', result: 'The clock strikes twelve' },
  'champagne-pop': { source: 'smile', burst: 'sparkles', result: 'The cork pops' },
  'jade-scales': { source: 'mouthOpen', burst: 'fire', result: 'You turn into a dragon' },
  'ocean-glow': { source: 'smile', burst: 'bubbles', result: 'The sea lights up' },
};

export function paintReaction(design: string | undefined): PaintReaction | null {
  return design !== undefined && Object.hasOwn(PAINT_REACTIONS, design) ? PAINT_REACTIONS[design] : null;
}

/** Trigger ids a paint makes for itself. */
export const PAINT_TRIGGER_PREFIX = 'paint:';

/** The burst that goes off with a paint's second coat, as an ordinary trigger. */
export function paintTriggers(designs: readonly (string | undefined)[]): TriggerConfig[] {
  const out: TriggerConfig[] = [];
  for (const d of designs) {
    const r = paintReaction(d);
    if (r === null || out.some((t) => t.source === r.source)) continue;
    out.push({ id: `${PAINT_TRIGGER_PREFIX}${d}`, source: r.source, action: { type: 'burst', style: r.burst }, cooldownMs: 2600 });
  }
  return out;
}

/** The card's own words for a paint's trigger, or null for any other trigger. */
export function paintResult(trigger: Pick<TriggerConfig, 'id'>): string | null {
  return trigger.id.startsWith(PAINT_TRIGGER_PREFIX) ? paintReaction(trigger.id.slice(PAINT_TRIGGER_PREFIX.length))?.result ?? null : null;
}

/* ── the second coat's spread, 0..1 ─────────────────────────────────── */

/** Time to cover the face, to stay after the expression ends, and to fade back, ms. */
export const COAT_SPREAD_MS = 620;
export const COAT_HOLD_MS = 1600;
export const COAT_FADE_MS = 1100;

export interface CoatDriver {
  /** Advance to `nowMs` with the newest expression scores (null = no face). */
  step: (scores: Record<string, number> | null, nowMs: number) => number;
}

/**
 * How far the second coat has spread. It starts on the same crossing as the
 * burst (the same engine, so the same resting-face rules), stays for as long as
 * the guest holds the expression plus a beat for the photo, then fades back.
 */
export function createCoatDriver(design: FacePaintSpec['design']): CoatDriver | null {
  const r = paintReaction(design);
  if (r === null) return null;
  const engine: TriggerEngine = createTriggerEngine([{ id: 'coat', source: r.source, action: { type: 'burst', style: r.burst }, cooldownMs: 0 }]);
  let level = 0, until = -Infinity, last = NaN;
  return {
    step(scores, nowMs) {
      const dt = Number.isFinite(last) ? Math.max(0, Math.min(100, nowMs - last)) : 0;
      last = nowMs;
      if (engine.step(scores, nowMs).length > 0) until = nowMs + COAT_HOLD_MS;
      else if (nowMs < until && scores !== null && sourceSignal(r.source, scores) > 0.45) until = nowMs + COAT_HOLD_MS;
      level = nowMs < until ? Math.min(1, level + dt / COAT_SPREAD_MS) : Math.max(0, level - dt / COAT_FADE_MS);
      return level;
    },
  };
}
