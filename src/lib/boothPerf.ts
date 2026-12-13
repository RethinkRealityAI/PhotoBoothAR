/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The in-booth performance test (`?perf`), PURE half: which switches a tester
 * can flip, how a switch rewrites the booth's URL, what one timed run recorded
 * and what it means in plain words. The panel (components/booth/PerfPanel.tsx)
 * does the measuring inside the REAL booth, with a Prop on a face or a Frame
 * standing in the room, because that is where the picture goes soft and the
 * rate drops; a bare camera page (/camera-perf) cannot show either.
 *
 * Every switch is an existing tester URL flag (or one of the AR page's new
 * ones, lib/world/worldCamera.ts), read when the booth loads, so flipping one
 * reloads the booth with the flag set. None is on for guests.
 */
import type { BoothPictureKind } from './frameBudget';

export const PERF_URL_PARAM = 'perf';
/** sessionStorage: the runs of this tab, so they survive the reload a switch causes. */
export const PERF_RUNS_KEY = 'bw.perfRuns';
export const PERF_MAX_RUNS = 12;
/** How long one timed run measures. */
export const PERF_RUN_SECONDS = 8;

export type PerfMode = 'face' | 'world';

/** Is the panel on for this URL? */
export function perfPanelEnabled(search: string): boolean {
  try {
    const p = new URLSearchParams(search);
    return p.has(PERF_URL_PARAM) && p.get(PERF_URL_PARAM) !== '0';
  } catch {
    return false;
  }
}

/** The AR page (`?ar=`) is world tracking; everything else is the face booth. */
export function perfModeOf(search: string): PerfMode {
  try {
    return new URLSearchParams(search).has('ar') ? 'world' : 'face';
  } catch {
    return 'face';
  }
}

export interface PerfChoice {
  label: string;
  /** URL flags to set; null = remove the flag. */
  set: Readonly<Record<string, string | null>>;
}

export interface PerfSwitch {
  id: string;
  label: string;
  /** One line for the tester: what it trades. */
  hint: string;
  modes: readonly PerfMode[];
  /** choices[0] is what guests get today. */
  choices: readonly PerfChoice[];
}

const CAM_CLEAR = { cam: null, camfps: null, camev: null, camshutter: null, camiso: null } as const;

