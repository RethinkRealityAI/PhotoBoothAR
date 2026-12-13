/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Camera acquisition helpers: highest-quality stream with graceful fallback,
 * front/back switching, and multi-camera detection.
 */

import { exposureConstraint, isTuned, tuningVideoTier, type CameraTuning, type ExposureCaps } from './cameraTuning';

export type Facing = 'user' | 'environment';

export interface CameraOptions {
  facingMode?: Facing;
  withAudio?: boolean;
  /**
   * Ask for the microphone TOGETHER with the camera (one browser prompt), then
   * release it straight away. The grant stays, so opening the microphone later
   * (video mode) asks nothing. A refused or missing microphone never costs the
   * camera: the request is repeated for the picture alone.
   */
  primeMic?: boolean;
  /**
   * With `primeMic`: leave the granted microphone track ON the returned stream
   * instead of releasing it. For a booth that records clips, so the microphone
   * the prompt opened is the one the visit keeps (lib/micKeeper.ts) and no
   * second microphone opens right after the camera.
   */
  keepPrimedMic?: boolean;
  deviceId?: string;
  /**
   * A tester's override (lib/cameraTuning.ts, `?cam=…&camfps=…`): its size and
   * frame rate are asked first, then the usual tiers as the fallback. Exposure
   * is applied after the stream opens, by applyExposureTuning.
   */
  tuning?: CameraTuning | null;
}


/**
 * Thrown BEFORE getUserMedia is ever called when the environment cannot
 * provide a camera at all: an insecure (non-HTTPS) context, or a webview /
 * ancient browser with no mediaDevices. Calling getUserMedia in those
 * environments throws an untyped TypeError (or nothing at all), which the
 * booth could only render as a generic "Camera Unavailable" with retry —
 * a dead end, because retrying can never work there.
 */
export class CameraUnavailableError extends Error {
  readonly kind: 'insecure-context' | 'no-media-devices';
  constructor(kind: 'insecure-context' | 'no-media-devices') {
    super(
      kind === 'insecure-context'
        ? 'Camera requires a secure (https) context'
        : 'navigator.mediaDevices is not available in this browser',
    );
    this.name = 'CameraUnavailableError';
    this.kind = kind;
  }
}

/** The failure vocabulary the booth's error screen renders. */
export type CameraFailure =
  | 'NotAllowedError'
  | 'NotFoundError'
  | 'NotReadableError'
  | 'OverconstrainedError'
  | 'webview'          // insecure context / no mediaDevices — retry cannot help
  | 'unknown';

/** Map a getUserMedia rejection (or our own pre-flight throw) to the booth's
 *  error vocabulary. Pure — unit-tested in camera.test.ts. */
export function classifyCameraError(err: unknown): CameraFailure {
  if (err instanceof CameraUnavailableError) return 'webview';
  const name = err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'NotAllowedError';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'NotFoundError';
    case 'NotReadableError':
    case 'TrackStartError': // Chrome's legacy name for the same condition
      return 'NotReadableError';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'OverconstrainedError';
    default:
      return 'unknown';
  }
}

/**
 * True when the UA string looks like a known in-app browser (Instagram,
 * Facebook, Messenger, LINE, Google app, TikTok, Snapchat…). Used ONLY to
 * choose friendlier wording ("tap ⋯ and open in Safari/Chrome") on the error
 * screen — never as a gate: plenty of webviews can use the camera, and the
 * pre-flight guard above is the actual detector for the ones that cannot.
 */
export function isLikelyInAppBrowser(ua: string): boolean {
  return /\b(Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|GSA\/|Snapchat|musical_ly|TikTok|; wv\))/i.test(ua);
}

/** Pre-flight: throw the TYPED error instead of letting getUserMedia produce
 *  an anonymous TypeError in webviews / insecure contexts. */
function assertCameraCapable(): void {
  // Order matters: an insecure context is usually WHY mediaDevices is missing,
  // and its remedy ("open the https link") is more actionable.
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    throw new CameraUnavailableError('insecure-context');
  }
  if (
    typeof navigator === 'undefined' ||
    navigator.mediaDevices === undefined ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new CameraUnavailableError('no-media-devices');
  }
}

/**
 * Acquire a camera stream at the best resolution the device will grant,
 * stepping down through tiers so we never hard-fail on over-constrained specs.
 */
