/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * CameraExperience — the landing demo's REAL booth camera, as a reusable
 * screen: live camera → WebGL effect → face-tracked 3D prop → frame overlay,
 * with capture, review (beam / save / share / retake) and a camera-app
 * control deck (category tabs Frame · Effect · 3D over an orb carousel over
 * the shutter). Extracted from ShowcasePhone so two surfaces can run it:
 *
 *   • ShowcasePhone — inside the landing scene's phone mockup;
 *   • BeamDemoPhone — full-screen on a visitor's REAL phone (/beam/:id),
 *     where "beam" broadcasts the shot to the desktop's live wall.
 *
 * The host owns WHEN the camera runs (`enabled`) and what "beam" means
 * (`beamLabel` / `onBeam`); this component owns everything on the screen.
 * Fills its parent: render inside a `relative` box with a set size.
 *
 * The feed renders in a 9:16 viewfinder letterboxed inside the host box
 * (StageCanvas composites 9:16 — matching it keeps the AR frame's edges
 * visible and Overlay3D's prop canvas aligned with the feed).
 */
import {
  useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode,
} from 'react';
import { Ban, Sparkles, X } from 'lucide-react';
import { useCameraStream } from '../booth/useCameraStream';
import { ShutterFace, shutterSize } from '../ui/BrandShutter';
import StageCanvas, { type StageCanvasHandle } from '../booth/StageCanvas';
import Overlay3D from '../booth/Overlay3D';
import { dataUrlToBlob } from '../booth/capture';
import { toDataUrl } from '../../lib/borders';
import { SHADER_MAP } from '../../lib/shaders';
import { BUNDLED_PROP_MAP, propAnchorConfig } from '../../lib/studio/bundledProps';
import {
  getActiveFaceEngineInfo, initFaceEngine, resolveSurfaceFaceMode, setFaceTrackingMode, subscribeFaceEngine,
} from '../../lib/faceEngine';
import TrackingReadout from '../ar/TrackingReadout';
import { KIT_PROPS, demoKit, type DemoKit } from '../../lib/demoKits';
import { StreamRecorder, buildRecordStream, recordingSupported } from '../../lib/recorder';

/* ── The seven-hue brand spectrum, shared by the whole showcase. ──────── */
export { SPECTRUM } from '../../lib/spectrum';
import { SPECTRUM } from '../../lib/spectrum';

/* ── Demo frames — beam-branded, text-free, 1080×1920 like borders.ts ── */

const DEMO_FRAME_SVGS: Record<string, string> = {
  beam: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="sbeam" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#38BDF8"/><stop offset="0.5" stop-color="#5B8CFF"/><stop offset="1" stop-color="#7C6CF7"/>
    </linearGradient>
  </defs>
  <rect x="34" y="34" width="1012" height="1852" rx="56" fill="none" stroke="url(#sbeam)" stroke-width="10" opacity="0.95"/>
  <rect x="58" y="58" width="964" height="1804" rx="42" fill="none" stroke="url(#sbeam)" stroke-width="2.5" opacity="0.55"/>
  <circle cx="90" cy="90" r="7" fill="#38BDF8" opacity="0.9"/><circle cx="990" cy="90" r="7" fill="#5B8CFF" opacity="0.9"/>
  <circle cx="90" cy="1830" r="7" fill="#7C6CF7" opacity="0.9"/><circle cx="990" cy="1830" r="7" fill="#38BDF8" opacity="0.9"/>
</svg>`,
  prism: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="sprsm" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#E879F9"/>
    </linearGradient>
  </defs>
  <g fill="none" stroke="url(#sprsm)" stroke-width="12" stroke-linecap="round" opacity="0.95">
    <path d="M60 260 V120 a60 60 0 0 1 60 -60 H260"/>
    <path d="M820 60 h200 a60 60 0 0 1 60 60 v140"/>
    <path d="M1020 1660 v140 a60 60 0 0 1 -60 60 H820"/>
    <path d="M260 1860 H120 a60 60 0 0 1 -60 -60 v-140"/>
  </g>
  <g fill="#22D3EE"><path d="M540 96 l10 26 26 10 -26 10 -10 26 -10 -26 -26 -10 26 -10z" opacity="0.85"/></g>
  <g fill="#E879F9"><path d="M540 1772 l8 22 22 8 -22 8 -8 22 -8 -22 -22 -8 22 -8z" opacity="0.8"/></g>
</svg>`,
  spectrum: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="sspec" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#5B8CFF"/><stop offset="0.17" stop-color="#22D3EE"/><stop offset="0.34" stop-color="#34D399"/>
      <stop offset="0.5" stop-color="#FB923C"/><stop offset="0.67" stop-color="#E879F9"/><stop offset="0.84" stop-color="#7C6CF7"/>
      <stop offset="1" stop-color="#38BDF8"/>
    </linearGradient>
  </defs>
  <rect x="30" y="30" width="1020" height="1860" rx="48" fill="none" stroke="url(#sspec)" stroke-width="6" opacity="0.8"/>
  <rect x="70" y="1790" width="940" height="14" rx="7" fill="url(#sspec)" opacity="0.95"/>
  <rect x="70" y="116" width="940" height="4" rx="2" fill="url(#sspec)" opacity="0.5"/>
</svg>`,
};

type Category = 'frame' | 'effect' | 'prop';

interface Choice { id: string; name: string; hue: string; thumb?: string; }

const FRAMES: Choice[] = [
  { id: 'beam', name: 'Beam', hue: '#5B8CFF' },
  { id: 'prism', name: 'Prism', hue: '#22D3EE' },
  { id: 'spectrum', name: 'Spectrum', hue: '#E879F9' },
];
const FILTERS: Choice[] = [
  { id: 'prismatic-holo', name: 'Prismatic', hue: '#38BDF8' },
  { id: 'aurora-lumina', name: 'Aurora', hue: '#34D399' },
  { id: 'neon-pulse', name: 'Neon', hue: '#E879F9' },
];
// HD bundled props only (studio/bundledProps): this camera IS the homepage
// and pitch-deck demo, so it never offers a procedural or retired piece.
const PROPS: Choice[] = [
  { id: 'prop-royal-crown', name: 'Crown', hue: '#D4AF37', thumb: '/models/props/royal-crown.webp' },
  { id: 'prop-snowflake-tiara', name: 'Tiara', hue: '#C8D7EA', thumb: '/models/props/snowflake-tiara.webp' },
  { id: 'prop-reindeer-antlers', name: 'Antlers', hue: '#B45309', thumb: '/models/props/reindeer-antlers.webp' },
];

const CATEGORIES: { key: Category; label: string; options: Choice[] }[] = [
  { key: 'frame', label: 'Frame', options: FRAMES },
  { key: 'effect', label: 'Effect', options: FILTERS },
  { key: 'prop', label: '3D', options: PROPS },
];

const FRAME_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(DEMO_FRAME_SVGS).map(([id, svg]) => [id, toDataUrl(svg)]),
);

/** The frame a look opens on — the same one `pickTheme` applies (null = the
 *  Beam set's 'beam' frame) — so a host can preview a look before the camera
 *  starts. */
export function lookFrameUrl(look: string | null): string | null {
  return look === null ? FRAME_URLS.beam ?? null : demoKit(look).frames[0]?.src ?? null;
}

/* ── In-camera orb (FilterOrbs idiom, beam-branded + phone-scaled) ────── */

function Orb({
  active, hue, label, onClick, children,
}: {
  active: boolean;
  hue: string;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className="group flex w-[48px] shrink-0 flex-col items-center gap-1 focus:outline-none"
    >
      <span
        className="relative flex h-[42px] w-[42px] items-center justify-center overflow-hidden rounded-full transition-all duration-200 group-active:scale-90"
        style={{
          background: 'rgba(9, 11, 20, 0.65)',
          border: `1.5px solid ${active ? hue : 'rgba(238,243,255,0.18)'}`,
          boxShadow: active ? `0 0 18px -2px ${hue}` : 'none',
          transform: active ? 'scale(1.08)' : undefined,
        }}
      >
        {children}
      </span>
      <span
        className="max-w-[48px] truncate text-center font-label text-[7.5px] uppercase tracking-wide leading-none"
        style={{ color: active ? hue : 'rgba(169,180,204,0.6)' }}
      >
        {label}
      </span>
    </button>
  );
}

function OrbThumb({ category, choice }: { category: Category; choice: Choice }) {
  if (category === 'frame' && choice.thumb !== undefined) {
    return <img src={choice.thumb} alt="" draggable={false} className="h-full w-full object-cover" />;
  }
  if (category === 'frame') {
    // A tiny frame-shaped glyph reads better at 42px than the real 9:16 SVG.
    return (
      <span
        className="h-6 w-[17px] rounded-[4px]"
        style={{ border: `2px solid ${choice.hue}`, boxShadow: `inset 0 0 6px -2px ${choice.hue}` }}
      />
    );
  }
  if (category === 'effect') {
    return (
      <span
        className="flex h-full w-full items-center justify-center"
        style={{ background: `radial-gradient(circle at 50% 35%, ${choice.hue}55, transparent 75%)` }}
      >
        <Sparkles className="h-4 w-4" style={{ color: choice.hue }} />
      </span>
    );
  }
  if (choice.thumb !== undefined) {
    return <img src={choice.thumb} alt="" draggable={false} className="h-full w-full object-cover" />;
  }
  return <Sparkles className="h-5 w-5" style={{ color: choice.hue }} />;
}

/* ── Component ────────────────────────────────────────────────────────── */

export interface CameraExperienceProps {
  /** Camera stream runs only while true — hosts release the device camera
   *  by flipping this off (state changes, page navigation, beaming…). */
  enabled: boolean;
  /** Unique DOM id for the hidden <video> (Overlay3D binds to it). */
  videoId: string;
  /** Label of the review screen's primary action. */
  beamLabel: string;
  onBeam: (shot: string) => void;
  /** X button in the top bar; omit to hide it. */
  onClose?: () => void;
  /** Ref to the 9:16 viewfinder — the beam ceremony measures its origin. */
  screenRef?: React.Ref<HTMLDivElement>;
  /** Themed asset set (sales /try demo). Omitted = the landing's beam kit. */
  kit?: DemoKit;
  /** Show the look pills (Beam · Wedding · Christmas · Birthday) that swap
   *  frame, effect and 3D prop together. Ignored when `kit` pins one set. */
  themePicker?: boolean;
  /** Host-controlled look (a demo kit id; null = Beam). When set, the host
   *  renders its own look pills and this applies the same swap `themePicker`
   *  does. Omitted (the landing, /beam) = behaviour unchanged. */
  look?: string | null;
  /** Enables a Photo · Video switch over the shutter; the clip is capped at
   *  this many seconds. Needs `onVideo`. Omitted = photo-only (unchanged). */
  videoMaxSec?: number;
  /** Receives the recorded clip — the composited booth (frame, effect, 3D
   *  prop) with the mic, exactly what is on screen. The host owns its review. */
  onVideo?: (blob: Blob, durationMs: number) => void;
  /** Which capture mode opens first when video is enabled. Default 'photo'. */
  initialMode?: 'photo' | 'video';
}

/** The landing demo's look pills; `kit` null = the default beam set. */
const THEME_PILLS: { kit: string | null; label: string; hue: string }[] = [
  { kit: null, label: 'Beam', hue: '#5B8CFF' },
  { kit: 'wedding', label: 'Wedding', hue: '#D4AF37' },
  { kit: 'newyear', label: 'New Year', hue: '#E8C766' },
  { kit: 'travel', label: 'Travel', hue: '#34D399' },
  { kit: 'party', label: 'Birthday', hue: '#F2A7B8' },
];

/** The orb lists + frame URLs a kit resolves to (default = landing kit). */
function kitSetup(kit: DemoKit | undefined): {
  categories: { key: Category; label: string; options: Choice[] }[];
  frameUrls: Record<string, string>;
  defaultFrame: string;
} {
  if (kit === undefined) return { categories: CATEGORIES, frameUrls: FRAME_URLS, defaultFrame: 'beam' };
  return {
    // A kit may carry no frames at all (a greeting card's anniversary kit —
    // see cardBoothKit): drop an empty tab rather than show a lone "None".
    categories: ([
      { key: 'frame', label: 'Frame', options: kit.frames.map((f) => ({ id: f.id, name: f.name, hue: f.hue, thumb: f.thumb })) },
      { key: 'effect', label: 'Effect', options: kit.effects },
      { key: 'prop', label: '3D', options: kit.props },
    ] as { key: Category; label: string; options: Choice[] }[]).filter((c) => c.options.length > 0),
    frameUrls: Object.fromEntries(kit.frames.map((f) => [f.id, f.src])),
    defaultFrame: kit.frames[0]?.id ?? '',
  };
}

export default function CameraExperience({
  enabled, videoId, beamLabel, onBeam, onClose, screenRef, kit, themePicker = false, look,
  videoMaxSec, onVideo, initialMode = 'photo',
}: CameraExperienceProps) {
  const videoAvailable = videoMaxSec !== undefined && onVideo !== undefined && recordingSupported();
  const [mode, setMode] = useState<'photo' | 'video'>(videoAvailable ? initialMode : 'photo');
  const videoMode = videoAvailable && mode === 'video';
  const [themeKit, setThemeKit] = useState<string | null>(null);
  const activeKit = kit ?? (themeKit !== null ? demoKit(themeKit) : undefined);
  const { categories, frameUrls, defaultFrame } = useMemo(() => kitSetup(activeKit), [activeKit]);
  const showThemes = themePicker && kit === undefined;
  const [category, setCategory] = useState<Category>(() => categories[0]?.key ?? 'frame');
  const [frameId, setFrameId] = useState<string | null>(defaultFrame === '' ? null : defaultFrame);
  const [effectId, setEffectId] = useState<string | null>(null);
  const [propId, setPropId] = useState<string | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  const faceInfo = useSyncExternalStore(subscribeFaceEngine, getActiveFaceEngineInfo, getActiveFaceEngineInfo);
  const trackerReady = faceInfo.ready;
  const trackerFailed = faceInfo.failed;
  const [canShare, setCanShare] = useState(false);

  const stageRef = useRef<StageCanvasHandle>(null);
  // The mic is requested only in video mode (CaptureSurface idiom); camera.ts
  // acquires it separately, so a denied mic never costs the camera.
  const { videoRef, stream, ready, error, retry, facingMode, flipCamera, canFlip } =
    useCameraStream(enabled, videoMode);
  const mirror = facingMode === 'user';

  // ── Video recording (only when the host enabled it) ───────────────────
  const recorderRef = useRef<StreamRecorder | null>(null);
  const recordStartRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const [recordError, setRecordError] = useState(false);
  const maxMs = (videoMaxSec ?? 0) * 1000;

  const stopRecording = useCallback(async (recOverride?: StreamRecorder) => {
    const rec = recOverride ?? recorderRef.current;
    if (!rec || recorderRef.current !== rec) return;
    recorderRef.current = null;
    // Measured at the tap: stop() then spends a moment tidying the MP4.
    const durationMs = Math.max(0, Math.round(performance.now() - recordStartRef.current));
    const blob = await rec.stop();
    rec.dispose();
    setRecording(false);
    setRecordingMs(0);
    // A clip with no data (stream died at once) is not worth handing over.
    if (blob.size > 0) onVideo?.(blob, Math.min(durationMs, maxMs));
    else setRecordError(true);
  }, [onVideo, maxMs]);

  const startRecording = useCallback(() => {
    const canvas = stageRef.current?.canvas;
    if (!canvas || recorderRef.current || !videoAvailable) return;
    setRecordError(false);
    const fail = (rec: StreamRecorder) => {
      rec.dispose();
      if (recorderRef.current === rec) recorderRef.current = null;
      setRecording(false);
      setRecordingMs(0);
      setRecordError(true);
    };
    const rec = new StreamRecorder({
      maxMs,
      onTick: setRecordingMs,
      onMaxReached: () => { void stopRecording(rec); },
      onError: () => fail(rec),
    });
    try {
      // The clip IS the composited preview canvas (Booth's idiom) + the mic.
      rec.start(buildRecordStream(canvas, stream ?? undefined, 30));
      recorderRef.current = rec;
      recordStartRef.current = performance.now();
      setRecording(true);
      setRecordingMs(0);
    } catch (e) {
      console.error('[CameraExperience] recording failed to start', e);
      fail(rec);
    }
  }, [videoAvailable, maxMs, stream, stopRecording]);

  // Never leave a recorder running when the camera closes or the mode flips.
  useEffect(() => {
    if (enabled && videoMode) return;
    recorderRef.current?.dispose();
    recorderRef.current = null;
    setRecording(false);
    setRecordingMs(0);
  }, [enabled, videoMode]);
  useEffect(() => () => { recorderRef.current?.dispose(); }, []);

  // Face tracking boots in the background once the camera opens; if it can't
  // (offline, model CDN unreachable) the booth still runs — props simply never
  // attach. Failure is swallowed silently (filters + frames keep working).
  // The marketing demo carries no experience config: it runs the platform
  // default engine (re-set on open, so a mode left over from a booth visit in
  // this SPA session does not leak in).
  useEffect(() => {
    if (!enabled) return;
    setFaceTrackingMode(resolveSurfaceFaceMode().mode);
    initFaceEngine().catch(() => { /* filters + frames keep working without 3D */ });
  }, [enabled]);

  // navigator.share with files is mobile-mostly; probe once with a dummy file.
  useEffect(() => {
    try {
      const probe = new File([new Blob(['x'], { type: 'image/jpeg' })], 'x.jpg', { type: 'image/jpeg' });
      setCanShare(typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [probe] }));
    } catch {
      setCanShare(false);
    }
  }, []);

  // Leaving the camera clears any in-progress review so a re-open starts clean.
  useEffect(() => {
    if (!enabled && shot !== null) setShot(null);
  }, [enabled, shot]);

  const capture = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    setFlash(true);
    window.setTimeout(() => setFlash(false), 260);
    try {
      setShot(await stage.capturePhoto());
    } catch {
      /* capture failed (e.g. camera lost) — stay in live view */
    }
  }, []);

  const share = useCallback(async () => {
    if (shot === null) return;
    try {
      const file = new File([dataUrlToBlob(shot)], 'beamwall-demo.jpg', { type: 'image/jpeg' });
      await navigator.share({ files: [file], title: 'Beamwall' });
    } catch {
      /* user dismissed the sheet, or share failed — nothing to clean up */
    }
  }, [shot]);

  // A look switches the whole set at once — its first frame, effect and 3D
  // prop — so one tap shows what a themed event feels like. Beam = the
  // landing's original state (beam frame, no effect, no prop).
  const pickTheme = useCallback((id: string | null) => {
    setThemeKit(id);
    setCategory('frame');
    const k = id !== null ? demoKit(id) : undefined;
    setFrameId(k !== undefined ? k.frames[0]?.id ?? null : 'beam');
    setEffectId(k !== undefined ? k.effects[0]?.id ?? null : null);
    setPropId(k !== undefined ? k.props[0]?.id ?? null : null);
  }, []);

  // A host-controlled look applies through the same swap as a pill tap.
  useEffect(() => {
    if (look !== undefined && kit === undefined) pickTheme(look);
  }, [look, kit, pickTheme]);

  const beam = useCallback(() => {
    if (shot === null) return;
    onBeam(shot);
    setShot(null); // the host takes over the ceremony
  }, [shot, onBeam]);

  const prop = propId !== null ? BUNDLED_PROP_MAP[propId] ?? KIT_PROPS[propId] ?? null : null;
  // Bundled props keep the v1 placement they were tuned with; the kits' own are v2.
  const anchor = useMemo(() => (prop !== null ? { anchor: prop.anchor, ...propAnchorConfig(prop) } : null), [prop]);
  const propPieces = useMemo(
    () => (prop !== null && anchor !== null ? [{ assetUrl: prop.url, anchor, finish: prop.finish, occlude: prop.occlude === true, ...(propId !== null && propId in KIT_PROPS ? { anchorVersion: 2 as const } : {}) }] : null),
    [prop, anchor, propId],
  );
  // Curated demo effects are real built-ins; fall back to none if renamed.
  const activeEffect = effectId !== null && SHADER_MAP[effectId] ? effectId : 'none';
  const selectedOf: Record<Category, string | null> = { frame: frameId, effect: effectId, prop: propId };
  const setterOf: Record<Category, (id: string | null) => void> = {
    frame: setFrameId,
    effect: setEffectId,
    prop: setPropId,
  };
  const activeCat = categories.find((c) => c.key === category) ?? categories[0];
  const catHue = (key: Category): string | null => {
    const sel = selectedOf[key];
    if (sel === null) return null;
    return categories.find((c) => c.key === key)?.options.find((o) => o.id === sel)?.hue ?? null;
  };

  return (
    <div
      className="relative h-full w-full"
      style={{ background: 'radial-gradient(120% 90% at 50% 20%, rgba(91,140,255,0.14), rgba(5,6,11,0.97) 65%)' }}
    >
      {/* Tester-only (?faceEngine= / ?trackdebug); renders nothing otherwise. */}
      {enabled && <TrackingReadout />}
      {error !== null && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 px-8 text-center">
          <p className="text-sm leading-relaxed text-brand-muted">
            Camera unavailable — check browser permissions and try again.
          </p>
          <button
            type="button"
            onClick={retry}
            className="rounded-full border border-brand-muted/40 px-5 py-2 font-label text-[11px] uppercase tracking-luxe text-brand-fg"
          >
            Retry
          </button>
          {onClose !== undefined && (
            <button
              type="button"
              onClick={onClose}
              className="font-label text-[10px] uppercase tracking-luxe text-brand-muted/60 underline underline-offset-2"
            >
              Close
            </button>
          )}
        </div>
      )}

      {error === null && (
        <>
          {/* 9:16 viewfinder, letterboxed camera-app style in the host box:
              StageCanvas composites a 9:16 frame, so matching its aspect
              keeps the AR frame's side edges visible (object-cover in a
              taller screen would crop them) and keeps Overlay3D's prop
              canvas aligned with the feed. */}
          <div ref={screenRef} className="absolute inset-x-0 top-1/2 aspect-[9/16] -translate-y-1/2 overflow-hidden">
            {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
            <video
              id={videoId}
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 h-full w-full object-cover opacity-0"
            />
            {!ready && (
              <div className="absolute inset-0 z-10 flex items-center justify-center">
                <span className="font-label text-[10px] uppercase tracking-luxe text-brand-muted/70 animate-pulse">
                  Warming up…
                </span>
              </div>
            )}
            {anchor !== null && propPieces !== null && (
              // composited: StageCanvas draws this canvas (threeCanvasId below),
              // so the live copy is hidden — 3D drawn once, in photo order.
              <Overlay3D pieces={propPieces} anchor={anchor} videoId={videoId} mirror={mirror} composited />
            )}
            <StageCanvas
              ref={stageRef}
              videoRef={videoRef}
              effectId={activeEffect}
              mirror={mirror}
              overlayUrl={frameId !== null ? frameUrls[frameId] ?? null : null}
              threeCanvasId={propId !== null ? 'booth-3d-layer' : null}
              frameLock={propId !== null}
              watermark={false}
              active={shot === null}
            />
            {propId !== null && !trackerReady && (
              <p className="absolute left-0 right-0 top-3 z-20 text-center font-label text-[10px] uppercase tracking-luxe text-brand-muted/60">
                {trackerFailed ? 'Face tracking is unavailable — frames still work' : 'Looking for your face…'}
              </p>
            )}

            {/* Capture flash */}
            <div
              className="pointer-events-none absolute inset-0 z-40 bg-white transition-opacity duration-200"
              style={{ opacity: flash ? 0.85 : 0 }}
            />
          </div>

          {/* Top bar — flip + close (small glass circles), live only. */}
          {shot === null && (
            <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between px-3 pt-3">
              {canFlip && !recording ? (
                <button
                  type="button"
                  onClick={flipCamera}
                  aria-label="Flip camera"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-void-900/55 text-brand-fg"
                >
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 8v4h4M21 16v-4h-4" />
                    <path d="M20.5 9A8.5 8.5 0 0 0 6 5.5L3 8M3.5 15A8.5 8.5 0 0 0 18 18.5l3-2.5" />
                  </svg>
                </button>
              ) : (
                <span className="h-8 w-8" />
              )}
              {onClose !== undefined ? (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close camera"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-void-900/55 text-brand-fg"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <span className="h-8 w-8" />
              )}
            </div>
          )}

          {/* Captured-shot review. */}
          {shot !== null && (
            <div className="absolute inset-0 z-30 flex flex-col bg-void-900/85 backdrop-blur-sm">
              <img
                src={shot}
                alt="Your captured demo photo"
                className="min-h-0 flex-1 object-contain"
              />
              <div className="flex flex-col items-center gap-2.5 px-3 pb-4 pt-3">
                <button
                  type="button"
                  onClick={beam}
                  className="bg-foil w-full max-w-[220px] rounded-full px-5 py-2.5 font-label text-[11px] uppercase tracking-luxe text-white glow-accent transition active:scale-[0.98]"
                >
                  {beamLabel}
                </button>
                <div className="flex items-center justify-center gap-2.5">
                  <a
                    href={shot}
                    download="beamwall-demo.jpg"
                    className="rounded-full border border-brand-muted/40 px-4 py-1.5 font-label text-[10px] uppercase tracking-luxe text-brand-fg"
                  >
                    Save
                  </a>
                  {canShare && (
                    <button
                      type="button"
                      onClick={share}
                      className="rounded-full border border-brand-muted/40 px-4 py-1.5 font-label text-[10px] uppercase tracking-luxe text-brand-fg"
                    >
                      Share
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShot(null)}
                    className="rounded-full border border-brand-muted/40 px-4 py-1.5 font-label text-[10px] uppercase tracking-luxe text-brand-fg"
                  >
                    Retake
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* In-camera controls: category tabs → orb carousel → shutter. */}
          {shot === null && (
            <div
              className="absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 px-3 pb-4 pt-10"
              style={{ background: 'linear-gradient(to top, rgba(5,6,11,0.9) 30%, rgba(5,6,11,0.45) 70%, transparent)' }}
            >
              {showThemes && (
                <div role="group" aria-label="Event look" className="grid w-full max-w-[300px] grid-cols-4 gap-1 pb-1">
                  {THEME_PILLS.map((t) => {
                    const on = themeKit === t.kit;
                    return (
                      <button
                        key={t.label}
                        type="button"
                        onClick={() => pickTheme(t.kit)}
                        aria-pressed={on}
                        className="min-w-0 rounded-full border px-1 py-1.5 text-[10px] font-semibold leading-none transition-colors active:scale-95"
                        style={{
                          color: on ? '#fff' : 'rgba(238,243,255,0.75)',
                          borderColor: on ? t.hue : 'rgba(238,243,255,0.18)',
                          background: on ? `${t.hue}38` : 'rgba(9,11,20,0.55)',
                          boxShadow: on ? `0 0 14px -4px ${t.hue}` : 'none',
                        }}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-5">
                {categories.map((c) => {
                  const on = category === c.key;
                  const dot = catHue(c.key);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setCategory(c.key)}
                      className="relative pb-1 font-label text-[9px] uppercase tracking-[0.28em] transition-colors"
                      style={{ color: on ? '#EEF3FF' : 'rgba(169,180,204,0.55)' }}
                    >
                      {c.label}
                      {dot !== null && (
                        <span
                          className="absolute -right-2 top-0 h-1.5 w-1.5 rounded-full"
                          style={{ background: dot, boxShadow: `0 0 6px ${dot}` }}
                        />
                      )}
                      {on && (
                        <span className="absolute bottom-0 left-1/2 h-px w-5 -translate-x-1/2 bg-brand-fg/80" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-start justify-center gap-1.5">
                <Orb
                  active={selectedOf[category] === null}
                  hue="#A9B4CC"
                  label="None"
                  onClick={() => setterOf[category](null)}
                >
                  <Ban className="h-4 w-4 text-brand-muted/60" />
                </Orb>
                {activeCat.options.map((o) => (
                  <Orb
                    key={o.id}
                    active={selectedOf[category] === o.id}
                    hue={o.hue}
                    label={o.name}
                    onClick={() => setterOf[category](selectedOf[category] === o.id ? null : o.id)}
                  >
                    <OrbThumb category={category} choice={o} />
                  </Orb>
                ))}
              </div>

              {videoAvailable && !recording && (
                <div role="group" aria-label="Capture mode" className="mt-0.5 flex items-center gap-1 rounded-full border border-white/15 bg-void-900/55 p-0.5">
                  {(['photo', 'video'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      aria-pressed={mode === m}
                      className="min-h-8 rounded-full px-4 font-label text-[10px] uppercase tracking-luxe transition-colors"
                      style={{
                        color: mode === m ? '#05060B' : 'rgba(238,243,255,0.75)',
                        background: mode === m ? 'rgba(238,243,255,0.92)' : 'transparent',
                      }}
                    >
                      {m === 'photo' ? 'Photo' : `Video · ${videoMaxSec}s`}
                    </button>
                  ))}
                </div>
              )}

              {videoMode ? (
                <button
                  type="button"
                  onClick={() => { if (recording) void stopRecording(); else startRecording(); }}
                  disabled={!ready}
                  aria-label={recording ? 'Stop recording' : 'Start recording'}
                  className="relative mt-1 flex h-16 w-16 items-center justify-center rounded-full transition-transform active:scale-90 disabled:opacity-40"
                >
                  <svg className="absolute inset-0 -rotate-90" width="64" height="64" viewBox="0 0 64 64" aria-hidden>
                    <circle cx="32" cy="32" r="28" fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="4" />
                    {recording && (
                      <circle
                        cx="32" cy="32" r="28" fill="none" stroke="#ef4444" strokeWidth="4" strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 28}
                        strokeDashoffset={2 * Math.PI * 28 * (1 - Math.min(recordingMs / Math.max(maxMs, 1), 1))}
                        style={{ transition: 'stroke-dashoffset 0.1s linear' }}
                      />
                    )}
                  </svg>
                  <span
                    className="bg-red-500 transition-all duration-200"
                    style={recording ? { width: 22, height: 22, borderRadius: 6 } : { width: 44, height: 44, borderRadius: 999 }}
                  />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={capture}
                  disabled={!ready}
                  aria-label="Take photo"
                  className="bw-shutter mt-1 transition-transform active:scale-90"
                  style={shutterSize(56)}
                >
                  <ShutterFace />
                </button>
              )}
            </div>
          )}

          {/* Recording timer / failure — video mode only. */}
          {recording && (
            <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1" role="status">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              <span className="font-label text-[11px] uppercase tracking-wide text-red-300">
                {Math.floor(recordingMs / 1000)}s / {videoMaxSec}s
              </span>
            </div>
          )}
          {recordError && !recording && shot === null && (
            <p role="alert" className="absolute inset-x-0 top-14 z-30 px-6 text-center font-sans text-xs text-red-300">
              Recording didn’t work on this device. Try a photo, or try again.
            </p>
          )}
        </>
      )}
    </div>
  );
}
