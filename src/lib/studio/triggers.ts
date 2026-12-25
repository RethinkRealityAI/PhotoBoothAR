/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Face-triggered effects engine — PURE logic (no three.js, no DOM), so vitest
 * (node env) exercises every crossing/hysteresis/cooldown path. The booth feeds
 * it MediaPipe FaceLandmarker blendshape scores each detection frame; it emits
 * one-shot events (particle burst / reveal a scene piece / filter pulse).
 *
 * Signals are derived from ARKit-style blendshape category names that
 * FaceLandmarker returns once `outputFaceBlendshapes` is enabled
 * (mouthSmileLeft/Right, jawOpen, eyeBlinkLeft/Right, browInnerUp,
 * browOuterUpLeft/Right). Each source runs through EMA smoothing → hysteresis
 * → fire-once-on-enter → cooldown re-arm, so noisy per-frame scores never
 * flicker the effect and a held expression fires exactly once.
 */

export type FaceTriggerSource = 'smile' | 'mouthOpen' | 'wink' | 'browRaise' | 'kiss' | 'headTilt';
/** Hand-gesture sources, scored by src/lib/handGestures.ts from HandLandmarker
 *  landmarks and fed into the SAME scores map as the face blendshapes (keys are
 *  the source names themselves — ARKit categories are `mouthSmileLeft`-style, so
 *  the namespaces cannot collide). */
export type HandTriggerSource = 'fistClench' | 'palmOpen' | 'pinch' | 'peaceSign' | 'handToTemple';
export type TriggerSource = FaceTriggerSource | HandTriggerSource;

/** The first four are year-round; snow · gifts · candyCanes · bells · starfall
 *  are the Christmas set (lib/burstFx.ts draws every one). */
export type BurstStyle =
  | 'confetti' | 'hearts' | 'sparkles' | 'fireworks'
  | 'snow' | 'gifts' | 'candyCanes' | 'bells' | 'starfall'
  // Dec 2026: things that come from the guest, or from nature.
  | 'butterflies' | 'petals' | 'bubbles' | 'kisses' | 'goldDust' | 'fire';

/** Energy-beam looks rendered by BeamFX (src/lib/studio/beam.ts owns timing). */
export type BeamStyle = 'optic' | 'energy' | 'sparkle' | 'lightning';
/** Where a beam erupts from. 'auto' = the firing gesture decides (hand gesture →
 *  hand, face gesture → head). */
export type BeamOrigin = 'auto' | 'head' | 'hand';
/** One-shot piece animations for the `animate` action. */
export type AnimatePreset = 'shake' | 'pulse' | 'spin' | 'pop';

/** What a fired trigger does. `reveal` targets a scene object by id; `filterPulse`
 *  temporarily applies a shader (defaults to the scene's ambient filter); `beam`
 *  fires an energy blast (`color: 'auto'` resolves from the emitting piece's
 *  lens-region hex at fire time); `animate` plays a one-shot preset on a piece. */
export type TriggerAction =
  | { type: 'burst'; style: BurstStyle }
  | { type: 'reveal'; objectId: string }
  | { type: 'filterPulse'; shaderId?: string; durationMs?: number }
  | { type: 'beam'; style: BeamStyle; origin?: BeamOrigin; color?: string; objectId?: string; durationMs?: number }
  | { type: 'animate'; objectId: string; preset: AnimatePreset }
  /** The guest's booth moves on to its next Frame (Booth.tsx owns which). */
  | { type: 'nextFrame' };

/**
 * OFF since Dec 25 2026 (owner: "remove the frame switching with eyebrows
 * gesture for now"). While false, no guest booth acts on a `nextFrame` trigger,
 * the booth's gesture hints never mention it, and neither the host wizard nor
 * the Studio offers it. A saved trigger is kept, only ignored. Flip to true to
 * bring it back; an event also needs 'brow-next-frame' in its power-ups.
 */
export const NEXT_FRAME_GESTURE: boolean = false;

export interface TriggerConfig {
  id: string;
  source: TriggerSource;
  action: TriggerAction;
  /** Minimum ms between fires of THIS trigger (default 2500). */
  cooldownMs?: number;
}

/** Emitted by the engine when a trigger fires on an enter-crossing. */
export interface TriggerEvent {
  configId: string;
  source: TriggerSource;
  action: TriggerAction;
  /** nowMs at which it fired (the value passed to step()). */
  t: number;
}

