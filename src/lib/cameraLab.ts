/**
 * Camera lab (/camera-lab, deploy previews + localhost only): the plan and the
 * reading of a run. Pure, tested; the page (pages/dev/CameraLab.tsx) does the
 * camera work.
 *
 * Why it exists: on Samsung phones the booth's picture freezes 1-4 s after a
 * front/back flip (3 of 8 flips on Dec 13 2026) and a re-open brings it back.
 * The booth runs a tracker, two canvases and a recorder beside the camera, so
 * its logs cannot say whether the phone freezes a bare camera too, or which
 * way of switching avoids it. The lab flips a bare camera by itself, one
 * recipe at a time, and counts the freezes per recipe.
 */
import type { Facing } from './camera';

export type LabVariantId = 'base' | 'wait0' | 'wait1500' | 'hd720' | 'overlap' | 'twice' | 'canvas' | 'webgl';

export interface LabVariant {
  id: LabVariantId;
  /** What this recipe changes, in plain words (shown on the page). */
  label: string;
  /** Wait between releasing one camera and opening the other. */
  waitMs: number;
  size: 'fhd' | 'hd';
  /** Open the other camera BEFORE releasing the one in use. */
  overlap: boolean;
  /** After the first picture, release the new camera and open it again at once. */
  twice: boolean;
  /** Something reading every camera frame beside the <video>, as the booth does. */
  consumer: 'none' | 'canvas' | 'webgl';
  /** The <video> is invisible (opacity 0), as in the booth. */
  hiddenVideo: boolean;
}

const base: Omit<LabVariant, 'id' | 'label'> = {
  waitMs: 500, size: 'fhd', overlap: false, twice: false, consumer: 'none', hiddenVideo: false,
};

/** The first entry is the booth's own way of flipping; each other one changes one thing. */
export const LAB_VARIANTS: readonly LabVariant[] = [
  { ...base, id: 'base', label: 'As the booth does it: release, wait 0.5 s, open the other camera' },
  { ...base, id: 'wait0', label: 'No wait between cameras', waitMs: 0 },
  { ...base, id: 'wait1500', label: 'Wait 1.5 s between cameras', waitMs: 1500 },
  { ...base, id: 'hd720', label: 'Smaller picture (1280 x 720)', size: 'hd' },
  { ...base, id: 'overlap', label: 'Open the other camera first, then release the old one', overlap: true },
  { ...base, id: 'twice', label: 'Open the other camera, then re-open it at once', twice: true },
  { ...base, id: 'canvas', label: 'Hidden video drawn to a canvas every frame (the booth picture)', consumer: 'canvas', hiddenVideo: true },
  { ...base, id: 'webgl', label: 'Hidden video uploaded to WebGL every frame (the tracker)', consumer: 'webgl', hiddenVideo: true },
];

export interface LabStep {
  variant: LabVariant;
  /** The camera this flip opens. */
  facing: Facing;
  round: number;
}

/**
 * The run: `rounds` passes over the recipes, two flips each per pass (to the
 * back camera, then to the front), so every recipe is tried early and late and
 * a phone that warms up cannot favour one. `only` keeps the named recipes.
 */
export function labPlan(rounds: number, only: readonly string[] = []): LabStep[] {
  const wanted = only.length > 0 ? LAB_VARIANTS.filter((v) => only.includes(v.id)) : LAB_VARIANTS;
  const steps: LabStep[] = [];
  for (let round = 1; round <= Math.max(1, Math.floor(rounds)); round++) {
    for (const variant of wanted) {
      steps.push({ variant, facing: 'environment', round }, { variant, facing: 'user', round });
    }
  }
  return steps;
}

/** How a frozen picture came back, if it did. */
export type LabBack = 'reattach' | 'self' | 'none';

export interface LabFlipResult {
  variant: LabVariantId;
  facing: Facing;
  /** The camera opened and showed a picture. */
  opened: boolean;
  /** Why it did not (the error's name), or why an overlap fell back. */
  error: string | null;
  /** From the flip's start to the first picture. */
  firstFrameMs: number | null;
  froze: boolean;
  /** From the first picture to the last one before the freeze. */
  frozeAfterMs: number | null;
  back: LabBack | null;
  backAfterMs: number | null;
  /** The camera at the moment the freeze was seen. */
  trackMuted: boolean | null;
  trackState: string | null;
  videoPaused: boolean | null;
  videoTimeMoved: boolean | null;
}

export interface LabVariantSummary {
  variant: LabVariantId;
  flips: number;
  opened: number;
  froze: number;
  /** Median time from first picture to the freeze. */
  medianFrozeAfterMs: number | null;
  backReattach: number;
  backSelf: number;
  backNone: number;
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** One row per recipe that has results, in the lab's own order. */
export function labSummary(results: readonly LabFlipResult[]): LabVariantSummary[] {
  const rows: LabVariantSummary[] = [];
  for (const v of LAB_VARIANTS) {
    const mine = results.filter((r) => r.variant === v.id);
    if (mine.length === 0) continue;
    const frozen = mine.filter((r) => r.froze);
    rows.push({
      variant: v.id,
      flips: mine.length,
      opened: mine.filter((r) => r.opened).length,
      froze: frozen.length,
      medianFrozeAfterMs: median(frozen.flatMap((r) => (r.frozeAfterMs === null ? [] : [r.frozeAfterMs]))),
      backReattach: frozen.filter((r) => r.back === 'reattach').length,
      backSelf: frozen.filter((r) => r.back === 'self').length,
      backNone: frozen.filter((r) => r.back === 'none').length,
    });
  }
  return rows;
}

/** The run in one or two plain sentences (shown at the end of the page). */
export function labVerdict(summary: readonly LabVariantSummary[]): string {
  const tried = summary.filter((s) => s.opened > 0);
  if (tried.length === 0) return 'No camera opened, so there is nothing to read yet.';
  const froze = tried.reduce((n, s) => n + s.froze, 0);
  const opened = tried.reduce((n, s) => n + s.opened, 0);
  if (froze === 0) {
    return `No freeze in ${opened} flips. This phone flips a camera cleanly on a bare page, so the freeze comes from what the booth runs beside the camera.`;
  }
  const baseRow = tried.find((s) => s.variant === 'base');
  const clean = tried.filter((s) => s.froze === 0 && s.opened >= 2).map((s) => s.variant);
  const head = `${froze} of ${opened} flips froze`
    + (baseRow ? ` (the booth's own way: ${baseRow.froze} of ${baseRow.opened})` : '') + '.';
  if (baseRow && baseRow.froze === 0) {
    return `${head} The booth's own way did not freeze on a bare page; the recipes that did are the lead.`;
  }
  return clean.length > 0
    ? `${head} These recipes never froze: ${clean.join(', ')}.`
    : `${head} Every recipe froze at least once, so the phone freezes a bare camera after a switch whatever the page does.`;
}
