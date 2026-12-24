/**
 * Send-off animation — a premium, magical "your photo dissolves into gold dust
 * and beams up to the live wall" moment, then an elegant success screen.
 *
 * Photo path: the captured still is rendered through the `golden-disintegration`
 * WebGL shader (uFade 0→1, easeInOutCubic) on a canvas overlay that simultaneously
 * floats up + scales as a radial gold bloom blooms beneath it, so it reads as
 * "beaming up". A cinematic column of light with travelling sparks rises, and
 * gold motes drift upward as the dissolve finishes. Video (which can't use the
 * pixel dissolve) gets an equally premium beam + scale-up treatment.
 *
 * Then a smooth cross-fade into a refined success state: an animated SCAGO emblem,
 * a tasteful "Sent!" reveal, gentle ongoing sparkle and layered, classy gold confetti.
 *
 * Uses ShaderRunner/defaultParams from ../../lib/shaders, confetti from
 * canvas-confetti, motion/react, and <ScagoMark> for the success emblem.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import confetti from 'canvas-confetti';
import { LayoutGrid, Film, Camera, Globe2 } from 'lucide-react';
import { ShaderRunner, defaultParams } from '../../lib/shaders';
import { Emblem } from '../ui/EventLogo';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import { hasKeepsakeOptIn } from '../../lib/keepsakeContacts';
import { getSavedPhotos } from '../../lib/session';
import { handoffUrl, isSharedBoothDevice, sentScreenBlocks } from '../../lib/postHandoff';
import { mapHref, mapPendingMessage, pinHref, sendOffFooterLines, sentMessage } from '../../lib/guestFlow';
import { wallCtaColors } from '../../lib/wallCta';
import { isPlatformBooth } from '../../lib/boothViewport';
import KeepShotActions from './KeepShotActions';
import { isPrivateTry } from '../../lib/privateTry';
import { themeMagic } from '../magic/Magic';
import { SentBackdrop, SentCelebration } from '../magic/moments/guestBooth';
import { HandoffQrCard } from '../magic/moments/guestKeep';
import AlbumOptIn from './AlbumOptIn';
import GuestNav from '../ui/GuestNav';
import { useLandings, type SentPhoto } from './useLandings';
import { sentLandingLine, type Landing } from '../../lib/photoAi/landing';

interface Props {
  dataUrl: string;
  mediaType?: 'image' | 'video';
  uploading: boolean;
  success: boolean;
  /** Pre-moderation events insert approved=false — the success copy must say
   *  "sent for review", not promise the wall. Optional so legacy builds
   *  (always approved) are untouched. */
  pendingApproval?: boolean;
  onTakeAnother: () => void;
  /* ── Platform-only extras (all optional; legacy passes none) ── */
  /** In-memory capture bytes (videos), so Download/Share skip a re-read. */
  blob?: Blob | null;
  /** The new post's id, for the hand-off QR on a shared booth phone. */
  postId?: string | null;
  /** Name of the Frame the guest shot with: a map event's place picker offers
   *  the places it names first (guestFlow.pinHref). */
  placeHint?: string | null;
  /** Photo AI looks at the post before it shows (submit answer `checking`):
   *  the screen follows it and never claims the wall early. */
  checking?: SentPhoto | null;
}

// Celebration colors come from the active event (canvas-confetti needs hex);
// resolved inside the component via useEvent().
const DISSOLVE_MS = 2800;

/** Smooth in-out curve — slow start, accelerates through the middle, eases out. */
function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
/** Gentle accelerate-out used for the photo's beam-up float/scale. */
function easeInQuart(t: number) {
  return t * t * t * t;
}

