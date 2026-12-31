/**
 * Hope Gala 2026 — Guest Photo Booth (Round 2)
 *
 * Architecture:
 *   • Single composited StageCanvas (preview + capture + record)
 *   • Collapsible PickerDrawer (effects + frames + 3D — combinable)
 *   • Front/back camera flip (only shown when hasMultipleCameras)
 *   • Photo / Video mode toggle (record up to the plan's videoMaxSec via StreamRecorder)
 *   • Timer selector: Off / 3s / 5s / 10s
 *   • First-launch Onboarding modal
 *   • Challenge selector (optional, tags post via challengeId)
 *   • Golden-disintegration send-off animation
 */
import {
  lazy, Suspense, useRef, useState, useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type CSSProperties,
} from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { AlertCircle, ChevronUp, Hand, Images, Pencil, RotateCcw, ScanFace, SwitchCamera, Upload, X } from 'lucide-react';

import EventBackground from './ui/EventBackground';
import { Emblem } from './ui/EventLogo';

// Booth sub-components
import { useCameraStream } from './booth/useCameraStream';
import { useBoothTelemetry } from './booth/useBoothTelemetry';
import { useBoothPicture } from './booth/useBoothPicture';
import { BrightnessButton, ZoomButton } from './booth/PictureControls';
import { zoomLabel } from '../lib/boothPicture';
import Welcome from './booth/Welcome';
import CameraErrorScreen from './booth/CameraError';
import StageCanvas, {
  StageCanvasHandle, StageOverlaySpec, PREVIEW_W, PREVIEW_H, CAPTURE_W, CAPTURE_H,
} from './booth/StageCanvas';
import Overlay3D, { Overlay3DPiece } from './booth/Overlay3D';
import { boothLightingFor } from '../lib/studio/lighting';
import type { SurroundTarget } from './booth/cameraSurround';
import TriggerEffects, { type TriggerEffectsHandle } from './booth/TriggerEffects';
import PickerDrawer from './booth/PickerDrawer';
import BoothControlDeck from './booth/BoothControlDeck';
import BoothTopBar from './booth/BoothTopBar';
import BoothLookDeck from './booth/BoothLookDeck';
import LooksSheet from './booth/LooksSheet';
// AR world stages render only once a guest opens a standing Frame, Decor or a
// sky effect: their code loads then, not with every booth (audit Dec 2026).
import type { WorldSpot } from './booth/WorldStage';
const WorldStage = lazy(() => import('./booth/WorldStage'));
// Events whose photos go to the Wanderwall map: "where was this?" over the booth.
const loadPlacePicker = () => import('./booth/BoothPlacePicker');
const BoothPlacePicker = lazy(loadPlacePicker);
const SkyStage = lazy(() => import('./booth/SkyStage'));
const DecorStage = lazy(() => import('./booth/DecorStage'));
// Tester-only (?perf): loads only when the flag is in the URL.
const PerfPanel = lazy(() => import('./booth/PerfPanel'));
const preloadWorldBoard = (url: string): Promise<unknown> =>
  import('./booth/WorldStage').then((m) => m.preloadWorldBoard(url)).catch(() => undefined);
import {
  decorExperiences, decorPalette, decorPieceOfLook, decorStamps, isDecorArId, isDecorLook, withDecorFrames,
  DECOR_FRAME_PREFIX, DECOR_PREFIX,
  type DecorPiece,
} from '../lib/decor/library';
import {
  isSkyShaderId, skyEffect, skyExperiences, skyIdFrom, skyIdOfShader, skyPalette, skyQuery, skyWords,
  stageShaderId, SKY_ONLY_AR_ID, SKY_PARAM, SKY_SHADER_PREFIX,
} from '../lib/world/skyFx';
import { isWorldLook, standingLookOf, withWorldLooks, worldLookArSet, worldLookCharacter, worldLookFrameUrl, WORLD_LOOK_PREFIX } from '../lib/world/worldLooks';
import {
  arFrameIdFrom, enterArUrl, leaveArUrl, worldTrackerFrom, CAMERA_ON_PARAM,
  AR_SWITCH_KEY, arSwitchDirFor, arSwitchNote, readArSwitchNote, type ArSwitchDir,
} from '../lib/world/arSession';
import ArSwitchScreen from './booth/ArSwitchScreen';
import { WorldSession, isPhoneUa } from '../lib/world/xr8World';
import type { CameraIncident, CameraSourceOverride } from './booth/useCameraStream';
import { TimerControl } from './booth/BoothCaptureControls';
import {
  buildDeck, initialCategory, initialCategoryWhenReady, type DeckCategory, type DeckSelection,
} from '../lib/boothDeck';
import { activeLookIds, buildLookStrip, isPaintLook } from '../lib/lookStrip';
import { arrangeLooks } from '../lib/lookFavourites';
import { useLookPrefs } from './booth/useLookPrefs';
import { NEXT_FRAME_GAP_MS, nextFrame } from '../lib/nextFrame';
import { fxPalette } from '../lib/fxSprites';
import { mouthAnchor } from '../lib/faceFx';
import { mergePaintLayers } from '../lib/paintSlot';
import { paintTriggers } from '../lib/facePaint/reactions';
import {
  isPortalArId, isPortalLook, isSceneLook, portalWorldOf, sceneExperiences, sceneOf, PORTAL_PREFIX, SCENE_PREFIX, type SceneWorld,
} from '../lib/scenes/sceneSpec';
import type { SceneStage } from '../lib/scenes/sceneStage';
import { isStaleChunkError } from '../lib/staleChunk';
import { askMotionAccess } from '../lib/world/motionAccess';
import ScenePanel from './booth/ScenePanel';
import { haptic } from '../lib/haptics';
import Countdown from './booth/Countdown';
import FlashLight, { type FlashLightState } from './booth/FlashLight';
import {
  SCREEN_FLASH, TORCH_SETTLE_MS, flashHint, flashKindFor, nextFlashMode, readFlashMode, sampleLuma,
  setTorch, shouldFlash, torchAvailable, writeFlashMode, type FlashMode,
} from '../lib/boothFlash';
import ReviewPanel from './booth/ReviewPanel';
import ChallengeCheck from './booth/ChallengeCheck';
import SendOff from './booth/SendOff';
import SendFailed from './booth/SendFailed';
import PinTray from './booth/PinTray';
import { useMapPlace } from './booth/useMapPlace';
import { type SentPhoto } from './booth/useLandings';
import { usePhotoAi } from '../lib/photoAi/client';
import { isPrivateTry } from '../lib/privateTry';
import { anyPhotoAi } from '../lib/photoAi/spec';
import { waitsForCheck } from '../lib/photoAi/landing';
import { placeLine } from '../lib/photoAi/captionIdeas';
import { queueShot, resumeUnsentShots } from './booth/queueShot';
import { shotKeeper, type UnsentShot } from '../lib/unsentShots';
import Onboarding, { useOnboarding } from './booth/Onboarding';
import {
  CAMERA_HINT_COPY, CAMERA_HINT_COPY_MAP, cameraHintSeen, mapHref, markCameraHintSeen, safeLocalStorage, skipBoothSplash,
  boothEnteredThisVisit, markBoothEntered, safeSessionStorage,
  challengeFromRouterState,
} from '../lib/guestFlow';
import { shouldShowOnboarding } from '../lib/boothCameraGate';
import { DEFAULT_BOOTH_INTRO, gesturelessIntro, hasGestures, introGestures, introLooksFrom, introSeen, markIntroSeen, type IntroContext } from '../lib/boothIntro';
import ChallengeSelector from './booth/ChallengeSelector';

// Foundation APIs
import { useStore } from '../store';
import { useEvent } from '../events/EventContext';
import { buildCatalog } from '../lib/catalog';
import {
  getActiveFaceEngineInfo, initFaceEngine, isLegacyFaceSurface, resolveSurfaceFaceMode, setFaceTrackingMode, setFrameLockRecording, subscribeFaceEngine,
} from '../lib/faceEngine';
import { parseFaceTrackingMode } from '../lib/faceEngine/engineSelect';
import TrackingReadout from './ar/TrackingReadout';
import LightingTuner from './booth/LightingTuner';
import { getHandTrackerError, initializeHandLandmarker } from '../lib/handTracking';
import { fitStageBox, fillStageBox, sideRailRight, stageBleed, topButtonsInColumns, MAX_STAGE_TRIM, type StageBox } from '../lib/studio/stageLayout';
import ReportIssueButton from './support/ReportIssueButton';
import { getLatestBlendshapes, detectFaceNow, getHeadFitEstimate, getLatestHeadPose } from '../lib/faceRig';
import { detectHandsNow, getLatestHandFrame, resetHandRig } from '../lib/handRig';
import { GUEST_HAND_TRACKING, isHandAnchorId } from '../lib/handPose';
import { isHandOnlyLook } from '../lib/studio/sceneFamilies';
import {
  collectTriggers,
  createTriggerEngine,
  hasHandSource,
  isHandSource,
  mergeDetectionScores,
  revealTargetIdsOf,
  isLayerVisible,
  resolvePulseShader,
  pulseRestoreValue,
  parseTriggers,
  shouldRunTriggers,
  withEventTriggers,
  type AnimatePreset,
  type TriggerConfig,
  type TriggerEvent,
  type TriggerSource,
} from '../lib/studio/triggers';
import { makeBeamSpec } from '../lib/studio/beam';
import { emitFx } from '../lib/studio/fxBus';
import { submitPostDetailed, getStudioSettings, type SubmitPostInput, type SubmitPostResult } from '../lib/db';
import { DEFAULT_STUDIO_SETTINGS, HEAD_SCALE_MIN, HEAD_SCALE_MAX, type StudioSettings } from '../lib/studio/occluder';
import {
  savePhoto, addCompletedChallenge, getCompletedChallenges, setGuestName, getGuestName, hasSkippedGuestName, skipGuestName, rememberTaggedNames,
  getGuestInitials, setGuestInitials,
  getCoverNames, setCoverNames, hasAskedCoverNames, markCoverNamesAsked,
} from '../lib/session';
import {
  COVER_MAX_GUESTS, coverExperiences, coverTemplateOfId, coverWantsGuestNames, joinNames, normalizeCovers, normalizeNames, resolveCover,
} from '../lib/cover/spec';
import { useCoverArt } from './booth/useCoverArt';
import CoverNamesSheet from './booth/CoverNamesSheet';
import { MAX_INITIALS, initialsFrom, normalizeInitials } from '../lib/studio/assetTemplate';
import { normalizeGuestLettering } from '../lib/letteringFit';
import { resolveFrameText } from '../lib/frameText';
import { StreamRecorder, buildRecordStream, liveAudioTrack, primeEncoderInfo, recordingSupported } from '../lib/recorder';
import { audioDelayForPicture, audioSyncDefaultOn, createAudioSync, parseAvSyncUrl, type AudioSync } from '../lib/audioSync';
import { boothPictureClock, smoothedPictureAgeMs } from '../lib/pictureClock';
import { acquireMicTrack, cameraBusyCopy } from '../lib/camera';
import { platformCameraTuning, resolveCameraTuning } from '../lib/cameraTuning';
import { useEntitlements } from '../lib/entitlements';
import { useGesturesFlag } from '../lib/gesturesFlag';
import { videoBitsPerSecondFor } from '../lib/plans';
import { dataUrlToBlob } from './booth/capture';
import { challengeNeedsCheck, validateChallengePhoto } from '../lib/challengeValidation';
import { reportError } from '../lib/errorReport';
import { fileToImagePart } from '../lib/imageInput';
import RevealShimmer from './booth/RevealShimmer';
import { REVEAL_SHIMMER_MS } from '../lib/studio/reveal';
import { introFieldsOf } from '../lib/studio/animation';
import { gestureCoachFor } from '../lib/gestureCoach';
import {
  effectiveTriggers, gestureToastCopy, readGesturesOn, showGestureToggle, writeGesturesOn,
  type GestureToast as GestureToastCopy,
} from '../lib/gestureToggle';
import GestureToast from './booth/GestureToast';
import LookLoadingPill from './booth/LookLoading';
import GestureCoach, { GestureButton } from './booth/GestureCoach';
import GestureHints from './booth/GestureHints';
import {
  GESTURE_GLOW_MS, GESTURE_NOTE_MS, GESTURE_NUDGE_MS, GESTURE_NUDGE_SETTLE_MS,
  bringsGestures, gestureNoteSeen, gestureNudge, markGestureNoteSeen, type GestureNudge,
} from '../lib/gestureHint';
import { setThumbSource } from './booth/filterThumbEngine';
import { assetUrlsOf, glbPreloadQueue, isPending, layersWantGuestInitials, layersWantGuestName, selectionSignature, withLoaded } from '../lib/boothAssets';
import { isModelCached, modelSettled, preloadModel } from '../lib/glbCache';
import { isModelUrl } from '../lib/lookProgress';
import {
  detectSwipe, isDoubleTap, cycleIndex, isCrampedLandscape, type PointerSample,
} from '../lib/boothGestures';
import { playCue, primeAudio } from '../lib/boothAudio';
import {
  composeStrip, stripComplete, stripProgressLabel,
  STRIP_GAP_MS, STRIP_LEAD_SEC, DEFAULT_STRIP_FORMAT, stripFormat, type StripFormatId,
} from '../lib/photoStrip';
import StripPicker from './booth/StripPicker';
import { ShutterFace } from './ui/BrandShutter';
import { holdStep, HOLD_TO_RECORD_MS, SECOND_TAP_MS, clipTooShort, CLIP_TOO_SHORT_HINT, type HoldEvent, type HoldState } from '../lib/shutterHold';
import { track } from '../lib/telemetry';
import { photoCaptured, postSendStarted, postSent, postSendFailed, type FunnelMedia } from '../lib/funnelEvents';
import type { Transform2D, Experience, ExperienceLayer, AnchorConfig, Challenge, Post } from '../types';
import type { PostTagging } from '../lib/postTags';
import { layerToPiece } from '../lib/studio/draftMapping';
import { applyGuestColor, guestColorSlot } from '../lib/guestPalette';
import { effectiveOpeningLookId, leadWithOpeningLook } from '../lib/openingLook';
import { isPlatformBooth, useViewportLock } from '../lib/boothViewport';
import { resolveBoothFpsCap } from '../lib/frameBudget';
import { perfPanelEnabled } from '../lib/boothPerf';
import { themeMagic } from './magic/Magic';
import { BoothWarmup } from './magic/moments/guestBooth';
import { useTouchUp } from './booth/useTouchUp';

// ─────────────────────────────────────────────────────────────────────────────

type BoothPhase =
  | 'camera'
  | 'countdown'
  | 'flash'
  | 'review'
  | 'checking'      // AI photo-check running (challenge validation)
  | 'checkFailed'   // photo didn't match the challenge — retake or post anyway
  | 'sending'
  | 'success'
  | 'sendFailed';  // upload failed — honest retry/save screen, never fake confetti

type MediaMode = 'photo' | 'video';
type TimerOption = 0 | 3 | 5 | 10;

const TIMER_OPTIONS: TimerOption[] = [0, 3, 5, 10];
const DEFAULT_TRANSFORM: Transform2D = { scale: 1, x: 0, y: 0, rotation: 0 };
/** Upper bound on the send + challenge-check awaits so "Beaming…"/"Checking…"
 *  can never spin forever on a stalled connection. */
const SEND_TIMEOUT_MS = 45_000;

/** Sends scale the timeout with payload size: a 30 s clip at 5 Mbps is ~18 MB,
 *  which legitimately needs >45 s on a slow venue uplink. Timing out while the
 *  upload is still succeeding server-side shows a false failure whose Retry
 *  then duplicates the post — so grant ~1 s per 250 kB on top of the base,
 *  bounded so a truly stalled connection still fails. */
function sendTimeoutFor(blob: Blob): number {
  return Math.min(SEND_TIMEOUT_MS + Math.ceil(blob.size / 250_000) * 1000, 240_000);
}

/** Resolve with `fallback` if `p` hasn't settled within `ms` (or rejects) —
 *  the db/validation layers own the fetches, so the timeout lives here at the
 *  call-site. The late-settling promise is ignored, never unhandled. */
function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      () => { clearTimeout(timer); resolve(fallback); },
    );
  });
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** URLs already pulled into the HTTP cache this session — a second selection of
 *  the same frame must not re-warm it. */
const warmedAssets = new Set<string>();
/** Ceiling on a warm-up, so a hung request can never leave a permanent spinner
 *  on an orb. The asset itself keeps loading; only our "pending" claim expires. */
const WARM_TIMEOUT_MS = 12_000;
/** Idle prop preload: wait this long after the booth settles, then pause this
 *  long between models so parsing never stacks up on the main thread. */
const PRELOAD_START_MS = 2_500;
const PRELOAD_GAP_MS = 600;
/** The Look deck's usual height, until it is on screen and measured. */
const DECK_H_GUESS = 194;
/** After a camera switch mid-clip: how long the picture may still lock onto the tracker again. */
const RELOCK_GRACE_MS = 4_000;
/** World mode, mid-clip: why a tap that would change page did nothing yet. */
const WORLD_REC_HINT_LEAVE = 'Stop recording to switch to a selfie Look';
const WORLD_REC_HINT_ENTER = 'Stop recording to stand a Frame up in the room';
const WORLD_REC_HINT_REMOVE = 'Stop recording to take the Frame away';
const WORLD_REC_HINT_SKY = 'Stop recording to change the sky';
const PORTAL_REC_HINT = 'Stop recording to open a doorway';
const PORTAL_HERE_HINT = 'Pick a place to see it through your doorway';
const SCENE_FAILED_HINT = 'That scene couldn’t load. Try another one.';
const SCENE_STALE_HINT = 'The booth was just updated. Refresh the page to use Scenes';
const loadSceneCode = () => import('../lib/scenes/sceneStage');
const DECOR_REC_HINT_ENTER = 'Stop recording to start decorating';

/**
 * Pull an experience's asset into the browser cache and resolve when it is
 * there, so the booth knows when a selection is genuinely ready to draw.
 *
 * ALWAYS RESOLVES. A 404, a CORS refusal, an offline radio or a corrupt file
 * all resolve exactly like a success: the pending state clears and the booth
 * renders whatever it can, which is precisely today's behaviour. Reporting an
 * error here would only replace "nothing happened" with a spinner that never
 * stops — strictly worse.
 *
 * Images are decoded (so `StageCanvas`'s own `loadImage` is an instant cache
 * hit). Anything else — in practice a .glb — is fetched to completion, which
 * warms the same HTTP cache `FaceRig`'s GLTFLoader reads from. That is a proxy
 * for "ready", not a guarantee of it: see the follow-up contract noted for
 * FaceRig in the wave report.
 */
function warmAsset(url: string): Promise<void> {
  if (warmedAssets.has(url)) return Promise.resolve();
  const done = new Promise<void>((resolve) => {
    const finish = () => { warmedAssets.add(url); resolve(); };
    const timer = window.setTimeout(finish, WARM_TIMEOUT_MS);
    const settle = () => { window.clearTimeout(timer); finish(); };
    if (/\.(png|jpe?g|webp|gif|svg|avif)(\?|#|$)/i.test(url) || url.startsWith('data:')) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = settle;
      img.onerror = settle;
      img.src = url;
      return;
    }
    fetch(url, { mode: 'cors', credentials: 'omit' })
      .then((r) => r.arrayBuffer())
      .then(settle, settle);
  });
  return done;
}

/**
 * Renders `children(ms)` against the recording clock WITHOUT the clock living in
 * Booth's state. The recorder ticks ~10x/s for up to 30s; as component state
 * that re-rendered this entire 1400-line tree ~300 times per clip to move one
 * progress ring. Only the subscribing node re-renders now.
 */
function RecordingClock({
  subs, children,
}: {
  subs: React.RefObject<Set<(ms: number) => void>>;
  children: (ms: number) => React.ReactNode;
}) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const set = subs.current;
    if (!set) return;
    set.add(setMs);
    return () => { set.delete(setMs); };
  }, [subs]);
  return <>{children(ms)}</>;
}

/**
 * Owns the eased head-scale so the auto-fit tween re-renders ONLY the 3D layer.
 * The ease is a ~600ms rAF ramp; driven through Booth state it re-rendered the
 * whole booth ~36 times per adjustment. `base` is the host's calibrated value
 * (re-seeds on change); `subRef` receives the setter while this is mounted, so
 * the tween can push frames straight here. The `headScale` value sequence
 * reaching Overlay3D is unchanged.
 */
function HeadScaleOverlay3D({
  base, subRef, ...props
}: {
  base: number;
  subRef: React.RefObject<((v: number) => void) | null>;
} & Omit<React.ComponentProps<typeof Overlay3D>, 'headScale'>) {
  const [scale, setScale] = useState(base);
  useEffect(() => { setScale(base); }, [base]);
  useEffect(() => {
    subRef.current = setScale;
    return () => { subRef.current = null; };
  }, [subRef]);
  return <Overlay3D {...props} headScale={scale} />;
}

// ─────────────────────────────────────────────────────────────────────────────

/** Anchor for the powerFx-only Overlay3D mount (no 3D attach selected): the
 *  rig itself renders nothing — BeamFX's own FaceRig carries the beam. */
/** CSS container query units (cqw/cqh) — absent on older engines (Safari < 16, Chrome < 105). */
const HAS_CONTAINER_UNITS = (() => {
  try {
    return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('height', '1cqh');
  } catch {
    return false;
  }
})();

const POWERFX_ONLY_ANCHOR: AnchorConfig = {
  anchor: 'noseBridge',
  offset: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: 1,
};