export const FACE_TRIGGER_SOURCES: readonly FaceTriggerSource[] = ['smile', 'mouthOpen', 'wink', 'browRaise', 'kiss', 'headTilt'];
export const HAND_TRIGGER_SOURCES: readonly HandTriggerSource[] = [
  'fistClench',
  'palmOpen',
  'pinch',
  'peaceSign',
  'handToTemple',
];
/** Face first, hands after — order preserved so existing chip UIs don't reshuffle. */
export const TRIGGER_SOURCES: readonly TriggerSource[] = [...FACE_TRIGGER_SOURCES, ...HAND_TRIGGER_SOURCES];
export const BURST_STYLES: readonly BurstStyle[] = [
  'confetti', 'hearts', 'sparkles', 'fireworks',
  'snow', 'gifts', 'candyCanes', 'bells', 'starfall',
  'butterflies', 'petals', 'bubbles', 'kisses', 'goldDust', 'fire',
];
export const BEAM_STYLES: readonly BeamStyle[] = ['optic', 'energy', 'sparkle', 'lightning'];
export const ANIMATE_PRESETS: readonly AnimatePreset[] = ['shake', 'pulse', 'spin', 'pop'];

export function isHandSource(s: TriggerSource): s is HandTriggerSource {
  return (HAND_TRIGGER_SOURCES as readonly string[]).includes(s);
}

/** Does this trigger set need the hand landmarker at all? Drives lazy init —
 *  false for every legacy config, so no stored scene ever pays for hand tracking. */
export function hasHandSource(triggers: readonly TriggerConfig[]): boolean {
  return triggers.some((t) => isHandSource(t.source));
}

/** Human labels for the studio UI (kept here so they stay in sync with the union). */
export const TRIGGER_SOURCE_LABELS: Record<TriggerSource, string> = {
  smile: 'Smile',
  mouthOpen: 'Open mouth',
  wink: 'Wink',
  browRaise: 'Raise brows',
  kiss: 'Blow a kiss',
  headTilt: 'Tilt head',
  fistClench: 'Clench fist',
  palmOpen: 'Open palm',
  pinch: 'Pinch',
  peaceSign: 'Peace sign',
  handToTemple: 'Hand to temple',
};
export const BURST_STYLE_LABELS: Record<BurstStyle, string> = {
  confetti: 'Foil confetti',
  hearts: 'Hearts',
  sparkles: 'Gold glitter',
  fireworks: 'Fireworks',
  snow: 'Snow flurry',
  gifts: 'Present drop',
  candyCanes: 'Candy canes',
  bells: 'Jingle bells',
  starfall: 'Shooting stars',
  butterflies: 'Butterflies',
  petals: 'Rose petals',
  bubbles: 'Soap bubbles',
  kisses: 'Blown kisses',
  goldDust: 'Gold dust',
  fire: 'Fire breath',
};
export const BEAM_STYLE_LABELS: Record<BeamStyle, string> = {
  optic: 'Optic blast',
  energy: 'Energy blast',
  sparkle: 'Sparkle stream',
  lightning: 'Lightning arc',
};
export const ANIMATE_PRESET_LABELS: Record<AnimatePreset, string> = {
  shake: 'Shake',
  pulse: 'Pulse',
  spin: 'Spin',
  pop: 'Pop',
};

/** EMA weight applied per detection step (~30/s). Higher = snappier, noisier. */
const ALPHA = 0.35;
/** Hand detections arrive at roughly half the face cadence (~15/s), so a shared
 *  0.35 would make a held fist take ~400ms to register — hand sources get a
 *  snappier per-source alpha instead. */
const SOURCE_ALPHA: Partial<Record<TriggerSource, number>> = {
  fistClench: 0.5,
  palmOpen: 0.5,
  pinch: 0.5,
  peaceSign: 0.5,
  handToTemple: 0.5,
};
/**
 * FACE sources smooth by ELAPSED TIME, not per step: α = 1 − exp(−dt/τ), with τ
 * chosen so a 30/s detection cadence reproduces the historical 0.35 per step
 * EXACTLY (1 − exp(−(1000/30)/τ) = 0.35). A phone that only manages 10 det/s
 * used to need three times as long to fire the same smile (0.35 per step either
 * way); now the same held expression fires after the same wall-clock time. It
 * also makes the extra face steps the loops take on hand-only ticks harmless:
 * they arrive with a small dt and move the EMA by a correspondingly small step.
 *
 * Hand sources keep their per-SAMPLE α: hand inference self-gates at 66ms, and
 * a per-time α on the 150ms idle cadence would let ONE sample after an idle
 * stretch cross enter by itself — the phantom fire the stale-source rule exists
 * to prevent (see step()).
 */