export const PERF_SWITCHES: readonly PerfSwitch[] = [
  {
    id: 'lock',
    label: 'Picture behind the Prop',
    hint: 'Matched: the camera picture waits for face tracking, so the Prop sits exactly on the face but the picture only updates as fast as tracking. Live: full camera rate, the Prop can trail a little.',
    modes: ['face'],
    choices: [
      { label: 'Matched to tracking', set: { framelock: '1' } },
      { label: 'Live camera', set: { framelock: '0' } },
    ],
  },
  {
    id: 'cam',
    label: 'Camera',
    hint: 'A smaller camera picture is less work for tracking on every frame; photos are taken from the same picture.',
    modes: ['face'],
    choices: [
      { label: 'Full HD', set: { ...CAM_CLEAR, camtune: 'off' } },
      { label: 'HD 720p', set: { ...CAM_CLEAR, cam: '1280x720', camfps: '30', camtune: null } },
      { label: 'HD 720p, ask 60', set: { ...CAM_CLEAR, cam: '1280x720', camfps: '60', camtune: null } },
      { label: 'Full HD, ask 60', set: { ...CAM_CLEAR, cam: '1920x1080', camfps: '60', camtune: null } },
    ],
  },
  {
    id: 'wcam',
    label: 'AR camera',
    hint: 'The booth asks for 1280×960 (960×720 on a weak phone). Left to itself the AR engine opens 640×480 on Samsung Internet and 960×720 on Chrome. Bigger is sharper behind the Frame and more work per frame.',
    modes: ['world'],
    choices: [
      { label: '1280×960', set: { wcam: null } },
      { label: '960×720', set: { wcam: '960x720' } },
      { label: "Engine's own", set: { wcam: 'engine' } },
    ],
  },
  {
    id: 'wcamfps',
    label: 'AR camera rate',
    hint: 'The booth draws 30 a second. Asking for 30 lets the camera gather more light per picture; asking for 60 can stop Android slowing the camera down in a dark room, where the phone offers it.',
    modes: ['world'],
    choices: [
      { label: "Camera's choice", set: { wcamfps: null } },
      { label: 'Ask 30', set: { wcamfps: '30' } },
      { label: 'Ask 60', set: { wcamfps: '60' } },
    ],
  },
  {
    id: 'wdpr',
    label: 'AR drawing size',
    hint: 'How many pixels the AR engine draws per screen pixel. Fewer is less work per frame; the booth shows 720×1280 either way.',
    modes: ['world'],
    choices: [
      { label: 'Up to ×2', set: { wdpr: null } },
      { label: '×1.5', set: { wdpr: '1.5' } },
      { label: '×1', set: { wdpr: '1' } },
    ],
  },
  {
    id: 'wlight',
    label: 'Room light matching',
    hint: 'Reads a row of the picture back about three times a second to tint the Frame like the room. A read-back can make a phone hitch.',
    modes: ['world'],
    choices: [
      { label: 'On', set: { wlight: null } },
      { label: 'Off', set: { wlight: '0' } },
    ],
  },
  {
    id: 'fps',
    label: 'Drawing limit',
    hint: 'The booth draws at most this many times a second. More than the camera delivers only costs battery.',
    modes: ['face', 'world'],
    choices: [
      { label: '30 a second', set: { fps: null } },
      { label: '60 a second', set: { fps: '60' } },
      { label: 'No limit', set: { fps: '0' } },
    ],
  },
  {
    id: 'aa',
    label: 'Smooth Prop edges',
    hint: 'Edge smoothing on the 3D Prop. Off is less work for the graphics chip; edges look a little jagged.',
    modes: ['face'],
    choices: [
      { label: 'On', set: { aa: null } },
      { label: 'Off', set: { aa: '0' } },
    ],
  },
  {
    id: 'faces',
    label: 'Faces tracked',
    hint: 'Tracking up to three faces costs more per frame than one.',
    modes: ['face'],
    choices: [
      { label: 'Up to 3', set: { faces: null } },
      { label: 'One', set: { faces: '1' } },
    ],
  },
  {
    id: 'ears',
    label: 'Ear tracking',
    hint: 'Needed for earrings; costs about a tenth of the tracking rate.',
    modes: ['face'],
    choices: [
      { label: 'On', set: { ears: null } },
      { label: 'Off', set: { ears: '0' } },
    ],
  },
  {
    id: 'engine',
    label: 'Face tracker',
    hint: '8th Wall is the platform default; MediaPipe is the backup it falls back to.',
    modes: ['face'],
    choices: [
      { label: '8th Wall', set: { faceEngine: 'xr8' } },
      { label: 'MediaPipe', set: { faceEngine: 'mediapipe' } },
    ],
  },
];

export function perfSwitchesFor(mode: PerfMode): PerfSwitch[] {
  return PERF_SWITCHES.filter((s) => s.modes.includes(mode));
}

/** `search` with the choice's flags written in and the panel kept on. Starts with "?". */
export function applyPerfChoice(search: string, choice: PerfChoice): string {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(search);
  } catch {
    p = new URLSearchParams();
  }
  for (const [k, v] of Object.entries(choice.set)) {
    if (v === null) p.delete(k);
    else p.set(k, v);
  }
  if (!perfPanelEnabled(`?${p.toString()}`)) p.set(PERF_URL_PARAM, '1');
  return `?${p.toString()}`;
}

/** What is really running, where the page knows better than the URL (both are remembered per tab). */
export interface PerfEffective {
  frameLock?: boolean;
  engine?: string | null;
}

/** Index of the choice in force. */
export function activePerfChoice(sw: PerfSwitch, search: string, effective: PerfEffective = {}): number {
  if (sw.id === 'lock' && effective.frameLock !== undefined) return effective.frameLock ? 0 : 1;
  if (sw.id === 'engine' && typeof effective.engine === 'string') return effective.engine === 'mediapipe' ? 1 : 0;
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(search);
  } catch {
    return 0;
  }
  for (let i = 1; i < sw.choices.length; i++) {
    const wanted = Object.entries(sw.choices[i].set).filter(([, v]) => v !== null);
    if (wanted.length > 0 && wanted.every(([k, v]) => p.get(k) === v)) return i;
  }
  return 0;
}