/** A rising column of light with shimmer + sparks travelling upward. */
function GoldBeam({ play }: { play: boolean }) {
  // Deterministic spark layout so it doesn't reshuffle on re-render.
  const sparks = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        id: i,
        x: 50 + (Math.sin(i * 2.4) * 0.5 + (i % 3) - 1) * 26, // % across the beam
        size: 2 + (i % 4),
        delay: (i % 7) * 0.13,
        dur: 1.1 + (i % 5) * 0.22,
        drift: (Math.cos(i * 1.7) * 16), // px lateral wander
      })),
    [],
  );

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-1/2 flex justify-center" aria-hidden>
      {/* Core column of light */}
      <motion.div
        initial={{ scaleY: 0, opacity: 0 }}
        animate={play ? { scaleY: [0, 1, 1, 0.92], opacity: [0, 0.95, 0.8, 0] } : {}}
        transition={{ duration: 2.2, times: [0, 0.25, 0.7, 1], ease: 'easeInOut' }}
        // dvh, not vh: on iOS Safari the collapsing URL bar changes what `vh`
        // resolves to MID-ANIMATION, so the beam visibly jumped height halfway
        // through the send-off. `dvh` tracks the live viewport instead.
        className="absolute bottom-0 h-[60dvh] w-24 origin-bottom"
        style={{
          background:
            'linear-gradient(to top, rgba(251,243,217,0.0), rgba(var(--accent-rgb),0.55) 12%, rgba(var(--accent-rgb),0.28) 55%, rgba(var(--accent-rgb),0))',
          filter: 'blur(8px)',
          maskImage: 'linear-gradient(to top, transparent, #000 14%, #000 70%, transparent)',
          WebkitMaskImage: 'linear-gradient(to top, transparent, #000 14%, #000 70%, transparent)',
        }}
      />
      {/* Bright inner shimmer */}
      <motion.div
        initial={{ scaleY: 0, opacity: 0 }}
        animate={play ? { scaleY: [0, 1, 1, 0.9], opacity: [0, 0.9, 0.55, 0], x: [-3, 2, -2, 0] } : {}}
        transition={{ duration: 2.2, times: [0, 0.3, 0.7, 1], ease: 'easeInOut' }}
        className="absolute bottom-0 h-[58dvh] w-2 origin-bottom rounded-full"
        style={{
          background: 'linear-gradient(to top, rgba(255,253,242,0.0), rgba(255,253,242,0.95) 30%, rgba(255,253,242,0))',
          filter: 'blur(1.5px)',
        }}
      />
      {/* Sparks travelling upward */}
      {play &&
        sparks.map((s) => (
          <motion.span
            key={s.id}
            className="absolute bottom-0 rounded-full"
            style={{
              left: `${s.x}%`,
              width: s.size,
              height: s.size,
              background: 'radial-gradient(circle, #FBF3D9 0%, rgba(var(--accent-rgb),0.85) 45%, rgba(var(--accent-rgb),0) 75%)',
              boxShadow: '0 0 6px rgba(var(--accent-rgb),0.8)',
            }}
            initial={{ y: 0, x: 0, opacity: 0, scale: 0.4 }}
            animate={{ y: ['-2dvh', '-58dvh'], x: [0, s.drift], opacity: [0, 1, 1, 0], scale: [0.4, 1, 0.6] }}
            transition={{
              duration: s.dur,
              delay: 0.35 + s.delay,
              ease: 'easeOut',
              repeat: 1,
              repeatDelay: 0.2,
            }}
          />
        ))}
    </div>
  );
}

/**
 * "Watch it land" — the platform success moment. A miniature live wall (a
 * glass panel of quiet tiles) with the guest's own shot flying up from below
 * into its slot and settling with one soft glow, captioned "It's on the live
 * wall". Pure client-side: the photo is the data URL already in memory, the
 * wall is illustration, and nothing here touches the network. Under reduced
 * motion the shot simply fades in, already in place.
 *
 * `coming` = Photo AI is still looking at it: the shot hovers over its slot
 * with a soft light passing over it, and settles with its glow once it is up.
 */