export const FACE_EMA_REF_DT_MS = 1000 / 30;
export const FACE_EMA_TAU_MS = -FACE_EMA_REF_DT_MS / Math.log(1 - ALPHA);
/** A step after a long gap (loop paused, tab hidden) moves at most as far as four
 *  reference steps — never a snap to the new value on one sample. */
const FACE_EMA_MAX_DT_MS = 4 * FACE_EMA_REF_DT_MS;

/** The face EMA weight for a step `dtMs` after the channel's previous one. */
export function faceEmaAlpha(dtMs: number): number {
  if (!(dtMs > 0)) return 0;
  return 1 - Math.exp(-Math.min(dtMs, FACE_EMA_MAX_DT_MS) / FACE_EMA_TAU_MS);
}

/**
 * REST-RELATIVE smile and brow. Some faces rest high: measured on a real guest,
 * mouthSmileLeft/Right at rest read 0.692 / 0.542 — a 0.617 mean, ABOVE smile's
 * enter (0.55). That guest primed "engaged" and, since their rest never drops to
 * exit (0.35), could never re-arm, so no smile of theirs ever fired.
 *
 * Each such channel tracks the face's own rest level (the same asymmetric
 * tracker xr8Expressions uses for 8th Wall's brows: follows DOWN fast, UP
 * slowly, so it settles on the rest pose rather than on a held expression) and
 * scores the rise above it, rescaled to keep the 0..1 range. Rest below
 * REST_FREE is ignored entirely, so a neutral face — every test fixture and the
 * overwhelming common case — scores byte-identically to the absolute signal.
 * The rest is capped at REST_MAX so a smile held for a long time cannot pull it
 * to the ceiling, where the rescale would amplify noise.
 */
export const REST_DOWN_TAU_MS = 250;
export const REST_UP_TAU_MS = 6000;
export const REST_FREE = 0.1;
export const REST_MAX = 0.7;
const REST_RELATIVE_SOURCES: ReadonlySet<TriggerSource> = new Set<TriggerSource>(['smile', 'browRaise', 'kiss']);
/** The blendshape keys whose PRESENCE means a face was scored this step — an
 *  absent face must hold the rest level, not drag it to zero. */
const REST_KEYS: Partial<Record<TriggerSource, readonly string[]>> = {
  smile: ['mouthSmileLeft', 'mouthSmileRight'],
  browRaise: ['browInnerUp'],
  kiss: ['mouthPucker'],
};

/** A raw 0..1 signal scored relative to a tracked rest level (pure). */
export function restRelativeSignal(raw: number, rest: number): number {
  const b = Math.max(0, Math.min(REST_MAX, rest) - REST_FREE);
  if (b === 0) return raw;
  return Math.max(0, (raw - b) / (1 - b));
}

/** Advance a rest tracker by one sample `dtMs` after the last (pure). */
export function trackRest(rest: number, raw: number, dtMs: number): number {
  if (!(dtMs > 0)) return rest;
  const tau = raw < rest ? REST_DOWN_TAU_MS : REST_UP_TAU_MS;
  return rest + (raw - rest) * (1 - Math.exp(-dtMs / tau));
}

const DEFAULT_COOLDOWN_MS = 2500;
/** An open mouth past this holds the "next Frame" cue back. */
const NEXT_FRAME_MOUTH_MAX = 0.3;
/**
 * A wink counts while the OTHER eye stays at/below WINK_OTHER_MAX and the
 * closed eye leads it by at least WINK_MIN_GAP. The old rule (other eye ≤ 0.25)
 * never fired on a phone (Nov 2026): a real wink lifts the cheek and half-closes
 * the open eye too, so MediaPipe reads it around 0.3-0.45. A blink closes both
 * eyes together, so the gap rule still rejects it.
 */
export const WINK_OTHER_MAX = 0.45;
export const WINK_MIN_GAP = 0.3;

/** Per-source hysteresis band: fire when the smoothed signal crosses `enter`,
 *  re-arm only once it drops back to `exit`. jawOpen sits a touch lower; hand
 *  gestures are noisier and slower-sampled, so their bands are wider. */
