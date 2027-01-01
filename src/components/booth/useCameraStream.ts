/**
 * Hook: acquire and manage the camera stream.
 * Supports front/back flip via facingMode prop, audio for video mode,
 * and highest-quality acquisition via camera.ts getCameraStream.
 *
 * Resilience: browsers (especially iOS Safari) pause the <video> or end the
 * camera track when the tab is backgrounded, and do NOT auto-resume — the feed
 * would otherwise stay frozen on the last frame until a manual refresh. We
 * therefore (a) explicitly play() the element, (b) resume playback when the page
 * becomes visible again, and (c) re-acquire the stream when its track ends,
 * stays muted, or stops delivering frames (lib/cameraHealth.ts decides; never
 * while the page is hidden, where getUserMedia can hang or be refused).
 *
 * Returns { videoRef, stream, ready, error, retry, facingMode, flipCamera,
 *           canFlip }
 */
import { useRef, useEffect, useMemo, useState, useCallback } from 'react';
import {
  acquireMicTrack, applyExposureTuning, facingOf, facingOfLabel, getCameraStream, listVideoInputs, openFacingCamera, openWideLens, pickWideLens, hasMultipleCameras, stopStream, classifyCameraError,
  type Facing, type CameraFailure,
} from '../../lib/camera';
import type { CameraTuning } from '../../lib/cameraTuning';
import {
  cameraHealthVerdict, deniedReopenDelayMs, canAskAgain, reopenNeedsTap, muteClockAfterTick, shouldResumePaused, RESUMED_AFTER_FRAMES, tickIsTrustworthy, FRESH_STREAM_MS, STALL_PLAY_MS, type CameraReacquireReason,
} from '../../lib/cameraHealth';
import { createMicKeeper, type MicKeeper } from '../../lib/micKeeper';

/** How often the camera watchdog samples the stream. */
const WATCHDOG_PERIOD_MS = 1_000;
/**
 * A front/back flip waits this long between releasing one camera and opening
 * the other. Samsung phones hand the new camera over while the old one is
 * still closing, and its picture then froze a second or two later (Dec 4
 * 2026). 350 ms was not always enough (Samsung S21/S22 can need up to 450 ms
 * before the other camera can be taken), so 500. The booth holds the last
 * picture meanwhile. The watchdog still catches any freeze that gets through.
 */
const FLIP_SETTLE_MS = 500;
/** Watchdog ticks while a fresh stream is being watched closely. */
const FRESH_WATCH_PERIOD_MS = 400;

/** Something the hook did on its own to bring the camera back (for telemetry). */
export interface CameraIncident {
  /**
   * 'reattach' = a frozen picture came back after its stream was put on the <video> again.
   * 'resume' = the browser paused the camera's <video> by itself and its stream was put on it again at once.
   * 'switch' = the other camera would not open at once ('recovered') or at all ('failed').
   */
  kind: 'reacquire' | 'reattach' | 'resume' | 'give-up' | 'switch';
  reason: CameraReacquireReason | 'paused' | 'recovered' | 'failed';
  /** Re-opens since the picture was last healthy, including this one. */
  attempt: number;
  /** What a stalled camera looked like when the hook acted (telemetry only). */
  detail?: CameraIncidentDetail;
}
export type CameraIncidentDetail = Record<string, string | number | boolean | null>;

/** Kept as the exported name every consumer (CameraError screen, Booth)
 *  already imports; the vocabulary itself lives in lib/camera.ts. */
export type CameraError = CameraFailure;

interface UseCameraStream {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  stream: MediaStream | null;
  /** The microphone on `stream` while `withAudio` is on (null = none yet / refused). */
  micTrack: MediaStreamTrack | null;
  ready: boolean;
  error: CameraError | null;
  /** `error` is a refused re-open that one tap on `retry` can cure (retryDeniedReopen only). */
  needsTap: boolean;
  /** `error` is a refused first ask, and a tap on `retry` may bring the question back (retryDeniedReopen only). */
  askAgain: boolean;
  retry: () => void;
  facingMode: Facing;
  flipCamera: () => void;
  canFlip: boolean;
  /** The camera a switch could not open (the previous one is back on); `id` is new each time. */
  switchFailed: { facing: Facing; id: number; wide: boolean } | null;
  /** The ultra-wide back lens, where the browser lists it as a camera of its own (opts.wideLens). */
  wide: WideLens;
  /** keepMic: a microphone the caller opened (the record tap) becomes the visit's one, so a camera switch does not stop it. */
  adoptMic: (track: MediaStreamTrack) => void;
}