function WallLanding({ dataUrl, isVideo, reduced, coming = false }: { dataUrl: string; isVideo: boolean; reduced: boolean; coming?: boolean }) {
  const SLOT = 1; // centre of the top row
  return (
    <div className="relative flex flex-col items-center">
      <div
        role="img"
        aria-label={`Your ${isVideo ? 'video' : 'photo'} ${coming ? 'on its way to' : 'on'} the live wall`}
        className="relative grid w-[168px] grid-cols-3 gap-1.5 rounded-2xl p-2"
        style={{
          background: 'rgba(9,11,20,0.6)',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12), 0 16px 40px -18px rgba(0,0,0,0.8)',
        }}
      >
        {Array.from({ length: 6 }, (_, i) =>
          i === SLOT ? (
            <div
              key={i}
              className="relative aspect-[3/4] rounded-md"
              style={{ background: 'rgba(var(--accent-rgb),0.12)', boxShadow: 'inset 0 0 0 1px rgba(var(--accent-rgb),0.45)' }}
            >
              <motion.div
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 150, scale: 2.4, rotate: -6 }}
                animate={coming && !reduced ? { opacity: 1, y: -7, scale: 1.16, rotate: -2 } : { opacity: 1, y: 0, scale: 1, rotate: 0 }}
                transition={{ delay: 0.12, duration: reduced ? 0.3 : 0.95, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0 overflow-hidden rounded-md"
                style={{ boxShadow: '0 6px 18px -6px rgba(0,0,0,0.8)' }}
              >
                {isVideo ? (
                  // The clip itself, muted and looping — it is in memory already.
                  <video src={dataUrl} autoPlay muted loop playsInline className="h-full w-full object-cover" />
                ) : (
                  <img src={dataUrl} alt="" className="h-full w-full object-cover" />
                )}
                {coming && <span aria-hidden className="qc-shimmer" />}
              </motion.div>
              {!reduced && !coming && (
                <motion.span
                  aria-hidden
                  initial={{ opacity: 0, scale: 1 }}
                  animate={{ opacity: [0, 0.95, 0], scale: [1, 1.18, 1.32] }}
                  transition={{ delay: 1, duration: 0.9, ease: 'easeOut' }}
                  className="pointer-events-none absolute inset-0 rounded-md"
                  style={{ boxShadow: '0 0 0 2px var(--color-accent), 0 0 18px rgba(var(--accent-rgb),0.85)' }}
                />
              )}
            </div>
          ) : (
            <div
              key={i}
              aria-hidden
              className="aspect-[3/4] rounded-md"
              style={{ background: 'rgba(255,255,255,0.07)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)' }}
            />
          ),
        )}
      </div>
    </div>
  );
}

/** Gold motes that drift gently up after the dissolve — soft ambient afterglow.
 *  Infinite repeat, so it goes fully still under prefers-reduced-motion
 *  (same pattern as Countdown.tsx). */
function GoldMotes({ play }: { play: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const motes = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        id: i,
        x: (i * 53) % 100,
        size: 2 + ((i * 7) % 4),
        delay: (i % 9) * 0.22,
        dur: 3.2 + (i % 5) * 0.7,
        drift: ((i % 5) - 2) * 22,
      })),
    [],
  );
  if (!play || reduced) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {motes.map((m) => (
        <motion.span
          key={m.id}
          className="absolute rounded-full"
          style={{
            left: `${m.x}%`,
            bottom: '38%',
            width: m.size,
            height: m.size,
            background: 'radial-gradient(circle, #FBF3D9 0%, rgba(var(--accent-rgb),0.85) 50%, rgba(var(--accent-rgb),0) 78%)',
            boxShadow: '0 0 8px rgba(var(--accent-rgb),0.6)',
          }}
          initial={{ y: 0, opacity: 0, scale: 0.5 }}
          animate={{ y: [0, -260], x: [0, m.drift], opacity: [0, 0.9, 0], scale: [0.5, 1, 0.7] }}
          transition={{ duration: m.dur, delay: m.delay, ease: 'easeOut', repeat: Infinity, repeatDelay: 1.4 }}
        />
      ))}
    </div>
  );
}