const THRESHOLDS: Record<TriggerSource, { enter: number; exit: number }> = {
  smile: { enter: 0.55, exit: 0.35 },
  mouthOpen: { enter: 0.5, exit: 0.3 },
  wink: { enter: 0.55, exit: 0.35 },
  // Lower than the mouth cues. Measured in the running booth (MediaPipe on
  // video): a clear raise averages only 0.38-0.46 over inner and outer brows, a
  // resting face 0.05, a smile or an open mouth under 0.22. At the old 0.55 an
  // eyebrow cue all but never fired.
  browRaise: { enter: 0.3, exit: 0.17 },
  // mouthPucker sits near 0 on a resting face and runs past 0.9 on a real pout.
  kiss: { enter: 0.62, exit: 0.35 },
  headTilt: { enter: 0.6, exit: 0.3 },
  fistClench: { enter: 0.62, exit: 0.38 },
  palmOpen: { enter: 0.62, exit: 0.38 },
  pinch: { enter: 0.6, exit: 0.35 },
  peaceSign: { enter: 0.65, exit: 0.4 },
  handToTemple: { enter: 0.6, exit: 0.35 },
};

/** Shared empty score map for null/absent frames (drives decay-to-zero). */
const EMPTY: Record<string, number> = {};

/** Score key faceRig writes beside the blendshapes: how far the head leans. */
export const HEAD_TILT_KEY = 'headTilt';
/** A lean this far to either side scores 1 (so 0.6, the enter level, is 24°). */
export const HEAD_TILT_FULL_DEG = 40;

/** Head roll in degrees → the headTilt signal (either way counts). */
export function headTiltScore(rollDeg: number): number {
  return Number.isFinite(rollDeg) ? Math.min(1, Math.abs(rollDeg) / HEAD_TILT_FULL_DEG) : 0;
}