export interface WideLens {
  available: boolean;
  /** The ultra-wide lens is the one open (or opening). */
  on: boolean;
  set: (on: boolean) => void;
  /** Labels of the back cameras the browser listed (telemetry); null = not looked yet. */
  backLenses: string[] | null;
}

/**
 * A camera owned by someone else (world mode: 8th Wall opens the back camera
 * for its floor tracking). `acquire` replaces getCameraStream; `release`
 * replaces stopping the tracks. Changing `key` reopens the camera.
 */
export interface CameraSourceOverride {
  key: string;
  facing: Facing;
  acquire: () => Promise<MediaStream>;
  release: (stream: MediaStream) => void;
}

/**
 * The tester's camera override in force and what became of its exposure part,
 * for the `?trackdebug` readout (TrackingReadout). Null tuning = none.
 */
export const boothCameraTuning: { tuning: CameraTuning | null; exposure: string | null } = { tuning: null, exposure: null };

/**
 * The booth's own camera has opened at least once on this page. A refusal
 * after that is the browser asking too early (iOS back from the background),
 * not the guest saying no, so it is retried (retryDeniedReopen).
 */
let cameraGrantedThisPage = false;

/** False only while the page is hidden (no document = tests/SSR = visible). */
function nowVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

/**
 * `primeMic`: ask for the microphone in the same prompt as the camera when the
 * stream first opens (lib/camera.ts), so video mode never prompts later. Read
 * when the camera opens; changing it never restarts the camera.
 */
