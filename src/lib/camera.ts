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

/** Sizes to ask for, best first; the last takes whatever the camera gives. */
function videoTiers(tuning: CameraTuning | null | undefined): MediaTrackConstraints[] {
  return [
    ...(isTuned(tuning) ? [tuningVideoTier(tuning)] : []),
    { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    {},
  ];
}

/**
 * Acquire a camera stream at the best resolution the device will grant,
 * stepping down through tiers so we never hard-fail on over-constrained specs.
 */
export async function getCameraStream(opts: CameraOptions = {}): Promise<MediaStream> {
  assertCameraCapable();
  const { facingMode = 'user', withAudio = false, primeMic = false, keepPrimedMic = false, deviceId, tuning } = opts;

  const tiers = videoTiers(tuning);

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
          stream = await navigator.mediaDevices.getUserMedia({ video, audio: micConstraints() });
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
 * without that processing too. (In Chromium's Android code echo cancellation
 * alone picks the voice-call source; without it the phone's normal one is used.)
 * Noise is taken out after recording instead, lib/soundDenoise.ts. Gain control stays on, so a guest at arm's
 * length still records at a usable level.
 */
export const BOOTH_MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: true,
};

/** What the booth asks for. `?agc=0` (testers) drops the gain control, to hear on a phone whether it adds hiss. */
function micConstraints(): MediaTrackConstraints {
  const off = typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').get('agc') === '0';
  return off ? { ...BOOTH_MIC_CONSTRAINTS, autoGainControl: false } : BOOTH_MIC_CONSTRAINTS;
}

/** What the phone really gave, in plain values for a log. */
export function micSettings(track: MediaStreamTrack | null): Record<string, number | boolean | string> {
  const s = (typeof track?.getSettings === 'function' ? track.getSettings() : {}) as MediaTrackSettings;
  const out: Record<string, number | boolean | string> = {};
  if (s.sampleRate !== undefined) out.mic_rate = s.sampleRate;
  if (s.channelCount !== undefined) out.mic_channels = s.channelCount;
  if (s.autoGainControl !== undefined) out.mic_agc = s.autoGainControl;
  if (s.noiseSuppression !== undefined) out.mic_ns = s.noiseSuppression;
  if (s.echoCancellation !== undefined) out.mic_ec = s.echoCancellation;
  return out;
}

/** One microphone track, or null when the mic is refused or missing. Never throws. */
export async function acquireMicTrack(): Promise<MediaStreamTrack | null> {
  try {
    const mic = await navigator.mediaDevices.getUserMedia({ audio: micConstraints() });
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

/** Front or back, from what the camera itself says (settings, else its label); null = it does not say. */
export function facingOf(track: Pick<MediaStreamTrack, 'label'> & Partial<Pick<MediaStreamTrack, 'getSettings'>> | null | undefined): Facing | null {
  if (!track) return null;
  let mode: string | undefined;
  try { mode = track.getSettings?.().facingMode; } catch { mode = undefined; }
  if (mode === 'user' || mode === 'environment') return mode;
  return facingOfLabel(track.label);
}

/** Android names its cameras "camera2 0, facing back"; iPhones "Back Camera". */
export function facingOfLabel(label: string | null | undefined): Facing | null {
  if (/\b(back|rear|environment)\b/i.test(label ?? '')) return 'environment';
  if (/\b(front|user|selfie)\b/i.test(label ?? '')) return 'user';
  return null;
}

/**
 * The ultra-wide back lens (".5×") among the cameras a browser lists, or null.
 * iPhones name it. Android browsers only number their cameras ("camera2 0,
 * facing back" is the main one, and the ultra-wide is the next back camera),
 * so there it is the lowest-numbered back camera above the one that is open.
 * Many phones list no second back camera to a web page: then there is none.
 */
export function pickWideLens(
  devices: ReadonlyArray<Pick<MediaDeviceInfo, 'deviceId' | 'label'>>,
  current: { deviceId?: string; label: string },
): string | null {
  const others = devices.filter((d) => d.deviceId !== '' && d.deviceId !== current.deviceId
    && d.label !== current.label && facingOfLabel(d.label) === 'environment');
  if (/ultra[\s-]?wide/i.test(current.label)) return null; // already on it
  const named = others.find((d) => /ultra[\s-]?wide/i.test(d.label));
  if (named) return named.deviceId;
  const number = (label: string) => { const m = /^camera2? (\d+),/i.exec(label); return m ? Number(m[1]) : null; };
  const main = number(current.label);
  if (main === null) return null;
  const next = others
    .map((d) => ({ id: d.deviceId, n: number(d.label) }))
    .filter((d): d is { id: string; n: number } => d.n !== null && d.n > main)
    .sort((a, b) => a.n - b.n)[0];
  return next?.id ?? null;
}

/**
 * The main back lens (what a phone's own camera calls 1×) when an Android
 * browser lists more than one: camera 0. Asked only for "the back camera", some
 * Samsungs open number 2, the ultra-wide (Dapo's Fold, Dec 24 2026), so the
 * booth's 1× was already .5×. Null = let the browser choose.
 */
export function pickMainLens(devices: ReadonlyArray<Pick<MediaDeviceInfo, 'deviceId' | 'label'>>): string | null {
  const backs = devices.filter((d) => d.deviceId !== '' && /^camera2? \d+,/i.test(d.label) && facingOfLabel(d.label) === 'environment');
  if (backs.length < 2) return null;
  return backs.find((d) => /^camera2? 0,/i.test(d.label))?.deviceId ?? null;
}

/** A depth or macro sensor answering as "the next back camera" is this small. */
const WIDE_MIN_SIDE = 1000;

/** Open the ultra-wide lens itself, or throw: never another camera instead. */
export async function openWideLens(deviceId: string, tuning?: CameraTuning | null): Promise<MediaStream> {
  assertCameraCapable();
  let lastError: unknown;
  for (const tier of videoTiers(tuning)) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId }, ...tier }, audio: false });
      const track = stream.getVideoTracks()[0];
      const { width, height } = track?.getSettings?.() ?? {};
      const small = width !== undefined && height !== undefined && Math.max(width, height) < WIDE_MIN_SIDE;
      if (!small && facingOf(track) !== 'user') return stream;
      stopStream(stream);
      throw Object.assign(new Error('Not a usable wide lens'), { name: 'OverconstrainedError' });
    } catch (e) {
      lastError = e;
      if (classifyCameraError(e) === 'NotAllowedError') throw e;
    }
  }
  throw lastError;
}