/** Raw 0..1 signal for a source from a blendshape score map (missing keys = 0). */
export function sourceSignal(source: TriggerSource, scores: Record<string, number>): number {
  const g = (k: string): number => {
    const v = scores[k];
    return typeof v === 'number' && isFinite(v) ? v : 0;
  };
  // Hand sources are pre-scored by handGestures.ts under their own names.
  if (isHandSource(source)) return g(source);
  switch (source) {
    case 'smile':
      return (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
    case 'mouthOpen':
      return g('jawOpen');
    case 'wink': {
      // Asymmetry required: the winking eye's blink counts ONLY while the other
      // eye stays open (≤ WINK_OTHER_MAX). A normal blink closes both → 0.
      const l = g('eyeBlinkLeft');
      const rr = g('eyeBlinkRight');
      const closed = Math.max(l, rr);
      const open = Math.min(l, rr);
      return open <= WINK_OTHER_MAX && closed - open >= WINK_MIN_GAP ? closed : 0;
    }
    case 'browRaise': {
      const inner = g('browInnerUp');
      const hasOuter = 'browOuterUpLeft' in scores || 'browOuterUpRight' in scores;
      if (!hasOuter) return inner;
      const outer = (g('browOuterUpLeft') + g('browOuterUpRight')) / 2;
      return (inner + outer) / 2;
    }
    case 'kiss':
      // A pout with the jaw dropped is an "ooh", not a kiss.
      return g('jawOpen') > 0.35 ? 0 : g('mouthPucker');
    case 'headTilt':
      return g(HEAD_TILT_KEY);
  }
}

interface Channel {
  cfg: TriggerConfig;
  value: number;      // EMA-smoothed signal
  engaged: boolean;   // inside the hysteresis band (past enter, not yet back to exit)
  lastFire: number;   // ms of the last fire (−∞ until first)
  started: boolean;   // seen the first sample (which never fires — no crossing yet)
  lastMs: number;     // nowMs of the last step that advanced this channel
  rest: number;       // tracked rest level (REST_RELATIVE_SOURCES only)
  restPrimed: boolean;
}

export interface TriggerEngine {
  /**
   * Advance every trigger by one detection frame. `scores` null/absent decays
   * all signals toward 0 (never crashes). Returns the events that fired THIS
   * step (usually empty). `nowMs` drives cooldown — pass a monotonic clock.
   *
   * `staleSources` lists sources with NO new sample this tick: each is skipped
   * ENTIRELY — value, engagement and priming all held, no fire evaluation.
   *
   * Holding is deliberately not the same as feeding 0. Hand inference runs at
   * 66ms (150ms idle) against a ~33ms face clock, so the face-only ticks in
   * between carry no information about the hand. Re-feeding the last hand score
   * on those ticks let ONE 1.0 frame ride the EMA over `enter` by itself
   * (α 0.5: 0.50 → 0.75 at +33ms, past 0.62) and fire with no hand in frame;
   * feeding 0 instead would sawtooth a genuinely HELD gesture so it never fires.
   * A hand that has actually LEFT is the third case, and the caller signals it
   * with explicit zeros — see mergeDetectionScores + HAND_STALE_MS.
   */
  step(
    scores: Record<string, number> | null,
    nowMs: number,
    staleSources?: ReadonlySet<TriggerSource>,
  ): TriggerEvent[];
}

export function createTriggerEngine(configs: TriggerConfig[]): TriggerEngine {
  const channels: Channel[] = configs.map((cfg) => ({
    cfg,
    value: 0,
    engaged: false,
    lastFire: -Infinity,
    started: false,
    lastMs: 0,
    rest: 0,
    restPrimed: false,
  }));

  return {
    step(scores, nowMs, staleSources) {
      const src = scores ?? EMPTY;
      const events: TriggerEvent[] = [];
      for (const ch of channels) {
        // No sample for this source this tick → hold everything (see the doc on
        // TriggerEngine.step). Skipped BEFORE priming so the first real sample
        // still primes without firing.
        if (staleSources !== undefined && staleSources.has(ch.cfg.source)) continue;
        let target = sourceSignal(ch.cfg.source, src);
        if (REST_RELATIVE_SOURCES.has(ch.cfg.source)) {
          // Track the rest only while a face is actually scored; time still
          // advances (lastMs below), so a face returning after a gap does not
          // snap the rest to its first frame.
          const keys = REST_KEYS[ch.cfg.source] ?? [];
          if (keys.some((k) => typeof src[k] === 'number')) {
            if (!ch.restPrimed) {
              ch.rest = target;
              ch.restPrimed = true;
            } else {
              ch.rest = trackRest(ch.rest, target, nowMs - ch.lastMs);
            }
          }
          target = restRelativeSignal(target, ch.rest);
        }
        // Eyebrows go up with a wide open mouth: that guest wants the mouth's
        // effect, not to lose the Frame they are posing in.
        if (ch.cfg.action.type === 'nextFrame' && sourceSignal('mouthOpen', src) > NEXT_FRAME_MOUTH_MAX) target = 0;
        const th = THRESHOLDS[ch.cfg.source];
        if (!ch.started) {
          // Prime with the first sample WITHOUT firing: if the guest is already
          // mid-expression at engine start there is no enter-crossing to fire on.
          ch.value = target;
          ch.started = true;
          ch.engaged = target >= th.enter;
          ch.lastMs = nowMs;
          continue;
        }
        const handAlpha = SOURCE_ALPHA[ch.cfg.source];
        const alpha = handAlpha ?? faceEmaAlpha(nowMs - ch.lastMs);
        ch.lastMs = nowMs;
        ch.value += alpha * (target - ch.value);
        if (!ch.engaged) {
          if (ch.value >= th.enter) {
            ch.engaged = true; // enter-crossing
            const cd = ch.cfg.cooldownMs ?? DEFAULT_COOLDOWN_MS;
            if (nowMs - ch.lastFire >= cd) {
              ch.lastFire = nowMs;
              events.push({ configId: ch.cfg.id, source: ch.cfg.source, action: ch.cfg.action, t: nowMs });
            }
          }
        } else if (ch.value <= th.exit) {
          ch.engaged = false; // re-arm; the next enter-crossing may fire (cooldown permitting)
        }
      }
      return events;
    },
  };
}

/* — detection-frame merge (the booth + studio rAF loops share this) --------- */

/** A hand stash older than this is treated as GONE, not as "between
 *  inferences": the idle hand cadence is 150ms, so 250ms means the detector has
 *  actually stopped producing (video not ready, face lockout, gate skip — every
 *  early return in handRig.detectHandsNow leaves the stash frozen while the
 *  ~33ms face clock keeps stepping the engine). */
export const HAND_STALE_MS = 250;

/** Every hand source, as a set — the `staleSources` argument on a face-only tick. */
export const HAND_SOURCE_SET: ReadonlySet<TriggerSource> = new Set<TriggerSource>(HAND_TRIGGER_SOURCES);

/** Explicit zeros for every hand key: an EXPIRED stash must decay the channels,
 *  which absent keys also do — but stated outright so the intent is readable. */
const HAND_ZEROS: Record<string, number> = Object.freeze(
  Object.fromEntries(HAND_TRIGGER_SOURCES.map((k) => [k, 0])),
) as Record<string, number>;

export interface HandScoreFrame {
  scores: Record<string, number>;
  /** performance.now() of the detection that produced `scores`. */
  t: number;
}

export interface MergedDetectionScores {
  scores: Record<string, number> | null;
  /** Pass straight to engine.step's third argument. */
  stale?: ReadonlySet<TriggerSource>;
}

/**
 * Combine the face and hand stashes for ONE engine step.
 *
 * The two detectors run on different clocks (face ~33ms, hands 66/150ms), and
 * the loops step the engine whenever EITHER produced a new frame. Spreading the
 * hand stash on every one of those ticks replays the same sample into the EMA,
 * which is enough to fire a hand trigger on its own — the "beams fire with no
 * hand in frame" bug. Three cases, and only the first carries new hand data:
 *   - fresh hand frame        → merge it (hand keys last: an explicit gesture
 *                               wins any future name collision with a blendshape)
 *   - between inferences      → face scores only + the hand sources marked STALE
 *                               (held, not decayed — a held fist must survive
 *                               the ~2-4 face ticks between hand inferences)
 *   - stash older than 250ms  → explicit hand zeros, so a gesture whose detector
 *                               has stopped decays away instead of latching
 * `hand === null` (no hand tracking, or none yet) leaves the hand keys absent,
 * which sourceSignal already reads as 0 — identical to today for every scene
 * with no hand trigger.
 */
export function mergeDetectionScores(
  faceScores: Record<string, number> | null | undefined,
  hand: HandScoreFrame | null | undefined,
  handChanged: boolean,
  nowMs: number,
): MergedDetectionScores {
  const face = faceScores ?? null;
  if (!hand) return { scores: face };
  if (handChanged) return { scores: { ...(face ?? {}), ...hand.scores } };
  if (nowMs - hand.t > HAND_STALE_MS) return { scores: { ...(face ?? {}), ...HAND_ZEROS } };
  return { scores: face, stale: HAND_SOURCE_SET };
}

/* — scene-visibility + effect resolution ----------------------------------- *
 * These were previously inline in three places (Booth, StudioStage,
 * StudioPreview) and had DRIFTED: the booth exempts a reveal target from the
 * studio's eye toggle, while StudioPreview ANDed the two conditions, so an
 * eye-hidden reveal target could never appear in Preview no matter how often the
 * trigger fired. One predicate, one behaviour.
 */

/** Ids of every scene object some trigger reveals. */
export function revealTargetIdsOf(triggers: readonly TriggerConfig[]): Set<string> {
  const s = new Set<string>();
  for (const t of triggers) if (t.action.type === 'reveal') s.add(t.action.objectId);
  return s;
}

/**
 * Should this layer render right now?
 *
 * A reveal target is governed ONLY by whether its trigger has fired — the eye
 * toggle in the Layers panel is an editor convenience and must not silently
 * disable a guest-facing surprise. Everything else honours `hidden`.
 */
export function isLayerVisible(
  layer: { id: string; hidden?: boolean },
  revealTargets: ReadonlySet<string>,
  revealed: ReadonlySet<string>,
): boolean {
  return revealTargets.has(layer.id) ? revealed.has(layer.id) : layer.hidden !== true;
}

/**
 * Which shader a filterPulse should actually switch to, or null when the pulse
 * would be invisible.
 *
 * A `filterPulse` with no explicit shaderId falls back to the scene's own
 * ambient filter — which IS what is already on screen, so the default trigger
 * the authoring UI offered ("Smile → Filter pulse") was a guaranteed no-op in
 * the booth AND in Preview, with nothing telling the host. Returning null makes
 * that case explicit so callers can skip the work and the editor can warn.
 */
export function resolvePulseShader(requested: string | undefined, current: string): string | null {
  const target = requested && requested !== 'none' ? requested : null;
  if (!target) return null;              // nothing distinct requested
  if (target === current) return null;   // pulsing to what is already showing
  return target;
}

/**
 * What the effect id should be when a pulse ends. Restores `prior` ONLY if the
 * pulse shader is still the one showing — a guest who picks their own filter
 * during the ~1.2s pulse used to have that choice silently reverted.
 */
export function pulseRestoreValue(current: string, target: string, prior: string): string {
  return current === target ? prior : current;
}

/** Guest-facing hint per source. */
export const TRIGGER_HINT_LABELS: Record<TriggerSource, string> = {
  smile: 'Smile for a surprise',
  mouthOpen: 'Open your mouth for a surprise',
  wink: 'Wink for a surprise',
  browRaise: 'Raise your brows for a surprise',
  kiss: 'Blow a kiss for a surprise',
  headTilt: 'Tilt your head for a surprise',
  fistClench: 'Make a fist to fire',
  palmOpen: 'Open your palm to blast',
  pinch: 'Pinch your fingers for magic',
  peaceSign: 'Throw a peace sign',
  handToTemple: 'Touch your temple to fire',
};

/**
 * The booth's one-line hint for a scene's triggers, or null when there are none.
 * The booth used to hard-code "Smile for a surprise" regardless of what the host
 * actually authored, so a wink-triggered scene told every guest to smile.
 */
export function triggerHintText(triggers: readonly TriggerConfig[]): string | null {
  const sources = new Set<TriggerSource>();
  for (const t of triggers) sources.add(t.source);
  if (sources.size === 0) return null;
  if (sources.size === 1) return TRIGGER_HINT_LABELS[[...sources][0]];
  const list = [...sources];
  const hands = list.filter((s) => isHandSource(s)).length;
  if (hands === list.length) return 'Try a hand gesture for a surprise';
  if (hands > 0) return 'Make a face or a gesture for a surprise';
  return 'Make a face for a surprise';
}

/**
 * Should the booth run detection + the trigger engine right now?
 *
 * Includes the COUNTDOWN deliberately: the gate used to be `phase === 'camera'`
 * alone, so from the instant a guest tapped the shutter with a timer until the
 * JPEG was composited, no expression could fire anything — i.e. the smile people
 * actually make for the shutter was the one smile that never worked. Both
 * TriggerEffects and StageCanvas are already mounted during the countdown, so a
 * burst fired at t-1s composites into the capture.
 */
export function shouldRunTriggers(
  source: string,
  hasTriggers: boolean,
  phase: string,
  ready: boolean,
): boolean {
  if (source !== 'db' || !hasTriggers || !ready) return false;
  return phase === 'camera' || phase === 'countdown';
}

/**
 * Merge the triggers carried by every experience making up the current scene,
 * de-duplicated by id and preserving order.
 *
 * A scene is up to THREE experiences — a 3D attachment, a 2D frame, and a
 * filter — and any of them may carry triggers. The booth previously merged only
 * the first two, because a filter is applied as a bare shaderId string and its
 * Experience was thrown away at the call site. A filter-only scene therefore
 * saved triggers, previewed them correctly in the studio, and could never fire
 * one at the event.
 *
 * Takes `unknown` config blobs so it can sit in front of parseTriggers without
 * the caller pre-validating anything. Drops `nextFrame` while
 * NEXT_FRAME_GESTURE is off.
 */
export function collectTriggers(
  sources: readonly ({ id?: string; config?: { triggers?: unknown } | null } | null | undefined)[],
  nextFrameOn: boolean = NEXT_FRAME_GESTURE,
): TriggerConfig[] {
  const seenExp = new Set<string>();
  const seen = new Set<string>();
  const merged: TriggerConfig[] = [];
  for (const exp of sources) {
    if (!exp?.config?.triggers) continue;
    // The same experience can appear in two slots (a composite is both the
    // attachment and the frame); parse it once.
    if (exp.id !== undefined) {
      if (seenExp.has(exp.id)) continue;
      seenExp.add(exp.id);
    }
    for (const t of parseTriggers(exp.config.triggers)) {
      if (seen.has(t.id) || (!nextFrameOn && t.action.type === 'nextFrame')) continue;
      seen.add(t.id);
      merged.push(t);
    }
  }
  return merged;
}

/**
 * Event-wide triggers step aside for the Look: when the Look (or the paint)
 * already answers a gesture, the event's own answer to it is dropped, so one
 * smile never sets off two effects at once.
 */
export function withEventTriggers(look: readonly TriggerConfig[], event: readonly TriggerConfig[], taken: readonly TriggerSource[] = []): TriggerConfig[] {
  const used = new Set<TriggerSource>([...look.map((t) => t.source), ...taken]);
  return [...look, ...event.filter((t) => !used.has(t.source))];
}

/* — (de)serialization guards ---------------------------------------------- */

function parseAction(a: unknown): TriggerAction | null {
  if (!a || typeof a !== 'object') return null;
  const o = a as Record<string, unknown>;
  if (o.type === 'burst') {
    return (BURST_STYLES as readonly string[]).includes(o.style as string)
      ? { type: 'burst', style: o.style as BurstStyle }
      : null;
  }
  if (o.type === 'reveal') {
    return typeof o.objectId === 'string' && o.objectId ? { type: 'reveal', objectId: o.objectId } : null;
  }
  if (o.type === 'filterPulse') {
    const act: Extract<TriggerAction, { type: 'filterPulse' }> = { type: 'filterPulse' };
    if (typeof o.shaderId === 'string' && o.shaderId) act.shaderId = o.shaderId;
    if (typeof o.durationMs === 'number' && isFinite(o.durationMs) && o.durationMs > 0) act.durationMs = o.durationMs;
    return act;
  }
  if (o.type === 'beam') {
    if (!(BEAM_STYLES as readonly string[]).includes(o.style as string)) return null;
    const act: Extract<TriggerAction, { type: 'beam' }> = { type: 'beam', style: o.style as BeamStyle };
    if (o.origin === 'head' || o.origin === 'hand' || o.origin === 'auto') act.origin = o.origin;
    // `color` is 'auto' or a #rgb/#rrggbb hex; anything else is dropped, keeping
    // the action valid (colour then resolves from the emitting piece).
    if (o.color === 'auto' || (typeof o.color === 'string' && /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(o.color))) {
      act.color = o.color;
    }
    if (typeof o.objectId === 'string' && o.objectId) act.objectId = o.objectId;
    if (typeof o.durationMs === 'number' && isFinite(o.durationMs) && o.durationMs > 0) act.durationMs = o.durationMs;
    return act;
  }
  if (o.type === 'animate') {
    if (typeof o.objectId !== 'string' || !o.objectId) return null;
    return (ANIMATE_PRESETS as readonly string[]).includes(o.preset as string)
      ? { type: 'animate', objectId: o.objectId, preset: o.preset as AnimatePreset }
      : null;
  }
  if (o.type === 'nextFrame') return { type: 'nextFrame' };
  return null;
}

/**
 * Validate untrusted JSON (config jsonb) into TriggerConfig[]. Non-array input,
 * or nothing valid inside, → []. Individual malformed items are dropped, never
 * throwing, so one bad row can't lose the good ones.
 */
export function parseTriggers(input: unknown): TriggerConfig[] {
  if (!Array.isArray(input)) return [];
  const out: TriggerConfig[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || !o.id) continue;
    if (!(TRIGGER_SOURCES as readonly string[]).includes(o.source as string)) continue;
    const action = parseAction(o.action);
    if (!action) continue;
    const cfg: TriggerConfig = { id: o.id, source: o.source as TriggerSource, action };
    if (typeof o.cooldownMs === 'number' && isFinite(o.cooldownMs) && o.cooldownMs >= 0) {
      cfg.cooldownMs = o.cooldownMs;
    }
    out.push(cfg);
  }
  return out;
}