/** "AR camera 960×720 · AR drawing size ×1", or the words for an untouched booth. */
export function describePerfSetup(mode: PerfMode, search: string, effective: PerfEffective = {}): string {
  const changed: string[] = [];
  for (const sw of perfSwitchesFor(mode)) {
    const i = activePerfChoice(sw, search, effective);
    if (i !== 0) changed.push(`${sw.label}: ${sw.choices[i].label}`);
  }
  return changed.length > 0 ? changed.join(' · ') : 'As guests get it today';
}

/* ------------------------------------------------------------------ */
/* How soft is the picture? (independent of what the camera points at) */
/* ------------------------------------------------------------------ */

export interface PictureStretch {
  /** Screen pixels (physical) across one pixel of real picture detail. 1 = pixel for pixel (never less). */
  factor: number;
  /** What runs out of pixels first. */
  limit: 'camera' | 'preview';
}

/**
 * The camera picture is cover-fitted into the booth's preview canvas, and the
 * preview canvas is shown across the stage. Returns how far real detail is
 * stretched on the way to the glass, and whether the camera or the preview
 * canvas is the smaller of the two. null when a size is missing.
 */
export function pictureStretch(
  cameraW: number, cameraH: number,
  previewW: number, previewH: number,
  stageCssW: number, stageCssH: number, devicePixelRatio: number,
): PictureStretch | null {
  if (!(cameraW > 0) || !(cameraH > 0) || !(previewW > 0) || !(previewH > 0)) return null;
  if (!(stageCssW > 0) || !(stageCssH > 0) || !(devicePixelRatio > 0)) return null;
  const toPreview = Math.max(previewW / cameraW, previewH / cameraH);
  const toScreen = Math.max((stageCssW * devicePixelRatio) / previewW, (stageCssH * devicePixelRatio) / previewH);
  return toPreview > 1
    ? { factor: Math.max(1, toPreview * toScreen), limit: 'camera' }
    : { factor: Math.max(1, toScreen), limit: 'preview' };
}

/* ------------------------------------------------------------------ */
/* One timed run                                                       */
/* ------------------------------------------------------------------ */

export interface PerfRun {
  /** Date.now() when the run ended. */
  at: number;
  mode: PerfMode;
  /** describePerfSetup at the time. */
  setup: string;
  seconds: number;
  /** New camera pictures drawn a second: what the guest sees move behind the asset. */
  pictureFps: number | null;
  /** Times the stage was drawn a second. */
  screenFps: number | null;
  /** New frames from the camera a second (null where the browser cannot count them). */
  cameraFps: number | null;
  /** Gap between new pictures on screen, ms. */
  gapP50: number | null;
  gapP95: number | null;
  gapMax: number | null;
  /** Gaps more than twice the usual one (and over 50 ms). */
  stutters: number | null;
  /** Longest time the page was too busy to answer, ms. */
  lagMs: number | null;
  /** Age of the picture on screen, ms. */
  delayMs: number | null;
  /**
   * Times the tracked picture gave way to the live camera during the run
   * because face tracking stalled (null on the AR page). Each one is a visible
   * change of picture behind the Prop.
   */
  fallbacks: number | null;
  /** Where the picture came from and its size. */
  source: BoothPictureKind;
  sourceW: number;
  sourceH: number;
  /** The camera's own picture size. */
  cameraW: number;
  cameraH: number;
  stretch: number | null;
  stretchLimit: 'camera' | 'preview' | null;
  /** Edge strength of the picture beside the asset (same scene only). */
  sharpness: number | null;
  brightness: number | null;
  exposureMs: number | null;
}

const n0 = (v: number | null): string => (v === null ? '—' : v.toFixed(0));