export default function SendOff({
  dataUrl, mediaType = 'image', uploading, success, pendingApproval = false, onTakeAnother,
  blob = null, postId = null, placeHint = null, checking = null,
}: Props) {
  const { config, basePath, eventId, source } = useEvent();
  const reduced = useReducedMotion() ?? false;
  /** This lane's refinements (wall landing, scrollable success) — platform only. */
  const platform = isPlatformBooth(source);
  const copy = useStore((s) => s.copy);
  const GOLD_COLORS = config.accentHexes.slice(0, 3);
  const GOLD_DEEP = config.accentHexes;
  /** Platform: the event's own particles and colours for the Sent! moment. */
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  /** Platform: "See it on the wall" wears a complementary colour of the theme
   *  so it cannot be mistaken for a third foil button (lib/wallCta.ts). */
  const wallCta = useMemo(() => {
    // The accent Download is actually painted with (branding overrides
    // included); accentHexes[0] is only the fallback.
    let live = '';
    try {
      live = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim();
    } catch { /* no DOM: fall back */ }
    return wallCtaColors(live !== '' ? live : config.accentHexes[0], config.accentHexes, config.theme?.pack);
  }, [config.accentHexes, config.theme]);
  const dissolveCanvasRef = useRef<HTMLCanvasElement>(null);
  const dissolveRunnerRef = useRef<ShaderRunner | null>(null);
  const rafRef = useRef<number>(0);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [dissolving, setDissolving] = useState(false);
  const [dissolveDone, setDissolveDone] = useState(false);
  /** 0→1 progress driving the JS-side photo float/scale + bloom (mirrors uFade). */
  const [progress, setProgress] = useState(0);

  /* ── Keeping it (platform) ──────────────────────────────────────────
     Every hook here runs UNCONDITIONALLY, whatever `source` is; the blocks
     are chosen by the render below, never by skipping a hook (a conditional
     hook is what crashed the whole booth in PR #26's ChallengeSelector).
     The album email card (AlbumOptIn) gates itself the same way: platform
     events only, never the private demo, never twice on one phone. */
  /** Read once, on mount: this device already left an address for this event. */
  const [optedInAlready] = useState(() => hasKeepsakeOptIn(eventId));
  const canOptIn = source === 'db' && !optedInAlready && !isPrivateTry(eventId);
  /** Many sends from this phone = a shared booth phone (staffed, or passed
   *  round): the hand-off QR leads (lib/postHandoff). Read when it lands,
   *  after the booth saved this send to the phone's list. */
  const sharedDevice = useMemo(
    () => success && isSharedBoothDevice(getSavedPhotos(eventId).length),
    [success, eventId],
  );
  /** The private demo keeps nothing on the server: no other phone could open it. */
  const handoffTo = postId !== null && !isPrivateTry(eventId) && typeof window !== 'undefined'
    ? handoffUrl(window.location.origin, basePath, postId)
    : null;
  const blocks = sentScreenBlocks({ shared: sharedDevice, canOptIn, hasPost: handoffTo !== null });

  const isVideo = mediaType === 'video';

  // ── Is it really up yet? (Photo AI; an event without it is always 'up') ──
  const follow = checking !== null && !pendingApproval ? checking : null;
  const followed = useMemo(() => (follow ? [follow] : []), [follow]);
  const landed = useLandings(followed);
  const landing: Landing = follow ? landed.get(follow.id) ?? 'checking' : 'up';
  /** Waiting for the host, whoever asked for that: nothing here may show it on a wall. */
  const waiting = pendingApproval || landing === 'held';
  const landingLine = sentLandingLine(landing, isVideo, config.mapOnly ? 'map' : 'wall');

  // Load source image for the photo dissolve.
  useEffect(() => {
    if (!uploading || isVideo) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setDissolving(true);
    };
    img.src = dataUrl;
  }, [uploading, dataUrl, isVideo]);

  // Run the golden-disintegration dissolve (photo only).
  useEffect(() => {
    if (!dissolving || !dissolveCanvasRef.current || !imgRef.current) return;
    const canvas = dissolveCanvasRef.current;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.offsetWidth * dpr;
    canvas.height = canvas.offsetHeight * dpr;

    const runner = new ShaderRunner(canvas.width, canvas.height);
    dissolveRunnerRef.current = runner;
    const startTs = performance.now();
    const params = { ...defaultParams('golden-disintegration'), uFade: 0, uIntensity: 1, uWarmth: 0.85 };

    const tick = () => {
      const elapsed = performance.now() - startTs;
      const linear = Math.min(elapsed / DISSOLVE_MS, 1);
      const fade = easeInOutCubic(linear);
      params.uFade = fade;
      setProgress(linear);

      const result = runner.draw(imgRef.current!, 'golden-disintegration', params);
      if (result) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(result, 0, 0, canvas.width, canvas.height);
        }
      }
      if (linear < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setDissolveDone(true);
        runner.dispose();
        dissolveRunnerRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafRef.current);
      runner.dispose();
      dissolveRunnerRef.current = null;
    };
  }, [dissolving]);

  // Layered, classy gold confetti on success. Platform events celebrate with
  // the event's own themed burst instead (SentCelebration below), which also
  // plays, softened, under reduced motion; one celebration, never two.
  useEffect(() => {
    if (!success || platform) return;
    const fire = (opts: confetti.Options) => confetti({ disableForReducedMotion: true, ...opts });

    // Opening shimmer: a wide, gentle fall of fine gold flakes.
    fire({
      particleCount: 70,
      spread: 100,
      startVelocity: 32,
      gravity: 0.85,
      scalar: 0.85,
      ticks: 260,
      origin: { y: 0.42 },
      colors: GOLD_DEEP,
    });

    const schedule = (ms: number, fn: () => void) => {
      const id = setTimeout(fn, ms);
      timeoutsRef.current.push(id);
    };

    // Symmetric side bursts a beat later.
    schedule(420, () => {
      fire({ particleCount: 50, angle: 60, spread: 70, startVelocity: 45, origin: { x: 0, y: 0.55 }, colors: GOLD_COLORS });
      fire({ particleCount: 50, angle: 120, spread: 70, startVelocity: 45, origin: { x: 1, y: 0.55 }, colors: GOLD_COLORS });
    });

    // A final, slow drift of large flakes for a luxurious settle.
    schedule(950, () => {
      fire({ particleCount: 28, spread: 120, startVelocity: 20, gravity: 0.6, scalar: 1.25, ticks: 320, origin: { y: 0.3 }, colors: GOLD_DEEP });
    });

    const timeouts = timeoutsRef.current;
    return () => {
      timeouts.forEach(clearTimeout);
      timeoutsRef.current = [];
    };
  }, [success]);

  // Clear any lingering timeouts on unmount.
  useEffect(() => () => timeoutsRef.current.forEach(clearTimeout), []);

  // Photo beam-up transform — float up + scale + slight perspective tilt.
  const beam = easeInQuart(progress);
  const photoStyle: React.CSSProperties = {
    transform: `translateY(${-beam * 64}px) scale(${1 + beam * 0.12})`,
    filter: `brightness(${1 + beam * 0.35})`,
  };
  // Radial gold bloom that blooms during dissolve and fades as it completes.
  const bloomOpacity = Math.sin(Math.min(progress, 1) * Math.PI) * 0.9;

  return (
    <div className="absolute inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-noir-900/95 vignette">
      {/* Platform: once it has landed, the event's own scene shows behind the
          success screen (the dark stage stays for the beam-up itself). */}
      {platform && success && <SentBackdrop theme={config.theme} magic={magic} />}
      {platform && <SentCelebration fire={success ? 1 : null} magic={magic} pendingApproval={pendingApproval} isVideo={isVideo} />}
      {/* The live wall's own menu bar (GuestNav: a top pill on larger
          screens, the bottom tab bar on phones), so the way on from here
          looks exactly like the wall. Booth is "here": tapping it is
          Take another. */}
      {platform && success && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center px-3 pt-safe-top [--safe-top:1.25rem]">
          <GuestNav current="booth" onActiveTap={onTakeAnother} barLayer="z-[60]" className="pointer-events-auto" />
        </div>
      )}
      <AnimatePresence mode="wait">
        {!success ? (
          <motion.div
            key="sending"
            exit={{ opacity: 0, scale: 1.04, transition: { duration: 0.5, ease: [0.4, 0, 0.2, 1] } }}
            className="relative flex w-full flex-col items-center gap-6 px-10"
          >
            {/* Soft radial gold bloom behind the subject */}
            <motion.div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-1/2 h-[120vmin] w-[120vmin] -translate-x-1/2 -translate-y-[58%] rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(var(--accent-rgb),0.30) 0%, rgba(var(--accent-rgb),0.12) 30%, transparent 62%)',
                opacity: bloomOpacity,
              }}
            />

            {/* Cinematic rising beam of light */}
            <GoldBeam play={dissolving || isVideo} />
            {/* Ambient motes after the dissolve / during video beam-up */}
            <GoldMotes play={dissolveDone || isVideo} />

            {/* Subject (photo dissolve or video beam-up) */}
            <div className="relative aspect-[9/16] h-auto max-h-72 w-52">
              {isVideo ? (
                /* Video: premium beam + scale-up (no pixel dissolve available) */
                <motion.div
                  initial={{ scale: 1, opacity: 1, rotateX: 0, y: 0, filter: 'brightness(1)' }}
                  animate={{
                    scale: [1, 1.06, 0.04],
                    opacity: [1, 1, 0],
                    rotateX: [0, 6, 26],
                    y: [0, -10, -380],
                    filter: ['brightness(1)', 'brightness(1.4)', 'brightness(2.2)'],
                  }}
                  transition={{ duration: 2.2, times: [0, 0.35, 1], ease: [0.5, 0, 0.2, 1] }}
                  style={{ perspective: '900px', transformStyle: 'preserve-3d' }}
                  className="h-full w-full"
                >
                  <div className="glass-strong flex h-full w-full items-center justify-center rounded-2xl border border-gold-400/25 glow-accent">
                    <Film className="h-9 w-9 text-gold-300/70" />
                  </div>
                </motion.div>
              ) : (
                /* Photo: WebGL shader dissolve with beam-up float/scale */
                <>
                  {!dissolving && (
                    <motion.img
                      src={dataUrl}
                      alt=""
                      className="w-full rounded-2xl shadow-2xl"
                      style={{ border: '1px solid rgba(var(--accent-rgb),0.3)' }}
                    />
                  )}
                  <canvas
                    ref={dissolveCanvasRef}
                    className="absolute inset-0 h-full w-full rounded-2xl"
                    style={{
                      display: dissolving ? 'block' : 'none',
                      ...photoStyle,
                      willChange: 'transform, filter',
                    }}
                  />
                </>
              )}
            </div>

            <div className="space-y-1 text-center">
              <p className="font-serif text-xl italic text-champagne/70">
                {isVideo ? 'Beaming your video up…' : 'Sending to the wall…'}
              </p>
              <div className="flex justify-center gap-1.5">
                {[0, 1, 2].map((i) => (
                  <motion.div
                    key={i}
                    className="h-1.5 w-1.5 rounded-full bg-gold-400/70"
                    animate={reduced ? undefined : { opacity: [0.25, 1, 0.25], scale: [0.85, 1.1, 0.85] }}
                    transition={reduced ? undefined : { duration: 1.2, repeat: Infinity, delay: i * 0.2, ease: 'easeInOut' }}
                  />
                ))}
              </div>
            </div>
          </motion.div>
        ) : (
          /* Success state */
          <motion.div
            key="success"
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            // The stack is vertically centred, so on a short phone its bottom
            // (Take Another / Live Wall / My Media) landed under the iPhone
            // home indicator. pb-safe-bottom COMPOSES with the design padding
            // via --safe-bottom (src/index.css) — a bare env() would win the
            // cascade and zero the gap on every non-notch device.
            // Platform: on a short phone (375x667) the stack is taller than the
            // screen, and a centred overflow cut BOTH ends off with no way to
            // reach them. Capped at the screen and scrolling inside itself, it
            // still centres when it fits and scrolls from the top when not.
            className={platform
              ? 'relative flex max-h-full w-full flex-col items-center gap-7 overflow-y-auto overscroll-contain px-8 pt-safe-top [--safe-top:2rem] sm:[--safe-top:5rem] pb-safe-bottom [--safe-bottom:6rem] sm:[--safe-bottom:2rem] text-center hide-scrollbar'
              : 'relative flex flex-col items-center gap-8 px-8 pb-safe-bottom [--safe-bottom:0rem] text-center'}
          >
            {/* Gentle ongoing ambient sparkle behind the emblem */}
            <GoldMotes play />

            {/* Platform events: the photo they just sent, small, in place of
                the emblem (a video gets a neutral film tile). Legacy keeps the
                emblem below exactly as shipped. */}
            {platform && !waiting ? (
              <WallLanding dataUrl={dataUrl} isVideo={isVideo} reduced={reduced} coming={landing !== 'up'} />
            ) : source === 'db' ? (
              <motion.div
                initial={reduced ? { opacity: 0 } : { scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.1, duration: reduced ? 0.2 : 0.6, ease: [0.16, 1, 0.3, 1] }}
                className="relative aspect-[9/16] w-20 overflow-hidden rounded-xl glow-accent"
                style={{ border: '1px solid rgba(var(--accent-rgb),0.35)' }}
              >
                {isVideo ? (
                  <div className="flex h-full w-full items-center justify-center bg-noir-800/80">
                    <Film className="h-7 w-7 text-gold-300/70" aria-hidden />
                  </div>
                ) : (
                  <img src={dataUrl} alt="The photo you just sent" className="h-full w-full object-cover" />
                )}
              </motion.div>
            ) : (
            /* Animated SCAGO emblem in a glowing foil halo */
            <motion.div
              initial={{ scale: 0.6, opacity: 0, rotate: -12 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ delay: 0.1, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              className="relative flex h-28 w-28 items-center justify-center"
            >
              <div className="absolute inset-0 rounded-full bg-foil opacity-90 glow-accent animate-pulse-glow" />
              <div className="absolute inset-[3px] rounded-full bg-noir-900/90" />
              <Emblem size={66} className="relative" />
            </motion.div>
            )}

            <div className="space-y-3">
              {/* Tasteful staggered reveal of "Sent!" */}
              <motion.h2
                initial={{ opacity: 0, y: 14, letterSpacing: '0.4em' }}
                animate={{ opacity: 1, y: 0, letterSpacing: '0em' }}
                transition={{ delay: 0.35, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                className="font-serif text-4xl text-foil"
                style={platform ? { filter: 'drop-shadow(0 2px 10px rgba(0,0,0,0.55))' } : undefined}
              >
                Sent!
              </motion.h2>
              {platform ? (
                /* One short line on a soft scrim: it sits over busy theme art
                   (a sunset, a village), where plain 70% text went unread. */
                <motion.p
                  aria-live="polite"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.55, duration: 0.6 }}
                  className="mx-auto max-w-xs rounded-2xl px-4 py-2.5 font-sans text-[15px] font-medium leading-snug text-ivory"
                  style={{
                    background: 'rgba(0,0,0,0.32)',
                    backdropFilter: 'blur(6px)',
                    WebkitBackdropFilter: 'blur(6px)',
                    textShadow: '0 1px 6px rgba(0,0,0,0.5)',
                  }}
                >
                  {config.mapOnly && pendingApproval ? mapPendingMessage(isVideo) : sentMessage(copy.thankYou, isVideo, pendingApproval, landingLine)}
                </motion.p>
              ) : (
              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.55, duration: 0.6 }}
                className="mx-auto max-w-xs font-sans text-sm leading-relaxed text-champagne/70"
              >
                {pendingApproval
                  ? `Your ${isVideo ? 'video' : 'photo'} was sent to the hosts for review — it joins the live wall once approved.`
                  : `Your ${isVideo ? 'video' : 'photo'} is on its way to the live wall.`}
                {copy.thankYou ? ` ${copy.thankYou}` : null}
              </motion.p>
              )}
            </div>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className="flex w-full max-w-xs flex-col gap-3"
            >
              {platform ? (
                <>
                  {/* Order: lib/postHandoff.sentScreenBlocks. On the guest's
                      own phone the shot comes first (Download and Share are
                      separate buttons; Download never opens the share sheet,
                      see KeepShotActions), then the album email ABOVE the
                      wall and take-another buttons (below them nobody saw it),
                      then the hand-off QR for a friend. On a shared booth
                      phone the QR leads: the guest standing there needs it. */}
                  {blocks.map((block) => {
                    switch (block) {
                      case 'keep':
                        return <KeepShotActions key="keep" dataUrl={dataUrl} blob={blob} mediaType={isVideo ? 'video' : 'image'} />;
                      case 'optin':
                        return <AlbumOptIn key="optin" surface="sent" look="booth" />;
                      case 'handoff':
                        return handoffTo !== null
                          ? <HandoffQrCard key="handoff" url={handoffTo} prominent={sharedDevice} pending={waiting} />
                          : null;
                      case 'wall':
                        // Wanderwall events: the payoff is the globe. The map
                        // page asks where the shot was taken and beams it down.
                        if (config.mapEnabled && postId !== null && !waiting) return (
                  <Link
                    key="wall"
                    to={pinHref(eventId, postId, config.mapWall, placeHint)}
                    className="pressable relative flex min-h-14 items-center justify-center gap-2.5 overflow-hidden rounded-xl px-4 font-label text-[13px] font-semibold uppercase tracking-wide transition-all hover:brightness-110 active:scale-95"
                    style={{
                      background: `linear-gradient(135deg, ${wallCta.from}, ${wallCta.to})`,
                      color: wallCta.text,
                      boxShadow: `0 10px 28px -10px rgba(${wallCta.glowRgb},0.85), inset 0 1px 0 rgba(255,255,255,0.35)`,
                    }}
                  >
                    <Globe2 className="relative h-5 w-5 shrink-0" aria-hidden />
                    <span className="relative">Pin it on the map</span>
                  </Link>
                        );
                        return (
                  /* The wall is the payoff: one big button spanning Download
                      and Share, in the theme's complementary colour. */
                  <Link
                    key="wall"
                    // The whole wall, not their own photo opened over it:
                    // theirs is already first, and a lightbox hid the fact
                    // that there is a wall of everyone else's to explore.
                    to={config.mapOnly ? mapHref(eventId, config.mapWall) : `${basePath}/wall`}
                    className="pressable relative flex min-h-14 items-center justify-center gap-2.5 overflow-hidden rounded-xl px-4 font-label text-[13px] font-semibold uppercase tracking-wide transition-all hover:brightness-110 active:scale-95"
                    style={{
                      background: `linear-gradient(135deg, ${wallCta.from}, ${wallCta.to})`,
                      color: wallCta.text,
                      boxShadow: `0 10px 28px -10px rgba(${wallCta.glowRgb},0.85), inset 0 1px 0 rgba(255,255,255,0.35)`,
                    }}
                  >
                    {!reduced && (
                      <motion.span
                        aria-hidden
                        initial={{ x: '-120%' }}
                        animate={{ x: '320%' }}
                        transition={{ delay: 1.5, duration: 1.1, ease: [0.4, 0, 0.2, 1] }}
                        className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -skew-x-12"
                        style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)' }}
                      />
                    )}
                    {config.mapOnly
                      ? <Globe2 className="relative h-5 w-5 shrink-0" aria-hidden />
                      : <LayoutGrid className="relative h-5 w-5 shrink-0" aria-hidden />}
                    <span className="relative">{config.mapOnly ? 'See the map' : 'See the live wall'}</span>
                  </Link>
                        );
                      case 'more':
                        return (
                  /* Back for another. Everything else (My photos, Upload,
                      the wall) is in the live wall's own menu bar below. */
                  <button
                    key="more"
                    onClick={onTakeAnother}
                    className="glass flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 font-label text-[11px] uppercase tracking-wide text-champagne/85 transition-colors hover:text-ivory active:scale-95"
                  >
                    <Camera className="h-4 w-4 shrink-0" aria-hidden />
                    Take another
                  </button>
                        );
                      default:
                        return null;
                    }
                  })}
                </>
              ) : (
              <>
              <button
                onClick={onTakeAnother}
                className="rounded-xl bg-foil px-6 py-4 font-label text-xs uppercase tracking-luxe text-[color:var(--on-accent)] glow-accent transition-all hover:brightness-110 active:scale-95"
              >
                Take Another
              </button>
              {/* Client-side <Link>s (BoothTopBar rule): a raw anchor here is a
                  full page load, which costs the guest a fresh camera
                  permission round-trip when they come back to the booth. */}
              <Link
                to={`${basePath}/wall`}
                className="glass flex items-center justify-center gap-2 rounded-xl px-6 py-4 font-label text-xs uppercase tracking-wide text-champagne/70 transition-colors hover:text-ivory"
              >
                <LayoutGrid className="h-4 w-4" />
                View the Live Wall
              </Link>
              <Link
                to={`${basePath}/me`}
                className="glass flex items-center justify-center gap-2 rounded-xl px-6 py-4 font-label text-xs uppercase tracking-wide text-champagne/70 transition-colors hover:text-ivory"
              >
                <Film className="h-4 w-4" />
                My Media
              </Link>
              </>
              )}

            </motion.div>

            {/* Footer lockup — SCAGO above the event name, never below */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.9, duration: 0.6 }}
              className="flex flex-col items-center gap-0.5"
            >
              {source === 'db' ? (
                // The platform eyebrow defaults to the event name: say it once.
                sendOffFooterLines(copy.eyebrow, copy.eventName).map((line, i) => (
                  <p
                    key={i}
                    className={`font-label text-[10px] uppercase tracking-luxe ${i === 0 ? 'text-gold-300/60' : 'text-champagne/45'}`}
                  >
                    {line}
                  </p>
                ))
              ) : (
                <>
                  <p className="font-label text-[10px] uppercase tracking-luxe text-gold-300/60">{copy.eyebrow}</p>
                  <p className="font-label text-[9px] uppercase tracking-luxe text-champagne/30">{copy.eventName}</p>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