/** What the guest reads when a switch could not open that camera. */
export function cameraBusyCopy(facing: Facing, wide = false): { title: string; line: string } {
  if (wide) return { title: 'The wide lens did not open', line: 'You are back on 1×. Zoom still works as before.' };
  const name = facing === 'environment' ? 'back' : 'selfie';
  return { title: `The ${name} camera is busy`, line: 'Close other apps or tabs that use the camera, then switch again.' };
}

/** A camera that opened, how, and what went wrong on the way (telemetry). */
export interface FacingCamera {
  stream: MediaStream;
  via: 'first' | 'retry' | 'lens' | 'ideal';
  firstError: string | null;
}

/** Waits before asking again for a camera the phone is still holding. */
const FACING_RETRY_MS = [800, 1500] as const;

/**
 * Open THIS camera, or throw: for a front/back switch. getCameraStream ends in
 * "any camera will do", which is right when a booth first opens and wrong for a
 * switch: with the back camera busy it handed the selfie camera back and the
 * booth, believing it had switched, only un-mirrored it (Dec 22 2026, six
 * switches in a row on a Samsung Fold). Order: the camera asked for, the same
 * after a wait, another lens on the same side, and last a request the browser
 * may answer loosely, whose answer is refused when it faces the wrong way.
 */
export async function openFacingCamera(
  facing: Facing,
  opts: {
    tuning?: CameraTuning | null; isCancelled?: () => boolean; wait?: (ms: number) => Promise<void>;
    /** Back camera: ask for the main lens by name first (pickMainLens). */
    mainLens?: boolean;
  } = {},
): Promise<FacingCamera> {
  assertCameraCapable();
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const tiers = videoTiers(opts.tuning);
  let firstError: unknown = null;
  let lastError: unknown = null;

  /** The first of `requests` that opens facing the right way, else null. A refusal by the guest ends it all. */
  const attempt = async (requests: MediaTrackConstraints[]): Promise<MediaStream | null> => {
    for (const video of requests) {
      if (opts.isCancelled?.()) throw new Error('camera switch cancelled');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        const got = facingOf(stream.getVideoTracks()[0]);
        if (got === null || got === facing) return stream;
        stopStream(stream);
        lastError = Object.assign(new Error('The phone opened the other camera'), { name: 'NotReadableError' });
      } catch (e) {
        lastError = e;
        if (classifyCameraError(e) === 'NotAllowedError') throw e;
      }
      firstError ??= lastError;
    }
    return null;
  };
  const done = (stream: MediaStream, via: FacingCamera['via']): FacingCamera => ({
    stream, via, firstError: firstError === null ? null : firstError instanceof Error ? firstError.name : 'unknown',
  });
  const exact = tiers.map((t) => ({ facingMode: { exact: facing }, ...t }));

  const mainId = opts.mainLens === true && facing === 'environment' ? pickMainLens(await listVideoInputs()) : null;
  let stream = mainId === null ? null : await attempt([{ deviceId: { exact: mainId }, ...tiers[0] }]);
  if (stream) return done(stream, 'first');
  stream = await attempt(exact);
  if (stream) return done(stream, 'first');
  // "No camera like that" does not change with time; "busy" does.
  const busy = () => classifyCameraError(lastError) !== 'OverconstrainedError';
  if (busy()) {
    await wait(FACING_RETRY_MS[0]);
    stream = await attempt(exact);
    if (stream) return done(stream, 'retry');
  }
  const lenses = (await listVideoInputs()).filter((d) => d.deviceId !== '' && facingOfLabel(d.label) === facing);
  stream = await attempt(lenses.map((d) => ({ deviceId: { exact: d.deviceId }, ...tiers[0] })));
  if (stream) return done(stream, 'lens');
  if (busy()) {
    await wait(FACING_RETRY_MS[1]);
    stream = await attempt(exact);
    if (stream) return done(stream, 'retry');
  }
  stream = await attempt([{ facingMode: { ideal: facing }, ...tiers[0] }]);
  if (stream) return done(stream, 'ideal');
  throw lastError;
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