/** The run in plain words: what limits it. */
export function readPerfRun(r: PerfRun): string {
  if (r.pictureFps === null || r.pictureFps <= 0) return 'No picture was drawn during the run.';
  const parts: string[] = [];
  const cam = r.cameraFps;
  if (cam !== null && cam < 24) {
    const dark = r.exposureMs !== null && r.exposureMs > 25 ? ` (each takes ${r.exposureMs.toFixed(0)} ms of light: a dark room)` : '';
    parts.push(`The camera itself gives only ${cam.toFixed(0)} pictures a second${dark}.`);
  }
  if (cam !== null && r.pictureFps < cam * 0.8) {
    const rate = `${r.pictureFps.toFixed(0)} a second while the camera gives ${cam.toFixed(0)}`;
    parts.push(
      r.source === 'tracked' ? `The picture behind the Prop updates ${rate}: it waits for face tracking.`
        : r.source === 'world' ? `AR tracking draws ${rate}.`
          : `The booth draws ${rate}: the phone is busy.`,
    );
  }
  if (r.fallbacks !== null && r.fallbacks > 0) {
    parts.push(`Face tracking stalled ${r.fallbacks} time${r.fallbacks === 1 ? '' : 's'}, and each time the picture jumped to the live camera and back.`);
  }
  if (r.stutters !== null && r.seconds > 0 && r.stutters / r.seconds >= 0.5) {
    parts.push(`${r.stutters} stutters in ${r.seconds} s (longest gap ${n0(r.gapMax)} ms).`);
  }
  if (r.stretch !== null && r.stretch >= 2.2) {
    parts.push(
      `Soft picture: real detail is stretched ×${r.stretch.toFixed(1)} on screen`
      + (r.stretchLimit === 'camera' ? `, because the camera picture is only ${r.cameraW}×${r.cameraH}.` : '.'),
    );
  }
  if (parts.length === 0) return `Smooth: ${r.pictureFps.toFixed(0)} pictures a second, no stutter to speak of.`;
  return parts.join(' ');
}

/** Stored runs (untrusted JSON) → runs; anything unreadable is dropped. */
export function parsePerfRuns(json: string | null | undefined): PerfRun[] {
  if (typeof json !== 'string' || json === '') return [];
  try {
    const v: unknown = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v.filter((r): r is PerfRun =>
      r !== null && typeof r === 'object'
      && typeof (r as PerfRun).at === 'number'
      && typeof (r as PerfRun).setup === 'string'
      && ((r as PerfRun).mode === 'face' || (r as PerfRun).mode === 'world')).slice(-PERF_MAX_RUNS);
  } catch {
    return [];
  }
}

/** `runs` with one more, oldest dropped past PERF_MAX_RUNS. */
export function addPerfRun(runs: readonly PerfRun[], run: PerfRun): PerfRun[] {
  return [...runs, run].slice(-PERF_MAX_RUNS);
}

/** The runs as text a tester can paste into a message. */
export function perfRunsText(runs: readonly PerfRun[], device: string): string {
  const lines = [`Booth performance test · ${device}`];
  runs.forEach((r, i) => {
    lines.push(
      `${i + 1}. [${r.mode === 'world' ? 'AR' : 'Selfie'}] ${r.setup}`,
      `   picture ${n0(r.pictureFps)}/s · drawn ${n0(r.screenFps)}/s · camera ${n0(r.cameraFps)}/s`
      + ` · gap ${n0(r.gapP50)}/${n0(r.gapP95)}/${n0(r.gapMax)} ms · stutters ${n0(r.stutters)}`
      + ` · busy ${n0(r.lagMs)} ms · delay ${n0(r.delayMs)} ms`
      + (r.fallbacks !== null ? ` · tracking stalls ${r.fallbacks}` : ''),
      `   ${r.source} ${r.sourceW}×${r.sourceH} · camera ${r.cameraW}×${r.cameraH}`
      + ` · stretch ${r.stretch === null ? '—' : `×${r.stretch.toFixed(1)}`}`
      + ` · sharp ${n0(r.sharpness)} · bright ${n0(r.brightness)}`
      + (r.exposureMs !== null ? ` · exposure ${r.exposureMs.toFixed(0)} ms` : ''),
      `   ${readPerfRun(r)}`,
    );
  });
  return lines.join('\n');
}