export default function Booth() {
  const { id: routeExperienceId } = useParams<{ id?: string }>();
  const { eventId, config: eventConfig, basePath, source } = useEvent();
  const entitlements = useEntitlements();
  // Platform booths hold the phone's real visible viewport: no page scroll,
  // no pinch or double-tap zoom, 16px fields (src/lib/boothViewport.ts).
  // Legacy builds/events keep the document exactly as shipped.
  const platformBooth = isPlatformBooth(source);
  useViewportLock(platformBooth, true, (scale) => track('page_zoomed', { scale: Math.round(scale * 100) / 100 }));

  // Studio settings (head occlusion + size). Only platform (db) events opt in;
  // legacy/code events keep their exact shipped rendering.
  const [studioCfg, setStudioCfg] = useState<StudioSettings>(DEFAULT_STUDIO_SETTINGS);
  useEffect(() => {
    if (source !== 'db') return;
    let alive = true;
    getStudioSettings(eventId).then((s) => { if (alive) setStudioCfg(s); }).catch((e: unknown) => {
      // The booth carries on with the defaults; the breadcrumb rides any later error row.
      track('studio_settings_failed', { error: e instanceof Error ? e.name : 'unknown' });
    });
    return () => { alive = false; };
  }, [eventId, source]);

  // ── Store ─────────────────────────────────────────────────────────────
  const {
    experiences, linkedGlobals, experiencesLoaded, fetchExperiences,
    presetOverrides, fetchPresetOverrides,
    wallSettings, fetchWallSettings,
  } = useStore();
  /** Event copy (used for the photo strip's footer line). */
  const copy = useStore((s) => s.copy);

  useEffect(() => {
    fetchExperiences(true);
    fetchPresetOverrides();
    fetchWallSettings();
  }, [fetchExperiences, fetchPresetOverrides, fetchWallSettings]);

  // Face tracking readiness — tracked, not fire-and-forget: the "Center your
  // face" hint below must not coach a guest toward a tracker that never loaded.
  // Read live from the face-engine manager, so it also goes false while a
  // filter switch loads a different engine and true again after an automatic
  // 8th Wall → MediaPipe fallback. The init itself runs below, after the
  // selected filter's mode is known.
  const faceEngineInfo = useSyncExternalStore(subscribeFaceEngine, getActiveFaceEngineInfo, getActiveFaceEngineInfo);
  const trackerReady = faceEngineInfo.ready;
  const trackerFailed = faceEngineInfo.failed;

  // ── Onboarding ────────────────────────────────────────────────────────
  const { showOnboarding, dismiss: dismissOnboarding } = useOnboarding();
  // Platform events replace the five-slide intro with ONE dismissible line
  // over the live camera (cameraHint below); legacy keeps the intro as shipped.
  // Platform events: Beamy's booth intro (lib/boothIntro), once per device per
  // event, unless the host turned it off in setup — then the one-line tip.
  const introCfg = useMemo(() => eventConfig.boothIntro ?? DEFAULT_BOOTH_INTRO, [eventConfig.boothIntro]);
  // `?intro` (testers, preview links) shows it again on a phone that has seen it.
  const [introOwed] = useState(() => source === 'db' && introCfg.enabled
    && (!introSeen(safeLocalStorage(), eventId) || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('intro'))));
  const [onboardingVisible, setOnboardingVisible] = useState(source === 'db' ? introOwed : showOnboarding);
  const [cameraHint, setCameraHint] = useState(() => source === 'db' && !introOwed && !cameraHintSeen(safeLocalStorage()));
  const dismissCameraHint = useCallback(() => {
    setCameraHint(false);
    markCameraHintSeen(safeLocalStorage());
  }, []);

  // Challenge-awareness for the onboarding's optional last step. Fetched only
  // while the (once-per-device) onboarding is actually on screen, so no build
  // gains a network call it didn't have on every booth mount.
  const challenges = useStore((s) => s.challenges);
  const challengesLoaded = useStore((s) => s.challengesLoaded);
  const fetchChallenges = useStore((s) => s.fetchChallenges);
  useEffect(() => {
    if (onboardingVisible && !challengesLoaded) void fetchChallenges(true);
  }, [onboardingVisible, challengesLoaded, fetchChallenges]);

  // ── Camera ────────────────────────────────────────────────────────────
  // A platform guest who tapped the welcome page's booth CTA already saw the
  // camera line there, so the "Step inside" splash is skipped and the camera
  // starts on mount. That is the same start path the splash's tap uses: the
  // stream is requested from useCameraStream's effect, never synchronously in
  // a tap handler, so no browser gesture requirement changes. Opening /booth
  // directly (and every legacy event) still gets the splash.
  const location = useLocation();
  // ── World mode (AR) ───────────────────────────────────────────────────
  // A "3D" Props tile opens this same booth as its own page load,
  // `?ar=<frameId>` (lib/world/arSession.ts): 8th Wall's world engine and its
  // face engine both define window.XR8, so they can never share a page. On
  // that page the face engine never starts, 8th Wall owns the back camera and
  // its floor tracking stands the Frame up in the room (WorldStage). Leaving
  // is a page load back. PLATFORM booths only; legacy events never get here.
  const arFrameId = source === 'db' ? arFrameIdFrom(location.search) : null;
  // Decorate (`?ar=decor:<pieceId>`, lib/decor/library.ts): the same AR page,
  // but the guest places pieces (and the event's standing Frames,
  // `decor:frame:<frameId>`) on the floor and paints them (DecorStage).
  const decorPage = isDecorArId(arFrameId);
  /** The piece in hand; `n` bumps for every new one (the same piece again included). Set once the tile is found. */
  const [decorRequest, setDecorRequest] = useState<{ piece: DecorPiece; n: number } | null>(null);
  const [arTracker, setArTracker] = useState<'xr8' | 'sensors'>(() => {
    const ua = typeof navigator !== 'undefined' ? navigator : null;
    const phone = ua ? isPhoneUa(ua.userAgent, ua.platform, ua.maxTouchPoints ?? 0) : false;
    const pick = worldTrackerFrom(location.search, import.meta.env.VITE_WORLD_TRACKER as string | undefined);
    // Computers get the motion-sensor fallback (the binary throws there).
    return pick === 'xr8' && !phone && !new URLSearchParams(location.search).has('desktop') ? 'sensors' : pick;
  });
  const worldCamH = useMemo(() => {
    const v = Number(new URLSearchParams(location.search).get('camh'));
    return Number.isFinite(v) && v >= 0.8 && v <= 2.2 ? v : 1.4;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Sky effects (lib/world/skyFx.ts) run on this same AR page: `&sky=<id>`,
  // with a standing Frame or on their own (`?ar=sky`). 8th Wall's sky layer
  // can only be started WITH the run, so whether this page load has it is
  // decided here, from the URL.
  const arSkyId = useMemo(
    () => (arFrameId !== null ? skyIdFrom(location.search) : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps
    [arFrameId],
  );
  const worldSession = useMemo(
    () => (arFrameId !== null && arTracker === 'xr8' && typeof document !== 'undefined'
      ? new WorldSession(worldCamH, undefined, { skyLayer: arSkyId !== null })
      : null),
    [arFrameId, arTracker, worldCamH, arSkyId],
  );
  /** Sky effects show as tiles: platform booths on phones, where 8th Wall's world engine runs. */
  const skyTiles = useMemo(() => {
    if (source !== 'db' || typeof navigator === 'undefined') return false;
    const phone = isPhoneUa(navigator.userAgent, navigator.platform, navigator.maxTouchPoints ?? 0)
      || new URLSearchParams(location.search).has('desktop');
    return phone && arTracker === 'xr8';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, arTracker]);
  const [arTapped, setArTapped] = useState(false);
  const arHostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!worldSession) return;
    let alive = true;
    worldSession.load().catch((e) => {
      console.warn('[Booth] world engine failed to load; using motion sensors', e);
      if (alive) setArTracker('sensors');
    });
    return () => { alive = false; worldSession.stop(); };
  }, [worldSession]);
  const worldCamera = useMemo<CameraSourceOverride | null>(() => {
    if (!worldSession) return null;
    return {
      key: 'xr8-world',
      facing: 'environment',
      acquire: () => {
        const host = arHostRef.current;
        if (!host) return Promise.reject(new Error('world host missing'));
        return worldSession.start(host).catch((e: unknown) => {
          // 8th Wall could not run on this phone: our own tracking takes over.
          console.warn('[Booth] world tracking failed; using motion sensors', e);
          setArTracker('sensors');
          throw e;
        });
      },
      release: () => worldSession.stop(),
    };
  }, [worldSession]);
  /**
   * Full page loads: the two 8th Wall engines never share a page. A short
   * "Switching to AR mode" screen covers the reload on both sides: this page
   * shows it and leaves a note, index.html repaints it from the note before
   * any JS runs, and the arriving booth keeps it up until it is ready.
   */
  const switchAccent = eventConfig.accentHexes?.[0] ?? '#d4af37';
  const [switching, setSwitching] = useState<ArSwitchDir | null>(null);
  const goTo = useCallback((url: string) => {
    const dir = arSwitchDirFor(url);
    try { sessionStorage.setItem(AR_SWITCH_KEY, arSwitchNote(dir, switchAccent, Date.now())); } catch { /* private mode */ }
    setSwitching(dir);
    // Let the screen paint before the page goes.
    window.setTimeout(() => window.location.assign(url), 180);
  }, [switchAccent]);
  const [arrival, setArrival] = useState<{ dir: ArSwitchDir; accent: string } | null>(() => {
    if (source !== 'db' || typeof window === 'undefined') return null;
    let raw: string | null = null;
    try { raw = sessionStorage.getItem(AR_SWITCH_KEY); sessionStorage.removeItem(AR_SWITCH_KEY); } catch { /* private mode */ }
    return readArSwitchNote(raw, Date.now());
  });
  const arrivalSinceRef = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  // React's copy is up: drop the plain one index.html painted.
  useEffect(() => { document.getElementById('ar-switch-boot')?.remove(); }, []);
  // Back-button return from the bfcache: this page never left, so lift its screen.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) setSwitching(null); };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const [started, setStarted] = useState(() =>
    skipBoothSplash(source === 'db', location.state)
    || arFrameId !== null
    || (source === 'db' && new URLSearchParams(location.search).get(CAMERA_ON_PARAM) === '1')
    // Back from the wall, challenges or any other page: straight to the camera.
    || (source === 'db' && boothEnteredThisVisit(safeSessionStorage(), eventId)));
  // Remember the step inside for this tab, however it happened (platform only).
  useEffect(() => {
    if (started && source === 'db') markBoothEntered(safeSessionStorage(), eventId);
  }, [started, source, eventId]);
  // Legacy booths switch Photo / Video with a pill. Platform booths have no
  // switch: the shutter takes a photo on a tap and records while held
  // (lib/shutterHold), so their mode stays 'photo' and `recording` says when a
  // clip is running.
  const [mediaMode, setMediaMode] = useState<MediaMode>('photo');

  // Video capture is entitlement-gated. If the flag resolves after the guest
  // already toggled, snap back to photo mode.
  const videoAllowed = entitlements.videoEnabled;
  // Clip length is per plan (30 / 60 / 90 s; legacy sites stay at 30). The
  // server derives its byte ceiling from the same value (submit-post).
  const VIDEO_MAX_MS = entitlements.videoMaxSec * 1000;
  useEffect(() => {
    if (!videoAllowed && mediaMode === 'video') setMediaMode('photo');
  }, [videoAllowed, mediaMode]);

  // When the camera heals itself (muted after a tab switch, taken by another
  // app, frozen), log it, so the next "my camera went dark" has a when, a who
  // and a device in client_errors. Platform only: legacy sites log nothing new.
  const onCameraIncident = useCallback((i: CameraIncident) => {
    if (source !== 'db') return;
    // Undone within a few frames: worth counting, not an error.
    if (i.kind === 'resume') { track('camera_resumed', { attempt: i.attempt, ...(i.detail ?? {}) }); return; }
    reportError(new Error(`camera_${i.kind}_${i.reason}`), {
      attempt: i.attempt,
      eventSlug: eventId,
      visibility: typeof document !== 'undefined' ? document.visibilityState : null,
      ...(i.detail ?? {}),
    });
  }, [source, eventId]);

  // Audio is only needed for video: the microphone joins the running camera
  // stream (no camera restart), and `micTrack` says when it is on. A platform
  // booth with video can start a clip on any press of the shutter, so its
  // microphone stays open while the booth is open (it was granted at entry);
  // that is what lets a hold start recording at once, lip-synced.
  const audioWanted = mediaMode === 'video' || (source === 'db' && entitlements.videoEnabled);
  const micReopenForTest = useMemo(
    () => typeof window !== 'undefined' && /[?&]mic=reopen(&|$)/.test(window.location.search), [],
  );
  // Tester camera override (`?cam=1280x720&camfps=60&camev=-1…`, from
  // /camera-perf): platform booths only, remembered for the tab.
  const cameraTuning = useMemo(() => {
    if (source !== 'db' || typeof window === 'undefined') return null;
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { store = null; }
    const tester = resolveCameraTuning(window.location.search, store);
    // An AR page's camera is opened by 8th Wall, at its own size (worldCamera.ts).
    return arFrameId !== null || worldSession !== null
      ? tester
      : platformCameraTuning(tester, (navigator as { deviceMemory?: number }).deviceMemory);
  }, [source, arFrameId, worldSession]);
  const {
    videoRef, stream, micTrack, ready, error, needsTap, retry,
    facingMode, flipCamera, canFlip, switchFailed, wide: wideCamera, adoptMic,
  // Platform booths with video ask for camera AND microphone in one prompt at
  // entry (Dapo, Nov 24 2026), so switching to video never asks again.
  } = useCameraStream(
    // World mode on 8th Wall: the camera opens from the Start placing tap.
    started && (worldSession === null || arTapped),
    audioWanted,
    source === 'db' && entitlements.videoEnabled,
    {
      initialFacing: arFrameId !== null ? 'environment' : 'user', source: worldCamera, onIncident: onCameraIncident,
      // Platform: one microphone for the visit (`?mic=reopen` = the old
      // new-microphone-per-camera-open behaviour, for a phone A/B).
      keepMic: source === 'db' && !micReopenForTest,
      tuning: cameraTuning,
      // Platform: an iPhone's refused re-open is asked again once, then the
      // guest is offered one tap instead of the permission steps (issue #151).
      retryDeniedReopen: source === 'db',
      resumePaused: source === 'db',
      wideLens: source === 'db' && arFrameId === null && worldSession === null,
    },
  );
  /**
   * The live picture stays mounted while the camera re-opens (platform), so
   * the guest sees the last frame for a moment instead of a dark stage
   * (StageCanvas holds its last frame while the video has none).
   */
  const [hadPicture, setHadPicture] = useState(false);
  useEffect(() => { if (ready) setHadPicture(true); }, [ready]);
  const stageMounted = ready || (source === 'db' && hadPicture && error === null);
  /**
   * A flip the guest asked for: from the tap until the other camera's first
   * pictures are on screen. Set in the tap itself, so the held picture softens
   * with the tap (not a render later), and cleared on real frames, so it never
   * clears on the old picture. A camera the booth re-opens by itself is not a
   * flip: its picture just holds, with no blur passing over it.
   */
  const [flipping, setFlipping] = useState(false);
  const flipFromRef = useRef<MediaStream | null>(null);
  const flipCameraSmooth = useCallback(() => {
    flipFromRef.current = stream;
    setFlipping(true);
    flipCamera();
  }, [stream, flipCamera]);
  /** 1× to .5× on phones whose ultra-wide lens is a camera of its own: held like a flip. */
  const wideLens = useMemo(() => ({
    ...wideCamera,
    set: (on: boolean) => { flipFromRef.current = stream; setFlipping(true); wideCamera.set(on); },
  }), [wideCamera, stream]);
  useEffect(() => {
    if (!flipping) return;
    if (error !== null) { setFlipping(false); return; }
    if (!ready || stream === null || stream === flipFromRef.current) return;
    const v = videoRef.current;
    const rvfc = v !== null && typeof v.requestVideoFrameCallback === 'function';
    let done = false;
    let handle = 0;
    let frames = 0;
    const finish = () => { if (!done) { done = true; setFlipping(false); } };
    const onFrame = () => {
      frames += 1;
      if (frames >= 2) finish(); else if (v) handle = v.requestVideoFrameCallback(onFrame);
    };
    if (rvfc) handle = v.requestVideoFrameCallback(onFrame);
    // No frame callbacks (older browsers) or none arriving: never stay soft.
    const t = window.setTimeout(finish, rvfc ? 700 : 150);
    return () => {
      done = true;
      window.clearTimeout(t);
      if (rvfc && handle) v.cancelVideoFrameCallback(handle);
    };
  }, [flipping, ready, error, stream, videoRef]);
  /** The camera is (or should be) opening: false while world mode waits for its tap. */
  const cameraWanted = started && (worldSession === null || arTapped);

  const feedContainerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<StageCanvasHandle>(null);

  // Wire stream → video element
  useLayoutEffect(() => {
    streamRef.current = stream;
    // Only when the hook has not wired it already: assigning the same stream
    // again makes the element load a second time, right as the camera starts.
    if (stream && videoRef.current && videoRef.current.srcObject !== stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream, videoRef]);

  // ── Lip-sync for clips (lib/audioSync.ts) ─────────────────────────────
  // A clip's picture is the camera's frame after the camera's delay and, on 3D
  // looks, the tracker's; its sound is live. So the recorded microphone runs
  // through a delay that follows the measured age of the picture
  // (lib/pictureClock.ts). Platform booths only; `?avsync=0` records the raw
  // microphone, `?avtrim=±ms` nudges the delay for a phone test.
  const avSync = useMemo(() => {
    const url = typeof window !== 'undefined' ? parseAvSyncUrl(window.location.search) : { enabled: null, trimMs: 0 };
    const byDefault = typeof navigator !== 'undefined' && audioSyncDefaultOn(navigator.userAgent, navigator.maxTouchPoints ?? 0);
    return { on: source === 'db' && (url.enabled ?? byDefault), trimMs: url.trimMs };
  }, [source]);
  const audioSyncRef = useRef<AudioSync | null>(null);
  const recordingNowRef = useRef(false);
  const dropAudioSync = useCallback(() => {
    audioSyncRef.current?.dispose();
    audioSyncRef.current = null;
  }, []);
  useEffect(() => dropAudioSync, [dropAudioSync]);
  useEffect(() => {
    if (!avSync.on || !audioWanted) { dropAudioSync(); return; }
    if (!stream) return;
    const mic = liveAudioTrack(stream.getAudioTracks());
    if (!mic) return; // no microphone yet: this clip records whatever the record tap opens, undelayed
    const wanted = () => {
      const age = smoothedPictureAgeMs(boothPictureClock, performance.now());
      return age === null ? null : audioDelayForPicture(age, avSync.trimMs);
    };
    // A clip that keeps rolling through a camera switch is recording THIS
    // sync's track, and the microphone is the same one: carry on with it.
    const running = audioSyncRef.current;
    const keep = running !== null && recordingNowRef.current && running.micId === mic.id;
    if (!keep) dropAudioSync();
    const sync = keep ? running : createAudioSync(mic, wanted() ?? 0);
    if (!sync) return;
    audioSyncRef.current = sync;
    // Browsers start an AudioContext only after a tap: any tap in video mode
    // wakes it, so it is running long before the record button is pressed.
    const wake = () => sync.resume();
    window.addEventListener('pointerdown', wake, { passive: true });
    const id = window.setInterval(() => {
      const w = wanted();
      if (w !== null) sync.setTarget(w, recordingNowRef.current);
    }, 250);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('pointerdown', wake);
      if (audioSyncRef.current === sync && !recordingNowRef.current) dropAudioSync();
    };
  }, [avSync, audioWanted, stream, micTrack, dropAudioSync]);
  // Ask once which video encoder this phone runs in hardware (lib/recorder.ts).
  useEffect(() => {
    if (source === 'db') void primeEncoderInfo(PREVIEW_W, PREVIEW_H);
  }, [source]);

  // ── Picker state ──────────────────────────────────────────────────────
  const [effectId, setEffectId] = useState<string>(() => (arSkyId !== null ? `${SKY_SHADER_PREFIX}${arSkyId}` : 'none'));
  // The filter's own Experience. A shader is applied as a bare shaderId, so its
  // Experience used to be discarded at the call site — and with it any
  // config.triggers, which is why a filter-only scene could never fire one.
  const [effectExp, setEffectExp] = useState<Experience | null>(null);
  /** Apply a filter AND remember which Experience it came from, so its
   *  config.triggers reach the engine. NOTE a bare `setEffectId` is assignable
   *  to this 2-arg callback type, so TypeScript will NOT catch a call site that
   *  goes back to dropping the experience — keep them going through here. */
  const applyEffect = useCallback((shaderId: string, exp: Experience | null = null) => {
    setEffectId(shaderId);
    setEffectExp(shaderId === 'none' ? null : exp);
  }, []);
  const [sparkles, setSparkles] = useState(false);
  const [frameExp, setFrameExp] = useState<Experience | null>(null);
  const [attachExp, setAttachExp] = useState<Experience | null>(null);
  /** The face-paint slot (platform only): worn alongside the prop in attachExp. */
  const [paintExp, setPaintExp] = useState<Experience | null>(null);
  const [overlayTransform, setOverlayTransform] = useState<Transform2D>(DEFAULT_TRANSFORM);
  /** The scene slot (platform only, lib/scenes): what is behind the guest. */
  const [sceneExp, setSceneExp] = useState<Experience | null>(null);
  /** The AR page's doorway (`?ar=portal:<world id>`): the place behind it. */
  const [portalWorld, setPortalWorld] = useState<SceneWorld | null>(() => portalWorldOf(arFrameId, eventConfig.scenes));

  // ── Timer ─────────────────────────────────────────────────────────────
  const [timerSec, setTimerSec] = useState<TimerOption>(0);
  const [timerPickerOpen, setTimerPickerOpen] = useState(false);
  /** What the on-screen countdown counts from. Held separately from `timerSec`
   *  because the photo strip leads every shot after the first with its own
   *  short countdown regardless of the guest's timer setting. */
  const [countdownFrom, setCountdownFrom] = useState(3);

  // ── Photo strip ───────────────────────────────────────────────────────
  // Three shots, composited into ONE keepsake card. Deliberately built on top
  // of the untouched capture path: each panel is a normal
  // `StageCanvas.capturePhoto()` and the result is a normal 9:16 JPEG, so
  // review, the AI challenge check, submitPost, the wall and the keepsake card
  // all receive exactly the shape they already handle.
  const [stripMode, setStripMode] = useState(false);
  /** Which strip the guest armed in StripPicker (2, 3 or 4 stacked, or 2x2). */
  const [stripFormatId, setStripFormatId] = useState<StripFormatId>(DEFAULT_STRIP_FORMAT);
  const stripCount = stripFormat(stripFormatId).shots;
  const [stripPickerOpen, setStripPickerOpen] = useState(false);
  /** `capturePhoto` is a plain function reached through MEMOIZED callbacks
   *  (handleCountdownComplete memoizes on [mediaMode]), so reading `stripMode`
   *  from the render closure served a stale `false` and the strip captured one
   *  panel then jumped to review. A ref is read at call time, so no memoized
   *  caller can serve an out-of-date value. */
  const stripModeRef = useRef(stripMode);
  useEffect(() => { stripModeRef.current = stripMode; }, [stripMode]);
  /** Same call-time-read reasoning: `advanceStrip` runs from `capturePhoto`. */
  const stripFormatRef = useRef<StripFormatId>(stripFormatId);
  useEffect(() => { stripFormatRef.current = stripFormatId; }, [stripFormatId]);
  /** Same reasoning as `stripModeRef` — read the mode at call time, not at the
   *  time the enclosing callback was last memoized. */
  const mediaModeRef = useRef(mediaMode);
  useEffect(() => { mediaModeRef.current = mediaMode; }, [mediaMode]);
  const stripShotsRef = useRef<string[]>([]);
  const [stripTaken, setStripTaken] = useState(0);
  const stripTimerRef = useRef<number | null>(null);
  const resetStrip = useCallback(() => {
    if (stripTimerRef.current) { window.clearTimeout(stripTimerRef.current); stripTimerRef.current = null; }
    stripShotsRef.current = [];
    setStripTaken(0);
  }, []);
  useEffect(() => () => {
    if (stripTimerRef.current) window.clearTimeout(stripTimerRef.current);
  }, []);

  // ── UI chrome ─────────────────────────────────────────────────────────
  const [uiHidden, setUiHidden] = useState(false);   // collapse panel to see the full frame
  // World mode's placement mode: while the guest aims a standing Frame, every
  // other control steps aside (WorldStage shows Place here + a cancel).
  const [worldPlacing, setWorldPlacing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);   // full "More filters & settings" sheet

  // ── Challenge ─────────────────────────────────────────────────────────
  const [selectedChallenge, setSelectedChallenge] = useState<Challenge | null>(null);

  // Clear any selected challenge if the admin turns Challenges mode off.
  useEffect(() => {
    if (!wallSettings.showChallenges && selectedChallenge) setSelectedChallenge(null);
  }, [wallSettings.showChallenges, selectedChallenge]);

  // Platform: a challenge tapped on /challenges arrives as router state and is
  // preselected here, so the guest lands in the camera already on that mission
  // instead of hunting for the pill again. Applied once, after the challenge
  // list has loaded; only a live, unfinished challenge of THIS event counts.
  const routerChallengeAppliedRef = useRef(false);
  const routerChallengeId = source === 'db'
    && typeof location.state === 'object' && location.state !== null
    ? (location.state as { challengeId?: unknown }).challengeId
    : undefined;
  useEffect(() => {
    if (typeof routerChallengeId === 'string' && !challengesLoaded) void fetchChallenges(true);
  }, [routerChallengeId, challengesLoaded, fetchChallenges]);
  useEffect(() => {
    if (routerChallengeAppliedRef.current || !challengesLoaded) return;
    if (typeof routerChallengeId !== 'string') return;
    routerChallengeAppliedRef.current = true;
    const pick = challengeFromRouterState(
      source === 'db', location.state, challenges, getCompletedChallenges(eventId), wallSettings.showChallenges !== false,
    );
    if (pick) setSelectedChallenge(pick);
  }, [routerChallengeId, challengesLoaded, challenges, eventId, source, location.state, wallSettings.showChallenges]);

  // What the "Sent!" screen links to (platform). Set by doSubmit, read only
  // by SendOff.
  const [sentPostId, setSentPostId] = useState<string | null>(null);

  // ── Phase & capture ───────────────────────────────────────────────────
  const [phase, setPhase] = useState<BoothPhase>('camera');
  // Observe-only telemetry (camera lost/regained/flapping/stuck, tracker,
  // look switches): never touches the camera. Platform booths only.
  useBoothTelemetry({
    enabled: source === 'db', videoRef, stream, ready, errorKind: error, facingMode, wideOn: wideCamera.on,
    live: phase === 'camera' && cameraWanted, mediaMode,
    looks: {
      frame: frameExp?.id ?? null, prop: attachExp?.id ?? null,
      paint: paintExp?.id ?? null, effect: effectId === 'none' ? null : effectId,
      scene: sceneExp?.id ?? null,
    },
  });
  // Zoom, brightness and the automatic protection of bright backgrounds.
  // Our own camera on platform booths only: 8th Wall owns the AR page's.
  const pictureOn = source === 'db' && arFrameId === null && worldSession === null;
  const picture = useBoothPicture({
    enabled: pictureOn, stream, ready, videoRef, facing: facingMode,
    live: phase === 'camera' || phase === 'countdown',
    auto: cameraTuning === null || (cameraTuning.ev === null && cameraTuning.shutter === null && cameraTuning.iso === null),
    wide: wideLens,
    canChangeLens: () => phase === 'camera' && !recordingNowRef.current,
  });
  // Which back cameras phones list to a web page, and whether .5× was found (PostHog).
  const backLenses = wideCamera.backLenses?.join(' | ') ?? null;
  useEffect(() => {
    if (pictureOn && backLenses !== null) track('camera_lenses', { back: backLenses, wide_lens: wideCamera.available });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pictureOn, backLenses]);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [capturedBlobRef, setCapturedBlobRef] = useState<Blob | null>(null);
  const [capturedDurationMs, setCapturedDurationMs] = useState<number | undefined>();
  const capturedMediaTypeRef = useRef<'image' | 'video'>('image');
  /** Photo, strip or video, for the funnel events only (lib/funnelEvents). */
  const capturedFunnelMediaRef = useRef<FunnelMedia>('photo');
  // AI challenge photo-check: the reason shown on a failed check, and the
  // name/message the guest already entered (so "post anyway" can go straight through).
  const [checkReason, setCheckReason] = useState('');
  const pendingSendRef = useRef<{ guestName: string; message: string; tagging?: PostTagging } | null>(null);
  // Failed-send handling: the failure kind (drives the SendFailed copy) and the
  // last submit args so "Try again" re-runs the exact same upload.
  const [sendError, setSendError] = useState<string | undefined>(undefined);
  // True when the accepted post is awaiting host approval (pre-moderation
  // events) — drives the honest "sent for review" success copy.
  const [pendingApproval, setPendingApproval] = useState(false);
  const lastSubmitRef = useRef<{ guestName: string; message: string; withChallenge: boolean; tagging?: PostTagging } | null>(null);
  // ── Straight to the map (events whose photos never reach a live wall) ──
  // The photo is sent and pinned in the background (lib/pinQueue) while the
  // camera is already live again; nothing here leaves the booth.
  const toMap = source === 'db' && eventConfig.mapOnly === true;
  /** The same one-tap send for a live-wall event that asked for it. */
  const quickWall = source === 'db' && eventConfig.quickSend === true;
  // Photo AI (lib/photoAi): caption ideas, and the look before a photo shows.
  // Never on a coded event or in the private demo, whose photos stay on the phone.
  const photoAi = usePhotoAi(source === 'db' && !isPrivateTry(eventId) ? eventId : '');
  const photoAiOn = anyPhotoAi(photoAi);
  const photoAiRef = useRef(photoAi);
  photoAiRef.current = photoAi;
  // Shots an earlier visit could not send (closed page, no connection) go now.
  useEffect(() => {
    if (toMap || quickWall) void resumeUnsentShots(eventId, { timeoutFor: sendTimeoutFor, photoAi: () => photoAiRef.current });
  }, [toMap, quickWall, eventId]);
  /** The post the Sent screen follows until it is up. */
  const [checkingPost, setCheckingPost] = useState<SentPhoto | null>(null);
  // A map event that also has a wall asks for the place later, but knowing it
  // now (the Frame's sight, the last pin) makes the captions about it.
  const mapPlace = useMapPlace(toMap || (photoAiOn && eventConfig.mapEnabled === true), frameExp?.name ?? null, phase);
  /** The place sheet: 'choose' only changes the place, 'send' also sends. */
  const [placeSheet, setPlaceSheet] = useState<{ then: null | (() => void) } | null>(null);
  const placeForSendRef = useRef(mapPlace);
  placeForSendRef.current = mapPlace;
  const closePlaceSheet = useCallback(() => setPlaceSheet(null), []);
  useEffect(() => {
    if (!toMap || !ready) return;
    // Fetched while the guest poses, so a page left open across a deploy has it.
    const t = window.setTimeout(() => { loadPlacePicker().catch(() => { /* asked for again when opened */ }); }, 2500);
    return () => window.clearTimeout(t);
  }, [toMap, ready]);

  // ── Touch up (platform photos only) ───────────────────────────────────
  // The chosen look (lib/retouch.ts) REPLACES capturedDataUrl, so Download,
  // Share, Send, the send-off and a retry all use it; useTouchUp keeps the
  // original so the guest can switch back.
  const touchUp = useTouchUp({
    active: source === 'db' && phase === 'review' && capturedMediaTypeRef.current === 'image',
    capturedDataUrl,
    setCapturedDataUrl,
  });
  const resetTouchUp = touchUp.reset;

  // ── Transient booth hint (capture/recording failures) ─────────────────
  // The booth's own pill idiom (same as faceHint/triggerHint) instead of a
  // bare alert(): auto-dismisses, never blocks the camera.
  const [boothHint, setBoothHint] = useState<string | null>(null);
  const boothHintTimerRef = useRef<number | null>(null);
  const showBoothHint = useCallback((msg: string, ms = 3000) => {
    setBoothHint(msg);
    if (boothHintTimerRef.current) window.clearTimeout(boothHintTimerRef.current);
    boothHintTimerRef.current = window.setTimeout(() => setBoothHint(null), ms);
  }, []);
  useEffect(() => () => {
    if (boothHintTimerRef.current) window.clearTimeout(boothHintTimerRef.current);
  }, []);

  // ── Recording ─────────────────────────────────────────────────────────
  const recorderRef = useRef<StreamRecorder | null>(null);
  /** True while startRecording waits for a fresh microphone (see there). */
  const micCheckPendingRef = useRef(false);
  const [recording, setRecording] = useState(false);
  recordingNowRef.current = recording;
  /**
   * This clip keeps frame-lock (props drawn on the exact frame they were
   * measured on). True when its sound runs through the lip-sync delay, which
   * lines the sound up with the locked picture. Without that delay the clip
   * shows the live camera instead, so lips and words stay close.
   * `?reclock=0|1` forces it either way for a phone A/B.
   */
  const [clipLocked, setClipLocked] = useState(false);
  // While a clip records, a fall-back to the live camera lasts until it ends:
  // the picture changes source at most once per clip (frameLockGuard.holdLive).
  // A camera switch mid-clip starts that over: the tracker needs a moment to
  // find the face again, and until then every picture is a live one.
  const flippedInClipRef = useRef(false);
  useEffect(() => {
    if (source !== 'db') return;
    if (!recording) flippedInClipRef.current = false;
    else if (flipping) flippedInClipRef.current = true;
    if (!recording || flipping) return;
    const t = window.setTimeout(() => setFrameLockRecording(true), flippedInClipRef.current ? RELOCK_GRACE_MS : 0);
    return () => { window.clearTimeout(t); setFrameLockRecording(false); };
  }, [recording, flipping, source]);
  // ── Flash (lib/boothFlash.ts) ─────────────────────────────────────────
  // Platform booths with our own camera (not world mode, where 8th Wall owns
  // it). Selfie camera: the screen lights the face. Back camera: the phone's
  // light, only where the browser offers it on this camera. The light is
  // switched on the RUNNING camera track: it never reopens the camera.
  const flashAllowed = source === 'db' && arFrameId === null;
  const [flashMode, setFlashMode] = useState<FlashMode>(() => readFlashMode(safeSessionStorage(), eventId));
  const [torchOk, setTorchOk] = useState(false);
  useEffect(() => {
    // Some Android browsers report the light only once the picture is running.
    setTorchOk(flashAllowed && ready && torchAvailable(stream?.getVideoTracks()[0]));
  }, [flashAllowed, ready, stream]);
  const flashKind = flashAllowed ? flashKindFor(facingMode, torchOk) : null;
  const [flashLight, setFlashLight] = useState<FlashLightState>('off');
  /** Read by the capture functions, which run from long-lived callbacks. */
  const flashRef = useRef({ mode: flashMode, kind: flashKind });
  flashRef.current = { mode: flashMode, kind: flashKind };
  /** Puts out whatever light is on (the torch or the screen). */
  const lightsOutRef = useRef<(() => void) | null>(null);
  const lightsOut = useCallback(() => {
    const out = lightsOutRef.current;
    lightsOutRef.current = null;
    out?.();
  }, []);
  useEffect(() => lightsOut, [lightsOut, stream]); // a new camera (flip) or leaving the booth
  const cycleFlash = useCallback(() => {
    const next = nextFlashMode(flashMode);
    setFlashMode(next);
    writeFlashMode(safeSessionStorage(), eventId, next);
    if (flashKind) showBoothHint(flashHint(next, flashKind));
  }, [flashMode, flashKind, eventId, showBoothHint]);
  /**
   * Light the shot when the switch (and, on Auto, the room) says so. Resolves
   * once the light is up and the camera has had a moment to adjust to it.
   * `hold`: a video keeps its light until lightsOut() (the screen becomes a
   * ring light so the guest can still see themselves).
   */
  async function lightUp(hold: boolean): Promise<void> {
    const { mode, kind } = flashRef.current;
    if (!kind || mode === 'off') return;
    const luma = mode === 'auto' ? sampleLuma(videoRef.current) : null;
    if (!shouldFlash(mode, luma)) return;
    lightsOut();
    if (kind === 'torch') {
      const track = streamRef.current?.getVideoTracks()[0];
      if (!(await setTorch(track, true))) return; // no light after all: take the shot as it is
      lightsOutRef.current = () => { void setTorch(track, false); };
      if (!hold) await new Promise((r) => setTimeout(r, TORCH_SETTLE_MS));
      return;
    }
    setFlashLight(hold ? 'ring' : 'flash');
    lightsOutRef.current = () => setFlashLight('off');
    if (!hold) await new Promise((r) => setTimeout(r, SCREEN_FLASH.rampMs + SCREEN_FLASH.settleMs));
  }

  // A camera switch puts the light out with the old camera; the clip gets the
  // new camera's light (the ring for selfies, the torch at the back).
  const clipFlipRef = useRef(false);
  useEffect(() => {
    if (flipping) { clipFlipRef.current = recordingNowRef.current; return; }
    if (clipFlipRef.current && recordingNowRef.current) void lightUp(true);
    clipFlipRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flipping]);

  // Elapsed recording time is published to <RecordingClock> subscribers instead
  // of held as Booth state — see RecordingClock. `recording` (a boolean that
  // flips twice per clip) stays state because the layout genuinely changes.
  const recordingMsSubsRef = useRef<Set<(ms: number) => void>>(new Set());
  const publishRecordingMs = useCallback((ms: number) => {
    for (const fn of recordingMsSubsRef.current) fn(ms);
  }, []);
  const recordVideoUrlRef = useRef<string | null>(null);
  const recordStartRef = useRef(0);          // wall-clock start of recording (true duration)
  const streamRef = useRef<MediaStream | null>(null); // always-current stream (survives camera flip)

  // ── Magazine covers ───────────────────────────────────────────────────
  // Opt-in per event (arContent.covers, set in the host's Looks step). Each
  // cover is a Frame whose art is drawn here, with the names of the guests
  // in the shot (asked when they pick one). PLATFORM only: legacy coded
  // events never read the key.
  const coverSettings = useMemo(
    () => (source === 'db' ? normalizeCovers(eventConfig.arContent.covers) : []),
    [source, eventConfig],
  );
  const [coverNamesTick, setCoverNamesTick] = useState(0);
  const coverNames = useMemo(() => {
    void coverNamesTick;
    return normalizeNames(getCoverNames(eventId), COVER_MAX_GUESTS);
  }, [eventId, coverNamesTick]);
  const coverArt = useCoverArt(coverSettings, eventConfig.copy.eventName, coverNames);

  // ── Build catalog ─────────────────────────────────────────────────────
  const catalog = useMemo(() => {
    const all = buildCatalog(eventConfig.arContent, experiencesLoaded ? experiences : [], presetOverrides, experiencesLoaded ? linkedGlobals : [], source === 'db');
    // The host turned these on, so they lead the Frames.
    const covers = coverExperiences(coverSettings, coverArt);
    // A look that is ONLY hand-held gear shows nothing without hand tracking,
    // which guest booths don't run (GUEST_HAND_TRACKING): leave it out.
    // Sky effects: AR tiles in the Effects tab (hosts can hide them like any built-in).
    const sky = skyTiles ? skyExperiences(presetOverrides?.hidden, eventConfig.theme?.pack ?? null) : [];
    // Decorate: pieces to place and paint, only for events whose host switched a set on.
    const decor = source === 'db' ? decorExperiences(eventConfig.decorSets ?? []) : [];
    // Scenes: places and moods behind the guest (a doorway needs the AR page, like the sky).
    const scenes = source === 'db' ? sceneExperiences(eventConfig.scenes, { doorway: skyTiles, hidden: presetOverrides?.hidden }) : [];
    const list = [...covers, ...(GUEST_HAND_TRACKING || source !== 'db' ? all : all.filter((e) => !isHandOnlyLook(e))), ...sky, ...decor, ...scenes];
    // The look the booth opens on also leads its tab (platform only; legacy order unchanged).
    return source === 'db'
      ? leadWithOpeningLook(list, effectiveOpeningLookId(wallSettings.defaultExperienceId, eventConfig.defaultExperienceId))
      : list;
  }, [eventConfig, experiences, linkedGlobals, experiencesLoaded, presetOverrides, source, coverSettings, coverArt, skyTiles, wallSettings.defaultExperienceId]);
  /**
   * What the deck shows: platform booths add a standing "3D" tile per Frame
   * (World mode). Events with Decorate on show those Frames in the Decor tab
   * instead, so a Frame and the pieces around it share one AR scene.
   */
  const deckCatalog = useMemo(() => {
    if (source !== 'db') return catalog;
    const world = withWorldLooks(catalog);
    return (eventConfig.decorSets ?? []).length > 0 ? withDecorFrames(world) : world;
  }, [catalog, source, eventConfig.decorSets]);
  const deckSections = useMemo(
    () => buildDeck(deckCatalog),
    [deckCatalog],
  );
  /**
   * Every Look in the order THIS guest sees: their favourites, what they use
   * most, then the host's order (lib/lookFavourites). Anything that steps
   * through Looks steps through this. Legacy booths never read it.
   */
  const guestLooks = useLookPrefs(eventId, source === 'db');
  const lookStrip = useMemo(
    () => (source === 'db' ? arrangeLooks(buildLookStrip(deckSections), guestLooks.order) : []),
    [source, deckSections, guestLooks.order],
  );

  // Pre-select from route param
  useEffect(() => {
    if (!routeExperienceId || !experiencesLoaded) return;
    const exp = catalog.find((e) => e.id === routeExperienceId);
    if (exp) {
      if (exp.kind === 'shader' && isSkyShaderId(exp.config?.shader?.shaderId)) {
        // A link to a sky effect opens the AR page it lives on.
        selectEffect(exp.config!.shader!.shaderId, exp);
      } else if (exp.kind === 'shader') {
        setEffectId(exp.config?.shader?.shaderId ?? 'none');
        setEffectExp(exp);
      } else if (exp.kind === 'border' || exp.kind === '2d_filter') {
        setFrameExp(exp);
        setOverlayTransform(exp.config?.transform ?? DEFAULT_TRANSFORM);
        if (exp.config?.ambientShader?.shaderId) setEffectId(exp.config.ambientShader.shaderId);
      } else if (isPortalLook(exp)) {
        // A link to the doorway opens the AR page it lives on.
        goTo(enterArUrl(basePath, location.search, `${PORTAL_PREFIX}${exp.config.backdrop!.sceneId}`));
      } else if (standingLookOf(exp) !== null) {
        // So does a character or an AR set.
        goTo(enterArUrl(basePath, location.search, exp.id));
      } else if (isSceneLook(exp)) {
        setSceneExp(exp);
      } else if (exp.kind === '3d_attachment') {
        if (source === 'db' && isPaintLook(exp)) setPaintExp(exp); else setAttachExp(exp);
        if (exp.config?.ambientShader?.shaderId) setEffectId(exp.config.ambientShader.shaderId);
      } else if (exp.kind === 'composite') {
        // A mixed scene is a full frame+3D+filter package — apply all three slots together.
        setFrameExp(exp);
        setOverlayTransform(exp.config?.transform ?? DEFAULT_TRANSFORM);
        setAttachExp(exp);
        if (exp.config?.ambientShader?.shaderId) setEffectId(exp.config.ambientShader.shaderId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeExperienceId, experiencesLoaded]);

  // Auto-apply the admin's default filter when the booth opens (once).
  // A specific /experience/:id link always takes precedence.
  const appliedDefaultRef = useRef(false);
  useEffect(() => {
    if (appliedDefaultRef.current) return;
    // World mode opens on its own 3D Frame only: no default Frame on top, so
    // the deck opens on Props with that tile lit.
    if (routeExperienceId || arFrameId !== null) { appliedDefaultRef.current = true; return; }
    if (!experiencesLoaded) return;
    // The same resolver the host's Library / Settings read (openingLook.ts).
    const id = effectiveOpeningLookId(wallSettings.defaultExperienceId, eventConfig.defaultExperienceId);
    if (!id) return;
    const exp = catalog.find((e) => e.id === id);
    if (!exp) return;
    // A sky effect cannot be the opening look: it would send every guest to the back camera.
    if (exp.kind === 'shader' && isSkyShaderId(exp.config?.shader?.shaderId)) { appliedDefaultRef.current = true; return; }
    // Nor can the doorway, a character or an AR set; a scene can.
    if (isPortalLook(exp) || standingLookOf(exp) !== null) { appliedDefaultRef.current = true; return; }
    if (isSceneLook(exp)) { setSceneExp(exp); appliedDefaultRef.current = true; return; }
    if (exp.kind === 'shader') {
      setEffectId(exp.config?.shader?.shaderId ?? 'none');
      setEffectExp(exp);
    } else if (exp.kind === 'border' || exp.kind === '2d_filter') {
      setFrameExp(exp);
      setOverlayTransform(exp.config?.transform ?? DEFAULT_TRANSFORM);
      if (exp.config?.ambientShader?.shaderId) setEffectId(exp.config.ambientShader.shaderId);
    } else if (exp.kind === '3d_attachment') {
      if (source === 'db' && isPaintLook(exp)) setPaintExp(exp); else setAttachExp(exp);
      if (exp.config?.ambientShader?.shaderId) setEffectId(exp.config.ambientShader.shaderId);
    } else if (exp.kind === 'composite') {
      // A mixed scene is a full frame+3D+filter package — apply all three slots together.
      setFrameExp(exp);
      setOverlayTransform(exp.config?.transform ?? DEFAULT_TRANSFORM);
      setAttachExp(exp);
      if (exp.config?.ambientShader?.shaderId) setEffectId(exp.config.ambientShader.shaderId);
    }
    appliedDefaultRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experiencesLoaded, wallSettings.defaultExperienceId, catalog, routeExperienceId]);

  // Reset transform when frame changes. A composite selection is a full
  // frame+3D+filter package: applying one populates all three slots together;
  // deselecting/switching away from one releases the 3D slot it owned — but
  // never touches a 3D piece the guest picked independently afterwards.
  const handleSelectFrame = useCallback((exp: Experience | null) => {
    // In world mode a 2D Frame (drawn on the selfie view, not in the room)
    // leaves it: back to the normal booth with that Frame on.
    if (arFrameId !== null) {
      if (exp !== null && recording) { showBoothHint(WORLD_REC_HINT_LEAVE); return; }
      if (exp !== null) goTo(leaveArUrl(basePath, location.search, exp.id));
      return;
    }
    if (frameExp?.kind === 'composite' && attachExp === frameExp) {
      setAttachExp(exp?.kind === 'composite' ? exp : null);
    } else if (exp?.kind === 'composite') {
      setAttachExp(exp);
    }
    setFrameExp(exp);
    setOverlayTransform(exp?.config?.transform ?? DEFAULT_TRANSFORM);
    if (exp?.config?.ambientShader?.shaderId) {
      setEffectId(exp.config.ambientShader.shaderId);
    } else {
      // Release the OUTGOING scene's ambient filter — but only if it is still
      // the active effect (a filter the guest picked themselves is never
      // touched). Without this the composite's filter lingered forever.
      const outgoingAmbient = frameExp?.config?.ambientShader?.shaderId;
      if (outgoingAmbient) setEffectId((cur) => (cur === outgoingAmbient ? 'none' : cur));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameExp, attachExp, arFrameId, recording, basePath, goTo, showBoothHint]);

  /**
   * Picking a Prop. A "3D" standing Frame opens world mode (its own page
   * load); in world mode another 3D tile swaps the board in place and any
   * other Prop, or none, goes back to the normal booth. Outside world mode
   * every other Prop is exactly setAttachExp, as before.
   */
  const handleSelectAttachment = useCallback((exp: Experience | null) => {
    // While a clip records, standing Frames swap in place (same camera, same
    // page). Anything that would change page (into or out of world mode)
    // waits for the clip, and says so instead of silently doing nothing.
    if (recording && arFrameId === null && (isWorldLook(exp) || isDecorLook(exp))) { showBoothHint(isDecorLook(exp) ? DECOR_REC_HINT_ENTER : WORLD_REC_HINT_ENTER); return; }
    // Decorate page: a piece tile puts that piece in hand (another one each
    // tap, even mid-clip: same page, same camera).
    if (decorPage && isDecorLook(exp)) {
      const piece = decorPieceOfLook(exp);
      if (!piece) return;
      setAttachExp(exp);
      setDecorRequest((r) => ({ piece, n: (r?.n ?? 0) + 1 }));
      const p = new URLSearchParams(window.location.search);
      p.set('ar', exp!.id);
      window.history.replaceState(window.history.state, '', `${location.pathname}?${p.toString()}`);
      return;
    }
    if (recording && arFrameId !== null && !isWorldLook(exp)) {
      showBoothHint(exp === null ? WORLD_REC_HINT_REMOVE : WORLD_REC_HINT_LEAVE);
      return;
    }
    if (arFrameId !== null) {
      if (isDecorLook(exp) || (decorPage && isWorldLook(exp))) {
        // Between a standing Frame and Decorate: their stages differ, so a fresh page.
        goTo(enterArUrl(basePath, location.search, isDecorLook(exp) ? exp!.id : exp!.id.slice(WORLD_LOOK_PREFIX.length)));
      } else if (isWorldLook(exp)) {
        setPortalWorld(null); // the Frame stands where the doorway was
        setAttachExp(exp);
        const id = exp!.id.slice(WORLD_LOOK_PREFIX.length);
        const p = new URLSearchParams(location.search);
        p.set('ar', id);
        window.history.replaceState(window.history.state, '', `${location.pathname}?${p.toString()}`);
      } else if (exp === null && isSkyShaderId(effectId)) {
        // Taking the Frame away under a sky effect leaves the sky on its own.
        setAttachExp(null);
        const p = new URLSearchParams(window.location.search);
        p.set('ar', SKY_ONLY_AR_ID);
        window.history.replaceState(window.history.state, '', `${location.pathname}?${p.toString()}`);
      } else {
        goTo(leaveArUrl(basePath, location.search, exp?.id ?? null));
      }
      return;
    }
    if (isWorldLook(exp)) {
      goTo(enterArUrl(basePath, location.search, exp!.id.slice(WORLD_LOOK_PREFIX.length)));
      return;
    }
    if (isDecorLook(exp)) {
      goTo(enterArUrl(basePath, location.search, exp!.id));
      return;
    }
    setAttachExp(exp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arFrameId, decorPage, recording, basePath, goTo, effectId, showBoothHint]);

  /**
   * Picking an Effect. A sky effect (lib/world/skyFx.ts) lives on the AR page:
   * from the selfie booth it opens that page; on it, sky effects swap in
   * place. The first sky effect on an AR page that started without the sky
   * layer reloads the page with it (8th Wall cannot add the layer mid-run).
   * Every other Effect is exactly applyEffect, as before.
   */
  const selectEffect = useCallback((shaderId: string, exp: Experience | null = null) => {
    const sky = skyIdOfShader(shaderId);
    const wasSky = isSkyShaderId(effectId);
    if (arFrameId === null) {
      if (sky === null) { applyEffect(shaderId, exp); return; }
      if (recording) { showBoothHint(WORLD_REC_HINT_SKY); return; }
      const p = new URLSearchParams(location.search);
      p.set(SKY_PARAM, sky);
      goTo(enterArUrl(basePath, `?${p.toString()}`, SKY_ONLY_AR_ID));
      return;
    }
    if (sky === null && !wasSky) { applyEffect(shaderId, exp); return; }
    // The AR page, and the sky is changing.
    const standing = isWorldLook(attachExp);
    const arId = standing ? attachExp!.id.slice(WORLD_LOOK_PREFIX.length)
      : portalWorld !== null ? `${PORTAL_PREFIX}${portalWorld.id}` : SKY_ONLY_AR_ID;
    const query = skyQuery(window.location.search, arId, sky);
    if (query === null) {
      // The sky was all this page showed: back to the selfie booth, with the new Effect if one was picked.
      if (recording) showBoothHint(WORLD_REC_HINT_SKY);
      else goTo(leaveArUrl(basePath, location.search, shaderId === 'none' ? null : exp?.id ?? null));
      return;
    }
    if (sky !== null && worldSession?.skyCapable !== true) {
      if (recording) showBoothHint(WORLD_REC_HINT_SKY);
      else goTo(`${basePath}/booth?${query}`);
      return;
    }
    applyEffect(shaderId, exp);
    window.history.replaceState(window.history.state, '', `${location.pathname}?${query}`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arFrameId, effectId, attachExp, portalWorld, recording, basePath, goTo, applyEffect, worldSession, showBoothHint]);
  // The effect in the slot is what 8th Wall's canvas paints.
  useEffect(() => {
    if (!worldSession) return;
    const id = skyIdOfShader(effectId);
    if (id === null || !worldSession.skyCapable) { worldSession.setSky(null); return; }
    const [a, b] = skyPalette(eventConfig.accentHexes);
    worldSession.setSky({ id, a, b, text: skyWords(id, eventConfig.copy.fullName, eventConfig.copy.eventName) });
  }, [worldSession, effectId, eventConfig]);
  // 8th Wall could not run here (the booth fell back to its own motion
  // tracking, which has no sky layer): a sky effect has nothing to paint.
  useEffect(() => {
    if (arFrameId === null || arTracker !== 'sensors' || !isSkyShaderId(effectId)) return;
    if (arFrameId === SKY_ONLY_AR_ID) goTo(leaveArUrl(basePath, location.search, null));
    else applyEffect('none');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arFrameId, arTracker, effectId]);

  /**
   * Picking a face paint: its own slot, so the guest's prop stays on. In world
   * mode (no face on screen) a paint leaves for the selfie booth with it on,
   * the same way a 2D Frame does.
   */
  const handleSelectPaint = useCallback((exp: Experience | null) => {
    if (arFrameId !== null) {
      if (exp !== null && recording) { showBoothHint(WORLD_REC_HINT_LEAVE); return; }
      if (exp !== null) goTo(leaveArUrl(basePath, location.search, exp.id));
      return;
    }
    setPaintExp(exp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arFrameId, recording, basePath, goTo, showBoothHint]);

  /**
   * Picking a scene: its own slot too. The doorway tile opens the AR page with
   * the place the guest is standing in now (else the first one) behind it; on
   * that page a place tile changes what is behind the doorway, right there.
   */
  const handleSelectScene = useCallback((exp: Experience | null) => {
    const scene = sceneOf(exp, eventConfig.scenes);
    const toDoorway = (id: string) => {
      const current = sceneOf(sceneExp, eventConfig.scenes);
      goTo(enterArUrl(basePath, location.search, `${PORTAL_PREFIX}${current?.kind === 'world' ? current.id : id}`));
    };
    const openHere = (w: SceneWorld) => {
      setAttachExp(null);
      setPortalWorld(w);
      const p = new URLSearchParams(window.location.search);
      p.set('ar', `${PORTAL_PREFIX}${w.id}`);
      window.history.replaceState(window.history.state, '', `${location.pathname}?${p.toString()}`);
    };
    if (arFrameId !== null) {
      if (isPortalLook(exp)) {
        if (portalWorld !== null) showBoothHint(PORTAL_HERE_HINT);
        else if (recording) showBoothHint(PORTAL_REC_HINT);
        else if (!decorPage && scene?.kind === 'world') openHere(scene);
        else if (scene !== null) toDoorway(scene.id);
        return;
      }
      if (portalWorld !== null && scene?.kind === 'world') { openHere(scene); return; }
      if (recording) { showBoothHint(WORLD_REC_HINT_LEAVE); return; }
      if (exp !== null || portalWorld !== null) goTo(leaveArUrl(basePath, location.search, exp?.id ?? null));
      return;
    }
    if (isPortalLook(exp)) {
      if (recording) showBoothHint(PORTAL_REC_HINT);
      else if (scene !== null) toDoorway(scene.id);
      return;
    }
    // Inside the tap: iPhones only ask for motion access from one, and a place turns with the phone.
    if (scene?.kind === 'world') askMotionAccess();
    setSceneExp(exp);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arFrameId, decorPage, portalWorld, sceneExp, recording, basePath, goTo, showBoothHint, eventConfig.scenes]);

  // The scene itself (cut-out, place, copies) is loaded with the first pick.
  const activeScene = useMemo(
    () => (source === 'db' && arFrameId === null ? sceneOf(sceneExp, eventConfig.scenes) : null),
    [source, arFrameId, sceneExp, eventConfig.scenes],
  );
  const [sceneStage, setSceneStage] = useState<SceneStage | null>(null);
  const sceneStageRef = useRef<Promise<SceneStage> | null>(null);
  useEffect(() => {
    if (activeScene === null && sceneStageRef.current === null) return;
    let alive = true;
    sceneStageRef.current ??= loadSceneCode().then((m) => new m.SceneStage());
    sceneStageRef.current.then((s) => {
      if (!alive) return;
      const { fullName, eventName } = eventConfig.copy;
      s.setLook({ name: fullName || eventName, colors: skyPalette(eventConfig.accentHexes) });
      setSceneStage(s);
      void s.setScene(activeScene);
    }).catch((e) => {
      console.warn('[Booth] scenes failed to load', e);
      sceneStageRef.current = null;
      if (!alive) return;
      setSceneExp(null);
      // Another scene would fail the same way: this page's build is gone.
      if (isStaleChunkError(e)) showBoothHint(SCENE_STALE_HINT, 8000);
      else showBoothHint(SCENE_FAILED_HINT);
    });
    return () => { alive = false; };
  }, [activeScene, eventConfig, showBoothHint]);
  useEffect(() => () => {
    void sceneStageRef.current?.then((s) => s.dispose()).catch(() => { /* never loaded */ });
    sceneStageRef.current = null;
  }, []);

  // Fetched ahead of the tap, so a page left open across a deploy already has
  // it (the old build's files are gone from the server by then).
  const hasScenes = useMemo(() => catalog.some(isSceneLook), [catalog]);
  useEffect(() => {
    if (source !== 'db' || arFrameId !== null || !ready || !hasScenes) return;
    const t = window.setTimeout(() => { loadSceneCode().catch(() => { /* the tap says so */ }); }, PRELOAD_START_MS);
    return () => window.clearTimeout(t);
  }, [source, arFrameId, ready, hasScenes]);

  // ── Reveal moment ─────────────────────────────────────────────────────
  // A transient ~600ms "magically appears" entrance whenever the guest's
  // frameExp/attachExp SELECTION actually changes to a NEW db-sourced
  // experience — never on deselection, never for a bare filter/effectId
  // pick. Same source==='db' safety gate as the occlusion gate above
  // (attachExp!.config?.occlusion, wired to Overlay3D below): legacy/code
  // events never flip `reveal` true, so their rendering is byte-identical.
  const [reveal, setReveal] = useState(false);
  const prevSelectionRef = useRef<string | null>(null);
  const revealTimeoutRef = useRef<number | null>(null);

  // ── Asset readiness (the loading state a selection never had) ──────────
  // Tapping a crown on venue wifi used to produce NOTHING for seconds: the orb
  // read as selected, the GLB was still on the network, and — worse — the
  // reveal shimmer had ALREADY played, so the magic moment celebrated an empty
  // frame. Track which URLs have actually landed, show a pending ring on the
  // orb until they have, and hold the reveal until the asset is there.
  const [loadedAssets, setLoadedAssets] = useState<ReadonlySet<string>>(() => new Set<string>());
  /**
   * THE EXACT 3D SIGNAL (W6). `warmAsset` below fetches a .glb to completion,
   * which warms the same HTTP cache the loader reads — but a fetch ending is
   * NOT the same as geometry being on screen: a 12 MB Meshy model still has to
   * be parsed and cloned, hundreds of ms on a phone, and the reveal shimmer used
   * to fire in that gap over an empty frame. Overlay3D now reports each piece's
   * url the frame its scene graph actually mounts (FaceRig `Model.onReady`), and
   * this marks it loaded. Both paths write the SAME set, and marking a url twice
   * is a no-op, so the warm-up stays as the backstop for a piece that never
   * mounts (a 2D-only selection, a hidden layer).
   */
  const markAssetLoaded = useCallback((url: string) => {
    setLoadedAssets((prev) => withLoaded(prev, url));
  }, []);

  /**
   * THE LEGACY GATE for lighting. `boothLightingFor` returns 'legacy' for ANY
   * event whose source is not 'db' — hope-gala, jenna-jake and detola-wuyi get
   * the exact ambient 1.2 / directional 1.8 / warm point 0.8 rig they shipped
   * with, no environment map, so their saved photos are byte-identical. Only a
   * platform event a host authored in the studio gets the new lighting, and
   * only the preset that host chose.
   */
  const boothLighting = boothLightingFor(source, studioCfg.lighting);
  const selectionUrls = useMemo(() => {
    const urls = assetUrlsOf(frameExp);
    for (const u of assetUrlsOf(attachExp)) if (!urls.includes(u)) urls.push(u);
    return urls;
  }, [frameExp, attachExp]);
  const selectionPending = isPending(selectionUrls, loadedAssets);
  useEffect(() => {
    if (selectionUrls.length === 0) return;
    let alive = true;
    for (const url of selectionUrls) {
      // A model is loaded through the shared cache: one download instead of two,
      // counted as it arrives (booth/LookLoading) and done once it is parsed.
      void (source === 'db' && isModelUrl(url) ? modelSettled(url) : warmAsset(url)).then(() => {
        if (alive) setLoadedAssets((prev) => withLoaded(prev, url));
      });
    }
    return () => { alive = false; };
  }, [selectionUrls, source]);
  /** Ids whose assets are still in flight — drives the deck's pending ring. */
  const pendingExperienceIds = useMemo(() => {
    const ids = new Set<string>();
    if (frameExp && isPending(assetUrlsOf(frameExp), loadedAssets)) ids.add(frameExp.id);
    if (attachExp && isPending(assetUrlsOf(attachExp), loadedAssets)) ids.add(attachExp.id);
    return ids;
  }, [frameExp, attachExp, loadedAssets]);

  const selectionSig = useMemo(
    () => selectionSignature(frameExp?.id ?? null, attachExp?.id ?? null),
    [frameExp, attachExp],
  );
  /** A selection that has changed but whose asset has not arrived yet. The
   *  shimmer is ARMED here and FIRED below, once the bytes are in. */
  const armedRevealRef = useRef<string | null>(null);
  useEffect(() => {
    const prevSig = prevSelectionRef.current;
    prevSelectionRef.current = selectionSig;
    if (source !== 'db') return;                  // legacy/code events: never
    if (!selectionSig || selectionSig === prevSig) return; // deselecting, or unchanged: never
    armedRevealRef.current = selectionSig;
  }, [selectionSig, source]);
  useEffect(() => {
    if (armedRevealRef.current === null) return;
    if (armedRevealRef.current !== selectionSig) return; // superseded by a newer pick
    if (selectionPending) return;                        // wait for the asset itself
    armedRevealRef.current = null;
    if (prefersReducedMotion()) return;      // a11y: apply instantly, no animated entrance
    setReveal(true);
    if (revealTimeoutRef.current) window.clearTimeout(revealTimeoutRef.current);
    revealTimeoutRef.current = window.setTimeout(() => setReveal(false), REVEAL_SHIMMER_MS);
  }, [selectionSig, selectionPending]);
  useEffect(() => () => {
    if (revealTimeoutRef.current) window.clearTimeout(revealTimeoutRef.current);
  }, []);

  /** A piece's GLB failed to load (FaceRig classified it — bad wifi, KTX2,
   *  404…). Say so instead of rendering nothing forever: clear the orb's
   *  pending ring (the download is over, just not with geometry), DISARM the
   *  reveal shimmer so the magic moment doesn't celebrate an empty frame, and
   *  hint that the rest of the booth still works. */
  const handleAssetError = useCallback((url: string, message: string) => {
    console.warn('[Booth] 3D asset failed to load', url, message);
    armedRevealRef.current = null;
    markAssetLoaded(url);
    showBoothHint('That prop didn’t load — frames and effects still work');
  }, [markAssetLoaded, showBoothHint]);

  // ── Props parsed ahead of the tap (platform only) ─────────────────────
  // warmAsset above only fills the HTTP cache, so every prop switch still
  // parsed its GLB (hundreds of ms on a phone) before anything could show.
  // Once the booth is idle — camera and tracker up, nothing loading, not
  // recording — parse the event's other props into the shared model cache one
  // at a time, with a pause between, capped by glbPreloadQueue. Legacy events
  // never run this.
  useEffect(() => {
    if (source !== 'db' || phase !== 'camera' || !ready || !trackerReady || recording || selectionPending) return;
    const queue = glbPreloadQueue(catalog, isModelCached);
    if (queue.length === 0) return;
    let alive = true;
    let timer = 0;
    const next = () => {
      const url = queue.shift();
      if (!alive || url === undefined) return;
      // preloadModel never rejects (a failed preload just retries on the tap).
      void preloadModel(url).then(() => {
        if (alive) timer = window.setTimeout(next, PRELOAD_GAP_MS);
      });
    };
    timer = window.setTimeout(next, PRELOAD_START_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [source, phase, ready, trackerReady, recording, selectionPending, catalog]);

  // ── Camera taking too long ────────────────────────────────────────────
  // "Starting camera…" used to be an unbounded spinner: some webviews neither
  // resolve nor reject getUserMedia, and the guest had no way out. After ~8 s
  // the wait stays honest and offers the same exits as the error screen.
  const [cameraSlow, setCameraSlow] = useState(false);
  useEffect(() => {
    if (!cameraWanted || error !== null || ready) {
      setCameraSlow(false);
      return;
    }
    const t = window.setTimeout(() => setCameraSlow(true), 8_000);
    return () => window.clearTimeout(t);
  }, [cameraWanted, error, ready]);
  /** `/e/<slug>` → slug; null on legacy builds (no support desk to route to —
   *  same gate as BoothTopBar). */
  const boothSlug = /^\/e\/([^/]+)/.exec(basePath)?.[1] ?? null;

  // ── Derived flags ─────────────────────────────────────────────────────
  const isFront = facingMode === 'user';
  // A cover Frame's art is redrawn when the names change, so it is read live
  // rather than from the (older) copy the selection holds.
  const frameCover = coverTemplateOfId(frameExp?.id);
  const frameArt = frameCover ? (coverArt[frameCover] ?? null) : (frameExp?.asset_url ?? null);
  // Composite carries its 2D content in config.layers (never the singular
  // asset_url field, which the legacy mirror may repurpose for either family) —
  // so a composite frame "lights up" 2D by actually having a 2D-kind layer.
  const is2DOverlay = frameExp !== null && (
    (!!frameArt && (frameExp.kind === 'border' || frameExp.kind === '2d_filter')) ||
    (frameExp.kind === 'composite' && !!frameExp.config?.layers?.some((l) => l.kind === 'border' || l.kind === '2d_filter'))
  );
  // The 3D canvas is led by the prop; with no prop, a face paint leads it
  // (the paint slot, platform only — paintExp is never set on legacy events).
  const pieceExp = attachExp ?? paintExp;
  const is3D = pieceExp !== null && (
    (pieceExp.kind === '3d_attachment' && (!!pieceExp.asset_url || !!pieceExp.config?.procedural)) ||
    (pieceExp.kind === 'composite' && !!pieceExp.config?.layers?.some((l) => l.kind === '3d_attachment'))
  );
  const anchorConfig: AnchorConfig | null =
    is3D && pieceExp?.config?.anchor ? (pieceExp.config.anchor as AnchorConfig) : null;

  // ── Guest-name lettering ──────────────────────────────────────────────
  // Opt-in per FRAME (config.lettering, written only by the studio). Legacy
  // coded events never carry the key, so this resolves to null for them and
  // StageCanvas skips the draw step entirely — their output is unchanged.
  const letteringSpec = useMemo(
    () => normalizeGuestLettering(frameExp?.config?.lettering),
    [frameExp],
  );
  // Bumped whenever the guest saves/skips a name, so the canvas picks it up
  // (localStorage is not reactive).
  const [guestNameTick, setGuestNameTick] = useState(0);
  /** THE guest's own name for this event — the single source both the 2D
   *  lettering and a 3D asset's engraved label read (never a second pipeline). */
  const guestName = useMemo(() => {
    void guestNameTick;
    return getGuestName(eventId);
  }, [eventId, guestNameTick]);
  // 'eventText' frames print the HOST's line for this event (a company name on
  // a shared library frame: lib/frameText.ts), else the event's own name.
  // Platform events only; a coded legacy event never resolves it (it never
  // carries such a frame either), so its output is unchanged.
  const frameTextStore = eventConfig.arContent.frameText;
  const eventDisplayName = eventConfig.copy.eventName;
  const guestLetteringName = useMemo(() => {
    if (!letteringSpec) return '';
    if (letteringSpec.token === 'fixed') return letteringSpec.text;
    if (letteringSpec.token === 'eventText') {
      return source === 'db' ? resolveFrameText(frameTextStore, frameExp?.id, eventDisplayName, letteringSpec.text) : '';
    }
    return guestName;
  }, [letteringSpec, guestName, source, frameTextStore, frameExp?.id, eventDisplayName]);
  /** The name prompt is owed when the frame wants the GUEST's name, we don't
   *  have one, and they haven't already declined for this event. */
  /** A selected 3D piece engraves the guest's name (a cap's front label).
   *  db-only: legacy/code events never carry layers. */
  const propWantsName = source === 'db' && layersWantGuestName(attachExp?.config?.layers);
  /** The piece engraves INITIALS (a mask's crest) rather than the whole name.
   *  Stored apart from the name so "DW" never becomes the guest's wall name. */
  const propWantsInitials = source === 'db' && layersWantGuestInitials(attachExp?.config?.layers);
  const guestInitials = useMemo(() => {
    void guestNameTick;
    return normalizeInitials(getGuestInitials(eventId));
  }, [eventId, guestNameTick]);
  /** What the crest actually shows: typed initials, else the name's. */
  const crestInitials = guestInitials || initialsFrom(guestName);
  const needsGuestName =
    ((letteringSpec?.token === 'guestName' && !guestLetteringName)
      || (propWantsName && (propWantsInitials ? !crestInitials : !guestName.trim())))
    && !hasSkippedGuestName(eventId);
  const [askName, setAskName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  /** The picked Frame prints the guest's own name (platform events only). */
  const frameWantsName = source === 'db' && letteringSpec?.token === 'guestName';
  // Picking a name-wearing prop OR name Frame asks for the name right away, so
  // the guest sees it on the look while framing instead of an empty plate
  // until they shoot. Skipping is remembered per event (needsGuestName). Waits
  // until the guest has stepped inside and closed the intro, so a name Look
  // that is the opening Look never asks over the welcome screen.
  useEffect(() => {
    if (!(propWantsName || frameWantsName) || !needsGuestName || phase !== 'camera') return;
    if (!started || onboardingVisible) return;
    setNameDraft('');
    setAskName(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachExp?.id, frameExp?.id, started, onboardingVisible]);
  const stageLettering = useMemo(
    () => (letteringSpec ? { spec: letteringSpec, name: guestLetteringName } : null),
    [letteringSpec, guestLetteringName],
  );

  // ── Face-triggered effects ────────────────────────────────────────────
  // Opt-in per DB scene (config.triggers). Legacy/code events never carry them,
  // so the whole subsystem below stays inert — empty triggers means no engine,
  // no RAF, no reveal filtering — and the booth renders byte-identically.
  const activeTriggerExp =
    (attachExp?.config?.triggers ? attachExp : null)
    ?? (frameExp?.config?.triggers ? frameExp : null)
    ?? (effectExp?.config?.triggers ? effectExp : null);
  // Merge triggers from BOTH of the scene's experiences: a scene can pair a 3D
  // attach and a 2D frame that EACH carry config.triggers, and reading only the
  // primary (activeTriggerExp) silently dropped the other's. Dedupe by trigger
  // id; a composite sets attachExp === frameExp, so parse it once (single-source
  // scenes stay byte-identical — the one experience is the only one parsed).
  // Event-wide power-ups (setup wizard) ride after the filter's own triggers,
  // so a filter that already maps the same gesture keeps its own action and
  // the event's answer to that gesture steps aside (withEventTriggers). Absent
  // on every event that never set them → the list below is unchanged.
  const eventPowerUps = eventConfig.powerUps;
  // A living paint's own gesture (lib/facePaint/reactions.ts): the burst that
  // goes off as its second coat spreads. A Look that already uses the gesture
  // keeps its own burst; the coat spreads either way.
  const paintOwn = useMemo<TriggerConfig[]>(
    () => (source !== 'db' ? [] : paintTriggers([attachExp, paintExp].flatMap((e) => (e?.config?.layers ?? []).filter((l) => l.hidden !== true).map((l) => (l.facePaint as { design?: string } | undefined)?.design)))),
    [source, attachExp, paintExp],
  );
  const allTriggers = useMemo<TriggerConfig[]>(
    () => (source !== 'db'
      ? []
      : withEventTriggers(withEventTriggers(collectTriggers([attachExp, frameExp, effectExp, paintExp]), paintOwn), parseTriggers(eventPowerUps))),
    [source, attachExp, frameExp, effectExp, paintExp, paintOwn, eventPowerUps],
  );
  // The guest's gesture switch (top bar; lib/gestureToggle.ts). Off = the
  // engine sees no triggers at all: no detection loop, no bursts or beams, no
  // "Try this" card, and no hybrid MediaPipe expression path. Remembered per
  // event for this tab. Every legacy event has no triggers, so it is inert.
  // The platform-wide Gestures flag (lib/gesturesFlag.ts) outranks it: flag off
  // = gestures off for everyone, and no hand button or intro step either.
  const gesturesFlag = useGesturesFlag(source === 'db' ? eventId : null);
  const [guestGesturesOn, setGesturesOn] = useState(() => readGesturesOn(safeSessionStorage(), eventId));
  const gesturesOn = gesturesFlag && guestGesturesOn;
  const triggers = effectiveTriggers(allTriggers, gesturesOn);
  const hasTriggers = triggers.length > 0;
  /**
   * The selected LOOK's own triggers, without the event-wide power-ups. Hand
   * tracking is gated on these (see needsHands): a wizard event with hand
   * power-ups switched on used to start the hand landmarker for EVERY look,
   * and that second blocking CPU model beside 8th Wall froze the frame-locked
   * feed on fast camera moves (phone test, Nov 2026). Event hand gestures now
   * ride along only on looks that already track a hand; face-gesture
   * power-ups (smile, open mouth) still work on every look.
   */
  // Drawing budget (lib/frameBudget.ts): platform booths composite + render 3D
  // at the camera's 30 fps instead of every screen refresh (`?fps=0` = old
  // behaviour, for a phone A/B). Coded/legacy surfaces keep their loops as shipped.
  const boothFpsCap = useMemo(
    () => (source === 'db' && typeof window !== 'undefined' ? resolveBoothFpsCap(window.location.search) : 0),
    [source],
  );
  const lookTriggers = useMemo<TriggerConfig[]>(
    () => (source !== 'db' || !gesturesOn ? [] : withEventTriggers(collectTriggers([attachExp, frameExp, effectExp, paintExp]), paintOwn)),
    [source, attachExp, frameExp, effectExp, paintExp, paintOwn, gesturesOn],
  );

  // ── Face-tracking engine (per filter) ─────────────────────────────────
  // The SELECTED filter picks the engine (config.tracking, validated), with
  // the same attach → frame → effect priority as activeTriggerExp. Coded
  // events (source !== 'db') count as legacy: always MediaPipe, byte-identical,
  // and they never download 8th Wall. Declared BEFORE the init effect so the
  // first engine started is already the right one.
  const trackingConfig = source !== 'db'
    ? undefined
    : [attachExp, frameExp, effectExp, paintExp]
      .map((e) => e?.config?.tracking)
      .find((t) => parseFaceTrackingMode(t) !== null);
  // Living Face Paint rides the 8th Wall face mesh, so a painted scene must
  // resolve to an 8th Wall mode (engineSelect's requiresFaceMesh rule).
  const hasFacePaint = source === 'db' && [attachExp, frameExp, effectExp, paintExp]
    .some((e) => e?.config?.layers?.some((l) => l.facePaint !== undefined && l.hidden !== true) === true);
  const faceMode = useMemo(
    () => resolveSurfaceFaceMode({ legacy: source !== 'db', config: trackingConfig, triggers, facePaint: hasFacePaint }).mode,
    [source, trackingConfig, triggers, hasFacePaint],
  );
  // `legacy` also keeps a coded event on the shipped detection input, pose
  // filter and live-<video> composite (no frame-lock) — byte-identical photos.
  // Never on the world-mode page: its 8th Wall world engine owns window.XR8.
  useEffect(() => {
    if (arFrameId === null) setFaceTrackingMode(faceMode, { legacy: source !== 'db' });
  }, [faceMode, source, arFrameId]);
  useEffect(() => {
    if (arFrameId !== null) return;
    initFaceEngine().catch((e) => console.warn('[Booth] face tracker init failed', e));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A beam action anywhere in the scene mounts BeamFX inside the 3D canvas
  // (and the canvas itself for frame/filter-only scenes). db-only, like every
  // trigger feature — legacy events can never carry one.
  const powerFxActive = useMemo(
    () => source === 'db' && triggers.some((t) => t.action.type === 'beam'),
    [source, triggers],
  );
  // Layer ids that a reveal trigger hides until it fires; `revealedIds` is the
  // runtime set already fired. NEVER persisted — a fresh scene starts all hidden.
  // From ALL triggers, gestures on or off: with gestures off a reveal target
  // shows straight away (the whole Look, minus the surprise) instead of never.
  const revealTargetIds = useMemo(() => revealTargetIdsOf(allTriggers), [allTriggers]);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  useEffect(() => { setRevealedIds(new Set()); }, [activeTriggerExp]);
  // One-shot `animate` pulses per layer id — a Map write per FIRE (≤ once per
  // 2.5s cooldown), never per frame; AnimatedPiece decays each to identity.
  const [pulseMap, setPulseMap] = useState<ReadonlyMap<string, { preset: AnimatePreset; at: number }>>(new Map());
  useEffect(() => { setPulseMap(new Map()); }, [activeTriggerExp]);
  // A layer that is a reveal-trigger TARGET is hidden-until-fired BY DESIGN, so
  // its reveal state ALONE decides visibility — an editor "hidden" (eye toggle)
  // must not also suppress it, or the reveal could never appear. Every other
  // (non-targeted) layer keeps the studio eye toggle (l.hidden). With no
  // triggers the target set is empty, so this reduces to `l.hidden !== true`.
  // Shared with StudioStage/StudioPreview as one pure predicate — the inline
  // copies had drifted (Preview ANDed the two conditions, so an eye-hidden
  // reveal target could never appear there however often the trigger fired).
  const layerVisible = useCallback(
    (l: { id: string; hidden?: boolean }) => isLayerVisible(l, revealTargetIds, gesturesOn ? revealedIds : revealTargetIds),
    [revealTargetIds, revealedIds, gesturesOn],
  );

  // ── Multi-layer (studio) scenes ───────────────────────────────────────
  // Additive: only built when the experience actually carries config.layers;
  // every other code path (no layers) leaves the legacy single-object props
  // untouched below, so frozen legacy events render byte-identically. A
  // composite's config.layers mixes both families, so each builder filters to
  // its own layer kind — single-family experiences are unaffected (every
  // layer already matches their one kind).
  const frameLayers = frameExp?.config?.layers;
  const stageOverlays: StageOverlaySpec[] | undefined = useMemo(() => {
    if (!frameLayers || frameLayers.length === 0) return undefined;
    return frameLayers
      // Visibility per layerVisible: normal layers respect the studio eye toggle
      // (`hidden`); reveal-target layers are gated only by their trigger firing.
      .filter((l) => (l.kind === 'border' || l.kind === '2d_filter') && !!l.asset_url && layerVisible(l))
      .map((l) => ({
        url: l.asset_url as string,
        transform: l.transform ?? DEFAULT_TRANSFORM,
        opacity: l.opacity ?? 1,
        animation: l.animation,
        // Animated Frames: entrance + pivot, validated (absent ⇒ no keys).
        ...introFieldsOf(l),
      }));
  }, [frameLayers, layerVisible]);
  // Replay: restarts every entrance of the current Frame (a new Frame restarts
  // them by itself). Shown only when the Frame actually has an entrance.
  const frameHasIntro = useMemo(
    () => source === 'db' && (frameLayers ?? []).some((l) => introFieldsOf(l).intro !== undefined),
    [source, frameLayers],
  );
  const [introRun, setIntroRun] = useState(0);
  const introKey = `${frameExp?.id ?? ''}:${introRun}`;

  // ── World mode ────────────────────────────────────────────────────────
  // PLATFORM booths only: each Frame also appears in Props as a "3D" tile
  // (lib/world/worldLooks). Picking one opens the world-mode page (arFrameId,
  // above), which stands the Frame up in the room (WorldStage); picking any
  // other look goes back to the normal booth. Legacy events never get tiles.
  const worldSelected = arFrameId !== null && isWorldLook(attachExp);
  const worldFrameUrl: string | null = worldSelected ? worldLookFrameUrl(attachExp) : null;
  /** A doorway stands in the room instead of a Frame (`?ar=portal:<id>`). */
  const doorway = arFrameId !== null && worldFrameUrl === null ? portalWorld : null;
  const worldMode = worldFrameUrl !== null || doorway !== null;
  /** The tile stands up an animated character (lib/world/character.ts), not a Frame. */
  const worldCharacter = worldSelected ? worldLookCharacter(attachExp) : null;
  /** The tile builds an AR set around the guest (lib/world/arSet.ts). */
  const worldSet = worldSelected ? worldLookArSet(attachExp) : null;
  /** Where it stands, kept while the review screen is up. */
  const worldSpotRef = useRef<WorldSpot | null>(null);
  /** Placement mode is on: the booth's own controls step aside (see worldPlacing). */
  const placingFrame = worldPlacing && worldMode;
  /** A sky effect is on, on the AR page (with or without a standing Frame). */
  const skyOn = arFrameId !== null && worldSession !== null && isSkyShaderId(effectId);
  /** Decorate: pieces stand on the floor and get painted (DecorStage). */
  const decorMode = decorPage && decorRequest !== null && isDecorLook(attachExp);
  /** The stage shows 8th Wall's own canvas: a Frame stands in it, the sky is painted in it, or pieces are. */
  const arStage = worldMode || skyOn || decorMode;
  /** The world layer (R3F) is composited: a standing Frame or decorated pieces. */
  const worldLayer = worldMode || decorMode;
  const decorSets = eventConfig.decorSets;
  const decorStampList = useMemo(() => decorStamps(decorSets ?? []), [decorSets]);
  const decorColors = useMemo(() => decorPalette(decorSets ?? [], eventConfig.accentHexes ?? []), [decorSets, eventConfig.accentHexes]);

  // World mode: work out the event's other standing Frames ahead, one at a
  // time while the guest is not recording, so swapping Frames mid-clip only
  // uploads a texture (no pixel read, no outline trace = no stutter).
  useEffect(() => {
    if (worldFrameUrl === null || recording || phase !== 'camera') return;
    const queue = withWorldLooks(catalog)
      .map((e) => worldLookFrameUrl(e))
      .filter((u): u is string => !!u && u !== worldFrameUrl); // a character or a set has no board
    if (queue.length === 0) return;
    let alive = true;
    let timer = 0;
    const next = () => {
      const url = queue.shift();
      if (!alive || url === undefined) return;
      void preloadWorldBoard(url).then(() => {
        if (alive) timer = window.setTimeout(next, PRELOAD_GAP_MS);
      });
    };
    timer = window.setTimeout(next, PRELOAD_START_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [worldFrameUrl, recording, phase, catalog]);

  // The cover in use (a selfie Frame or its standing 3D tile), and the cover
  // that stands up in world mode, printed with this group's names.
  const activeCover = useMemo(() => {
    const t = worldSelected ? coverTemplateOfId(attachExp?.id) : frameCover;
    return t ? coverSettings.find((c) => c.template === t) ?? null : null;
  }, [worldSelected, attachExp, frameCover, coverSettings]);
  const worldCover = useMemo(
    () => (worldSelected && activeCover ? resolveCover(activeCover, eventConfig.copy.eventName, coverNames) : null),
    [worldSelected, activeCover, eventConfig, coverNames],
  );
  const coverWantsNames = coverWantsGuestNames(activeCover);
  const [askCoverNames, setAskCoverNames] = useState(false);
  // Picking a cover asks once for the names to print (Skip is remembered; the
  // chip below changes them any time).
  useEffect(() => {
    // Only once the guest can see the cover (camera live, past the splash).
    if (!coverWantsNames || phase !== 'camera' || !ready || hasAskedCoverNames(eventId)) return;
    setAskCoverNames(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCover?.template, coverWantsNames, ready]);
  // The switch screen lifts once this booth can show something real: the AR
  // intro (its frame picked) or the live selfie camera. Never under 0.45 s (no
  // flicker), never over 4.5 s (a slow camera has its own screen).
  const arrivalReady = arrival !== null && (arrival.dir === 'enter' ? arStage : ready);
  useEffect(() => {
    if (arrival === null) return;
    const since = performance.now() - arrivalSinceRef.current;
    const wait = arrivalReady ? Math.max(0, 450 - since) : Math.max(0, 4500 - since);
    const t = window.setTimeout(() => setArrival(null), wait);
    return () => window.clearTimeout(t);
  }, [arrival, arrivalReady]);
  // The world-mode page opens on its frame's 3D tile once the catalog is in.
  const arAppliedRef = useRef(false);
  useEffect(() => {
    if (arFrameId === null || arAppliedRef.current || !experiencesLoaded) return;
    if (isPortalArId(arFrameId)) {
      arAppliedRef.current = true;
      if (portalWorld === null) goTo(leaveArUrl(basePath, location.search, null)); // a place this event does not have
      return;
    }
    // A cover's tile exists once its art is drawn (a moment after load).
    const decorFramePrefix = `${DECOR_PREFIX}${DECOR_FRAME_PREFIX}`;
    const arCover = coverTemplateOfId(arFrameId.startsWith(decorFramePrefix) ? arFrameId.slice(decorFramePrefix.length) : arFrameId);
    if (arCover && coverSettings.some((c) => c.template === arCover) && !coverArt[arCover]) return;
    const tile = isDecorArId(arFrameId)
      ? deckCatalog.find((e) => e.id === arFrameId && isDecorLook(e)) // a set this event does not have: not found
      : withWorldLooks(catalog).find((e) => e.id === `${WORLD_LOOK_PREFIX}${arFrameId}`);
    arAppliedRef.current = true;
    const decorStart = decorPieceOfLook(tile);
    if (decorStart) setDecorRequest({ piece: decorStart, n: 0 });
    if (tile && (decorStart || !isDecorArId(arFrameId))) setAttachExp(tile);
    else if (arFrameId === SKY_ONLY_AR_ID && arSkyId !== null) { /* the sky on its own: nothing to stand up */ }
    else goTo(leaveArUrl(basePath, location.search, null)); // unknown frame: plain booth
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arFrameId, experiencesLoaded, catalog, deckCatalog, coverArt]);
  // XR8's intrinsics describe its canvas, which the stage cover-fits: keep the
  // two the same shape.
  useEffect(() => {
    const el = feedContainerRef.current;
    if (!worldSession || !el) return;
    const fit = () => worldSession.sizeTo(el.clientWidth, el.clientHeight);
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [worldSession]);
  const leaveWorld = useCallback(() => {
    if (!recording) goTo(leaveArUrl(basePath, location.search, null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, basePath, goTo]);
  /** The tracked camera picture, drawn by the stage instead of the live video. */
  const worldFrameSource = useCallback(() => worldSession?.frame() ?? null, [worldSession]);
  /** The flip button (and double-tap): in world mode it means "back to the selfie camera". */
  const flipOrLeave = useCallback(() => {
    if (arFrameId !== null) leaveWorld(); else flipCameraSmooth();
  }, [arFrameId, leaveWorld, flipCameraSmooth]);

  // The prop's layers plus the paint slot's (same reference as before when no
  // paint is on, so every memo below is unchanged for a prop-only booth).
  const rawAttachLayers = useMemo(
    () => mergePaintLayers(attachExp, source === 'db' ? paintExp : null),
    [attachExp, paintExp, source],
  );
  // ── Guest lens colour ─────────────────────────────────────────────────
  // Session-only: a swatch pick recolours the template's guest-pickable region
  // through the ordinary customization path (so the lens AND an 'auto' beam
  // follow in one move) and resets whenever the selection changes. db-only by
  // construction — legacy/code events never carry layers or templates.
  const [guestHex, setGuestHex] = useState<string | null>(null);
  const colorSlot = useMemo(
    () => (source === 'db' ? guestColorSlot(rawAttachLayers) : null),
    [source, rawAttachLayers],
  );
  useEffect(() => { setGuestHex(null); }, [attachExp?.id]);
  // Same array reference whenever no pick is active (applyGuestColor's
  // contract), so every existing memo below is churn-free by default.
  const attachLayers = useMemo(
    () => applyGuestColor(rawAttachLayers, colorSlot, guestHex),
    [rawAttachLayers, colorSlot, guestHex],
  );
  const overlayPieces: Overlay3DPiece[] | undefined = useMemo(() => {
    if (!attachLayers || attachLayers.length === 0) return undefined;
    return attachLayers
      // Same layerVisible rule as the 2D builder above (eye toggle, except
      // reveal targets which are gated only by their trigger firing).
      .filter((l) => l.kind === '3d_attachment' && !!l.anchor && layerVisible(l))
      // Hand-held gear needs the hand tracker, which guest booths don't run
      // (GUEST_HAND_TRACKING). Drawn without it, its HandRig would start the
      // tracker itself, so it is left out instead.
      .filter((l) => GUEST_HAND_TRACKING || !isHandAnchorId(l.handAnchor))
      // ONE mapper, shared with StudioPreview and Studio3DView (draftMapping):
      // animation, occlusion, finish/tint and customization were hand-written
      // three times and nothing compared them. The source==='db' gates stay
      // EXPLICIT here — legacy/code events never carry layers, and that
      // invariant is worth stating rather than inferring.
      .map((l) => {
        const piece = layerToPiece(l, {
          guestName,
          guestInitials,
          occlusionEnabled: source === 'db',
          customizationEnabled: source === 'db',
        });
        // One-shot `animate` trigger pulse for this layer, if one fired.
        const pulse = pulseMap.get(l.id);
        return pulse !== undefined ? { ...piece, pulse } : piece;
      });
  }, [attachLayers, source, layerVisible, guestName, guestInitials, pulseMap]);

  // ── Auto head-size (per-guest transfer) ───────────────────────────────
  // STRICTLY OPT-IN by construction: only kicks in when the occluder is actually
  // rendering (headScale is what sizes it), the host captured a baseline via the
  // studio "Apply" chip, AND auto-fit is left on. With no baseline — every
  // legacy/code event (source !== 'db' → studioCfg stays DEFAULT), and every db
  // scene whose host never used Apply — `autoFitEnabled` is false, so
  // the effective head scale equals `studioCfg.headScale` exactly and the occluder
  // renders byte-identically to today (getHeadFitEstimate is never even read).
  const occlusionActive =
    source === 'db' &&
    // Occlusion is ON for any 3D piece unless the host explicitly turned it off.
    ((is3D && pieceExp!.config?.occlusion !== false) || (overlayPieces?.some((p) => p.occlude === true) ?? false));
  const autoFitEnabled =
    occlusionActive && studioCfg.baselineFit != null && studioCfg.autoHeadScale !== false;

  // Current value + tween handle as refs so the 1s interval below reads fresh
  // state and an in-flight ease can be cancelled without effect churn. The
  // VALUE itself is not Booth state: it is pushed to HeadScaleOverlay3D through
  // this subscriber, so a 60fps ease never re-renders the booth (see D7).
  const effHeadScaleRef = useRef(studioCfg.headScale);
  const headScaleSubRef = useRef<((v: number) => void) | null>(null);
  const headScaleTweenRef = useRef<number | null>(null);
  // Seed to the host's calibrated base whenever it (or the enable flag) changes.
  // When auto-fit is OFF this is the final value — the interval below never runs.
  useEffect(() => {
    if (headScaleTweenRef.current) { cancelAnimationFrame(headScaleTweenRef.current); headScaleTweenRef.current = null; }
    effHeadScaleRef.current = studioCfg.headScale;
    // Explicit: the child re-seeds itself when `base` changes, but a cancelled
    // tween may have moved it away while `base` stayed the same.
    headScaleSubRef.current?.(studioCfg.headScale);
  }, [studioCfg.headScale, autoFitEnabled]);
  // Transfer the live guest fit as a RATIO to the host's baseline (the defensible
  // signal — see faceRig's estimator note; the absolute factor is only a
  // heuristic). Applied at most ~1/s once the estimate has stabilized, and only
  // re-applied when it drifts >5%, so the occluder never jitters. Each
  // application EASES over ~600ms — the first one lands mid-framing and a hard
  // snap of up to ±15% is visible on the occluder edge (audit M-A1). The booth's
  // own FaceRig detection already feeds the estimator, so no extra detection runs.
  useEffect(() => {
    const baseline = studioCfg.baselineFit;
    if (!autoFitEnabled || baseline == null || phase !== 'camera' || !ready) return;
    const base = studioCfg.headScale;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const easeTo = (target: number) => {
      if (headScaleTweenRef.current) cancelAnimationFrame(headScaleTweenRef.current);
      const from = effHeadScaleRef.current;
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 600);
        const v = from + (target - from) * (k * (2 - k)); // easeOutQuad
        effHeadScaleRef.current = v;
        headScaleSubRef.current?.(v);
        headScaleTweenRef.current = k < 1 ? requestAnimationFrame(step) : null;
      };
      headScaleTweenRef.current = requestAnimationFrame(step);
    };
    const id = window.setInterval(() => {
      const est = getHeadFitEstimate();
      if (!est || est.samples < 20) return; // wait for the ring to stabilize (~0.7s)
      const ratio = clamp(est.factor / baseline, 0.87, 1.15);
      const next = clamp(base * ratio, HEAD_SCALE_MIN, HEAD_SCALE_MAX);
      if (Math.abs(next / effHeadScaleRef.current - 1) > 0.05) easeTo(next);
    }, 1000);
    return () => {
      window.clearInterval(id);
      if (headScaleTweenRef.current) { cancelAnimationFrame(headScaleTweenRef.current); headScaleTweenRef.current = null; }
    };
  }, [autoFitEnabled, studioCfg.baselineFit, studioCfg.headScale, phase, ready]);

  // ── Trigger runtime: particle canvas, filter pulse, detection loop ────
  const triggerFxRef = useRef<TriggerEffectsHandle>(null);
  const [triggerFxCanvas, setTriggerFxCanvas] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    setTriggerFxCanvas(hasTriggers ? (triggerFxRef.current?.canvas ?? null) : null);
  }, [hasTriggers]);

  // filterPulse: temporarily swap the active effect to the pulse shader, then
  // restore the EXACT prior effect after ~1.2s (default). One pulse at a time.
  const effectIdRef = useRef(effectId);
  useEffect(() => { effectIdRef.current = effectId; }, [effectId]);
  const pulseRef = useRef<{ prior: string; target: string; timeout: number } | null>(null);
  // End an in-flight pulse: clear its restore timer, drop the state, and only
  // then optionally restore the pre-pulse effect. `restore` is true just on the
  // normal same-scene timeout path; a scene switch cancels WITHOUT restoring.
  const endFilterPulse = useCallback((restore: boolean) => {
    const p = pulseRef.current;
    if (!p) return;
    window.clearTimeout(p.timeout);
    pulseRef.current = null;
    // Restore FUNCTIONALLY and only if the pulse shader is still the one on
    // screen: a guest who picked their own filter during the ~1.2s pulse used to
    // have that choice silently reverted when the timer fired.
    if (restore) setEffectId((cur) => pulseRestoreValue(cur, p.target, p.prior));
  }, []);
  const startFilterPulse = useCallback((shaderId: string | undefined, durationMs: number | undefined) => {
    if (pulseRef.current) return; // don't stack pulses
    const prior = effectIdRef.current;
    // resolvePulseShader returns null when the pulse would be invisible (no
    // distinct shader requested, or the same one already showing) — which is
    // exactly what the authoring UI's DEFAULT filterPulse used to produce.
    const target = resolvePulseShader(shaderId, prior);
    if (!target) return;
    setEffectId(target);
    const dur = durationMs && durationMs > 0 ? durationMs : 1200;
    const timeout = window.setTimeout(() => endFilterPulse(true), dur);
    pulseRef.current = { prior, target, timeout };
  }, [endFilterPulse]);
  // A pulse must never outlive the scene that fired it. When the active trigger
  // scene changes (or the booth unmounts), cancel any in-flight pulse WITHOUT
  // restoring: the incoming scene sets its own filter, so restoring scene A's
  // pre-pulse value would stomp it. The same-scene restore is the timeout above,
  // which can only fire while this scene is still current — this cleanup clears
  // that timer first on any switch, so a stale pulse can't stomp the new scene.
  useEffect(() => () => endFilterPulse(false), [activeTriggerExp, endFilterPulse]);

  // One fired trigger event → an effect. Kept behind a ref so the RAF loop below
  // never has to restart when React re-creates the callback.
  /** Gestures this guest has been nudged about, read on the card, or done (lib/gestureHint.ts). */
  const knownGesturesRef = useRef(new Set<TriggerSource>());
  const handleTriggerEvent = useCallback((e: TriggerEvent) => {
    // Found it on their own: no nudge about this gesture later.
    knownGesturesRef.current.add(e.source);
    const a = e.action;
    if (a.type === 'burst') {
      triggerFxRef.current?.fire(a.style);
    } else if (a.type === 'beam') {
      // Emitter: the named layer, else the scene's first VISIBLE 3D piece —
      // its template + customization resolve `color:'auto'` (the guest's lens
      // hex travels on the piece via the shared mapper), and its fxKey routes
      // the bolt to the piece's registered emitter point (lens front / wand
      // tip / gauntlet palm). Visibility matters structurally now: a hidden or
      // unrevealed piece has NO mounted rig to fire from, so a named-but-
      // hidden target degrades to the per-origin default (null), never to a
      // DIFFERENT asset's colour and muzzle.
      const layers = attachLayers ?? null;
      const visible3D = (l: ExperienceLayer) => l.kind === '3d_attachment' && !!l.anchor && layerVisible(l);
      const named = a.objectId !== undefined && layers ? layers.find((l) => l.id === a.objectId) : undefined;
      const emitterLayer =
        named !== undefined
          ? visible3D(named) ? named : undefined
          : layers?.find(visible3D);
      const piece = emitterLayer
        ? layerToPiece(emitterLayer, { guestName, occlusionEnabled: false, customizationEnabled: source === 'db' })
        : null;
      emitFx({ kind: 'beam', spec: makeBeamSpec(a, piece, isHandSource(e.source), performance.now()) });
    } else if (a.type === 'animate') {
      setPulseMap((prev) => {
        const next = new Map(prev);
        next.set(a.objectId, { preset: a.preset, at: performance.now() });
        return next;
      });
    } else if (a.type === 'reveal') {
      setRevealedIds((prev) => {
        if (prev.has(a.objectId)) return prev;
        const next = new Set(prev);
        next.add(a.objectId);
        return next;
      });
      // Reuse the booth's existing reveal shimmer + 3D scale-in entrance.
      if (!prefersReducedMotion()) {
        setReveal(true);
        if (revealTimeoutRef.current) window.clearTimeout(revealTimeoutRef.current);
        revealTimeoutRef.current = window.setTimeout(() => setReveal(false), REVEAL_SHIMMER_MS);
      }
    } else if (a.type === 'filterPulse') {
      startFilterPulse(a.shaderId, a.durationMs);
    } else if (a.type === 'nextFrame') {
      goNextFrameRef.current();
    }
  }, [startFilterPulse, attachLayers, guestName, source, layerVisible]);
  /** Raised eyebrows: on to the next Frame (assigned below, once the Look row exists). */
  const goNextFrameRef = useRef<() => void>(() => {});
  const nextFrameAtRef = useRef(-Infinity);
  /** Foil, petals and butterflies in the event's own colours. */
  const fxColors = useMemo(() => fxPalette(eventConfig.accentHexes), [eventConfig.accentHexes]);
  const fxStyles = useMemo(() => triggers.flatMap((t) => (t.action.type === 'burst' ? [t.action.style] : [])), [triggers]);
  const fxZoom = picture.zoom;
  const fxMouth = useCallback(() => mouthAnchor(getLatestHeadPose(), { mirror: facingMode === 'user', zoom: fxZoom }), [facingMode, fxZoom]);
  const handleTriggerEventRef = useRef(handleTriggerEvent);
  useEffect(() => { handleTriggerEventRef.current = handleTriggerEvent; }, [handleTriggerEvent]);

  // Hand tracking is LAZY: the landmarker (7.8MB model + a second CPU inference
  // stream) initializes only when the scene's triggers name a hand gesture OR
  // a piece is hand-ANCHORED (a wand with only a smile trigger still needs a
  // tracked hand to sit in). Derived from the RAW layers, not the visible
  // pieces: a reveal-gated wand must start its model download NOW, not at the
  // moment the reveal fires. No stored legacy config can have either (the
  // parse gates), so every existing event stays byte-identical in behaviour
  // AND bandwidth.
  const needsHands = useMemo(
    () =>
      // Off on every guest booth for now (handPose.GUEST_HAND_TRACKING): the
      // model never downloads and its inference never competes with the face.
      GUEST_HAND_TRACKING && (
        hasHandSource(lookTriggers) ||
        (rawAttachLayers ?? []).some((l) => l.kind === '3d_attachment' && isHandAnchorId(l.handAnchor))
      ),
    [lookTriggers, rawAttachLayers],
  );
  /** The hand tracker FAILED to start (handTracking.getHandTrackerError). */
  const [handTrackerFailed, setHandTrackerFailed] = useState(false);
  useEffect(() => {
    // No hasTriggers gate: a hand-anchored piece needs tracking even in a
    // scene with zero triggers (the rigs self-detect; this effect owns the
    // EARLY download + the stash reset on scene exit).
    if (source !== 'db' || !ready || !needsHands) return;
    initializeHandLandmarker().catch((e) => {
      console.warn('[Booth] hand tracker init failed', e);
      setHandTrackerFailed(getHandTrackerError() !== null);
    });
    return () => resetHandRig();
  }, [source, ready, needsHands]);

  // Detection + engine loop — only for a DB scene with triggers while the camera
  // is live. Drives detection itself (detectFaceNow / detectHandsNow — both
  // self-throttle and interleave so the two blocking inferences never share a
  // tick), and steps the engine once per NEW detection of EITHER task.
  useEffect(() => {
    if (!shouldRunTriggers(source, hasTriggers, phase, ready)) return;
    const engine = createTriggerEngine(triggers);
    let raf = 0;
    let lastFaceT = -1;
    let lastHandT = -1;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const v = videoRef.current;
      if (!v) return;
      detectFaceNow(v);
      if (needsHands) detectHandsNow(v);
      const b = getLatestBlendshapes();
      const h = needsHands ? getLatestHandFrame() : null;
      const faceT = b?.t ?? -1;
      const handT = h?.t ?? -1;
      if (faceT === lastFaceT && handT === lastHandT) return;
      const handChanged = handT !== lastHandT;
      lastFaceT = faceT;
      lastHandT = handT;
      // The face clock (~33ms) steps this loop 2-4x per hand inference (66/150ms).
      // mergeDetectionScores decides whether the hand keys are new, merely
      // between inferences (held), or a frozen stash (zeroed) — replaying the
      // last hand sample into the EMA fires a beam with no hand in frame.
      const now = performance.now();
      const merged = mergeDetectionScores(b?.scores ?? null, h, handChanged, now);
      for (const ev of engine.step(merged.scores, now, merged.stale)) handleTriggerEventRef.current(ev);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [source, hasTriggers, phase, ready, videoRef, triggers, needsHands]);

  // What the Look that is on reacts to, in the gestures the HOST authored. The
  // "Try this" card (GestureCoach) lists them, and opens only from the hand
  // button or the nudge; the quiet hints are lib/gestureHint.ts, further down.
  const coach = useMemo(() => (source === 'db' ? gestureCoachFor(triggers, { hands: GUEST_HAND_TRACKING }) : null), [source, triggers]);
  const coachKey = coach?.key ?? '';
  /** The Look's gestures even while the guest has them off (the card shows what they would do). */
  const coachAll = useMemo(() => (source === 'db' ? gestureCoachFor(allTriggers, { hands: GUEST_HAND_TRACKING }) : null), [source, allTriggers]);
  /** The side-rail gesture button (opens the card with its on/off switch). Platform only. */
  const gestureButton = showGestureToggle(gesturesFlag, allTriggers.length > 0, gesturesOn);
  const [coachOpen, setCoachOpen] = useState(false);
  const closeCoach = useCallback(() => setCoachOpen(false), []);

  // Flipping the gesture switch: remember it, and say so with a small Beamy
  // note. Turning gestures back on names the first gesture, so that one gets
  // no nudge as well.
  const [gestureToast, setGestureToast] = useState<(GestureToastCopy & { on: boolean; id: number }) | null>(null);
  const clearGestureToast = useCallback(() => setGestureToast(null), []);
  const toggleGestures = useCallback(() => {
    const on = !gesturesOn;
    setGesturesOn(on);
    writeGesturesOn(safeSessionStorage(), eventId, on);
    const fullCoach = on ? gestureCoachFor(allTriggers, { hands: GUEST_HAND_TRACKING }) : null;
    if (fullCoach) knownGesturesRef.current.add(fullCoach.steps[0].source);
    setCoachOpen(false);
    setGestureToast({ ...gestureToastCopy(on, fullCoach), on, id: Date.now() });
  }, [gesturesOn, eventId, allTriggers]);
  // The other camera would not open and this one came back: say so, or the
  // switch button just looks broken.
  useEffect(() => {
    if (source === 'db' && switchFailed) setGestureToast({ ...cameraBusyCopy(switchFailed.facing, switchFailed.wide), on: false, id: Date.now() });
  }, [source, switchFailed]);

  // ── Face/hand-tracking hint ───────────────────────────────────────────
  // A 3D piece is invisible until the tracker finds its subject — without
  // feedback that reads as "broken". A scene whose 3D pieces are ALL
  // hand-anchored (a lone wand) must coach "show your hand", not "center your
  // face": it may never mount a FaceRig at all, so faceVisible would coach a
  // face nothing is tracking.
  const [faceVisible, setFaceVisible] = useState(false);
  const [handVisible, setHandVisible] = useState(false);
  const handOnly3D = useMemo(
    () => overlayPieces !== undefined && overlayPieces.length > 0 && overlayPieces.every((p) => p.handAnchor !== undefined),
    [overlayPieces],
  );
  /** pendingExperienceIds, plus a Prop or Paint whose files are here while the
   *  face tracker it sits on is not: nothing shows on the face yet either way. */
  const trackerWait = source === 'db' && !worldMode && is3D && !handOnly3D && !trackerReady && !trackerFailed;
  const lookLoadingIds = useMemo(() => {
    if (!trackerWait || pieceExp === null || pendingExperienceIds.has(pieceExp.id)) return pendingExperienceIds;
    return new Set([...pendingExperienceIds, pieceExp.id]);
  }, [pendingExperienceIds, trackerWait, pieceExp]);
  const [faceHint, setFaceHint] = useState(false);
  useEffect(() => {
    // trackerReady gate: before the landmarker has loaded, "Center your face
    // in the frame" is a lie — no amount of centering can be seen. The hint
    // now only coaches a tracker that is actually looking. Hand-only scenes
    // skip that gate (the FACE tracker may rightly never load) and get a
    // longer grace instead — the hand model is a 7.8MB download.
    const subjectVisible = handOnly3D ? handVisible : faceVisible;
    // A FAILED hand tracker can never see the hand: no "show your hand" coaching
    // (the one-off hint below says what happened instead).
    if (is3D && !subjectVisible && phase === 'camera' && ready && (handOnly3D || trackerReady) && !(handOnly3D && handTrackerFailed)) {
      const tid = setTimeout(() => setFaceHint(true), handOnly3D ? 2500 : 1500);
      return () => clearTimeout(tid);
    }
    setFaceHint(false);
  }, [is3D, faceVisible, handVisible, handOnly3D, phase, ready, trackerReady, handTrackerFailed]);

  // Tracker init FAILED (bad venue wifi, blocked CDN): tell the guest once,
  // the moment it matters — when a 3D piece is selected and can never appear.
  const trackerFailHintShownRef = useRef(false);
  useEffect(() => {
    if (trackerFailed && is3D && phase === 'camera' && ready && !trackerFailHintShownRef.current) {
      trackerFailHintShownRef.current = true;
      showBoothHint('Props aren’t loading on this connection — frames and effects still work');
    }
  }, [trackerFailed, is3D, phase, ready, showBoothHint]);
  // Same, for the HAND tracker (CPU delegate failed — never retried on GPU):
  // once, in the existing auto-dismissing hint (10px, overlaid — no layout shift).
  const handFailHintShownRef = useRef(false);
  useEffect(() => {
    if (handTrackerFailed && needsHands && phase === 'camera' && ready && !handFailHintShownRef.current) {
      handFailHintShownRef.current = true;
      showBoothHint('Hand tracking couldn’t load — hand gestures and hand props are off');
    }
  }, [handTrackerFailed, needsHands, phase, ready, showBoothHint]);

  // ── Stage box without CSS container units (#25) ───────────────────────
  // The stage's `min(100cqh, …cqw)` height needs container query units; a
  // browser without them drops it and falls back to h-full + aspect-[9/16] +
  // max-w-full, which is ~0.52 on a phone, not 0.5625 — the 3D layer is then
  // stretched ~8% into the 9:16 photo. Measure the space and size the box in
  // JS instead (same fitStageBox maths as the studio). Container units
  // present = this never runs and the inline style is unchanged.
  const stageAreaRef = useRef<HTMLDivElement | null>(null);
  const [fallbackStage, setFallbackStage] = useState<StageBox | null>(null);
  // Platform booths have two views (Dapo, Dec 29 2026: "the frames fully
  // visible and the controls below, so that the frames don't get cut off").
  // CONTROLS SHOWING: the whole 9:16 Frame, in the space above the deck.
  // CONTROLS HIDDEN: the stage FILLS the screen (his Nov 28 choice). On a
  // phone the 9:16 box covers the screen and its left/right edges run off it
  // (about 9% a side on a 390x844 phone). Too square a screen (a Fold opened,
  // a tablet, a laptop) would hide too much of the Frame, so it keeps the
  // fitted box. The capture
  // never changes: StageCanvas still writes the whole 9:16 frame. `bleed` is
  // how far the box runs past each edge, so the stage's own chips and sheets
  // stay on-screen (--stage-bleed-x / --stage-bleed-y).
  const [fillStage, setFillStage] = useState<{ w: number; h: number; bx: number; by: number; rail: number; gutter: number } | null>(null);
  // A magazine cover is type to its edges (masthead, side columns, the guest's
  // name), so it never runs off-screen: with one on, the stage is the fitted
  // box (Dapo, Dec 5 2026: the cover was cut off on a tall Samsung).
  // A host's own edge-to-edge Frame can ask for the same (config.fitWhole).
  const frameMustFit = coverTemplateOfId(frameExp?.id) !== null || frameExp?.config?.fitWhole === true;
  /** The deck's height, kept while the deck itself steps aside (countdown,
   *  flash), so the picture never changes size as a shot is taken. */
  const [deckH, setDeckH] = useState(DECK_H_GUESS);
  const deckObserverRef = useRef<ResizeObserver | null>(null);
  const deckRef = useCallback((el: HTMLDivElement | null) => {
    deckObserverRef.current?.disconnect();
    deckObserverRef.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (el.offsetHeight > 0) setDeckH(el.offsetHeight); });
    ro.observe(el);
    deckObserverRef.current = ro;
  }, []);
  /** The top buttons go down the two sides of the picture, off a Frame's title. */
  const [topColumns, setTopColumns] = useState(true);
  /** Full screen: controls hidden, or an AR piece is being placed (which has
   *  its own buttons and wants the whole view). */
  const stageFull = uiHidden || placingFrame;
  useEffect(() => {
    if (!platformBooth) return;
    const el = stageAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      if (!stageFull) setTopColumns(topButtonsInColumns(r.width, r.height));
      // Phones only: from `sm` up the booth keeps its framed, inset stage.
      const box = fillStageBox(r.width, r.height, stageFull && r.width < 640 && !frameMustFit ? MAX_STAGE_TRIM : 0);
      if (box.w <= 0) { setFillStage(null); return; }
      const bleed = stageBleed(box, r.width, r.height);
      const rail = sideRailRight(box, r.width);
      setFillStage((prev) => (prev && prev.w === box.w && prev.h === box.h && prev.rail === rail && Math.abs(prev.gutter - (r.width - box.w) / 2) < 1 ? prev : { w: box.w, h: box.h, bx: bleed.x, by: bleed.y, rail, gutter: Math.max(0, (r.width - box.w) / 2) }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [phase, platformBooth, frameMustFit, stageFull, deckH]);
  // The picture glides between its two sizes. The box is resized once and only
  // a transform moves, so the 3D canvases are not resized on every frame.
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const lastStageRectRef = useRef<DOMRect | null>(null);
  useLayoutEffect(() => {
    const el = stageBoxRef.current;
    if (!platformBooth || !el || fillStage === null) return;
    const prev = lastStageRectRef.current;
    const now = el.getBoundingClientRect();
    lastStageRectRef.current = now;
    if (!prev || prev.width < 1 || now.width < 1 || prefersReducedMotion() || typeof el.animate !== 'function') return;
    const scale = prev.width / now.width;
    if (Math.abs(scale - 1) < 0.01) return;
    const dx = prev.left + prev.width / 2 - (now.left + now.width / 2);
    const dy = prev.top + prev.height / 2 - (now.top + now.height / 2);
    const glide = el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` }, { transform: 'none' }],
      { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    return () => glide.cancel();
  }, [fillStage, platformBooth]);
  // The camera past the photo's edges (cameraSurround.ts): it fills the space
  // above the controls and stops there; behind the deck is the booth's theme.
  const surroundCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const surroundRef = useRef<SurroundTarget | null>(null);
  useLayoutEffect(() => {
    const canvas = surroundCanvasRef.current;
    const area = stageAreaRef.current;
    const stage = stageBoxRef.current;
    if (!platformBooth || !canvas || !area || !stage || typeof ResizeObserver === 'undefined') {
      surroundRef.current = null;
      return;
    }
    // One canvas pixel per CSS pixel: it is the soft part of the picture.
    const measure = () => {
      const w = area.clientWidth;
      const h = area.clientHeight;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      // Offsets, not getBoundingClientRect: the glide's transform must not count.
      surroundRef.current = {
        canvas,
        box: { x: stage.offsetLeft, y: stage.offsetTop, w: stage.offsetWidth, h: stage.offsetHeight },
      };
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(area);
    ro.observe(stage);
    return () => { ro.disconnect(); surroundRef.current = null; };
  }, [platformBooth, stageMounted, phase, fillStage, stageFull, deckH, error]);
  /** The stage runs off the screen's edges (so it has no rounded corners or ring). */
  const stageCovers = fillStage !== null && (fillStage.bx > 0.5 || fillStage.by > 0.5);
  useEffect(() => {
    if (HAS_CONTAINER_UNITS || platformBooth) return;
    const el = stageAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      const box = fitStageBox(r.width, r.height);
      setFallbackStage((prev) => (prev && prev.w === box.w && prev.h === box.h ? prev : box.w > 0 ? box : null));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [phase, platformBooth]);

  // ── Shutter / countdown ───────────────────────────────────────────────
  const handleShutterPress = useCallback(() => {
    if (phase !== 'camera') return;
    if (mediaMode === 'video' && recording) return; // handled by stop button
    if (cameraHint) dismissCameraHint();
    // A browser will only unblock WebAudio inside a REAL user gesture, and this
    // is the only one the countdown gets — prime the shared context here or the
    // ticks are silent for the whole session.
    primeAudio();
    // This frame puts the guest's NAME on the photo and we don't have one yet:
    // ask before the first shot, not after. Skipping is remembered per event,
    // so this can only ever interrupt once.
    if (needsGuestName && !askName) {
      setNameDraft('');
      setAskName(true);
      return;
    }
    const strip = mediaMode === 'photo' && stripMode;
    if (strip) resetStrip();
    // A strip always leads with a visible countdown even when the guest's timer
    // is Off — three shots fired the instant you tap is a strip of one pose and
    // two surprised faces.
    const lead = timerSec > 0 ? timerSec : (strip ? STRIP_LEAD_SEC : 0);
    if (lead > 0) {
      setCountdownFrom(lead);
      setPhase('countdown');
    } else {
      // Fire immediately
      if (mediaMode === 'video') {
        startRecording();
      } else {
        capturePhoto();
      }
    }
  }, [phase, mediaMode, recording, timerSec, needsGuestName, askName, stripMode, resetStrip, cameraHint, dismissCameraHint]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Platform shutter: tap = photo, press and hold = video ─────────────
  const holdStateRef = useRef<HoldState>('idle');
  const holdTimerRef = useRef<number | null>(null);
  /** Drives the press-down squeeze only. */
  const [shutterPressed, setShutterPressed] = useState(false);
  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) { window.clearTimeout(holdTimerRef.current); holdTimerRef.current = null; }
  };
  /** A hold crossed the threshold: record now, with no countdown. The same
   *  guards as a tap (handleShutterPress), minus the timer and the strip. */
  function startHeldRecording() {
    if (phase !== 'camera' || recorderRef.current) return;
    if (cameraHint) dismissCameraHint();
    primeAudio();
    if (needsGuestName && !askName) {
      setNameDraft('');
      setAskName(true);
      return;
    }
    haptic('capture');
    startRecording();
  }
  /** The timers fire a moment after the tap: they must run the newest render's code. */
  const shutterEventRef = useRef<(ev: HoldEvent) => void>(() => {});
  useEffect(() => { shutterEventRef.current = shutterEvent; });
  function shutterEvent(ev: HoldEvent) {
    const step = holdStep(holdStateRef.current, ev, {
      videoAllowed,
      recording: recorderRef.current !== null || micCheckPendingRef.current,
    });
    holdStateRef.current = step.state;
    if (step.state !== 'pressed') clearHoldTimer();
    if (step.state === 'tapped' && ev === 'up') {
      // A photo, unless a second tap turns it into a video. The buzz answers the tap now.
      haptic('tap');
      holdTimerRef.current = window.setTimeout(() => shutterEventRef.current('tapTimer'), SECOND_TAP_MS);
    }
    setShutterPressed(step.state === 'pressed' || step.state === 'held');
    if (step.effect === 'photo') {
      haptic('capture');
      handleShutterPress();
    } else if (step.effect === 'startVideo') {
      startHeldRecording();
    } else if (step.effect === 'stopVideo' && recorderRef.current) {
      haptic('toggle');
      void stopRecording();
    }
    // stopVideo while the microphone is still opening: the clip starts and
    // keeps going, and the next tap on the shutter stops it.
  }
  function onShutterPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Keep the release even if the finger drifts off the button mid-hold.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable: up still fires on the button */ }
    shutterEvent('down');
    if (holdStateRef.current === 'pressed' && videoAllowed) {
      clearHoldTimer();
      holdTimerRef.current = window.setTimeout(() => shutterEventRef.current('timer'), HOLD_TO_RECORD_MS);
    }
  }
  useEffect(() => () => clearHoldTimer(), []);

  const handleCountdownComplete = useCallback(() => {
    if (mediaMode === 'video') {
      startRecording();
    } else {
      capturePhoto();
    }
  }, [mediaMode]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The escape hatch the countdown never had. Abandons the shot (and any
   *  half-finished strip) and returns to a live viewfinder. */
  const handleCountdownCancel = useCallback(() => {
    resetStrip();
    setPhase('camera');
  }, [resetStrip]);

  // ── Photo capture ─────────────────────────────────────────────────────
  async function capturePhoto() {
    setPhase('flash');
    const stage = stageRef.current;
    if (!stage) { setPhase('camera'); return; }
    try {
      await lightUp(false);
      let dataUrl: string;
      try {
        // Platform: also keep the camera layer apart from the Frame, so Touch
        // up grades the people and leaves the Frame's colours exactly as made.
        dataUrl = await stage.capturePhoto({ layers: source === 'db' });
      } finally {
        lightsOut();
      }
      // The shutter BUTTON already buzzes on press; this is the confirmation
      // that a frame actually landed — which is a different event entirely once
      // a timer or a strip puts seconds between the two.
      haptic('success');
      playCue('shutter');
      const layers = source === 'db' ? stage.takeCaptureLayers() : null;
      if (mediaModeRef.current === 'photo' && stripModeRef.current) { await advanceStrip(dataUrl); return; }
      touchUp.setLayers(layers);
      setCapturedDataUrl(dataUrl);
      capturedMediaTypeRef.current = 'image';
      capturedFunnelMediaRef.current = 'photo';
      if (source === 'db') track(...photoCaptured('photo'));
      setCapturedDurationMs(undefined);
      setTimeout(() => setPhase('review'), 180);
    } catch (e) {
      console.error('[Booth] capture failed', e);
      haptic('error');
      setPhase('camera');
      resetStrip();
      showBoothHint('Capture failed — try again');
    }
  }

  /**
   * Fold one captured panel into the strip, then either queue the next shot or
   * composite and hand the finished card to the normal review flow.
   */
  async function advanceStrip(dataUrl: string) {
    const shots = [...stripShotsRef.current, dataUrl];
    stripShotsRef.current = shots;
    setStripTaken(shots.length);

    const format = stripFormat(stripFormatRef.current);
    if (!stripComplete(shots.length, format.shots)) {
      // Back to a LIVE viewfinder between panels so the guest can see the pose
      // they are changing into, then auto-run the next countdown. A strip is
      // one decision, not three taps.
      setPhase('camera');
      stripTimerRef.current = window.setTimeout(() => {
        setCountdownFrom(STRIP_LEAD_SEC);
        setPhase('countdown');
      }, STRIP_GAP_MS);
      return;
    }

    try {
      const card = await composeStrip(shots, {
        width: CAPTURE_W,
        height: CAPTURE_H,
        background: '#05060B',
        accent: eventConfig.accentHexes[0] ?? '#E8C766',
        // The card's gradient ambience is painted from the event's own accent
        // palette — the flat black behind the panels read as unfinished.
        palette: eventConfig.accentHexes,
        // Each panel already carries the baked signature, but at panel scale it
        // is a smudge — the card-level line is the legible one, and it stays
        // entitlement-gated exactly like the per-photo watermark.
        footer: entitlements.watermark ? copy.eventName : undefined,
        cols: format.cols,
      });
      setCapturedDataUrl(card);
    } catch (e) {
      // Compositing failed (a browser that refuses a 2D context). NEVER lose
      // the shots the guest already posed for — post the last panel as an
      // ordinary photo instead of dropping the whole strip.
      console.error('[Booth] strip compose failed', e);
      showBoothHint('Couldn’t build the strip — keeping your last shot');
      setCapturedDataUrl(shots[shots.length - 1]);
    }
    capturedMediaTypeRef.current = 'image';
    capturedFunnelMediaRef.current = 'strip';
    if (source === 'db') track(...photoCaptured('strip'));
    setCapturedBlobRef(null);
    setCapturedDurationMs(undefined);
    resetStrip();
    setTimeout(() => setPhase('review'), 180);
  }

  // ── Video recording ───────────────────────────────────────────────────
  /** `?reclock=0|1`: force a clip's picture live / frame-locked (tester A/B). null = decide per clip. */
  function clipLockOverride(): boolean | null {
    try {
      const v = new URLSearchParams(window.location.search).get('reclock');
      return v === '1' ? true : v === '0' ? false : null;
    } catch {
      return null;
    }
  }

  function startRecording() {
    if (!recordingSupported()) {
      showBoothHint('Video recording isn’t supported in this browser');
      return;
    }
    const canvas = stageRef.current?.canvas;
    if (!canvas) return;
    if (micCheckPendingRef.current) return; // a second tap while the mic opens

    // A clip is only as good as its microphone. The track opened with the
    // camera can be missing (mic refused at entry), ended, or muted by the OS,
    // and any of those records a silent video. Open a fresh mic first; if that
    // fails too, say so instead of handing the guest a silent clip.
    const source = streamRef.current;
    if (source && !liveAudioTrack(source.getAudioTracks())) {
      micCheckPendingRef.current = true;
      void acquireMicTrack().then((track) => {
        micCheckPendingRef.current = false;
        if (track && streamRef.current === source) {
          for (const old of source.getAudioTracks()) { source.removeTrack(old); old.stop(); }
          source.addTrack(track); // the camera hook's teardown stops it with the rest
          adoptMic(track); // …or keeps it for the visit, so a camera switch mid-clip keeps the sound
        } else {
          track?.stop(); // the camera restarted meanwhile; its own stream decides
          if (!track) showBoothHint('Microphone is off, so this video will have no sound');
        }
        beginRecording(canvas);
      });
      return;
    }
    beginRecording(canvas);
  }

  function beginRecording(canvas: HTMLCanvasElement) {
    setPhase('camera');
    setRecording(true);
    void lightUp(true); // the clip starts at once; the light comes up with it
    publishRecordingMs(0);
    recordStartRef.current = performance.now();

    /** Any start/mid-recording failure: drop the recorder, reset the recording
     *  state and tell the guest — never a stuck red ring or silent truncation. */
    const failRecording = (rec: StreamRecorder, e: unknown) => {
      console.error('[Booth] recording failed', e);
      lightsOut();
      rec.dispose();
      if (recorderRef.current === rec) recorderRef.current = null;
      setRecording(false);
      publishRecordingMs(0);
      setPhase('camera');
      showBoothHint('Recording failed — try again');
    };

    try {
      // Sound: the lip-sync delayed microphone when it is running, else the raw
      // one (a suspended AudioContext would record silence, so it is never used).
      let audio: MediaStream | MediaStreamTrack | undefined = streamRef.current ?? undefined;
      let delayed = false;
      const sync = audioSyncRef.current;
      const mic = liveAudioTrack(streamRef.current?.getAudioTracks() ?? []);
      if (sync && mic) {
        sync.bind(mic); // the record tap may have opened a fresh microphone
        const track = sync.ready() ? sync.track : null;
        if (track) {
          audio = track;
          delayed = true;
        }
      }
      setClipLocked(clipLockOverride() ?? delayed);
      // A capped booth already draws at the camera's rate: record every drawn
      // frame instead of sampling the canvas on a second, drifting 30 Hz timer.
      const recStream = buildRecordStream(canvas, audio, boothFpsCap > 0 && boothFpsCap <= 30 ? null : 30);
      const rec = new StreamRecorder({
        maxMs: VIDEO_MAX_MS,
        videoBitsPerSecond: videoBitsPerSecondFor(entitlements.videoMaxSec),
        onTick: publishRecordingMs,
        onMaxReached: () => stopRecording(rec),
        onError: (e) => failRecording(rec, e),
      });
      recorderRef.current = rec;
      rec.start(recStream);
    } catch (e) {
      const rec = recorderRef.current;
      if (rec) {
        failRecording(rec, e);
      } else {
        console.error('[Booth] recording failed to start', e);
        lightsOut();
        setRecording(false);
        publishRecordingMs(0);
        showBoothHint('Recording failed — try again');
      }
    }
  }

  async function stopRecording(recOverride?: StreamRecorder) {
    const rec = recOverride ?? recorderRef.current;
    if (!rec) return;
    // Clip length is measured at the tap: stop() then spends a moment turning
    // the recording into a plain MP4 (lib/mp4Export.ts).
    const stoppedAt = performance.now();
    lightsOut();
    const blob = await rec.stop();
    rec.dispose();
    recorderRef.current = null;
    const clipMs = Math.max(0, Math.round(stoppedAt - recordStartRef.current));

    // A release a moment after the hold became a recording made 53 ms and
    // 0-byte clips that reached the wall as blank tiles: drop it and say why.
    if (source === 'db' && clipTooShort(blob.size, clipMs)) {
      track('clip_too_short', { duration_ms: clipMs, bytes: blob.size });
      setRecording(false);
      publishRecordingMs(0);
      setPhase('camera');
      showBoothHint(CLIP_TOO_SHORT_HINT);
      return;
    }

    const url = URL.createObjectURL(blob);
    recordVideoUrlRef.current = url;
    setCapturedDataUrl(url);
    setCapturedBlobRef(blob);
    setCapturedDurationMs(clipMs);
    capturedMediaTypeRef.current = 'video';
    capturedFunnelMediaRef.current = 'video';
    if (source === 'db') track(...photoCaptured('video', clipMs));
    setRecording(false);
    publishRecordingMs(0);
    setPhase('review');
  }

  // The camera is gone for good mid-clip (a switch that found no camera at
  // all): keep what was recorded instead of losing it with the picture.
  useEffect(() => {
    if (source === 'db' && error !== null && recorderRef.current) void stopRecording();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, source]);

  // Cleanup recorder on unmount
  useEffect(() => {
    return () => {
      recorderRef.current?.dispose();
      if (recordVideoUrlRef.current) URL.revokeObjectURL(recordVideoUrlRef.current);
    };
  }, []);

  // ── Send to wall ──────────────────────────────────────────────────────
  /** Set below: `handleTakeAnother` is declared after this. */
  const backToCameraRef = useRef<() => void>(() => {});
  /** The actual upload. `withChallenge=false` posts WITHOUT tagging the
   *  challenge (used by "post anyway" after a failed AI check → no points). */
  const doSubmit = useCallback(
    async (guestName: string, message: string, withChallenge: boolean, tagging?: PostTagging) => {
      if (!capturedDataUrl) return;
      lastSubmitRef.current = { guestName, message, withChallenge, tagging };
      const pinTo = toMap ? placeForSendRef.current.place : null;
      const inBackground = pinTo !== null || quickWall;
      if (!inBackground) setPhase('sending');
      const funnelMedia = capturedFunnelMediaRef.current;
      const sendStartedAt = performance.now();
      if (source === 'db') track(...postSendStarted(funnelMedia));

      const isVideo = capturedMediaTypeRef.current === 'video';
      const blob = isVideo
        ? (capturedBlobRef ?? dataUrlToBlob(capturedDataUrl))
        : dataUrlToBlob(capturedDataUrl);

      const expId = attachExp?.id ?? paintExp?.id ?? frameExp?.id ?? sceneExp?.id ?? (doorway ? `${SCENE_PREFIX}${doorway.id}` : undefined) ?? (effectId !== 'none' ? `builtin:shader:${effectId}` : undefined);
      const taggedChallenge = withChallenge ? selectedChallenge : null;

      const input: Omit<SubmitPostInput, 'blob'> = {
        mediaType: isVideo ? 'video' : 'image',
        durationMs: capturedDurationMs,
        message: message || undefined,
        guestName: guestName || undefined,
        experienceId: expId ?? null,
        challengeId: taggedChallenge?.id ?? null,
        // Report the TRUE buffer: a video is captureStream() of the preview
        // canvas (720x1280), not the 1080x1920 still buffer. Both are exactly
        // 9:16 so nothing laid out wrong, but the stored metadata was false.
        width: isVideo ? PREVIEW_W : CAPTURE_W,
        height: isVideo ? PREVIEW_H : CAPTURE_H,
        // Photo tags (platform review panel only; absent = none).
        ...(tagging ? { people: tagging.people, tags: tagging.tags } : {}),
        ...(photoAiOn ? { place: placeLine(placeForSendRef.current.place) } : {}),
      };

      /** What this device keeps of a post that is in. */
      const keep = (post: Post, deleteToken: string | undefined) => {
        savePhoto(eventId, {
          id: post.id,
          image_url: post.image_url,
          media_type: isVideo ? 'video' : 'image',
          message: message || undefined,
          createdAt: Date.now(),
          // This device's proof it made the post — the ONLY copy that ever leaves
          // the server (post_secrets, migration 035). Without it stored here the
          // guest keeps the photo but loses the ability to take it down, so it
          // rides the local record, never a posts field.
          deleteToken,
        });
      };

      if (inBackground) {
        // Hand the photo to the queue and give the camera back NOW.
        const shot: UnsentShot = {
          key: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          eventId,
          createdAt: Date.now(),
          isVideo,
          filename: `${eventConfig.copy.filePrefix}-${Date.now()}.${isVideo ? (blob.type.includes('mp4') ? 'mp4' : 'webm') : 'jpg'}`,
          media: funnelMedia,
          input,
          place: pinTo,
          placeKey: pinTo !== null ? placeForSendRef.current.keyOf(pinTo) : '',
          path: null,
          post: null,
        };
        // Kept on this phone until it has arrived, so a closed page loses nothing.
        void shotKeeper.keep(shot, blob);
        queueShot(shot, blob, { timeoutMs: sendTimeoutFor(blob), photoAi: () => photoAiRef.current });
        if (pinTo !== null) placeForSendRef.current.choose(pinTo);
        if (guestName) setGuestName(eventId, guestName);
        if (tagging) rememberTaggedNames(eventId, tagging.people);
        if (taggedChallenge) setSelectedChallenge(null);
        backToCameraRef.current();
        return;
      }

      // Bounded wait: a stalled upload resolves as a 'network' failure (the
      // honest SendFailed screen with Retry) instead of "Beaming…" forever.
      const { post, error, deleteToken, checking } = await withTimeout<SubmitPostResult>(
        submitPostDetailed(eventId, { ...input, blob }),
        sendTimeoutFor(blob),
        { post: null, error: 'network' },
      );

      if (!post) {
        // Honest failure: the capture stays in state — the guest can retry the
        // upload or save the file locally. Never a fake "Sent!".
        if (source === 'db') track(...postSendFailed(error ?? 'unknown', funnelMedia));
        setSendError(error);
        setPhase('sendFailed');
        return;
      }
      if (source === 'db') track(...postSent(funnelMedia, performance.now() - sendStartedAt, post.approved === false));

      // Pre-moderation events return the post with approved=false — the
      // success screen must say "sent for review", not promise the wall.
      setPendingApproval(post.approved === false);
      setSentPostId(post.id);
      setCheckingPost(waitsForCheck(checking, photoAi) ? { id: post.id, token: deleteToken ?? null } : null);

      keep(post, deleteToken);
      // Remember the name (so challenge mode doesn't re-ask) + mark the
      // challenge complete so it drops off this guest's list.
      if (guestName) setGuestName(eventId, guestName);
      if (tagging) rememberTaggedNames(eventId, tagging.people);
      if (taggedChallenge) {
        addCompletedChallenge(eventId, taggedChallenge.id);
        setSelectedChallenge(null); // done — don't re-tag the next shot
      }

      setPhase('success');
    },
    [capturedDataUrl, capturedBlobRef, capturedDurationMs, attachExp, frameExp, effectId, selectedChallenge, eventId, source, toMap, quickWall, eventConfig.copy.filePrefix, photoAi, photoAiOn],
  );

  const handleSend = useCallback(
    async (guestName: string, message: string, tagging?: PostTagging) => {
      if (!capturedDataUrl) return;
      const isVideo = capturedMediaTypeRef.current === 'video';

      // AI photo-check gate — only for photo captures on a challenge that
      // requires one. Fails OPEN (any error → the shot still posts): a booth
      // must never trap a guest on an AI hiccup.
      if (!isVideo && challengeNeedsCheck(selectedChallenge) && selectedChallenge) {
        pendingSendRef.current = { guestName, message, tagging };
        setPhase('checking');
        const part = await fileToImagePart(dataUrlToBlob(capturedDataUrl));
        // Bounded wait, same fail-OPEN contract as validateChallengePhoto: a
        // stalled check passes the shot through rather than spinning forever.
        const outcome = part
          ? await withTimeout(
              validateChallengePhoto(eventId, selectedChallenge.id, part),
              SEND_TIMEOUT_MS,
              { pass: true, reason: '' },
            )
          : { pass: true, reason: '' };
        // The check failed OPEN (AI/network error let the shot through) — the
        // guest never sees this; the operator does, in client_errors. Platform
        // events only (legacy coded events never reach the check anyway).
        if (source === 'db' && 'failedOpen' in outcome && outcome.failedOpen === true) {
          reportError(new Error('challenge_check_failed_open'), { challengeId: selectedChallenge.id, eventSlug: eventId });
        }
        if (!outcome.pass) {
          setCheckReason(outcome.reason);
          setPhase('checkFailed');
          return;
        }
      }
      await doSubmit(guestName, message, true, tagging);
    },
    [capturedDataUrl, selectedChallenge, eventId, doSubmit, source],
  );

  // Re-arm the scene's surprises for the next capture. `revealedIds` was only
  // ever cleared when the active experience OBJECT changed, and the booth never
  // unmounts between guests (the flow is phase state, not routing) — so a reveal
  // was one-shot per SESSION: guest #2 onward walked up to a booth already
  // showing the piece that was supposed to appear when they smiled.
  const rearmReveals = useCallback(() => {
    setRevealedIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);

  const handleRetake = useCallback(() => {
    resetTouchUp();
    // Revoke video object URL if present
    if (recordVideoUrlRef.current) {
      URL.revokeObjectURL(recordVideoUrlRef.current);
      recordVideoUrlRef.current = null;
    }
    setMoreOpen(false);
    setCapturedDataUrl(null);
    setCapturedBlobRef(null);
    setPhase('camera');
    rearmReveals();
  }, [rearmReveals, resetTouchUp]);

  const handleTakeAnother = useCallback(() => {
    resetTouchUp();
    setMoreOpen(false);
    if (recordVideoUrlRef.current) {
      URL.revokeObjectURL(recordVideoUrlRef.current);
      recordVideoUrlRef.current = null;
    }
    setCapturedDataUrl(null);
    setCapturedBlobRef(null);
    setPhase('camera');
    rearmReveals();
  }, [rearmReveals, resetTouchUp]);

  backToCameraRef.current = handleTakeAnother;

  // ── Outcome feedback ──────────────────────────────────────────────────
  // `haptic('success')`/`haptic('error')` existed in the library but nothing in
  // the booth ever fired them: the two moments a guest most needs confirming —
  // "it's on the wall" and "it didn't send" — were silent and buzz-free. One
  // effect on the phase, so every route into these states (first send, retry,
  // "post anyway" after a failed challenge check) is covered.
  useEffect(() => {
    if (phase === 'success') { haptic('success'); playCue('success'); }
    else if (phase === 'sendFailed') haptic('error');
  }, [phase]);

  // ── Live filter thumbnails ────────────────────────────────────────────
  // Point the shared 96px preview engine at the booth's video. It only runs
  // while orbs are actually on screen (they register themselves), the camera is
  // live and reduced motion is off — see filterThumbEngine for the cost budget.
  useEffect(() => {
    setThumbSource(videoRef.current, ready && phase === 'camera' && !uiHidden, isFront);
  }, [ready, phase, uiHidden, isFront, videoRef]);
  useEffect(() => () => { setThumbSource(null, false, true); }, []);

  // ── Viewfinder gestures ───────────────────────────────────────────────
  // The viewfinder had no gestures at all, which is below the baseline every
  // guest brings from Instagram/Snapchat. Swipe sideways to change the look,
  // double-tap to flip the camera. Attached to the STAGE box only, so the
  // control deck's own drag/scroll behaviour is untouched.
  const gestureStartRef = useRef<PointerSample | null>(null);
  const lastTapRef = useRef<PointerSample | null>(null);
  // Taken from the catalog rather than the deck sections, which are built
  // further down — the swipe must work whichever tab the deck happens to show.
  const filterOptions = useMemo(
    // Sky effects are not part of the swipe: they open the AR page.
    () => (source === 'db' ? lookStrip.map((i) => i.exp) : catalog)
      .filter((e) => e.kind === 'shader' && !!e.config?.shader?.shaderId && !isSkyShaderId(e.config.shader.shaderId)),
    [source, lookStrip, catalog],
  );
  const stepFilter = useCallback((dir: 'left' | 'right') => {
    if (filterOptions.length === 0) return;
    const cur = filterOptions.findIndex((e) => e.config?.shader?.shaderId === effectId);
    const next = cycleIndex(cur, filterOptions.length, dir);
    haptic('select');
    if (next < 0) selectEffect('none');
    else selectEffect(filterOptions[next].config!.shader!.shaderId, filterOptions[next]);
  }, [filterOptions, effectId, selectEffect]);

  /** Platform booths with their own camera keep the clip rolling through a front/back switch. */
  const canFlipInClip = source === 'db' && canFlip && arFrameId === null && worldSession === null && !micReopenForTest;
  const flipInClip = useCallback(() => {
    if (!canFlipInClip || flipping) return; // one switch at a time
    haptic('toggle');
    track('camera_flip_recording', { to: facingMode === 'user' ? 'environment' : 'user' });
    flipCameraSmooth();
  }, [canFlipInClip, flipping, facingMode, flipCameraSmooth]);

  const onStagePointerDown = useCallback((e: React.PointerEvent) => {
    if (phase !== 'camera' || arStage) return;
    // A second finger is a pinch (zoom), never half of a tap or a swipe.
    if (picture.onPointerDown(e)) { gestureStartRef.current = null; lastTapRef.current = null; return; }
    gestureStartRef.current = { x: e.clientX, y: e.clientY, t: performance.now() };
  }, [phase, arStage, picture.onPointerDown]);

  const onStagePointerUp = useCallback((e: React.PointerEvent) => {
    if (picture.onPointerEnd(e)) { gestureStartRef.current = null; return; }
    const start = gestureStartRef.current;
    gestureStartRef.current = null;
    if (!start || phase !== 'camera') return;
    const end: PointerSample = { x: e.clientX, y: e.clientY, t: performance.now() };
    const swipe = detectSwipe(start, end);
    if (swipe) {
      lastTapRef.current = null;   // a swipe is never half of a double-tap
      stepFilter(swipe);
      return;
    }
    // Not a swipe → a tap. Two quick ones in the same spot flip the camera.
    if (isDoubleTap(lastTapRef.current, end)) {
      lastTapRef.current = null;
      if (recording) flipInClip();
      else if (canFlip) { haptic('toggle'); flipOrLeave(); }
      return;
    }
    lastTapRef.current = end;
  }, [phase, stepFilter, canFlip, recording, flipOrLeave, flipInClip, picture.onPointerEnd]);

  // ── Orientation ───────────────────────────────────────────────────────
  // The stage is a fixed 9:16 box and the capture buffer is 1080x1920 by
  // construction, so a phone held sideways STILL produces a portrait photo —
  // a landscape "group shot" layout would silently crop the group it promised
  // to fit. Rather than lie about the frame, say so: a rotate prompt with an
  // honest reason and a "use it sideways" escape, so nobody is ever blocked.
  const [viewport, setViewport] = useState(() => ({
    w: typeof window === 'undefined' ? 0 : window.innerWidth,
    h: typeof window === 'undefined' ? 0 : window.innerHeight,
  }));
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  const cramped = isCrampedLandscape(viewport.w, viewport.h);
  const [rotateDismissed, setRotateDismissed] = useState(false);
  // Turning back to portrait re-arms the prompt, so a guest who dismissed it
  // once in a lift is not stuck with it silently off for the whole event.
  useEffect(() => { if (!cramped) setRotateDismissed(false); }, [cramped]);
  const showRotatePrompt = cramped && !rotateDismissed && started && !error;
  // A guest who chose "use it sideways" gets the frame UNOBSTRUCTED. In cramped
  // landscape the 9:16 stage is only ~220px wide, and the full deck sits right
  // on top of it. Collapse to the booth's existing chrome-hidden layout — the
  // shutter plus a "Controls" pill — which is tested code and still lets them
  // bring the deck back deliberately.
  useEffect(() => {
    if (cramped && rotateDismissed) setUiHidden(true);
  }, [cramped, rotateDismissed]);

  // ── Recording progress ring ───────────────────────────────────────────
  // Hoisted: this is a matchMedia() call, and it used to run on EVERY render of
  // the booth. It only feeds a tap-scale animation, so reading it once at mount
  // is the same answer for the life of the screen.
  const reducedMotionPref = useMemo(prefersReducedMotion, []);
  const ringCircumference = 2 * Math.PI * 28; // r=28 for a 60px button
  const holdRingCircumference = 2 * Math.PI * 41; // the platform shutter's record ring

  // ── Control deck ──────────────────────────────────────────────────────
  // Platform (db) events get the look strip + "More looks" sheet + compact
  // top bar; legacy/code events keep the category-tab deck, PickerDrawer and
  // the original top bar exactly as shipped.
  const lookDeckUi = source === 'db';
  const clearAllLooks = () => {
    setEffectId('none');
    setSparkles(false);
    handleSelectFrame(null);
    setAttachExp(null);
    setPaintExp(null);
    setSceneExp(null);
  };
  // Raised eyebrows walk the same row of Frames the guest sees, in
  // their own order (favourites, then most used).
  // Only while framing a shot: never under a countdown or over the review, never
  // on an AR page (another page load), never twice inside NEXT_FRAME_GAP_MS.
  useEffect(() => {
    goNextFrameRef.current = () => {
      const now = performance.now();
      if (phase !== 'camera' || arFrameId !== null || askName || askCoverNames || now - nextFrameAtRef.current < NEXT_FRAME_GAP_MS) return;
      // A Frame that has to ask for a name first is for a tap, not an eyebrow.
      const asks = (exp: Experience) => {
        const cover = coverTemplateOfId(exp.id);
        if (cover) return coverWantsGuestNames(coverSettings.find((c) => c.template === cover) ?? null) && !hasAskedCoverNames(eventId);
        return exp.config?.lettering?.token === 'guestName' && !guestName.trim() && !hasSkippedGuestName(eventId);
      };
      const next = nextFrame(lookStrip, frameExp?.id ?? null, (i) => asks(i.exp));
      if (next === null) return;
      nextFrameAtRef.current = now;
      haptic('select');
      handleSelectFrame(next.exp);
      // Have the one after ready, so the next raise swaps at once.
      const after = nextFrame(lookStrip, next.exp.id, (i) => asks(i.exp));
      for (const url of assetUrlsOf(after?.exp)) if (/\.(png|webp|jpe?g|avif)(\?|$)/i.test(url)) { const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url; }
    };
  });
  // What Beamy's intro shows: only what this booth really has (lib/boothIntro).
  const introCtx: IntroContext = useMemo(() => {
    const { looks, worldFrames } = introLooksFrom(catalog);
    const ctx: IntroContext = {
      eventName: copy.eventName,
      looks,
      worldFrames,
      video: videoAllowed,
      strip: true,
      canFlip,
      gestures: introGestures((eventConfig.powerUps ?? []).map((t) => t.id)),
      challenges: wallSettings.showChallenges !== false ? challenges.filter((c) => c.active).length : 0,
    };
    return gesturesFlag ? ctx : gesturelessIntro(ctx);
  }, [gesturesFlag, catalog, copy.eventName, videoAllowed, canFlip, eventConfig.powerUps, wallSettings.showChallenges, challenges]);
  // Memoized: a fresh object literal per render made this a new prop identity
  // on every single re-render of the booth, defeating any memo downstream.
  const deckSelection: DeckSelection = useMemo(() => ({
    effectId,
    frameId: frameExp?.id ?? null,
    attachmentId: attachExp?.id ?? null,
    paintId: paintExp?.id ?? null,
    sceneId: doorway ? `${SCENE_PREFIX}${doorway.id}` : sceneExp?.id ?? null,
  }), [effectId, frameExp, attachExp, paintExp, sceneExp, doorway]);
  // A shot reached the review screen: the Looks in it count as used, which is
  // what brings a guest's regulars to the front next time.
  const prevPhaseRef = useRef(phase);
  useEffect(() => {
    const from = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase !== 'review' || (from !== 'camera' && from !== 'flash')) return;
    guestLooks.countShot(activeLookIds(lookStrip, deckSelection));
    // Only the moment of arrival matters, with the Looks as they were then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  const [deckCategory, setDeckCategory] = useState<DeckCategory | null>(null);
  // Open on whatever is already applied (an /experience/:id link or the
  // event's default), else the first category — but only once the catalog has
  // actually arrived, and never overriding a tab the guest chose themselves.
  const deckCatSetRef = useRef(false);
  // Platform events wait for their own experiences AND for the route/default
  // pick to be applied (initialCategoryWhenReady) — otherwise an AI frame set
  // as the default was applied but its tab never shown. Legacy/code events
  // keep the original first-non-empty rule exactly.
  const expectedOpenId = effectiveOpeningLookId(wallSettings.defaultExperienceId, eventConfig.defaultExperienceId, routeExperienceId);
  useEffect(() => {
    if (deckCatSetRef.current) return;
    const next = source === 'db'
      ? initialCategoryWhenReady(deckSections, deckSelection, { loaded: experiencesLoaded, expectedId: expectedOpenId })
      : deckSections.length === 0 ? undefined : initialCategory(deckSections, deckSelection);
    if (next === undefined) return;
    setDeckCategory(next);
    deckCatSetRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckSections, deckSelection, experiencesLoaded, source]);
  /** A tab the guest picked is final — the first-paint choice never overrides it. */
  const chooseDeckCategory = useCallback((c: DeckCategory) => {
    deckCatSetRef.current = true;
    setDeckCategory(c);
  }, []);

  /* The shutter lives here, not in the deck: it owns capture, recording and
     the progress ring. Extracted so the deck and the chrome-hidden view render
     the SAME control rather than two copies that drift apart. */
  const shutterNode = (
    <div className="relative flex items-center justify-center">
      {source === 'db' ? (
        // Platform booths: the brand shutter (purple glass core, white ring,
        // soft brand-hued inner glow). TAP = photo, PRESS AND HOLD = video,
        // let go to stop, DOUBLE TAP = video until the next tap (lib/shutterHold). Coded legacy events keep their own
        // shutter and Photo / Video pill.
        <div className="relative">
          {recording && (
            <svg className="pointer-events-none absolute -left-[7px] -top-[7px] z-10 h-[calc(100%+14px)] w-[calc(100%+14px)] -rotate-90" viewBox="0 0 88 88" aria-hidden>
              <circle cx="44" cy="44" r="41" fill="none" stroke="rgba(239,68,68,0.25)" strokeWidth="4" />
              <RecordingClock subs={recordingMsSubsRef}>
                {(ms) => (
                  <circle
                    cx="44" cy="44" r="41" fill="none" stroke="#ef4444" strokeWidth="4" strokeLinecap="round"
                    strokeDasharray={holdRingCircumference}
                    strokeDashoffset={holdRingCircumference * (1 - Math.min(ms / VIDEO_MAX_MS, 1))}
                    style={{ transition: 'stroke-dashoffset 0.1s linear' }}
                  />
                )}
              </RecordingClock>
            </svg>
          )}
          <motion.button
            type="button"
            onPointerDown={onShutterPointerDown}
            onPointerUp={() => shutterEvent('up')}
            onPointerCancel={() => shutterEvent('cancel')}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              // Keyboards have no double tap to wait for: Enter / Space take a photo, or stop a clip.
              if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                e.preventDefault();
                if (recorderRef.current) { haptic('toggle'); void stopRecording(); }
                else { haptic('capture'); handleShutterPress(); }
              }
            }}
            animate={{ scale: recording ? 1.12 : shutterPressed && !reducedMotionPref ? 0.9 : 1 }}
            transition={{ type: 'spring', stiffness: 520, damping: 26 }}
            className="bw-shutter select-none"
            style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
            aria-label={recording
              ? 'Recording — let go, or tap, to stop'
              : videoAllowed ? 'Take photo. Press and hold, or double tap, to record a video' : 'Take photo'}
          >
            <ShutterFace />
            {recording && (
              <span aria-hidden className="absolute inset-0 z-10 flex items-center justify-center">
                <span className="h-7 w-7 rounded-lg bg-red-500 glow-soft" />
              </span>
            )}
          </motion.button>
          {recording && canFlipInClip && (
            <button
              type="button"
              // On the press, not the click: a second finger (the first one is
              // holding the shutter) never produces a click.
              onPointerDown={(e) => { if (e.pointerType !== 'mouse' || e.button === 0) flipInClip(); }}
              onClick={(e) => { if (e.detail === 0) flipInClip(); }}
              onContextMenu={(e) => e.preventDefault()}
              aria-label="Switch camera (front / back), the video keeps recording"
              title="Switch camera"
              className="pressable liquid-glass-raised absolute right-full top-1/2 mr-9 flex h-12 w-12 -translate-y-1/2 select-none items-center justify-center rounded-full text-brand-fg"
              // Inline: the glass class sets `position: relative` for its rim.
              style={{ position: 'absolute', touchAction: 'none', WebkitTouchCallout: 'none' }}
            >
              <SwitchCamera className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
      ) : mediaMode === 'photo' ? (
        <motion.button
          onClick={() => { haptic('capture'); handleShutterPress(); }}
          whileTap={reducedMotionPref ? undefined : { scale: 0.88 }}
          className="relative h-[74px] w-[74px] rounded-full bg-foil glow-accent flex items-center justify-center"
          style={{ boxShadow: '0 0 34px -6px rgba(var(--accent-rgb),0.85), inset 0 1px 0 rgba(255,255,255,0.4)' }}
          aria-label="Take photo"
        >
          <span className="absolute inset-2 rounded-full border-2 border-ivory/60" />
          <span className="h-5 w-5 rounded-full bg-ivory/85" />
        </motion.button>
      ) : recording ? (
        <div className="relative">
          <svg className="absolute inset-0 -rotate-90" width="74" height="74" viewBox="0 0 74 74">
            <circle cx="37" cy="37" r="28" fill="none" stroke="rgba(var(--accent-rgb),0.2)" strokeWidth="3" />
            <RecordingClock subs={recordingMsSubsRef}>
              {(ms) => (
                <circle
                  cx="37" cy="37" r="28" fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - Math.min(ms / VIDEO_MAX_MS, 1))}
                  style={{ transition: 'stroke-dashoffset 0.1s linear' }}
                />
              )}
            </RecordingClock>
          </svg>
          <button
            onClick={() => { haptic('toggle'); stopRecording(); }}
            className="pressable relative flex h-[74px] w-[74px] items-center justify-center rounded-full"
            aria-label="Stop recording"
          >
            <span className="h-8 w-8 rounded-lg bg-red-500 glow-soft" />
          </button>
        </div>
      ) : (
        <motion.button
          onClick={() => { haptic('capture'); handleShutterPress(); }}
          whileTap={reducedMotionPref ? undefined : { scale: 0.88 }}
          className="relative flex h-[74px] w-[74px] items-center justify-center rounded-full border-4 border-red-500"
          style={{ background: 'rgba(239,68,68,0.15)' }}
          aria-label="Start recording"
        >
          <span className="h-6 w-6 rounded-full bg-red-500" />
        </motion.button>
      )}
      {(mediaMode === 'video' || source === 'db') && recording && (
        <span className={source === 'db'
          ? 'pointer-events-none absolute left-full top-1/2 ml-9 -translate-y-1/2 whitespace-nowrap rounded-full bg-black/45 px-2 py-0.5 font-label text-[10px] uppercase tracking-wide text-white/85'
          : 'absolute -bottom-5 font-label text-[8px] uppercase tracking-wide text-brand-muted/60'}>
          <RecordingClock subs={recordingMsSubsRef}>
            {(ms) => <>{Math.ceil((VIDEO_MAX_MS - ms) / 1000)}s left</>}
          </RecordingClock>
        </span>
      )}
    </div>
  );

  // Mid-clip the controls outlive a camera switch: the finger may be holding
  // the shutter, and a button that unmounts never hears it let go.
  const controlsUp = ready || (recording && stageMounted);
  // The first-run camera hint is on screen only over a live camera; the first
  // tap anywhere (or a capture, in handleShutterPress) puts it away for good.
  const cameraHintShown = cameraHint && started && !error && ready && phase === 'camera' && !uiHidden;
  useEffect(() => {
    if (!cameraHintShown) return;
    const onTap = () => dismissCameraHint();
    window.addEventListener('pointerdown', onTap, { capture: true, once: true });
    return () => window.removeEventListener('pointerdown', onTap, { capture: true });
  }, [cameraHintShown, dismissCameraHint]);
  // ── Quiet gesture hints (lib/gestureHint.ts) ──────────────────────────
  // The card never opens by itself; it closes when the camera goes away.
  const coachable = coachKey !== '' && phase === 'camera' && ready;
  useEffect(() => { if (!coachable) setCoachOpen(false); }, [coachable]);
  const openCoach = useCallback(() => {
    for (const s of coachAll?.steps ?? []) knownGesturesRef.current.add(s.source);
    setCoachOpen(true);
  }, [coachAll]);
  /** Nothing else is talking to the guest over the live camera. */
  const hintsFree = started && !error && phase === 'camera' && ready && !uiHidden && !recording && !onboardingVisible
    && !placingFrame && !cameraHintShown && !coachOpen && !gestureToast && !boothHint && !faceHint && !askName && !askCoverNames;

  // Once per event per device: some Looks react, and this is the button to
  // look for. Beamy's intro says the same, so a guest who read that step
  // does not get it twice. Closing it counts; so does its own timer.
  const [gestureNoteOwed, setGestureNoteOwed] = useState(() => source === 'db' && !gestureNoteSeen(safeLocalStorage(), eventId));
  const gestureNote = gestureNoteOwed && hintsFree && gesturesOn && !worldMode && hasGestures(introCtx);
  const closeGestureNote = useCallback(() => {
    setGestureNoteOwed(false);
    markGestureNoteSeen(safeLocalStorage(), eventId);
  }, [eventId]);
  useEffect(() => {
    if (!gestureNote) return;
    const t = window.setTimeout(closeGestureNote, GESTURE_NOTE_MS);
    return () => window.clearTimeout(t);
  }, [gestureNote, closeGestureNote]);

  // The hand button glows when the guest picks a Look with gestures of its own.
  // Event-wide power-ups count once, or it would glow on every Look.
  const reactingIds = useMemo(() => (source !== 'db' || !gesturesOn ? '' : [
    ...[attachExp, frameExp, effectExp, paintExp]
      .flatMap((e) => (e && gestureCoachFor(collectTriggers([e]), { hands: GUEST_HAND_TRACKING }) ? [e.id] : [])),
    ...(eventPowerUps?.length ? ['event:powerUps'] : []),
  ].join('|')), [source, gesturesOn, attachExp, frameExp, effectExp, paintExp, eventPowerUps]);
  const glowedForRef = useRef<string[]>([]);
  const [gestureGlow, setGestureGlow] = useState(0);
  const railVisible = started && !onboardingVisible && phase === 'camera' && ready && !uiHidden && !placingFrame;
  useEffect(() => {
    if (!railVisible) { setGestureGlow(0); return; }
    const ids = reactingIds === '' ? [] : reactingIds.split('|');
    const fresh = bringsGestures(glowedForRef.current, ids);
    glowedForRef.current = ids;
    if (!fresh) { setGestureGlow(0); return; }
    setGestureGlow((n) => n + 1);
    const t = window.setTimeout(() => setGestureGlow(0), GESTURE_GLOW_MS);
    return () => window.clearTimeout(t);
  }, [railVisible, reactingIds]);

  // One line, then gone: "Smile big for a surprise". Once per gesture per visit,
  // and only for a Look the guest has stayed on.
  const [nudge, setNudge] = useState<GestureNudge | null>(null);
  // A character or an AR set makes its own entrance and its own hints coach it.
  const nudgeFree = hintsFree && !gestureNote && worldCharacter === null && worldSet === null;
  useEffect(() => {
    setNudge(null);
    const next = nudgeFree ? gestureNudge(coach, knownGesturesRef.current) : null;
    if (next === null) return;
    const show = window.setTimeout(() => {
      knownGesturesRef.current.add(next.source);
      setNudge(next);
    }, GESTURE_NUDGE_SETTLE_MS);
    const hide = window.setTimeout(() => setNudge(null), GESTURE_NUDGE_SETTLE_MS + GESTURE_NUDGE_MS);
    return () => { window.clearTimeout(show); window.clearTimeout(hide); };
  }, [coachKey, nudgeFree]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Render ─────────────────────────────────────────────────────────────
  return (
    <div
      data-booth=""
      className={platformBooth
        // `fixed inset-0` tracks iOS's DYNAMIC viewport (toolbars in or out),
        // where the AppShell's 100vh is the large one; pan-only touch-action
        // kills pinch/double-tap zoom in every engine that honours it, with
        // useViewportLock's listeners covering iOS Safari.
        ? 'fixed inset-0 flex flex-col overflow-hidden overscroll-none app-bg select-none [touch-action:pan-x_pan-y] [-webkit-tap-highlight-color:transparent]'
        : 'absolute inset-0 flex flex-col overflow-hidden app-bg select-none'}
    >
      <EventBackground density={44} sparkle={0.7} />
      {/* Tester-only (?faceEngine= / ?trackdebug); renders nothing otherwise. */}
      <TrackingReadout />
      {/* Tester-only (?perf, platform booths): the performance test inside the real booth. */}
      {platformBooth && typeof window !== 'undefined' && perfPanelEnabled(window.location.search) && (
        <Suspense fallback={null}><PerfPanel /></Suspense>
      )}
      {/* Tester-only (?lightdebug): live sliders for the 3D props' light. */}
      <LightingTuner presetId={boothLighting} />

      {/* ── Welcome gate ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {!started && !error && (
          <Welcome key="welcome" onStart={() => setStarted(true)} />
        )}
      </AnimatePresence>

      {/* ── First-launch onboarding ────────────────────────────────────── */}
      <AnimatePresence>
        {/* A camera error wins over the tutorial (it sits above the error
            screen): a guest who denied the camera hears that first. */}
        {shouldShowOnboarding({ started, onboardingVisible, cameraError: error }) && (
          <Onboarding
            key="onboarding"
            withChallengesStep={wallSettings.showChallenges !== false && challenges.some((c) => c.active)}
            intro={source === 'db' ? { ctx: introCtx, cfg: introCfg } : undefined}
            onDismiss={(sawGestures) => {
              if (source === 'db') {
                if (sawGestures) closeGestureNote();
                markIntroSeen(safeLocalStorage(), eventId);
                // The intro taught everything the one-line tip says.
                markCameraHintSeen(safeLocalStorage());
              } else dismissOnboarding();
              setOnboardingVisible(false);
            }}
          />
        )}
      </AnimatePresence>

      {/* ── Error screen ──────────────────────────────────────────────── */}
      {error && <CameraErrorScreen error={error} needsTap={needsTap} onRetry={retry} />}

      {/* ── Camera starting ───────────────────────────────────────────── */}
      {/* Platform: only before the FIRST picture. A flip or a re-open holds the
          last picture (softened, below) the way a phone's camera does, instead
          of covering the booth with "Warming up" every time; if the camera is
          still not back after 8 s the honest wait screen returns. */}
      {cameraWanted && !error && !ready && (!(platformBooth && hadPicture) || cameraSlow) && (
        <div className="absolute inset-0 z-10 flex items-center justify-center px-8">
          <div className="flex w-full max-w-xs flex-col items-center gap-4 animate-rise-in">
            {/* Platform events: Beamy warms up the booth in the event's
                colours (CSS only, gone the moment the camera is ready).
                Coded events keep the spinner exactly as shipped. */}
            {platformBooth ? (
              <BoothWarmup magic={themeMagic(eventConfig.theme, eventConfig.accentHexes)} slow={cameraSlow} />
            ) : (
              <>
                <div className="relative h-12 w-12">
                  <div className="absolute inset-0 rounded-full border border-gold-400/30 animate-pulse-glow" />
                  <div className="absolute inset-1 animate-spin rounded-full border-2 border-white/10 border-t-[color:var(--color-accent)]" />
                </div>
                <p className="font-label uppercase tracking-luxe text-[10px] text-champagne/40">
                  {cameraSlow ? 'Still trying to reach your camera…' : 'Starting camera…'}
                </p>
              </>
            )}
            {/* After ~8 s this is no longer a wait, it's a hang (some webviews
                never resolve getUserMedia) — offer the CameraError screen's
                ways-out so the guest is never stuck behind a spinner. */}
            {cameraSlow && (
              <div className="flex w-full flex-col items-stretch gap-2 animate-rise-in">
                <Link
                  to={`${basePath}/upload`}
                  className="glass min-h-11 rounded-xl flex items-center justify-center gap-2 font-label uppercase tracking-luxe text-[11px] text-champagne/80"
                >
                  <Upload className="w-4 h-4" />
                  Upload a photo instead
                </Link>
                <Link
                  to={`${basePath}/wall`}
                  className="glass min-h-11 rounded-xl flex items-center justify-center gap-2 font-label uppercase tracking-luxe text-[11px] text-champagne/80"
                >
                  <Images className="w-4 h-4" />
                  See the wall
                </Link>
                {boothSlug !== null && (
                  <ReportIssueButton
                    label="Report a problem"
                    iconSize={14}
                    prefill={{
                      source: 'guest_booth',
                      eventSlug: boothSlug,
                      subject: 'Camera never starts in the booth',
                      diagnostics: { cameraState: 'starting-timeout' },
                    }}
                    className="pressable min-h-11 rounded-xl flex items-center justify-center gap-2 font-label uppercase tracking-luxe text-[10px] text-champagne/50 hover:text-ivory transition-colors"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Camera stage + chrome (flex column; the FULL 9:16 frame shows) ── */}
      {!error && (
        <div className="relative z-0 flex-1 flex flex-col min-h-0">
          {/* Floating chrome — the old header was a wrapping row of five
              labelled pills above the viewfinder, which on a phone took two
              rows and hid the top of the very frame the guest was choosing.
              It now floats OVER the stage, camera-app style. */}
          {/* Platform full screen: nothing up here but the running clock of a clip. */}
          {phase === 'camera' && controlsUp && !placingFrame && (!lookDeckUi || !uiHidden || recording) && (
            <RecordingClock subs={recordingMsSubsRef}>
              {(ms) => (
                <BoothTopBar
                  basePath={basePath}
                  uiHidden={uiHidden}
                  onToggleUi={() => setUiHidden((h) => !h)}
                  recording={recording}
                  recordingMs={ms}
                  // Platform booths switch cameras from the shutter row (beside
                  // hide controls); the legacy bar keeps its circle.
                  canFlip={canFlip && !lookDeckUi}
                  onFlip={() => { if (!recording) flipOrLeave(); }}
                  licencesHref={arFrameId !== null && worldSession !== null ? '/licences' : undefined}
                  flash={flashKind ? { mode: flashMode, onCycle: cycleFlash } : undefined}
                  // Map events: back leads to the map the guest came from.
                  mapTo={source === 'db' && eventConfig.mapEnabled ? mapHref(eventId, eventConfig.mapWall) : undefined}
                  hideWall={eventConfig.mapOnly === true}
                  compact={lookDeckUi ? {
                    columns: topColumns,
                    backTo: eventConfig.mapEnabled ? mapHref(eventId, eventConfig.mapWall) : `${basePath}/welcome`,
                    backLabel: eventConfig.mapEnabled ? 'Back to the map' : undefined,
                    // The timer moves up here on platform booths, camera-app
                    // style, so the shutter row has room for "More looks".
                    extra: mediaMode === 'photo' && !recording ? (
                      <TimerControl
                        className="relative"
                        variant="circle"
                        placement="down"
                        timerSec={timerSec}
                        onTimerSec={(t) => setTimerSec(t)}
                        timerOptions={TIMER_OPTIONS}
                      />
                    ) : undefined,
                  } : undefined}
                  leading={
                    <>
                      {!lookDeckUi && <Emblem size={30} className="shrink-0 drop-shadow-[0_0_10px_rgba(var(--accent-rgb),0.35)]" />}
                      {wallSettings.showChallenges && !recording && (
                        <ChallengeSelector selectedChallenge={selectedChallenge} onSelect={setSelectedChallenge} round={lookDeckUi && topColumns} />
                      )}
                    </>
                  }
                />
              )}
            </RecordingClock>
          )}
          {lookDeckUi && phase === 'camera' && ready && (
            <GestureToast toast={gestureToast} onDone={clearGestureToast} />
          )}

          {/* Stage — a TRUE 9:16 box, letterboxed inside whatever space is left.
              It previously claimed to be letterboxed while being `h-full` +
              `aspect-[9/16]` + `max-w-full`, which is not a 9:16 box: CSS
              `aspect-ratio` only derives the axis that is MISSING, and `h-full`
              made the height definite, so clamping the width never gave the
              height back. On a 390x844 phone the box came out ~390x750 = 0.52
              against the 720x1280 (0.5625) canvas, and `object-cover` ate ~16px
              off each side — the guest framed their shot against a frame whose
              edges only reappeared at review. Same bug and same fix as the
              studio stage (src/lib/studio/stageLayout.ts, StudioStage.tsx).
              `height` is the min of the space available and the height this
              width can support, so the ratio survives a width-bound layout. The
              Tailwind classes stay as the fallback: a browser without container
              units drops the inline `height` and lands on today's behaviour
              rather than a collapsed (zero-height) stage. */}
          <div
            ref={stageAreaRef}
            // Platform phones: the 9:16 stage runs edge to edge from the top of
            // the screen (camera-app style) and the space left over gathers at
            // the bottom, under the deck, instead of two dead bands top and
            // bottom. From `sm` up it is centred and inset as before.
            // Clip, not hidden: the stage is wider than a tall phone, and a
            // hidden box still scrolls sideways (for good) when a button in it
            // takes focus.
            className={platformBooth
              ? 'flex-1 relative min-h-0 flex items-center justify-center overflow-hidden supports-[overflow:clip]:overflow-clip'
              : 'flex-1 relative min-h-0 flex items-center justify-center px-2 pb-1'}
            style={platformBooth ? {
              containerType: 'size',
              marginBottom: stageFull ? 0 : deckH,
            } : { containerType: 'size' }}
          >
            {/* The camera past the photo's edges, so the viewport has no dead bands. */}
            {platformBooth && stageMounted && (
              <canvas
                ref={surroundCanvasRef}
                aria-hidden
                data-booth-surround
                className="pointer-events-none absolute inset-0 block h-full w-full"
                style={{ filter: flipping ? 'blur(16px) brightness(0.8)' : 'none', transition: 'filter 200ms ease-out' }}
              />
            )}
            <div
              ref={stageBoxRef}
              className={platformBooth
                ? `relative shrink-0 overflow-hidden bg-noir-900 ${pictureOn ? 'touch-none' : 'touch-pan-y'} ${stageCovers ? '' : 'h-full aspect-[9/16] max-w-full'}`
                : 'relative h-full aspect-[9/16] max-w-full rounded-[1.4rem] overflow-hidden ring-1 ring-gold-700/25 shadow-[0_10px_50px_rgba(0,0,0,0.6)] bg-noir-900 touch-pan-y'}
              style={
                platformBooth && fillStage !== null
                  ? {
                      width: fillStage.w,
                      height: fillStage.h,
                      ['--stage-bleed-x' as string]: `${fillStage.bx}px`,
                      ['--stage-bleed-y' as string]: `${fillStage.by}px`,
                      // The buttons are down the sides, so hints start right under the top edge, between them.
                      ...(!stageFull && topColumns ? {
                        ['--stage-chips-top' as string]: 'calc(env(safe-area-inset-top, 0px) + 0.6rem)',
                        ['--stage-chips-x' as string]: `${Math.max(0, 60 - fillStage.gutter)}px`,
                      } : {}),
                    } as CSSProperties
                  : HAS_CONTAINER_UNITS || fallbackStage === null
                    ? { height: 'min(100cqh, calc(100cqw * 16 / 9))' }
                    : { width: fallbackStage.w, height: fallbackStage.h }
              }
              // Swipe sideways = next/previous filter; double-tap = flip camera.
              // Scoped to the stage box, so the control deck below keeps its own
              // horizontal scroll and drag behaviour untouched.
              onPointerDown={onStagePointerDown}
              onPointerUp={onStagePointerUp}
              onPointerMove={pictureOn ? picture.onPointerMove : undefined}
              onPointerCancel={(e) => { picture.onPointerEnd(e); gestureStartRef.current = null; }}
            >
              <video
                id="booth-video"
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none"
                style={{ transform: isFront ? 'scaleX(-1)' : 'none' }}
              />
              {stageMounted && (
                // role="img" on this wrapper (NOT the stage box, whose hint
                // pills must stay readable to AT; NOT StageCanvas internals):
                // gives the otherwise-silent live canvas an accessible name.
                <div
                  className="absolute inset-0"
                  role="img"
                  aria-label="Live camera preview with your selected frame and effects"
                  // During a flip the held picture softens and eases forward
                  // from the tap until the other camera's first frames:
                  // display only, photos and clips never see it. (The stage
                  // box clips the scaled edge.)
                  style={platformBooth ? {
                    filter: flipping ? 'blur(16px) brightness(0.8)' : 'none',
                    transform: flipping ? 'scale(1.06)' : 'none',
                    transition: flipping
                      ? 'filter 140ms ease-out, transform 220ms ease-out'
                      : 'filter 260ms ease-out, transform 320ms cubic-bezier(0.22, 1, 0.36, 1)',
                  } : undefined}
                >
                <StageCanvas
                  ref={stageRef}
                  videoRef={videoRef}
                  effectId={stageShaderId(effectId)}
                  sparkles={sparkles}
                  realSparkles={source === 'db'}
                  mirror={isFront}
                  overlayUrl={worldLayer || stageOverlays ? null : (is2DOverlay ? frameArt : null)}
                  overlayTransform={overlayTransform}
                  overlayOpacity={frameExp?.config?.opacity}
                  overlays={worldLayer ? null : stageOverlays}
                  introKey={introKey}
                  adjustRef={pictureOn ? picture.adjustRef : null}
                  surroundRef={platformBooth ? surroundRef : null}
                  // powerFxActive (db-only): a frame/filter-only scene's beam
                  // renders in that same canvas, so it must reach photos too.
                  threeCanvasId={worldLayer ? 'booth-world-layer' : (is3D || powerFxActive ? 'booth-3d-layer' : null)}
                  // Draw the frame the pose came from (resolver decides: never
                  // legacy; on for 8th Wall poses). Photos use it too. A clip
                  // keeps it when its sound is delayed to match (clipLocked):
                  // the locked frame trails the camera by ~2 tracker samples,
                  // so with live sound the lips would move after the words.
                  // Otherwise a clip shows the live camera and props ride the
                  // filtered pose.
                  frameLock={!worldMode && is3D && source === 'db' && (!recording || clipLocked)}
                  pictureClock={source === 'db'}
                  softHold={flipping && recording}
                  maxFps={boothFpsCap}
                  active={true}
                  watermark={entitlements.watermark}
                  effectsCanvas={triggerFxCanvas}
                  lettering={worldLayer ? null : stageLettering}
                  frameSource={arStage && worldSession ? worldFrameSource : null}
                  backdrop={activeScene !== null ? sceneStage : null}
                  // The recorded clip IS this canvas (captureStream below), and
                  // the preview pass skips the signature — so every video used
                  // to ship unsigned while every photo shipped signed. On only
                  // while recording, so the viewfinder stays clean otherwise.
                  burnSignature={recording}
                />
                </div>
              )}
              <div ref={feedContainerRef} className="absolute inset-0">
                {/* Mounted for a 3D attach scene AND for any scene whose
                    triggers carry a beam action (a frame-only scene can still
                    blast) — the beam renders in this canvas so StageCanvas
                    composites it into the photo and the recording for free. */}
                {!worldMode && ((is3D && anchorConfig) || powerFxActive) && (
                  <HeadScaleOverlay3D
                    base={studioCfg.headScale}
                    subRef={headScaleSubRef}
                    assetUrl={is3D && anchorConfig ? pieceExp!.asset_url : null}
                    proceduralId={is3D && anchorConfig ? pieceExp!.config?.procedural : null}
                    anchor={anchorConfig ?? POWERFX_ONLY_ANCHOR}
                    videoId="booth-video"
                    mirror={isFront}
                    occlude={is3D && source === 'db' && attachExp?.config?.occlusion !== false}
                    onFaceVisible={is3D && anchorConfig ? setFaceVisible : undefined}
                    onHandVisible={is3D && anchorConfig ? setHandVisible : undefined}
                    pieces={is3D && anchorConfig ? overlayPieces : null}
                    reveal={reveal}
                    lightingPreset={boothLighting}
                    onAssetReady={markAssetLoaded}
                    onAssetError={handleAssetError}
                    powerFx={powerFxActive}
                    paintReacts={gesturesOn}
                    // StageCanvas composites this canvas exactly when is3D
                    // (threeCanvasId above): hide the live copy so 3D is drawn once.
                    // PLATFORM only: legacy surfaces (the engine resolver's own
                    // isLegacyFaceSurface) keep the live copy on screen, as shipped.
                    composited={(is3D || powerFxActive) && !isLegacyFaceSurface(source !== 'db')}
                    // Group selfies: head pieces on every face 8th Wall tracks.
                    // PLATFORM only, like `composited` (and a no-op outside 8th Wall).
                    multiFace={is3D && !isLegacyFaceSurface(source !== 'db')}
                    maxFps={boothFpsCap}
                    // A prop switch shows nothing until the new prop is
                    // loaded, never the old one at the new spot. PLATFORM only.
                    hideStaleModels={!isLegacyFaceSurface(source !== 'db')}
                  />
                )}
              </div>
              <Suspense fallback={null}>
              {/* Up through the countdown and the flash too: it has to be in the photo. */}
              {worldMode && (phase === 'camera' || phase === 'countdown' || phase === 'flash') && (
                <WorldStage
                  frameUrl={worldFrameUrl ?? ''}
                  portal={doorway}
                  cover={worldCover}
                  character={worldCharacter}
                  arSet={worldSet}
                  guestName={guestName}
                  thumb={attachExp?.thumbnail_url}
                  posing={phase !== 'camera'}
                  spotRef={worldSpotRef}
                  frameName={attachExp?.name.replace(/ 3D$/, '') ?? 'This frame'}
                  accent={eventConfig.accentHexes?.[0] ?? '#d4af37'}
                  title={copy.fullName || copy.eventName}
                  accentHexes={eventConfig.accentHexes}
                  videoRef={videoRef}
                  maxFps={boothFpsCap}
                  recording={recording}
                  onExit={leaveWorld}
                  engine={worldSession}
                  resumePlacing={arTapped}
                  onPlacingChange={setWorldPlacing}
                  onStartTap={() => {
                    // Synchronous, inside the tap: 8th Wall opens the camera
                    // and asks for motion access now (iOS needs the gesture).
                    // The camera hook then picks up the same stream.
                    if (worldSession && arHostRef.current) {
                      worldSession.start(arHostRef.current).catch(() => { /* acquire handles it */ });
                    }
                    setArTapped(true);
                  }}
                />
              )}
              {decorMode && decorRequest !== null && phase === 'camera' && (
                <DecorStage
                  request={decorRequest}
                  stamps={decorStampList}
                  palette={decorColors}
                  accent={eventConfig.accentHexes?.[0] ?? '#d4af37'}
                  videoRef={videoRef}
                  maxFps={boothFpsCap}
                  recording={recording}
                  onExit={leaveWorld}
                  engine={worldSession}
                  resumePlacing={arTapped}
                  onStartTap={() => {
                    // Synchronous, inside the tap (the same start as a standing Frame's).
                    if (worldSession && arHostRef.current) {
                      worldSession.start(arHostRef.current).catch(() => { /* acquire handles it */ });
                    }
                    setArTapped(true);
                  }}
                />
              )}
              {skyOn && !worldMode && !decorMode && worldSession !== null && phase === 'camera' && skyEffect(skyIdOfShader(effectId)) !== null && (
                <SkyStage
                  effect={skyEffect(skyIdOfShader(effectId))!}
                  engine={worldSession}
                  started={arTapped}
                  recording={recording}
                  onExit={leaveWorld}
                  onStartTap={() => {
                    // Synchronous, inside the tap (the same start as a standing Frame's).
                    if (arHostRef.current) worldSession.start(arHostRef.current).catch(() => { /* acquire handles it */ });
                    setArTapped(true);
                  }}
                />
              )}
              </Suspense>
              {/* 8th Wall's run canvas and its 1 px video live here, unseen. */}
              {arFrameId !== null && (
                <div ref={arHostRef} className="absolute left-0 top-0 h-px w-px overflow-hidden opacity-0 pointer-events-none" aria-hidden />
              )}
              {/* Face-trigger particles. This canvas is the SOURCE: it is passed
                  to StageCanvas.effectsCanvas (:1081) and composited into the
                  same canvas that produces the preview, the JPEG and the recorded
                  video. It must stay MOUNTED and rendering, but it must not also
                  be drawn on top — it was, so every burst was drawn twice on
                  screen and the live preview came out brighter than the photo the
                  guest keeps. `opacity-0` rather than `hidden` because the
                  component hardcodes `display: block`. */}
              {hasTriggers && <TriggerEffects ref={triggerFxRef} styles={fxStyles} palette={fxColors} mouth={fxMouth} className="absolute inset-0 w-full h-full pointer-events-none opacity-0" />}
              <div
                className="absolute top-4 inset-x-0 z-30 flex flex-col items-center gap-2 pointer-events-none"
                // The platform stage now starts at the top of the screen, so
                // the hints clear the floating top bar (safe area + 44px row).
                style={platformBooth ? {
                  top: 'var(--stage-chips-top, calc(var(--stage-bleed-y, 0px) + env(safe-area-inset-top, 0px) + 4.25rem))',
                  left: 'var(--stage-chips-x, var(--stage-bleed-x, 0px))',
                  right: 'var(--stage-chips-x, var(--stage-bleed-x, 0px))',
                } : undefined}
              >
                {/* One-tap sends: where the last photos got to. */}
                {(toMap || quickWall) && <PinTray eventId={eventId} mapWall={eventConfig.mapWall ?? null} wallHref={`${basePath}/wall`} visible={phase === 'camera' && ready && !recording} />}
                {/* A name-wearing prop is on: say whose name it shows, and let
                    the guest set or change it at any time (the one-time prompt
                    is easy to miss, and skipping it used to be final). */}
                {coverWantsNames && phase === 'camera' && !uiHidden && !askCoverNames && (
                  <button
                    type="button"
                    onClick={() => setAskCoverNames(true)}
                    className="pressable liquid-glass-raised pointer-events-auto flex min-h-11 items-center gap-2 px-4 py-2 rounded-full"
                  >
                    <Pencil className="w-4 h-4 text-gold-300" aria-hidden />
                    <span className="font-sans text-[13px] text-ivory">
                      {coverNames.length > 0 ? `On the cover: ${joinNames(coverNames)}` : 'Tap to put your names on the cover'}
                    </span>
                  </button>
                )}
                {(propWantsName || frameWantsName) && phase === 'camera' && !uiHidden && !askName && (
                  <button
                    type="button"
                    onClick={() => { setNameDraft(propWantsInitials && !frameWantsName ? crestInitials : guestName); setAskName(true); }}
                    className="pressable liquid-glass-raised pointer-events-auto flex min-h-11 items-center gap-2 px-4 py-2 rounded-full"
                  >
                    <Pencil className="w-4 h-4 text-gold-300" aria-hidden />
                    <span className="font-sans text-[13px] text-ivory">
                      {frameWantsName
                        ? (guestName.trim() ? `Name on your frame: ${guestName.trim()}` : 'Tap to put your name on the frame')
                        : propWantsInitials
                          ? (crestInitials ? `Initials on your mask: ${crestInitials}` : 'Tap to add your initials')
                          : guestName.trim() ? `Name on your cap: ${guestName.trim()}` : 'Tap to put your name on it'}
                    </span>
                  </button>
                )}
                {/* First-run hint (platform only — replaces the five-slide intro). */}
                <AnimatePresence>
                  {cameraHintShown && (
                    <motion.div
                      key="camera-hint"
                      role="status"
                      initial={{ opacity: 0, y: reducedMotionPref ? 0 : -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: reducedMotionPref ? 0 : -8 }}
                      transition={{ duration: 0.25 }}
                      className="pointer-events-auto mx-3 flex max-w-[22rem] items-center gap-1 rounded-2xl glass-strong border border-gold-400/25 py-1 pl-4 pr-1"
                    >
                      <span className="font-sans text-[13px] leading-snug text-ivory">{eventConfig.mapOnly ? CAMERA_HINT_COPY_MAP : CAMERA_HINT_COPY}</span>
                      <button
                        type="button"
                        onClick={dismissCameraHint}
                        aria-label="Dismiss tip"
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-champagne/80 hover:text-ivory"
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
                {/* Photo strip — which panel we're on, between shots. Without
                    this the camera silently reappears for a second and a half
                    and the guest cannot tell whether the strip is still going. */}
                <AnimatePresence>
                  {stripMode && mediaMode === 'photo' && stripTaken > 0 && phase === 'camera' && (
                    <motion.div
                      key="strip-progress"
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25 }}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-full glass-strong border border-gold-400/25"
                    >
                      <span className="flex gap-1">
                        {Array.from({ length: stripCount }, (_, i) => (
                          <span
                            key={i}
                            className="h-1.5 w-4 rounded-full"
                            style={{
                              background: i < stripTaken
                                ? 'var(--color-accent)'
                                : 'rgba(255,255,255,0.22)',
                            }}
                          />
                        ))}
                      </span>
                      <span className="font-label text-[10px] uppercase tracking-wide text-champagne/80">
                        {stripProgressLabel(stripTaken, stripCount)} — strike a new pose
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
                <AnimatePresence>
                  {boothHint && (
                    <motion.div
                      key="booth-hint"
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25 }}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-full glass-strong border border-gold-400/25"
                    >
                      <AlertCircle className="w-4 h-4 text-gold-300" />
                      <span className="font-label text-[10px] uppercase tracking-wide text-champagne/80">
                        {boothHint}
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
                {source === 'db' && <GestureHints note={gestureNote} onCloseNote={closeGestureNote} nudge={nudge} onOpen={openCoach} />}
                {source === 'db' && (
                  <LookLoadingPill exp={phase === 'camera' && ready && pieceExp !== null && lookLoadingIds.has(pieceExp.id) ? pieceExp : null} />
                )}
                <AnimatePresence>
                  {faceHint && (
                    <motion.div
                      key="face-hint"
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25 }}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-full glass-strong border border-gold-400/25"
                    >
                      {handOnly3D ? (
                        <Hand className="w-4 h-4 text-gold-300 animate-pulse" />
                      ) : (
                        <ScanFace className="w-4 h-4 text-gold-300 animate-pulse" />
                      )}
                      <span className="font-label text-[10px] uppercase tracking-wide text-champagne/80">
                        {handOnly3D ? 'Show your hand to the camera' : 'Center your face in the frame'}
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ background: 'radial-gradient(120% 90% at 50% 38%, transparent 58%, rgba(0,0,0,0.4) 100%)' }}
              />
              {/* Animated Looks: the "Try this" card (from the hand button), and a
                  side rail with Replay (restarts the Frame's entrance — tap it
                  as you start a clip and the clip opens on it) and a chip that
                  brings the card back. DOM only, never in a capture. */}
              {phase === 'camera' && ready && (
                <GestureCoach
                  coach={gesturesOn ? coach : coachAll}
                  open={coachOpen && !placingFrame}
                  onClose={closeCoach}
                  gestures={gestureButton ? { on: gesturesOn, onToggle: toggleGestures } : undefined}
                />
              )}
              {/* The zoom in large while two fingers are on the picture. */}
              {picture.pinching && phase === 'camera' && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center" aria-hidden>
                  <span className="rounded-full bg-black/45 px-5 py-2 font-sans text-[22px] font-semibold tabular-nums text-white">
                    {zoomLabel(picture.zoom)}
                  </span>
                </div>
              )}
              {activeScene !== null && phase === 'camera' && ready && !uiHidden && (
                <ScenePanel
                  stage={sceneStage}
                  onFailed={() => { setSceneExp(null); showBoothHint(SCENE_FAILED_HINT); }}
                />
              )}
              {/* The viewport is wider than the photo: two hairlines show what is kept. */}
              {platformBooth && !stageFull && (fillStage?.gutter ?? 0) > 1 && (
                <div aria-hidden className="pointer-events-none absolute inset-0 border-x border-white/20" data-photo-edges />
              )}
              {/* Reveal moment — transient DOM sibling only, never sampled by
                  StageCanvas.drawFrame (which only reads the video/shader/
                  three-canvas/overlay-image sources), so it cannot affect
                  capturePhoto's pixels either way. Unmounts completely via
                  AnimatePresence once `reveal` flips back to false. */}
              <AnimatePresence>
                {reveal && <RevealShimmer key="reveal-shimmer" />}
              </AnimatePresence>
            </div>
              {/* The side rail. Beside the stage, not in it: it uses the room
                  next to the picture, so it covers as little Frame as it can. */}
              {phase === 'camera' && ready && !uiHidden && !placingFrame && (pictureOn || frameHasIntro || (gestureButton && !coachOpen)) && (
                <div
                  className="absolute z-20 flex -translate-y-1/2 flex-col gap-2.5"
                  // Midway between the column of top buttons (3 x 44px + gaps) and the controls.
                  style={{
                    right: fillStage?.rail ?? 12,
                    top: topColumns ? 'calc(50% + env(safe-area-inset-top, 0px) / 2 + 5rem)' : '50%',
                  }}
                  data-booth-rail
                  // Taps here are not stage taps (a double tap on the stage flips the camera).
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                >
                  {pictureOn && (
                    <>
                      <ZoomButton zoom={picture.zoom} onStep={picture.stepZoom} wide={picture.wideZoom} onWide={picture.toggleWide} wideOff={recording && picture.wideNeedsLens} />
                      <BrightnessButton value={picture.brightness} onChange={picture.setBrightness} />
                    </>
                  )}
                  {frameHasIntro && (
                    <button
                      type="button"
                      onClick={() => { haptic('toggle'); setIntroRun((n) => n + 1); }}
                      aria-label="Replay the Frame's animation"
                      className="pressable liquid-glass-raised flex h-11 w-11 items-center justify-center rounded-full"
                    >
                      <RotateCcw className="h-[18px] w-[18px] text-brand-fg/85" aria-hidden />
                    </button>
                  )}
                  {gestureButton && !coachOpen && <GestureButton on={gesturesOn} glow={gestureGlow} onOpen={openCoach} />}
                </div>
              )}
          </div>

          {/* Control deck — the demo's shape: centered category tabs, one orb
              row, then the shutter row with the capture-mode pill and timer
              flanking the shutter. */}
          {phase === 'camera' && controlsUp && !placingFrame && lookDeckUi && (
            <div ref={deckRef} className={`absolute inset-x-0 bottom-0 z-20 ${uiHidden ? 'pointer-events-none' : ''}`}>
              <BoothLookDeck
                strip={lookStrip}
                guestLooks={guestLooks}
                selection={deckSelection}
                sparkles={sparkles}
                onToggleSparkles={setSparkles}
                onSelectEffect={selectEffect}
                onSelectFrame={handleSelectFrame}
                onSelectAttachment={handleSelectAttachment}
                onSelectPaint={handleSelectPaint}
                onSelectScene={handleSelectScene}
                onOpenAll={() => setMoreOpen(true)}
                sheetOpen={moreOpen}
                holdForVideo={videoAllowed}
                recording={recording}
                shutter={shutterNode}
                controlsHidden={uiHidden}
                onToggleControls={() => setUiHidden((h) => !h)}
                onFlip={canFlip ? () => { if (!recording) flipOrLeave(); } : undefined}
                pendingIds={lookLoadingIds}
                stripMode={stripMode}
                stripShots={stripCount}
                onOpenStripPicker={() => setStripPickerOpen(true)}
                colorSlot={colorSlot}
                guestHex={guestHex}
                onGuestHex={setGuestHex}
                hintEnabled={!uiHidden && !onboardingVisible && !cameraHintShown && !moreOpen}
              />
            </div>
          )}
          {phase === 'camera' && ready && !uiHidden && !placingFrame && !lookDeckUi && (
            <div className="absolute inset-x-0 bottom-0 z-20">
              <BoothControlDeck
                sections={deckSections}
                selection={deckSelection}
                category={deckCategory}
                onCategory={chooseDeckCategory}
                sparkles={sparkles}
                onToggleSparkles={setSparkles}
                onSelectEffect={selectEffect}
                onSelectFrame={handleSelectFrame}
                onSelectAttachment={handleSelectAttachment}
                onClearAll={() => {
                  setEffectId('none');
                  setSparkles(false);
                  handleSelectFrame(null);
                  setAttachExp(null);
                }}
                onOpenAll={() => setMoreOpen(true)}
                mediaMode={mediaMode}
                onMediaMode={setMediaMode}
                videoAllowed={videoAllowed}
                timerSec={timerSec}
                onTimerSec={(t) => setTimerSec(t)}
                timerOptions={TIMER_OPTIONS}
                recording={recording}
                shutter={shutterNode}
                pendingIds={pendingExperienceIds}
                stripMode={stripMode}
                onStripMode={setStripMode}
                stripShots={stripCount}
                onOpenStripPicker={() => setStripPickerOpen(true)}
                colorSlot={colorSlot}
                guestHex={guestHex}
                onGuestHex={setGuestHex}
              />
            </div>
          )}

          {/* Chrome hidden — just the shutter and a way back. Legacy booths only:
              the platform deck keeps its own shutter and eye button. */}
          {phase === 'camera' && controlsUp && uiHidden && !placingFrame && !lookDeckUi && (
            <div className="absolute bottom-0 left-0 right-0 z-20 pb-safe-bottom [--safe-bottom:1.75rem] flex flex-col items-center gap-3">
              {shutterNode}
              <button
                onClick={() => { haptic('toggle'); setUiHidden(false); }}
                className="pressable liquid-glass-raised flex min-h-11 items-center gap-1 rounded-full px-4 font-label text-[10px] uppercase tracking-wide text-brand-fg/70"
              >
                <ChevronUp className="w-3 h-3" /> Controls
              </button>
            </div>
          )}

        </div>
      )}

      {/* ── The selfie camera's light (screen flash / ring light) ────────── */}
      <FlashLight state={flashLight} />

      {/* ── White flash ───────────────────────────────────────────────── */}
      <AnimatePresence>
        {phase === 'flash' && (
          <motion.div
            key="flash"
            aria-hidden
            // DOM only: capturePhoto renders to its own offscreen 1080x1920
            // canvas (StageCanvas), so the flash can never reach the photo.
            // Platform: a camera-style pop that eases out, and a gentle wash
            // instead of a full white strobe for guests who ask for less motion.
            className={platformBooth ? 'pointer-events-none absolute inset-0 z-50 bg-white' : 'absolute inset-0 z-50 bg-white'}
            initial={{ opacity: platformBooth && reducedMotionPref ? 0.4 : 1 }}
            animate={{ opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={platformBooth
              ? { duration: reducedMotionPref ? 0.25 : 0.5, ease: [0.22, 1, 0.36, 1] }
              : { duration: 0.35 }}
          />
        )}
      </AnimatePresence>

      {/* ── Photo-strip format picker ─────────────────────────────────── */}
      {stripPickerOpen && (
        <StripPicker
          stripMode={stripMode}
          current={stripFormatId}
          onPick={(id) => {
            setStripFormatId(id);
            setMediaMode('photo');
            setStripMode(true);
            setStripPickerOpen(false);
          }}
          onSingle={() => {
            setStripMode(false);
            setStripPickerOpen(false);
          }}
          onClose={() => setStripPickerOpen(false)}
        />
      )}

      {/* ── Countdown ─────────────────────────────────────────────────── */}
      {phase === 'countdown' && (
        <Countdown
          from={countdownFrom || 3}
          onComplete={handleCountdownComplete}
          onCancel={handleCountdownCancel}
          caption={mediaMode === 'photo' && stripMode ? stripProgressLabel(stripTaken, stripCount) : undefined}
        />
      )}

      {/* ── More filters & settings sheet ─────────────────────────────── */}
      {lookDeckUi && phase === 'camera' && ready && (
        <LooksSheet
          open={moreOpen}
          onClose={() => setMoreOpen(false)}
          strip={lookStrip}
          guestLooks={guestLooks}
          selection={deckSelection}
          sparkles={sparkles}
          onToggleSparkles={setSparkles}
          onSelectEffect={selectEffect}
          onSelectFrame={handleSelectFrame}
          onSelectAttachment={handleSelectAttachment}
          onSelectPaint={handleSelectPaint}
          onSelectScene={handleSelectScene}
          onClearAll={clearAllLooks}
          pendingIds={lookLoadingIds}
        />
      )}
      {!lookDeckUi && moreOpen && phase === 'camera' && (
        <div
          className="absolute inset-0 z-30 bg-noir-900/55 backdrop-blur-sm"
          onClick={() => setMoreOpen(false)}
        />
      )}
      {!lookDeckUi && phase === 'camera' && ready && (
        <div className="absolute bottom-0 left-0 right-0 z-40 pb-safe-bottom pointer-events-none">
          <div className="pointer-events-auto">
            <PickerDrawer
              catalog={catalog}
              effectId={effectId}
              sparkles={sparkles}
              frameId={frameExp?.id ?? null}
              attachmentId={attachExp?.id ?? null}
              onSelectEffect={selectEffect}
              onToggleSparkles={setSparkles}
              onSelectFrame={handleSelectFrame}
              onSelectAttachment={handleSelectAttachment}
              open={moreOpen}
              onOpenChange={setMoreOpen}
              hideBar
            />
          </div>
        </div>
      )}

      {/* ── Review panel ──────────────────────────────────────────────── */}
      {phase === 'review' && capturedDataUrl && (
        <ReviewPanel
          dataUrl={capturedDataUrl}
          mediaType={capturedMediaTypeRef.current}
          durationMs={capturedDurationMs}
          onRetake={handleRetake}
          onSend={handleSend}
          selectedChallenge={selectedChallenge}
          blob={capturedMediaTypeRef.current === 'video' ? capturedBlobRef : null}
          touchUp={touchUp.ui ?? undefined}
          mapPlace={toMap ? {
            place: mapPlace.place,
            onChange: () => setPlaceSheet({ then: null }),
            onAskThen: (send) => setPlaceSheet({ then: send }),
          } : undefined}
          photoAi={photoAi}
          takenAt={photoAi.captions ? placeLine(mapPlace.place) : ''}
        />
      )}
      {placeSheet && phase === 'review' && capturedDataUrl && (
        <Suspense fallback={null}>
          <BoothPlacePicker
            eventSlug={eventId}
            photoUrl={capturedDataUrl}
            isVideo={capturedMediaTypeRef.current === 'video'}
            hint={frameExp?.name ?? null}
            place={mapPlace.place}
            confirmLabel={placeSheet.then ? 'Pin it' : 'Use this place'}
            onClose={closePlaceSheet}
            onPick={(p) => {
              const { then } = placeSheet;
              setPlaceSheet(null);
              mapPlace.choose(p);
              // The chosen place, not this render's: the send runs right now.
              placeForSendRef.current = { ...mapPlace, place: p };
              then?.();
            }}
          />
        </Suspense>
      )}

      {/* ── AI challenge photo-check ──────────────────────────────────── */}
      {(phase === 'checking' || phase === 'checkFailed') && capturedDataUrl && (
        <ChallengeCheck
          dataUrl={capturedDataUrl}
          phase={phase === 'checking' ? 'checking' : 'failed'}
          challengeTitle={selectedChallenge?.title}
          reason={checkReason}
          onRetake={handleRetake}
          onPostAnyway={() => {
            const p = pendingSendRef.current;
            doSubmit(p?.guestName ?? '', p?.message ?? '', false, p?.tagging);
          }}
        />
      )}

      {/* ── Name for the frame (asked once, before the first shot) ─────── */}
      {/* A crest prop (masquerade mask) asks for INITIALS instead, unless the
          frame also writes the whole name — then the name covers both. */}
      {askName && (() => {
        const initialsMode = propWantsInitials && letteringSpec?.token !== 'guestName';
        const draftOk = initialsMode ? normalizeInitials(nameDraft).length >= 1 : nameDraft.trim().length >= 2;
        const save = () => {
          if (initialsMode) setGuestInitials(eventId, normalizeInitials(nameDraft));
          else setGuestName(eventId, nameDraft);
          setGuestNameTick((t) => t + 1);
          setAskName(false);
        };
        return (
        <div className="absolute inset-0 z-50 flex items-end sm:items-center justify-center bg-noir-900/70 backdrop-blur-sm px-4 pb-safe-bottom [--safe-bottom:1.5rem]">
          <div className="w-full max-w-sm liquid-glass rounded-3xl px-6 py-6 text-center">
            <h3 className="font-serif text-2xl text-ivory mb-1">
              {initialsMode ? 'Add your initials' : 'Put your name on it'}
            </h3>
            <p className="font-sans text-[13px] text-champagne/60 leading-relaxed mb-5">
              {initialsMode
                ? `Up to ${MAX_INITIALS} letters, engraved in gold on your mask. Skip it and the crest stays plain.`
                : propWantsName && letteringSpec?.token !== 'guestName'
                  ? 'This piece wears your name. Skip it and it stays plain.'
                  : 'This frame writes your name across every shot you take. Skip it and the frame stays as it is.'}
            </p>
            <input
              type="text"
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(initialsMode ? normalizeInitials(e.target.value) : e.target.value.slice(0, 60))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !draftOk) return;
                save();
              }}
              placeholder={initialsMode ? 'e.g. AB' : 'Your name'}
              autoCapitalize={initialsMode ? 'characters' : undefined}
              autoComplete={initialsMode ? 'off' : undefined}
              aria-label={initialsMode ? 'Your initials' : 'Your name'}
              className={`w-full text-center bg-noir-800/70 border border-gold-400/25 rounded-xl px-4 py-3 font-sans text-base text-ivory placeholder-champagne/30 outline-none focus:border-gold-400/60 transition-colors mb-4${initialsMode ? ' tracking-[0.3em] uppercase' : ''}`}
            />
            <div className="flex gap-3">
              <button
                onClick={() => {
                  // Remembered per event: never ask this guest again, and the
                  // lettering simply draws nothing for them.
                  skipGuestName(eventId);
                  setGuestNameTick((t) => t + 1);
                  setAskName(false);
                }}
                className="flex-1 glass rounded-xl px-4 py-3 font-label uppercase tracking-luxe text-[11px] text-champagne/60 hover:text-ivory transition-colors"
              >
                {initialsMode ? 'Skip' : 'Continue without a name'}
              </button>
              <button
                onClick={save}
                disabled={!draftOk}
                className="flex-1 bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[11px] rounded-xl px-4 py-3 hover:brightness-110 transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
              >
                Use it
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ── Names for a magazine cover ─────────────────────────────────── */}
      {askCoverNames && activeCover && (
        <CoverNamesSheet
          initial={coverNames.length > 0 ? coverNames : (guestName.trim() ? [guestName.trim()] : [])}
          coverName={catalog.find((e) => coverTemplateOfId(e.id) === activeCover.template)?.name ?? 'Magazine cover'}
          onSave={(names) => {
            setCoverNames(eventId, names);
            setCoverNamesTick((t) => t + 1);
            setAskCoverNames(false);
          }}
          onSkip={() => {
            markCoverNamesAsked(eventId);
            setAskCoverNames(false);
          }}
        />
      )}

      {/* ── Send-off + success ────────────────────────────────────────── */}
      {(phase === 'sending' || phase === 'success') && capturedDataUrl && (
        <SendOff
          dataUrl={capturedDataUrl}
          mediaType={capturedMediaTypeRef.current}
          uploading={phase === 'sending'}
          success={phase === 'success'}
          pendingApproval={pendingApproval}
          onTakeAnother={handleTakeAnother}
          blob={capturedMediaTypeRef.current === 'video' ? capturedBlobRef : null}
          postId={sentPostId}
          placeHint={frameExp?.name ?? null}
          checking={checkingPost}
        />
      )}

      {/* ── Rotate prompt (cramped landscape) ─────────────────────────────
          NOT a block: "Use it sideways" dismisses it and the booth stays fully
          usable, because a guest who has chosen to shoot sideways is allowed
          to. It exists to tell the truth about the frame — every capture is
          1080x1920 by construction, so a sideways group shot gets cropped to
          portrait whatever we lay out. Saying that up front is kinder than a
          collapsed stage with the deck sitting on top of it. */}
      {showRotatePrompt && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-noir-900/92 backdrop-blur-md px-6">
          <div className="flex max-w-sm flex-col items-center gap-5 text-center">
            <motion.div
              animate={reducedMotionPref ? undefined : { rotate: [0, -90, -90, 0] }}
              transition={reducedMotionPref ? undefined : { duration: 3, repeat: Infinity, times: [0, 0.35, 0.75, 1], ease: 'easeInOut' }}
              className="flex h-20 w-14 items-center justify-center rounded-2xl border-2 border-gold-400/50"
              style={{ boxShadow: '0 0 30px -6px rgba(var(--accent-rgb),0.6)' }}
            >
              <RotateCcw className="h-6 w-6 text-gold-300" />
            </motion.div>
            <div className="space-y-2">
              <h3 className="font-serif text-2xl text-ivory">Turn your phone upright</h3>
              <p className="font-sans text-[13px] leading-relaxed text-champagne/60">
                Every shot from this booth is a tall 9:16 photo — sideways, you
                only see a sliver of the frame you&rsquo;re actually posing in.
              </p>
            </div>
            <button
              onClick={() => { haptic('tap'); setRotateDismissed(true); }}
              className="pressable glass min-h-11 rounded-full px-6 font-label text-[11px] uppercase tracking-luxe text-champagne/70 hover:text-ivory transition-colors"
            >
              Use it sideways anyway
            </button>
          </div>
        </div>
      )}

      {/* ── Between the normal booth and AR mode (two page loads) ──── */}
      <AnimatePresence>
        {(switching ?? arrival?.dir ?? null) !== null && (
          <ArSwitchScreen key="ar-switch" dir={(switching ?? arrival!.dir)} accent={switching !== null ? switchAccent : arrival!.accent} />
        )}
      </AnimatePresence>

      {/* ── Send failed — retry or save locally, never silently lost ──── */}
      {phase === 'sendFailed' && capturedDataUrl && (
        <SendFailed
          dataUrl={capturedDataUrl}
          mediaType={capturedMediaTypeRef.current}
          errorKind={sendError}
          onRetry={() => {
            const p = lastSubmitRef.current;
            if (p) doSubmit(p.guestName, p.message, p.withChallenge, p.tagging);
          }}
          onBackToBooth={handleTakeAnother}
        />
      )}
    </div>
  );
}
