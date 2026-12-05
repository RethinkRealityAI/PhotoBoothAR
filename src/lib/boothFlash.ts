/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The booth's flash (platform booths only). The rules and the copy are PURE so
 * they are tested together; the three browser calls at the bottom (torch
 * support, torch on/off, room brightness) are thin and fail safe.
 *
 * Two kinds of light, picked by the camera in use:
 *   - SELFIE camera: a SCREEN flash. The phone's own screen turns a warm white
 *     for half a second and lights the guest's face (what phone camera apps
 *     call a front flash). Works on every phone and laptop. For a video it is a
 *     RING LIGHT instead: a bright border around the screen, so the guest can
 *     still see themselves while it lights them.
 *   - BACK camera: the phone's real light (the "torch"), where the browser
 *     offers it (Chrome and Samsung Internet on Android). iPhone browsers do
 *     not, and a screen flash cannot light someone standing in front of the
 *     phone, so the switch hides there.
 *
 * Off / Auto / On, like a phone camera. Auto lights the shot only when the
 * room is dark, judged from the camera picture itself just before the shot.
 * Remembered per event for the tab (sessionStorage), like the gesture switch.
 */

export type FlashMode = 'off' | 'auto' | 'on';
export type FlashKind = 'screen' | 'torch';

export const FLASH_KEY = 'beamwall.booth.flash.v1:';
/** A fresh visit starts on Auto: dark venues get a lit face, bright ones nothing. */
export const DEFAULT_FLASH: FlashMode = 'auto';

/**
 * Auto fires below this mean brightness of the camera picture (0 = black,
 * 1 = white). A phone camera brightens a dim room by itself, so a normally lit
 * indoor selfie reads about 0.4 to 0.5 and a dim party about 0.15 to 0.3.
 */
export const DARK_LUMA = 0.3;

/** Screen flash timing: fade up, then give the camera time to adjust to the new light before the shot. */
export const SCREEN_FLASH = { rampMs: 120, settleMs: 480, fadeMs: 280 } as const;
/** The torch takes a moment to come up to full and for the camera to settle on it. */
export const TORCH_SETTLE_MS = 650;

type KV = Pick<Storage, 'getItem' | 'setItem'>;

const MODES: readonly FlashMode[] = ['off', 'auto', 'on'];

function isMode(v: unknown): v is FlashMode {
  return typeof v === 'string' && (MODES as readonly string[]).includes(v);
}

/** The guest's choice for this event in this tab. Unreadable storage = the default. */
export function readFlashMode(storage: KV | null, eventId: string): FlashMode {
  if (!storage || !eventId) return DEFAULT_FLASH;
  try {
    const v = storage.getItem(FLASH_KEY + eventId);
    return isMode(v) ? v : DEFAULT_FLASH;
  } catch {
    return DEFAULT_FLASH;
  }
}

export function writeFlashMode(storage: KV | null, eventId: string, mode: FlashMode): void {
  if (!storage || !eventId) return;
  try {
    storage.setItem(FLASH_KEY + eventId, mode);
  } catch {
    /* private mode / blocked site data: the switch still works for this visit */
  }
}

/** One tap on the switch: Off → Auto → On → Off. */
export function nextFlashMode(mode: FlashMode): FlashMode {
  return mode === 'off' ? 'auto' : mode === 'auto' ? 'on' : 'off';
}

/** Which light this camera can use, or null for none (back camera without a torch). */
export function flashKindFor(facing: 'user' | 'environment', torchAvailable: boolean): FlashKind | null {
  if (facing === 'user') return 'screen';
  return torchAvailable ? 'torch' : null;
}

/** Does this shot get the light? Auto needs a reading; no reading = no flash. */
export function shouldFlash(mode: FlashMode, luma: number | null): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return luma !== null && Number.isFinite(luma) && luma < DARK_LUMA;
}

/** Mean brightness (Rec. 601 luma, 0..1) of RGBA pixels; null when there are none. */
export function meanLuma(rgba: ArrayLike<number>): number | null {
  const n = Math.floor(rgba.length / 4);
  if (n === 0) return null;
  let sum = 0;
  for (let i = 0; i < n * 4; i += 4) {
    sum += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  }
  return sum / n / 255;
}

/** The switch's name for screen readers and its tooltip. */
export function flashLabel(mode: FlashMode): string {
  return mode === 'off' ? 'Flash: off' : mode === 'auto' ? 'Flash: auto' : 'Flash: on';
}

/** The short note shown when the guest changes the switch. */
export function flashHint(mode: FlashMode, kind: FlashKind): string {
  if (mode === 'off') return 'Flash off';
  if (kind === 'screen') {
    return mode === 'auto'
      ? 'Flash auto: your screen lights your face when it’s dark'
      : 'Flash on: your screen lights your face for every shot';
  }
  return mode === 'auto'
    ? 'Flash auto: the phone’s light comes on when it’s dark'
    : 'Flash on: the phone’s light comes on for every shot';
}

// ── Browser calls (fail safe: any error = no torch / no reading) ─────────

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraintSet = MediaTrackConstraintSet & { torch?: boolean };

/** Does this camera track offer the phone's light? */
export function torchAvailable(track: MediaStreamTrack | null | undefined): boolean {
  if (!track || track.readyState !== 'live' || typeof track.getCapabilities !== 'function') return false;
  try {
    return (track.getCapabilities() as TorchCapabilities).torch === true;
  } catch {
    return false;
  }
}

/**
 * Turn the phone's light on or off on the RUNNING camera. applyConstraints
 * replaces the track's whole constraint set, so the constraints the camera was
 * opened with are passed back unchanged: dropping them would let the browser
 * reopen the camera at its default (low) resolution. Resolves false on failure.
 */
export async function setTorch(track: MediaStreamTrack | null | undefined, on: boolean): Promise<boolean> {
  if (!track || track.readyState !== 'live' || typeof track.applyConstraints !== 'function') return false;
  try {
    const current = typeof track.getConstraints === 'function' ? track.getConstraints() : {};
    const advanced: TorchConstraintSet[] = [{ torch: on }];
    await track.applyConstraints({ ...current, advanced });
    return true;
  } catch {
    return false;
  }
}

let probe: HTMLCanvasElement | null = null;

/** How bright the camera picture is right now (0..1), from a tiny copy of it; null if unreadable. */
export function sampleLuma(video: HTMLVideoElement | null | undefined): number | null {
  if (!video || video.readyState < 2 || typeof document === 'undefined') return null;
  try {
    probe ??= document.createElement('canvas');
    probe.width = 24;
    probe.height = 24;
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, 24, 24);
    return meanLuma(ctx.getImageData(0, 0, 24, 24).data);
  } catch {
    return null;
  }
}