export function useCameraStream(
  enabled = true, withAudio = false, primeMic = false,
  opts: {
    initialFacing?: Facing;
    source?: CameraSourceOverride | null;
    /** Told when the hook re-opens the camera by itself (Booth logs it on the platform). */
    onIncident?: (incident: CameraIncident) => void;
    /**
     * One microphone for the whole visit (lib/micKeeper.ts): the track the
     * entry prompt opened is kept, and a flip or a re-open of the camera moves
     * it to the new stream instead of opening another. Off = a new microphone
     * after every camera open, as shipped (legacy builds).
     */
    keepMic?: boolean;
    /**
     * A tester's camera override (lib/cameraTuning.ts, `?cam=…&camfps=…`,
     * platform only): its size/frame rate are asked first, and its exposure is
     * applied to every stream this hook opens, 8th Wall's world camera too.
     * Read when the camera opens; changing it never restarts the camera.
     */
    tuning?: CameraTuning | null;
    /**
     * A NotAllowedError after the camera already opened on this page is
     * retried once, then reported with `needsTap` (lib/cameraHealth.ts
     * deniedReopenDelayMs, reopenNeedsTap). Platform booths only; off = shown at once, as shipped.
     */
    retryDeniedReopen?: boolean;
    /** Put the stream back on at once when the browser pauses the camera's <video> by itself (lib/cameraHealth.ts). Platform booths only. */
    resumePaused?: boolean;
    /** Look for a separate ultra-wide back lens and allow switching to it. Platform booths only. */
    wideLens?: boolean;
  } = {},
): UseCameraStream {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [micTrack, setMicTrack] = useState<MediaStreamTrack | null>(null);
  const [ready, setReady] = useState(false);
  /** `ready` for the watchdog, which must not restart (and lose its mute clock) when it flips. */
  const readyRef = useRef(false);
  readyRef.current = ready;
  const [error, setError] = useState<CameraError | null>(null);
  const [needsTap, setNeedsTap] = useState(false);
  const [askAgain, setAskAgain] = useState(false);
  /** Where a refused ask or re-open stands with the guest: a tap was asked for, then given. */
  const tapRef = useRef<'none' | 'asked' | 'tapped'>('none');
  const [facingMode, setFacingMode] = useState<Facing>(opts.source?.facing ?? opts.initialFacing ?? 'user');
  const [canFlip, setCanFlip] = useState(false);
  const retryCounter = useRef(0);
  /** Automatic retries of a refused re-open since the camera last opened. */
  const deniedRetriesRef = useRef(0);
  const retryDeniedRef = useRef(opts.retryDeniedReopen === true);
  retryDeniedRef.current = opts.retryDeniedReopen === true;
  const [retryTick, setRetryTick] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const primeMicRef = useRef(primeMic);
  primeMicRef.current = primeMic;
  const keepMic = opts.keepMic === true;
  const keepMicRef = useRef(keepMic);
  keepMicRef.current = keepMic;
  const withAudioRef = useRef(withAudio);
  withAudioRef.current = withAudio;
  const micKeeperRef = useRef<MicKeeper<MediaStreamTrack> | null>(null);
  if (micKeeperRef.current === null) micKeeperRef.current = createMicKeeper(acquireMicTrack);
  const sourceRef = useRef(opts.source ?? null);
  sourceRef.current = opts.source ?? null;
  const tuningRef = useRef(opts.tuning ?? null);
  tuningRef.current = opts.tuning ?? null;
  const sourceKey = opts.source?.key ?? '';
  /** One combined prompt per page: a camera flip or re-acquire asks for the picture only. */
  const micPrimedRef = useRef(false);
  const resumePausedRef = useRef(opts.resumePaused === true);
  resumePausedRef.current = opts.resumePaused === true;
  const onIncidentRef = useRef(opts.onIncident);
  onIncidentRef.current = opts.onIncident;
  /** The facing of the camera last opened (null = none yet): a change is a flip. */
  const openedFacingRef = useRef<Facing | null>(null);
  /** The camera now opening is the way back from a switch that failed: no second way back. */
  const wayBackRef = useRef(false);
  /** The ultra-wide lens found beside the back camera, and whether it is the one wanted. */
  const [wideId, setWideId] = useState<string | null>(null);
  const [wideOn, setWideOn] = useState(false);
  const [backLenses, setBackLenses] = useState<string[] | null>(null);
  const wideRefusedRef = useRef(false);
  /** The lens last opened was the ultra-wide one: a change is a switch. */
  const openedWideRef = useRef(false);
  const lensId = wideOn && facingMode === 'environment' && sourceKey === '' ? wideId : null;
  const [switchFailed, setSwitchFailed] = useState<UseCameraStream['switchFailed']>(null);
  /** Self-healing bookkeeping (lib/cameraHealth.ts): survives the camera effect's re-runs. */
  const healRef = useRef<{ lastReacquireAt: number; inARow: number; lastReason?: CameraReacquireReason }>({
    lastReacquireAt: Number.NEGATIVE_INFINITY, inARow: 0,
  });

  const bump = useCallback(() => {
    retryCounter.current += 1;
    setRetryTick(retryCounter.current);
  }, []);
  /** The guest's own retry (error screen): a fresh start for the self-healing budget. */
  const retry = useCallback(() => {
    healRef.current.inARow = 0;
    deniedRetriesRef.current = 0;
    if (tapRef.current === 'asked') tapRef.current = 'tapped';
    bump();
  }, [bump]);
  /** The hook re-opening the camera by itself. */
  const reacquire = useCallback((reason: CameraReacquireReason, detail?: CameraIncidentDetail) => {
    const h = healRef.current;
    h.lastReacquireAt = performance.now();
    h.lastReason = reason;
    h.inARow += 1;
    onIncidentRef.current?.({ kind: 'reacquire', reason, attempt: h.inARow, detail });
    bump();
  }, [bump]);

  // Best-effort play() — autoplay can be denied/interrupted; call it explicitly.
  const playVideo = useCallback(() => {
    const v = videoRef.current;
    if (v) v.play().catch(() => { /* a later user gesture / visibility resume retries */ });
  }, []);

  // Decide whether to show the flip button. enumerateDevices() is unreliable
  // BEFORE camera permission (mobile Safari often reports a single unlabeled
  // device), so we (a) treat any mobile/touch device as flip-capable up-front,
  // and (b) re-check after the stream is acquired (labels populate then).
  useEffect(() => {
    let alive = true;
    const isMobile =
      typeof navigator !== 'undefined' &&
      (/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches));
    if (isMobile) setCanFlip(true);
    hasMultipleCameras()
      .then((multi) => { if (alive && multi) setCanFlip(true); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let localStream: MediaStream | null = null;
    let deniedRetryTimer = 0;

    setError(null);
    setReady(false);

    async function start() {
      /** Only the camera asked for will do: a switch, or the back camera re-opening. */
      let strict = false;
      try {
        const prime = primeMicRef.current && !micPrimedRef.current;
        micPrimedRef.current = micPrimedRef.current || prime;
        const src = sourceRef.current;
        // A flip: give the phone a moment to close the camera just released.
        const flipping = !src && openedFacingRef.current !== null
          && (openedFacingRef.current !== facingMode || openedWideRef.current !== (lensId !== null));
        if (flipping) {
          await new Promise((r) => setTimeout(r, FLIP_SETTLE_MS));
          if (cancelled) return;
        }
        strict = !src && (flipping || facingMode === 'environment');
        const reopening = openedFacingRef.current !== null;
        openedFacingRef.current = src ? null : facingMode;
        openedWideRef.current = lensId !== null;
        // The entry prompt's microphone is the one the visit keeps (keepMic).
        const keepPrimed = !src && prime && keepMicRef.current && withAudioRef.current;
        if (lensId !== null) {
          localStream = await openWideLens(lensId, tuningRef.current);
        } else if (strict && reopening) {
          const opened = await openFacingCamera(facingMode, { tuning: tuningRef.current, isCancelled: () => cancelled, mainLens: opts.wideLens === true });
          localStream = opened.stream;
          if (opened.via !== 'first' && !cancelled) {
            onIncidentRef.current?.({
              kind: 'switch', reason: 'recovered', attempt: 1, detail: { facing: facingMode, via: opened.via, first_error: opened.firstError },
            });
          }
        } else localStream = src
          ? await src.acquire()
          : await getCameraStream({ facingMode, primeMic: prime, keepPrimedMic: keepPrimed, tuning: tuningRef.current }); // the microphone itself joins below
        if (cancelled) {
          if (src) src.release(localStream); else stopStream(localStream);
          return;
        }
        // The first open accepts any camera, so a back camera is checked here.
        if (strict && facingOf(localStream.getVideoTracks()[0]) === (facingMode === 'user' ? 'environment' : 'user')) {
          stopStream(localStream);
          localStream = null;
          throw Object.assign(new Error('The phone opened the other camera'), { name: 'NotReadableError' });
        }
        wayBackRef.current = false;
        if (!src) {
          const openedBefore = cameraGrantedThisPage;
          cameraGrantedThisPage = true;
          if (deniedRetriesRef.current > 0) {
            onIncidentRef.current?.({
              kind: 'reacquire', reason: 'denied', attempt: deniedRetriesRef.current, detail: { phase: 'recovered' },
            });
            deniedRetriesRef.current = 0;
          } else if (tapRef.current === 'tapped' && openedBefore) {
            onIncidentRef.current?.({ kind: 'reacquire', reason: 'denied', attempt: 1, detail: { phase: 'tap_recovered' } });
          }
          tapRef.current = 'none';
        }
        if (keepPrimed) {
          const primed = localStream.getAudioTracks()[0];
          if (primed) micKeeperRef.current?.adopt(primed);
        }
        streamRef.current = localStream;
        setStream(localStream);
        const tuning = tuningRef.current;
        boothCameraTuning.tuning = tuning;
        if (tuning) {
          boothCameraTuning.exposure = null;
          void applyExposureTuning(localStream.getVideoTracks()[0], tuning).then((r) => {
            if (!cancelled) boothCameraTuning.exposure = r;
          });
        }
        hasMultipleCameras().then((multi) => { if (!cancelled && multi) setCanFlip(true); }).catch(() => {});

        // Re-acquire if the camera track ends (OS reclaimed it). Not from a
        // hidden page: getUserMedia there can hang or be refused, which is how
        // a guest came back to a dark booth. The visibility handler below
        // re-opens it the moment they return. (A track that stays muted is the
        // watchdog's job.)
        for (const track of localStream.getVideoTracks()) {
          track.onended = () => { if (!cancelled && nowVisible()) reacquire('ended'); };
        }

        if (videoRef.current) {
          videoRef.current.srcObject = localStream;
          videoRef.current.onloadedmetadata = () => {
            if (cancelled) return;
            setReady(true);
            playVideo();
          };
          playVideo();
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const failure = classifyCameraError(err);
        const delay = retryDeniedRef.current && !sourceRef.current
          ? deniedReopenDelayMs(failure, { grantedThisPage: cameraGrantedThisPage, retriesSoFar: deniedRetriesRef.current })
          : null;
        if (delay !== null) {
          // Hold the last picture (no error screen) and ask again shortly. A
          // page hidden by then is re-opened by the visibility handler instead.
          deniedRetriesRef.current += 1;
          onIncidentRef.current?.({
            kind: 'reacquire', reason: 'denied', attempt: deniedRetriesRef.current, detail: { phase: 'retry', wait_ms: delay },
          });
          deniedRetryTimer = window.setTimeout(() => { if (!cancelled && nowVisible()) bump(); }, delay);
          return;
        }
        // The ultra-wide lens will not open: back to the main one, and it is not offered again.
        if (lensId !== null && failure !== 'NotAllowedError' && failure !== 'webview') {
          wideRefusedRef.current = true;
          onIncidentRef.current?.({
            kind: 'switch', reason: 'failed', attempt: 1,
            detail: { facing: facingMode, lens: 'wide', last_error: err instanceof Error ? err.name : 'unknown' },
          });
          setSwitchFailed((prev) => ({ facing: facingMode, id: (prev?.id ?? 0) + 1, wide: true }));
          setWideOn(false);
          setWideId(null);
          return;
        }
        // The other camera will not open: go back to the one that worked and say
        // so. `facingMode` always names the camera on screen, or the mirror lies.
        if (strict && !wayBackRef.current && failure !== 'NotAllowedError' && failure !== 'webview') {
          wayBackRef.current = true;
          onIncidentRef.current?.({
            kind: 'switch', reason: 'failed', attempt: 1,
            detail: { facing: facingMode, last_error: err instanceof Error ? err.name : 'unknown' },
          });
          setSwitchFailed((prev) => ({ facing: facingMode, id: (prev?.id ?? 0) + 1, wide: false }));
          setFacingMode(facingMode === 'user' ? 'environment' : 'user');
          return;
        }
        wayBackRef.current = false;
        // Full taxonomy (lib/camera.classifyCameraError): permission, missing
        // hardware, camera-held-by-another-app (NotReadable), overconstrained,
        // and the typed webview/insecure-context pre-flight throw — each gets
        // its own copy on the error screen instead of a generic retry.
        const tappable = retryDeniedRef.current && !sourceRef.current;
        const denied = { grantedThisPage: cameraGrantedThisPage, tapRefused: tapRef.current === 'tapped' };
        const askForTap = tappable && reopenNeedsTap(failure, denied);
        const again = tappable && canAskAgain(failure, denied);
        if (askForTap || again) tapRef.current = 'asked';
        setNeedsTap(askForTap);
        setAskAgain(again);
        setError(failure);
      }
    }

    start();

    const ownedBy = sourceRef.current;
    return () => {
      cancelled = true;
      window.clearTimeout(deniedRetryTimer);
      if (localStream) {
        // The visit's one microphone outlives this camera: off the stream
        // before its tracks are stopped.
        const kept = micKeeperRef.current?.current() ?? null;
        if (kept !== null && localStream.getAudioTracks().some((t) => t === kept)) localStream.removeTrack(kept);
        if (ownedBy) ownedBy.release(localStream); else stopStream(localStream);
      }
      if (videoRef.current) videoRef.current.srcObject = null;
      streamRef.current = null;
      setStream(null);
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryTick, enabled, facingMode, lensId, reacquire, playVideo, sourceKey, bump]);

  // The main back camera is up: does this browser list the ultra-wide lens as
  // a camera of its own? (An iPhone's back camera usually zooms out by itself.)
  const wantWide = opts.wideLens === true && sourceKey === '';
  useEffect(() => {
    if (!wantWide || !ready || !stream || facingMode !== 'environment' || lensId !== null) return;
    const track = stream.getVideoTracks()[0];
    if (!track || facingOf(track) === 'user') return;
    let alive = true;
    void listVideoInputs().then((list) => {
      if (!alive) return;
      let deviceId: string | undefined;
      try { deviceId = track.getSettings().deviceId; } catch { deviceId = undefined; }
      // The open one is marked, for the telemetry.
      setBackLenses(list.filter((d) => facingOfLabel(d.label) === 'environment').map((d) => (d.label === track.label ? `${d.label} (open)` : d.label)));
      setWideId(wideRefusedRef.current ? null : pickWideLens(list, { deviceId, label: track.label }));
    });
    return () => { alive = false; };
  }, [wantWide, ready, stream, facingMode, lensId]);

  // The microphone joins and leaves the RUNNING camera stream. It used to be a
  // dependency of the camera effect above, so switching photo -> video stopped
  // the camera and started it again: a blank preview, the face tracker reset,
  // and the guest out of the flow. Now only the microphone opens (the browser
  // asks for it the first time), the picture never stops, and going back to
  // photo releases the microphone so its indicator goes off.
  //
  // keepMic: the microphone is opened ONCE per visit and only moved between
  // streams. Opening a new one right after every camera open (entry, flip,
  // self-healing re-open) is what no camera app does, and it lands exactly
  // while the new camera is starting (lib/micKeeper.ts).
  useEffect(() => {
    if (!withAudio || !stream) return;
    let cancelled = false;
    let mine: MediaStreamTrack | null = null;
    const keeper = keepMic ? micKeeperRef.current : null;
    void (keeper ? keeper.ensure() : acquireMicTrack()).then((track) => {
      if (!track) return; // refused or missing: recording says so and retries at the record tap
      if (cancelled) { if (!keeper) track.stop(); return; } // a kept microphone waits for the next stream
      mine = track;
      for (const old of stream.getAudioTracks()) {
        if (old === track) continue;
        stream.removeTrack(old);
        old.stop();
      }
      if (!stream.getAudioTracks().some((t) => t === track)) stream.addTrack(track);
      setMicTrack(track);
    });
    return () => {
      cancelled = true;
      if (mine) {
        try { stream.removeTrack(mine); } catch { /* stream already torn down */ }
        if (!keeper) mine.stop();
      }
      setMicTrack(null);
    };
  }, [withAudio, stream, keepMic]);
  // The kept microphone is released when sound is no longer wanted, when the
  // camera is switched off, and when the booth closes (indicator off).
  useEffect(() => {
    if (!withAudio || !enabled) micKeeperRef.current?.release();
  }, [withAudio, enabled]);
  useEffect(() => () => { micKeeperRef.current?.release(); }, []);

  // Resume when the tab/app returns to the foreground. If the track died while
  // hidden, re-acquire; otherwise just resume the paused element (a track that
  // stays muted after the return is re-opened by the watchdog below).
  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const track = streamRef.current?.getVideoTracks()[0];
      if (!streamRef.current || !track || track.readyState === 'ended') {
        if (streamRef.current) reacquire('ended'); else bump(); // no stream: open one, as before
      } else {
        playVideo();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, [enabled, reacquire, bump, playVideo]);

  // ── Watchdog ──────────────────────────────────────────────────────────
  // Once a second, while the camera is open: is it muted, frozen or gone?
  // lib/cameraHealth.ts decides (play() first, then re-open, spaced out and
  // capped; never while hidden). Our own camera only: a camera another engine
  // owns (world mode's 8th Wall) is left to that engine.
  // Runs from the moment the stream exists, not from `ready`: a track the OS
  // mutes right after opening never delivers the metadata that sets `ready`,
  // so a watchdog waiting for it never ran (iOS Safari, 2026-11-30 triage).
  useEffect(() => {
    if (!enabled || !stream || sourceKey !== '') return;
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    const video = videoRef.current;
    let mutedSince = track.muted ? performance.now() : 0;
    const onMute = () => { if (mutedSince === 0) mutedSince = performance.now(); };
    const onUnmute = () => { mutedSince = 0; };
    track.addEventListener('mute', onMute);
    track.addEventListener('unmute', onUnmute);

    const openedAt = performance.now();
    let lastFrameAt = openedAt;
    /** A frame arrived since this stream opened (a re-open only counts as healed then). */
    let sawFrame = false;
    let lastTime = video?.currentTime ?? 0;
    let rvfc = 0;
    const hasRvfc = !!video && typeof video.requestVideoFrameCallback === 'function';
    /** When this stream was put on the <video> again after a stall (0 = never; once per stream). */
    let reattachAt = 0;
    let reattachDetail: CameraIncidentDetail | null = null;
    /** The element's clock at the last tick: does it still run while the picture is frozen? */
    let timeAtTick = video?.currentTime ?? 0;
    /** Pauses the browser made on its own, undone at once (Samsung Internet, a second after a switch). */
    let resumes = 0;
    let pausedAt = 0;
    let framesSincePause = 0;
    const onPause = () => {
      if (!video || !resumePausedRef.current) return;
      if (!shouldResumePaused({
        visible: nowVisible(), trackLive: track.readyState === 'live',
        sameStream: streamRef.current === stream && video.srcObject === stream, resumesSoFar: resumes,
      })) return;
      resumes += 1;
      pausedAt = performance.now();
      framesSincePause = 0;
      video.srcObject = stream; // play() alone leaves Samsung's picture still (lib/cameraHealth.ts)
      playVideo();
    };
    video?.addEventListener('pause', onPause);
    const stallDetail = (stalledMs: number, now: number): CameraIncidentDetail => {
      let width: number | null = null; let height: number | null = null; let fps: number | null = null;
      try {
        const st = track.getSettings();
        width = st.width ?? null; height = st.height ?? null; fps = st.frameRate ?? null;
      } catch { /* settings are best-effort */ }
      return {
        stalled_ms: Math.round(stalledMs), stream_age_ms: Math.round(now - openedAt),
        track_state: track.readyState, track_muted: track.muted, track_enabled: track.enabled,
        video_paused: video ? video.paused : null, resumes, video_ready_state: video ? video.readyState : null,
        video_time_moved: video ? video.currentTime !== timeAtTick : null,
        width, height, fps,
      };
    };
    const onFrame = () => {
      lastFrameAt = performance.now();
      sawFrame = true;
      if (pausedAt !== 0 && streamRef.current === stream && ++framesSincePause >= RESUMED_AFTER_FRAMES) {
        // The watchdog's re-attach in between is what brought it back, and says so itself.
        if (reattachAt < pausedAt) {
          onIncidentRef.current?.({
            kind: 'resume', reason: 'paused', attempt: resumes,
            detail: { stream_age_ms: Math.round(pausedAt - openedAt), back_after_ms: Math.round(lastFrameAt - pausedAt) },
          });
        }
        pausedAt = 0;
      }
      if (reattachDetail !== null && streamRef.current === stream) {
        // The picture is back without a re-open: the camera itself was fine.
        onIncidentRef.current?.({
          kind: 'reattach', reason: 'stalled', attempt: healRef.current.inARow,
          detail: { ...reattachDetail, back_after_ms: Math.round(lastFrameAt - reattachAt) },
        });
        reattachDetail = null;
      }
      if (video) rvfc = video.requestVideoFrameCallback(onFrame);
    };
    if (hasRvfc) rvfc = video!.requestVideoFrameCallback(onFrame);

    let lastTick = performance.now();
    let gaveUp = false;
    // Closer sampling while the stream is fresh (a flip's freeze shows up in
    // the first seconds), then the normal once-a-second pace.
    let period = FRESH_WATCH_PERIOD_MS;
    let id = 0;
    const tick = () => {
      // A flip or a re-open has already released this stream (the camera
      // effect's cleanup runs before this effect's): its stopped track is not
      // a camera that "ended". Acting on it restarted the flip in progress and
      // spent the re-open budget (5 of 8 flips on a Galaxy, Dec 13 2026).
      if (streamRef.current !== stream) return;
      const now = performance.now();
      if (period !== WATCHDOG_PERIOD_MS && now - openedAt >= FRESH_STREAM_MS) {
        period = WATCHDOG_PERIOD_MS;
        window.clearInterval(id);
        id = window.setInterval(tick, period);
      }
      const onTime = tickIsTrustworthy(now - lastTick, period);
      lastTick = now;
      const visible = nowVisible();
      if (!hasRvfc && video && video.currentTime !== lastTime) { lastTime = video.currentTime; lastFrameAt = now; sawFrame = true; }
      const pictureStarted = readyRef.current;
      // Hidden time, a late tick and the wait for the first picture never
      // count as a frozen camera.
      if (!visible || !onTime || !pictureStarted) { lastFrameAt = now; }
      // Same for a mute (not gated on pictureStarted: a camera iOS mutes
      // right after opening must still be re-opened).
      mutedSince = muteClockAfterTick(mutedSince, now, { visible, onTime });
      if (!visible) return;
      const h = healRef.current;
      // At least 1 while muted: 0 means "not muted" to the verdict.
      const mutedForMs = mutedSince === 0 ? 0 : Math.max(1, now - mutedSince);
      const stalled = now - lastFrameAt;
      if (sawFrame && mutedForMs === 0 && stalled < STALL_PLAY_MS) h.inARow = 0; // healthy again
      const verdict = cameraHealthVerdict({
        visible,
        track: track.readyState,
        mutedForMs,
        frameStalledMs: stalled,
        pictureStarted,
        sinceReacquireMs: now - h.lastReacquireAt,
        reacquiresInARow: h.inARow,
        streamAgeMs: now - openedAt,
        sawFrame,
        lastReacquireReason: h.lastReason,
        reattachTried: reattachAt !== 0,
      });
      if (verdict.action === 'play') playVideo();
      else if (verdict.action === 'reattach' && video) {
        reattachAt = now;
        reattachDetail = stallDetail(stalled, now);
        video.srcObject = stream; // the same stream: the element loads it afresh
        playVideo();
      } else if (verdict.action === 'reacquire' && verdict.reason) {
        reattachDetail = null; // the re-attach did not bring it back
        reacquire(verdict.reason, verdict.reason === 'stalled'
          ? { ...stallDetail(stalled, now), reattach: reattachAt !== 0 ? 'no_help' : 'not_tried' }
          : undefined);
      }
      else if (verdict.action === 'give-up' && verdict.reason && !gaveUp) {
        gaveUp = true;
        onIncidentRef.current?.({ kind: 'give-up', reason: verdict.reason, attempt: h.inARow });
        // The camera will not come back by itself (usually another app or tab
        // holds it): say so, with the error screen's Try again, instead of a
        // dark booth.
        setError('NotReadableError');
      }
      if (video) timeAtTick = video.currentTime;
    };
    id = window.setInterval(tick, period);
    return () => {
      window.clearInterval(id);
      track.removeEventListener('mute', onMute);
      track.removeEventListener('unmute', onUnmute);
      video?.removeEventListener('pause', onPause);
      if (hasRvfc && rvfc) video!.cancelVideoFrameCallback(rvfc);
    };
  }, [enabled, stream, sourceKey, reacquire, playVideo]);

  const flipCamera = useCallback(() => {
    wayBackRef.current = false;
    setWideOn(false); // the other camera, and later this one, start on the main lens
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  }, []);

  const wide = useMemo<WideLens>(() => ({
    available: wideId !== null && facingMode === 'environment', on: lensId !== null, set: setWideOn, backLenses,
  }), [wideId, facingMode, lensId, backLenses]);

  const adoptMic = useCallback((track: MediaStreamTrack) => {
    if (keepMicRef.current) micKeeperRef.current?.adopt(track);
  }, []);

  return { videoRef, stream, micTrack, ready, error, needsTap, askAgain, retry, facingMode, flipCamera, canFlip, switchFailed, wide, adoptMic };
}