/**
 * Do two actions do the SAME thing? (type + every field that changes what the
 * guest sees; an absent beam colour/emitter equals 'auto'/scene default.)
 * Moved out of the Magic Triggers form so the add AND the in-place edit share
 * one rule.
 */
export function sameTriggerAction(a: TriggerAction, b: TriggerAction): boolean {
  if (a.type === 'burst' && b.type === 'burst') return a.style === b.style;
  if (a.type === 'beam' && b.type === 'beam') {
    return a.style === b.style && (a.color ?? 'auto') === (b.color ?? 'auto') && (a.objectId ?? '') === (b.objectId ?? '');
  }
  if (a.type === 'reveal' && b.type === 'reveal') return a.objectId === b.objectId;
  if (a.type === 'animate' && b.type === 'animate') return a.objectId === b.objectId && a.preset === b.preset;
  if (a.type === 'filterPulse' && b.type === 'filterPulse') return (a.shaderId ?? '') === (b.shaderId ?? '');
  if (a.type === 'nextFrame' && b.type === 'nextFrame') return true;
  return false;
}

/**
 * Would (source, action) duplicate an existing trigger? `excludeId` skips the
 * row being edited, so saving an edit unchanged is not a "duplicate" of itself.
 */
export function isDuplicateTrigger(
  triggers: readonly TriggerConfig[],
  source: TriggerSource,
  action: TriggerAction,
  excludeId?: string,
): boolean {
  return triggers.some((t) => t.id !== excludeId && t.source === source && sameTriggerAction(t.action, action));
}

/**
 * The action an in-place edit commits. The Magic Triggers form only shows the
 * fields a host picks; a same-type edit keeps everything else the original
 * carried (a Power FX beam's `origin` / `durationMs`), while a beam set back
 * to "Scene default" really does drop its emitter pin.
 */
export function mergeEditedAction(original: TriggerAction, edited: TriggerAction): TriggerAction {
  if (original.type !== edited.type) return edited;
  const merged = { ...original, ...edited } as TriggerAction;
  if (merged.type === 'beam' && edited.type === 'beam' && edited.objectId === undefined) delete merged.objectId;
  if (merged.type === 'filterPulse' && edited.type === 'filterPulse' && edited.shaderId === undefined) delete merged.shaderId;
  return merged;
}