export async function getCameraStream(opts: CameraOptions = {}): Promise<MediaStream> {
  assertCameraCapable();
  const { facingMode = 'user', withAudio = false, primeMic = false, keepPrimedMic = false, deviceId, tuning } = opts;

  const tiers: MediaTrackConstraints[] = [
    ...(isTuned(tuning) ? [tuningVideoTier(tuning)] : []),
    { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    {},
  ];

  // Try `exact` facing first (forces the actual front/back switch on phones),
  // then fall back to `ideal` if the device can't honour the exact request.
  const facingVariants: MediaTrackConstraints['facingMode'][] = deviceId
    ? [undefined as unknown as MediaTrackConstraints['facingMode']]
    : [{ exact: facingMode }, { ideal: facingMode }];

  // Acquire VIDEO on its own (audio:false). Bundling audio into this request
  // means a mic permission/hardware hiccup throws away the whole stream and the
  // recording silently ends up without sound; keeping them separate makes the
  // video robust and lets us add audio independently below.
  let stream: MediaStream | null = null;
  let lastErr: unknown;
  // primeMic: the same request also names the microphone, so the browser shows
  // ONE prompt for both. Any failure that is not a video constraint drops the
  // microphone from every later attempt, starting with this same one.
  let askMic = primeMic && !withAudio;
  outer: for (const facing of facingVariants) {
    for (const tier of tiers) {
      const video: MediaTrackConstraints = deviceId
        ? { deviceId: { exact: deviceId }, ...tier }
        : { facingMode: facing, ...tier };
      if (askMic) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video, audio: BOOTH_MIC_CONSTRAINTS });
          // Granted. Photo mode must not hold a live microphone (indicator on);
          // a booth that keeps one for clips takes this very track instead.
          if (!keepPrimedMic) for (const t of stream.getAudioTracks()) { stream.removeTrack(t); t.stop(); }
          break outer;
        } catch (e) {
          lastErr = e;
          if (classifyCameraError(e) === 'OverconstrainedError') continue; // this picture tier, not the microphone
          askMic = false;
        }
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        break outer;
      } catch (e) {
        lastErr = e;
      }
    }
  }
  // Last resort — let the browser pick anything.
  if (!stream) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    } catch (e) {
      throw e ?? lastErr;
    }
  }

  // Add a microphone track when requested. Failure here is non-fatal — the guest
  // simply records without sound rather than losing the camera entirely.
  if (withAudio) {
    const track = await acquireMicTrack();
    if (track) stream.addTrack(track);
  }

  return stream;
}

/**
 * Apply a tuning's exposure (manual shutter + ISO, or exposure compensation)
 * to a running camera track. Best effort and never throws: an iPhone, or a
 * browser without the Image Capture controls, keeps its auto-exposure.
 * Resolves to what was applied, or why nothing was.
 */
export async function applyExposureTuning(
  track: MediaStreamTrack | null | undefined,
  tuning: CameraTuning | null | undefined,
): Promise<string | null> {
  if (!track || !isTuned(tuning)) return null;
  let caps: ExposureCaps | null = null;
  try {
    caps = typeof track.getCapabilities === 'function' ? (track.getCapabilities() as ExposureCaps) : null;
  } catch { caps = null; }
  const { set, note } = exposureConstraint(tuning, caps);
  if (!set) return note;
  try {
    await track.applyConstraints({ advanced: [set as MediaTrackConstraintSet] });
    return 'applied';
  } catch (e) {
    return `refused (${e instanceof Error ? e.name : 'error'})`;
  }
}

/**
 * Microphone settings for a booth CLIP, not a call. Echo cancellation and
 * noise suppression are call processing: on Android they switch the mic into
 * the voice-call source, which on some phones (Samsung) hands a page that also
 * holds the camera a silent track. That is what a Nov 2026 platform clip
 * shows: an audio stream that is 97% exact zeros. Phone camera apps record
 * without that processing too. Gain control stays on, so a guest at arm's
 * length still records at a usable level.
 */
export const BOOTH_MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: true,
};

/** One microphone track, or null when the mic is refused or missing. Never throws. */
export async function acquireMicTrack(): Promise<MediaStreamTrack | null> {
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: BOOTH_MIC_CONSTRAINTS });
    return mic.getAudioTracks()[0] ?? null;
  } catch (e) {
    console.warn('[camera] microphone unavailable — recording without audio', e);
    return null;
  }
}

export async function listVideoInputs(): Promise<MediaDeviceInfo[]> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'videoinput');
  } catch {
    return [];
  }
}

/** True when the device has more than one camera (so a flip button is useful). */
export async function hasMultipleCameras(): Promise<boolean> {
  return (await listVideoInputs()).length > 1;
}

export function stopStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Resolution actually granted (useful for sizing capture/record canvases). */
export function streamResolution(stream: MediaStream): { width: number; height: number } {
  const track = stream.getVideoTracks()[0];
  const s = track?.getSettings();
  return { width: s?.width ?? 1280, height: s?.height ?? 720 };
}
