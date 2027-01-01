/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Presentational pieces for this stream's moments, plus their gallery
 * samples (see ./types). Props only: no data hooks, no supabase.
 *
 * The guest moments around the booth and the guest's own photos, for
 * PLATFORM events only (every caller gates on `source === 'db'`; the frozen
 * coded events keep their original markup):
 *
 *   • CameraBlockedScreen  the booth's camera error, Beamy asking for the camera
 *   • BoothWarmup          "Warming up the booth…" while the camera starts
 *   • SentBackdrop / SentCelebration   the "Sent!" moment in the event's theme
 *   • UploadDoneCard       the upload page's success
 *   • GuestStatusScreen    event ended / not open yet / not found
 *   • KeepsakesEmptyNote / ChallengesEmptyNote   the /me and /challenges empties
 *   • EventPhotosNote      /me on a phone with no photos of its own: the event's
 *
 * Phones get the 17 KB Beamy still, CSS-only motion. Nothing here ever renders
 * over a running camera: the warm-up unmounts the moment the camera is ready.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Images, LifeBuoy, Play, RefreshCw, Upload } from 'lucide-react';
import {
  BEAMY_STILL, BeamyLoader, BeamyNote, kitMagic, LivelyBeamy, MagicBurst, MagicCelebration, MagicField, MagicScope, type KitMagic,
} from '../Magic';
import PostImage from '../../ui/PostImage';
import ThemePackBackdrop, { hasThemeBackdrop } from '../../theme/ThemePackBackdrop';
import type { EventTheme } from '../../../lib/themePacks';
import type { CameraFailure } from '../../../lib/camera';
import type { MagicSample } from './types';
import { STATUS_LINES } from './statusLines';

/* ── Shared bits ─────────────────────────────────────────────────────── */

/**
 * Beamy with a speech bubble. `beside` puts the bubble to Beamy's right with a
 * left tail (a compact header on a phone); otherwise it sits above him.
 * Needs a MagicScope ancestor for the glow colour.
 */
function BeamySays({ line, size, beside = false, className = '' }: {
  line?: string;
  /** Tailwind height classes for the still, e.g. 'h-24 sm:h-36'. */
  size: string;
  beside?: boolean;
  className?: string;
}) {
  const art = (
    <LivelyBeamy className="shrink-0" glow={<div className="qc-beamy-glow" aria-hidden />}>
      <img
        src={BEAMY_STILL}
        alt=""
        aria-hidden
        width={360}
        height={330}
        decoding="async"
        className={`qc-beamy relative w-auto ${size} drop-shadow-[0_14px_22px_rgba(10,8,40,0.45)]`}
      />
    </LivelyBeamy>
  );
  if (beside) {
    return (
      <div className={`flex items-center gap-3 ${className}`}>
        {art}
        {line && <p key={line} data-tail="left" className="qc-bubble relative min-w-0 !text-[14px] text-left">{line}</p>}
      </div>
    );
  }
  return (
    <div className={`flex shrink-0 flex-col items-center ${className}`}>
      {line && <p key={line} className="qc-bubble relative mb-3 max-w-[260px] !text-[14px] text-center">{line}</p>}
      {art}
    </div>
  );
}

/**
 * The event's own scene behind a full-screen guest moment: the theme pack's
 * painted backdrop (with the content-page veil) when the event wears one,
 * otherwise the magic field in the event's colours. Decorative.
 */
export function GuestMagicBackdrop({ theme, magic, count = 14 }: { theme?: EventTheme; magic: KitMagic; count?: number }) {
  if (theme && hasThemeBackdrop(theme)) {
    return (
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <ThemePackBackdrop theme={theme} />
        <div className="tp-page-veil" />
      </div>
    );
  }
  return <MagicField magic={magic} count={count} glimmers={false} />;
}

/* ── 1. Booth camera error ───────────────────────────────────────────── */

export interface CameraHelp {
  /** Sentence-case heading. */
  title: string;
  /** Beamy's bubble (under about 60 characters). */
  line: string;
  /** A short sentence before the steps, or the whole explanation when there are no steps. */
  lead: string | null;
  /** The recovery, one action per step. */
  steps: string[] | null;
  /** Whether "Try again" can help (it cannot in a webview, where the same pre-flight throw recurs). */
  retry: boolean;
  /** The retry button's words (absent = "Try again"). */
  retryLabel?: string;
}

/**
 * The platform wording for each camera failure. Carries the SAME recovery
 * information as the legacy paragraphs in booth/CameraError (every branch of
 * the taxonomy, the iOS aA path, the in-app browser escape), only set out as
 * steps. `ios` / `inApp` are wording hints, never gates.
 */
export function platformCameraHelp(
  error: CameraFailure,
  env: { ios: boolean; inApp: boolean; noCameraBody: string; needsTap?: boolean; askAgain?: boolean },
): CameraHelp {
  switch (error) {
    case 'NotAllowedError':
      // The camera already worked on this page, so there is nothing to allow:
      // the browser only wants a tap before it hands the camera back.
      if (env.needsTap) {
        return {
          title: 'Your camera took a break',
          line: 'One tap and we’re back!',
          lead: 'Your browser paused the camera. Tap below to turn it back on.',
          steps: null,
          retry: true,
          retryLabel: 'Turn my camera back on',
        };
      }
      // An iPhone shows its question again when the ask comes from a tap, so
      // that is the whole screen. The settings steps wait until it is refused.
      // Android remembers a Block, so it goes straight to the steps.
      if (env.askAgain && env.ios) {
        return {
          title: 'Let’s switch your camera on',
          line: 'I need your camera for this one!',
          lead: 'Tap below, then choose Allow when your iPhone asks.',
          steps: null,
          retry: true,
          retryLabel: 'Turn my camera on',
        };
      }
      return {
        title: 'Let’s switch your camera on',
        line: 'I need your camera for this one!',
        lead: 'Your browser is keeping the camera from the booth. To allow it:',
        steps: env.ios
          ? [
              'Tap the page menu at the left of Safari’s address bar (a small page with lines, or “aA”)',
              'Open Website Settings (it may be under More or ⋯), then Camera, then Allow',
              'Or open the Settings app, then Apps, then Safari, then Camera',
              'Come back here and tap Try again',
            ]
          : [
              'Tap the camera icon in your browser’s address bar',
              'Choose Allow',
              'Refresh the page, or tap Try again',
            ],
        retry: true,
      };
    case 'NotFoundError':
      return { title: 'No camera on this device', line: 'I can’t find a camera here.', lead: env.noCameraBody, steps: null, retry: true };
    case 'webview':
      return env.inApp
        ? {
            title: 'Open this in your browser',
            line: 'This app won’t lend me its camera.',
            lead: 'This in-app browser can’t use the camera.',
            steps: ['Tap the ⋯ (or share) button', 'Choose Open in Safari or Open in Chrome', 'Try the booth again there'],
            retry: false,
          }
        : {
            title: 'Open this in your browser',
            line: 'This browser won’t lend me its camera.',
            lead: 'This browser can’t open the camera here.',
            steps: ['Copy this page’s link', 'Paste it into Safari or Chrome', 'Try the booth again there'],
            retry: false,
          };
    case 'NotReadableError':
      return {
        title: 'Your camera is busy',
        line: 'Another app is using your camera.',
        lead: null,
        steps: ['Close the other app, or other browser tabs using the camera', 'Tap Try again'],
        retry: true,
      };
    case 'OverconstrainedError':
      return {
        title: 'Your camera didn’t start',
        line: 'Your camera didn’t like my settings.',
        lead: 'Your camera couldn’t start with the settings we asked for. Try again, or upload a photo below.',
        steps: null,
        retry: true,
      };
    default:
      return {
        title: 'Can’t reach your camera',
        line: 'I can’t reach your camera right now.',
        lead: 'Please check your device settings, then try again.',
        steps: null,
        retry: true,
      };
  }
}

const WAY_OUT = 'glass min-h-11 rounded-xl flex items-center justify-center gap-2 font-label uppercase tracking-luxe text-[11px] text-champagne/80';

/**
 * The booth's camera error on a platform event: Beamy asks for the camera,
 * the steps get the guest back, and the ways out (upload, the wall, a report)
 * are all still there. `report` is the real ReportIssueButton (or nothing).
 */
export function CameraBlockedScreen({ help, magic, onRetry, uploadHref, wallHref, report, footer }: {
  help: CameraHelp;
  magic: KitMagic;
  onRetry?: () => void;
  uploadHref: string;
  wallHref: string;
  report?: ReactNode;
  footer?: string;
}) {
  return (
    <div className="absolute inset-0 overflow-y-auto overscroll-contain">
      <MagicScope magic={magic} field count={10} className="flex min-h-full items-center justify-center px-4 py-8 sm:px-8">
        <div className="relative flex w-full max-w-sm flex-col items-center gap-4 animate-rise-in sm:max-w-3xl sm:flex-row sm:items-center sm:justify-center sm:gap-12">
          {/* Phone: a compact header, bubble beside Beamy. Wider: Beamy stands
              beside the card with the bubble over his head. */}
          <BeamySays line={help.line} size="h-20" beside className="self-start sm:hidden" />
          <BeamySays line={help.line} size="h-40" className="hidden sm:flex" />

          <div className="glass-strong flex w-full max-w-sm flex-col gap-5 rounded-3xl p-6 sm:p-8">
            <div className="space-y-2">
              <h2 className="font-serif text-2xl leading-tight text-ivory">{help.title}</h2>
              {help.lead && <p className="font-sans text-sm leading-relaxed text-champagne/75">{help.lead}</p>}
            </div>
            {help.steps && (
              <ol className="flex flex-col gap-2.5">
                {help.steps.map((s, i) => (
                  <li key={s} className="flex items-start gap-3">
                    <span aria-hidden className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-foil font-sans text-[12px] font-semibold text-[color:var(--on-accent)]">
                      {i + 1}
                    </span>
                    <span className="font-sans text-sm leading-snug text-champagne/85">{s}</span>
                  </li>
                ))}
              </ol>
            )}

            {help.retry && onRetry && (
              <button
                onClick={onRetry}
                className="bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-xs px-8 min-h-12 rounded-xl flex items-center justify-center gap-2.5 hover:brightness-110 transition-all active:scale-95"
              >
                <RefreshCw className="w-4 h-4" aria-hidden />
                {help.retryLabel ?? 'Try again'}
              </button>
            )}

            <div className="flex flex-col items-stretch gap-2">
              <p className="font-label text-[10px] uppercase tracking-luxe text-champagne/55">Or, without the camera</p>
              <Link to={uploadHref} className={WAY_OUT}>
                <Upload className="w-4 h-4" aria-hidden />
                Upload a photo instead
              </Link>
              <Link to={wallHref} className={WAY_OUT}>
                <Images className="w-4 h-4" aria-hidden />
                See the wall
              </Link>
              {report}
            </div>

            {footer && (
              <p className="text-center font-label text-[10px] uppercase tracking-luxe text-champagne/45">{footer}</p>
            )}
          </div>
        </div>
      </MagicScope>
    </div>
  );
}

/* ── 2. Starting the camera ──────────────────────────────────────────── */

/** Beamy in place of the spinner while the booth's camera starts. `children` = the slow-camera ways out. */
export function BoothWarmup({ magic, slow, children }: { magic: KitMagic; slow: boolean; children?: ReactNode }) {
  return (
    <MagicScope magic={magic} className="flex w-full max-w-xs flex-col items-center gap-4">
      <BeamyLoader
        size="md"
        label={slow ? 'Still trying to reach your camera…' : 'Warming up the booth…'}
        className="text-ivory [text-shadow:0_1px_10px_rgba(0,0,0,0.75)]"
      />
      {children}
    </MagicScope>
  );
}

/* ── 3. Sent! ────────────────────────────────────────────────────────── */

/** The event's scene behind the "Sent!" screen, fading in under the content. */
export function SentBackdrop({ theme, magic }: { theme?: EventTheme; magic: KitMagic }) {
  return (
    <MagicScope magic={magic} className="pointer-events-none !absolute inset-0" style={{ animation: 'qc-fade 0.7s ease-out both' }}>
      <GuestMagicBackdrop theme={theme} magic={magic} count={14} />
    </MagicScope>
  );
}

/** Beamy's line for the Sent! moment. Pending approval never claims the wall. */
export function sentLine(pendingApproval: boolean, isVideo: boolean): string {
  if (pendingApproval) return 'Sent! The hosts will take a look.';
  return isVideo ? 'Your video just hit the wall!' : 'Your shot just hit the wall!';
}

/**
 * The themed burst and Beamy for "Sent!". It leads on platform events in
 * place of the canvas confetti, and under reduced motion it softens instead
 * of disappearing, so every guest gets the moment.
 */
export function SentCelebration({ fire, magic, pendingApproval, isVideo }: {
  fire: number | string | boolean | null | undefined;
  magic: KitMagic;
  pendingApproval: boolean;
  isVideo: boolean;
}) {
  // The burst alone: the Sent! screen's lower half holds the caption, points
  // and the save/share buttons, and a Beamy rising over them hid the text.
  void pendingApproval; void isVideo;
  return <MagicCelebration fire={fire} magic={magic} count={56} beamy={false} />;
}

/* ── 4. Upload done ──────────────────────────────────────────────────── */

const FAN = [
  { rot: -9, x: '-46%', y: '8px' },
  { rot: 0, x: '0%', y: '0px' },
  { rot: 9, x: '46%', y: '8px' },
];

/**
 * The upload page's success: a burst of the event's particles, a little fan of
 * the photos that went up, and Beamy. `thumbs` are object URLs the page
 * already holds (images only); `fire` replays the burst.
 */
export function UploadDoneCard({ posted, failed, thumbs, magic, fire, onMore, onWall, words = null }: {
  posted: number;
  /** Some are not up yet (Photo AI looks first, or the host does): what to say instead. */
  words?: { beamy: string; title: string; line: string } | null;
  failed: number;
  thumbs: string[];
  magic: KitMagic;
  fire: number | string;
  onMore: () => void;
  onWall: () => void;
}) {
  const shown = thumbs.slice(0, 3);
  const fan = shown.length === 1 ? [FAN[1]] : shown.length === 2 ? [FAN[0], FAN[2]] : FAN;
  return (
    <MagicScope magic={magic} className="w-full max-w-sm sm:max-w-2xl">
      <MagicBurst key={fire} magic={magic} count={30} />
      <div className="liquid-glass relative flex flex-col items-center gap-6 rounded-3xl p-7 text-center sm:flex-row sm:gap-10 sm:p-10 sm:text-left">
        <div className="flex shrink-0 flex-col items-center">
          {shown.length > 0 && (
            <div className="relative mb-4 h-36 w-44" aria-hidden>
              {shown.map((src, i) => (
                <div key={src} className="absolute left-1/2 top-0 w-[86px]" style={{ transform: `translateX(calc(-50% + ${fan[i].x})) translateY(${fan[i].y}) rotate(${fan[i].rot}deg)` }}>
                  <div className="qc-rise" style={{ ['--qc-delay' as string]: `${0.15 + i * 0.12}s` }}>
                    <img
                      src={src}
                      alt=""
                      className="aspect-[3/4] w-full rounded-lg object-cover"
                      style={{ boxShadow: '0 0 0 2px rgba(255,255,255,0.85), 0 14px 26px -10px rgba(0,0,0,0.7)' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          <BeamySays
            line={words?.beamy ?? (posted === 1 ? 'Your shot is up on the wall!' : 'Your shots are up on the wall!')}
            size={shown.length > 0 ? 'h-16' : 'h-24'}
          />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif italic text-3xl text-foil-static">{words?.title ?? 'On the wall'}</h2>
          <p aria-live="polite" className={`mt-2 font-sans text-sm ${words ? 'text-brand-fg/85' : 'text-brand-muted/65'}`}>
            {words ? (
              <>{words.line}{failed > 0 && ` ${failed} couldn’t be posted.`}</>
            ) : (
              <>
                {posted} {posted === 1 ? 'item is' : 'items are'} now live
                {failed > 0 && ` · ${failed} couldn’t be posted`}.
              </>
            )}
          </p>
          <div className="mt-7 flex gap-3">
            <button onClick={onMore}
              className="pressable flex-1 rounded-2xl px-4 min-h-12 font-label uppercase tracking-luxe text-[11px] text-brand-fg bg-white/[0.07] border border-white/10 transition-colors">
              Upload more
            </button>
            <button onClick={onWall}
              className="pressable flex-1 bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[11px] rounded-2xl px-4 min-h-12">
              View the wall
            </button>
          </div>
        </div>
      </div>
    </MagicScope>
  );
}

/* ── 5. Event ended / not open yet / not found ───────────────────────── */

/**
 * A full-screen guest status page with the event's own scene and Beamy in
 * place of the icon circle. Keeps the page's h1 and every action it is given.
 */
export function GuestStatusScreen({ magic = kitMagic({ pack: null }), theme, line, eyebrow, title, body, children }: {
  /** The event's magic; omitted = the Beamwall look (no event, e.g. not found). */
  magic?: KitMagic;
  theme?: EventTheme;
  line: string;
  eyebrow: string;
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <div className="absolute inset-0 overflow-y-auto app-bg">
      <MagicScope magic={magic} className="flex min-h-full items-center justify-center p-6 sm:p-10">
        <GuestMagicBackdrop theme={theme} magic={magic} count={14} />
        <div className="relative flex w-full max-w-sm flex-col items-center gap-5 text-center animate-rise-in sm:max-w-3xl sm:flex-row sm:justify-center sm:gap-14 sm:text-left">
          <BeamySays line={line} size="h-28 sm:h-44" />
          <div className="flex min-w-0 flex-col items-center gap-3 sm:max-w-md sm:items-start">
            <p className="font-label uppercase tracking-luxe text-[10px] text-champagne/55">{eyebrow}</p>
            <h1 className="font-serif italic text-3xl sm:text-4xl text-foil-static">{title}</h1>
            {body && <p className="font-sans text-sm leading-relaxed text-champagne/70">{body}</p>}
            {children}
          </div>
        </div>
      </MagicScope>
    </div>
  );
}

/* ── 6 + 7. Empty states ─────────────────────────────────────────────── */

const CTA = 'pressable inline-flex items-center gap-2 bg-foil text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[11px] px-8 min-h-12 rounded-2xl glow-accent';

/** /me with nothing yet: same copy and actions as before, with Beamy. */
export function KeepsakesEmptyNote({ magic, boothHref, wallHref }: { magic: KitMagic; boothHref: string; wallHref: string }) {
  return (
    <MagicScope magic={magic} className="flex flex-col items-center py-10 px-2 sm:py-14">
      <BeamyNote
        line="Your shots will land right here!"
        layout="row"
        size="lg"
        title={<span className="font-serif italic text-2xl font-normal text-foil-static">Nothing here yet</span>}
        body={<span className="block max-w-xs text-brand-muted">Step up to the booth and take your first shot. It lands here the moment you post it.</span>}
      >
        <Link to={boothHref} className={CTA}>
          <Camera size={15} strokeWidth={1.8} aria-hidden />
          Open the booth
        </Link>
      </BeamyNote>

      <div className="mt-8 max-w-md liquid-glass rounded-2xl px-4 py-3.5 text-left">
        <p className="font-label uppercase tracking-luxe text-[10px] text-brand-muted/70 mb-1.5">Taken photos already?</p>
        <p className="font-sans text-xs text-brand-muted/80 leading-relaxed">
          This page shows the moments from <em>this</em> phone or browser. If you used a different
          one, or a private window, open the booth link there and they’ll be waiting.
        </p>
        <Link
          to={wallHref}
          className="pressable mt-3 inline-flex items-center gap-2 min-h-11 font-label uppercase tracking-luxe text-[10px] text-[color:var(--color-accent)]"
        >
          See the live wall instead
        </Link>
      </div>
    </MagicScope>
  );
}

export interface EventPhoto {
  id: string;
  url: string;
  isVideo: boolean;
  /** Opens this photo on the event's wall (or its map). */
  href: string;
}

/** /me on a phone that took no photos, at an event that has some. Hosts share
 *  this link after the party, so it opens on the party, not on "nothing here". */
export function EventPhotosNote({ magic, photos, wallHref, boothHref, onMap = false, onOpen }: {
  magic: KitMagic;
  photos: readonly EventPhoto[];
  wallHref: string;
  boothHref: string;
  /** The event's photos live on a map, not a wall. */
  onMap?: boolean;
  onOpen?: (to: 'photo' | 'all' | 'booth') => void;
}) {
  return (
    <MagicScope magic={magic} className="flex flex-col items-center gap-6">
      <ul className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
        {photos.map((p, i) => (
          <li key={p.id}>
            <Link
              to={p.href}
              onClick={() => onOpen?.('photo')}
              aria-label={`Open ${p.isVideo ? 'video' : 'photo'} ${i + 1} of ${photos.length}`}
              className="pressable group relative block aspect-[9/16] overflow-hidden rounded-2xl liquid-glass"
            >
              {p.isVideo ? (
                <>
                  <video src={`${p.url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" aria-hidden />
                  <span className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white" aria-hidden>
                    <Play size={14} fill="currentColor" />
                  </span>
                </>
              ) : (
                <PostImage
                  src={p.url}
                  alt=""
                  displayWidth={280}
                  priority={i < 2}
                  eager={i < 4}
                  className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                />
              )}
            </Link>
          </li>
        ))}
      </ul>

      <Link to={wallHref} onClick={() => onOpen?.('all')} className={CTA}>
        <Images size={15} strokeWidth={1.8} aria-hidden />
        {onMap ? 'See them all on the map' : 'See them all on the wall'}
      </Link>

      <BeamyNote
        line="Room for one more!"
        layout="row"
        size="sm"
        title={<span className="font-serif italic text-xl font-normal text-foil-static">Want to be in it?</span>}
        body={<span className="block max-w-xs text-brand-muted">Photos you take on this phone show up here, ready to save. Used another phone? Open this page there.</span>}
      >
        <Link
          to={boothHref}
          onClick={() => onOpen?.('booth')}
          className="pressable inline-flex min-h-11 items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.07] px-6 font-label text-[11px] uppercase tracking-luxe text-brand-fg"
        >
          <Camera size={15} strokeWidth={1.8} aria-hidden />
          Open the booth
        </Link>
      </BeamyNote>
    </MagicScope>
  );
}

/** /challenges with none: same copy and action as before, with Beamy. */
export function ChallengesEmptyNote({ magic, boothHref }: { magic: KitMagic; boothHref: string }) {
  return (
    <MagicScope magic={magic} className="flex flex-col items-center py-10 px-2 sm:py-14">
      <BeamyNote
        line="No challenges today, just great photos!"
        layout="row"
        size="lg"
        title={<span className="font-serif italic text-2xl font-normal text-foil-static">No challenges yet</span>}
        body={<span className="block max-w-xs text-brand-muted">This event hasn’t added any challenges. Step into the booth and capture a moment for the wall.</span>}
      >
        <Link to={boothHref} className={CTA}>
          <Camera className="w-4 h-4" aria-hidden /> Open the booth
        </Link>
      </BeamyNote>
    </MagicScope>
  );
}

/* ── Gallery samples ─────────────────────────────────────────────────── */

const SAMPLE_SHOTS = ['/events/lynxxx/wall/lynxxx-1.jpg', '/events/lynxxx/wall/lynxxx-2.jpg', '/events/lynxxx/wall/lynxxx-3.jpg'];
const noop = () => {};

/** The real booth, /me and /challenges pages lay the theme's content veil
 *  over the scene (EventBackground); the gallery stage paints the bare scene,
 *  so these samples add the same veil to be read as they are live. */
function OnContentPage({ pack, children }: { pack: string | null; children: ReactNode }) {
  return (
    <>
      {pack !== null && <div className="tp-page-veil" aria-hidden />}
      <div className="relative">{children}</div>
    </>
  );
}

function sampleTheme(pack: string | null): EventTheme | undefined {
  return pack ? { pack } : undefined;
}

/** Stand-in for ReportIssueButton (which opens the support desk). */
const SAMPLE_REPORT = (
  <button type="button" className="pressable min-h-11 rounded-xl flex items-center justify-center gap-2 font-label uppercase tracking-luxe text-[10px] text-champagne/60">
    <LifeBuoy size={14} aria-hidden />
    Report a problem
  </button>
);

const CAMERA_CASES: { id: string; title: string; error: CameraFailure; ios?: boolean; inApp?: boolean; needsTap?: boolean; askAgain?: boolean }[] = [
  { id: 'camera-ask-again', title: 'Camera refused once (iPhone)', error: 'NotAllowedError', ios: true, askAgain: true },
  { id: 'camera-blocked-iphone', title: 'Camera blocked (iPhone)', error: 'NotAllowedError', ios: true },
  { id: 'camera-blocked-android', title: 'Camera blocked (Android / desktop)', error: 'NotAllowedError' },
  { id: 'camera-needs-tap', title: 'Camera paused, one tap brings it back', error: 'NotAllowedError', ios: true, needsTap: true },
  { id: 'camera-in-app-browser', title: 'Camera in an in-app browser', error: 'webview', inApp: true },
  { id: 'camera-busy', title: 'Camera busy in another app', error: 'NotReadableError' },
  { id: 'camera-not-found', title: 'No camera on the device', error: 'NotFoundError' },
  { id: 'camera-unknown', title: 'Camera unavailable (other)', error: 'unknown' },
];

export const SAMPLES: MagicSample[] = [
  ...CAMERA_CASES.map((c): MagicSample => ({
    id: c.id,
    title: c.title,
    where: '/e/:slug/booth',
    audience: 'guest',
    full: true,
    render: ({ magic }) => (
      <CameraBlockedScreen
        help={platformCameraHelp(c.error, {
          ios: c.ios === true,
          inApp: c.inApp === true,
          needsTap: c.needsTap === true,
          askAgain: c.askAgain === true,
          noCameraBody: 'We couldn’t find a camera on this device. You can still upload a photo or see the wall below.',
        })}
        magic={magic}
        onRetry={noop}
        uploadHref="#upload"
        wallHref="#wall"
        report={SAMPLE_REPORT}
        footer="Ada & Tunde’s Wedding"
      />
    ),
  })),
  {
    id: 'booth-warmup',
    title: 'Starting the camera',
    where: '/e/:slug/booth',
    audience: 'guest',
    render: ({ magic, pack }) => (
      <OnContentPage pack={pack}><div className="flex justify-center py-6"><BoothWarmup magic={magic} slow={false} /></div></OnContentPage>
    ),
  },
  {
    id: 'booth-warmup-slow',
    title: 'Camera slow to start (after 8 s)',
    where: '/e/:slug/booth',
    audience: 'guest',
    render: ({ magic, pack }) => (
      <OnContentPage pack={pack}><div className="flex justify-center py-6">
        <BoothWarmup magic={magic} slow>
          <div className="flex w-full flex-col items-stretch gap-2">
            <Link to="#upload" className={WAY_OUT}><Upload className="w-4 h-4" aria-hidden />Upload a photo instead</Link>
            <Link to="#wall" className={WAY_OUT}><Images className="w-4 h-4" aria-hidden />See the wall</Link>
          </div>
        </BoothWarmup>
      </div></OnContentPage>
    ),
  },
  {
    id: 'sent-burst',
    title: 'Sent! (tap Replay effects)',
    where: '/e/:slug/booth, after a capture',
    audience: 'guest',
    full: true,
    render: ({ magic, pack, replay }) => (
      <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-noir-900/95">
        <SentBackdrop theme={sampleTheme(pack)} magic={magic} />
        <div className="relative flex flex-col items-center gap-5 text-center">
          <img src={SAMPLE_SHOTS[0]} alt="" className="aspect-[3/4] w-24 rounded-lg object-cover" style={{ boxShadow: '0 0 0 2px var(--color-accent)' }} />
          <h2 className="font-serif text-4xl text-foil">Sent!</h2>
          <p className="max-w-xs font-sans text-sm text-champagne/80">Your photo is on its way to the live wall.</p>
        </div>
        <SentCelebration fire={replay} magic={magic} pendingApproval={false} isVideo={false} />
      </div>
    ),
  },
  {
    id: 'upload-done',
    title: 'Upload finished (tap Replay effects)',
    where: '/e/:slug/upload',
    audience: 'guest',
    full: true,
    render: ({ magic, replay }) => (
      <div className="flex flex-1 items-center justify-center py-10">
        <UploadDoneCard posted={3} failed={0} thumbs={SAMPLE_SHOTS} magic={magic} fire={replay} onMore={noop} onWall={noop} />
      </div>
    ),
  },
  {
    id: 'upload-done-one',
    title: 'Upload finished, one photo, one failed',
    where: '/e/:slug/upload',
    audience: 'guest',
    render: ({ magic, replay }) => (
      <div className="flex flex-1 items-center justify-center py-10">
        <UploadDoneCard posted={1} failed={1} thumbs={SAMPLE_SHOTS.slice(0, 1)} magic={magic} fire={replay} onMore={noop} onWall={noop} />
      </div>
    ),
  },
  {
    id: 'event-ended',
    title: 'This event has ended',
    where: '/e/:slug (ended)',
    audience: 'guest',
    full: true,
    render: ({ magic, pack }) => (
      <GuestStatusScreen
        magic={magic}
        theme={sampleTheme(pack)}
        line={STATUS_LINES.ended}
        eyebrow="Ada & Tunde"
        title="That’s a wrap"
        body="Thank you for celebrating with us."
      >
        <Link to="#album" className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-full bg-foil px-6 font-label uppercase tracking-luxe text-[11px] text-[color:var(--on-accent)]">
          See the event album →
        </Link>
      </GuestStatusScreen>
    ),
  },
  {
    id: 'event-not-open',
    title: 'Not open just yet',
    where: '/e/:slug (draft)',
    audience: 'guest',
    full: true,
    render: ({ magic, pack }) => (
      <GuestStatusScreen
        magic={magic}
        theme={sampleTheme(pack)}
        line={STATUS_LINES.notOpen}
        eyebrow="Ada & Tunde"
        title="Not open just yet"
        body="Your host is still putting the finishing touches to this one. Check the link again closer to the event. Nothing is wrong with your QR code."
      />
    ),
  },
  {
    id: 'event-not-found',
    title: 'Event not found (platform build, default look)',
    where: '/e/:slug (no such event)',
    audience: 'guest',
    full: true,
    render: () => (
      <GuestStatusScreen
        line={STATUS_LINES.notFound}
        eyebrow="Photo Booth"
        title="Event not found"
        body="We couldn't find an event at this address. Double-check the link or QR code you were given. If the event hasn't gone live yet, ask your host."
      />
    ),
  },
  {
    id: 'me-empty',
    title: 'My photos, nothing yet',
    where: '/e/:slug/me',
    audience: 'guest',
    render: ({ magic, pack }) => <OnContentPage pack={pack}><KeepsakesEmptyNote magic={magic} boothHref="#booth" wallHref="#wall" /></OnContentPage>,
  },
  {
    id: 'me-event-photos',
    title: "My photos, none from this phone: the event's own",
    where: '/e/:slug/me',
    audience: 'guest',
    render: ({ magic, pack }) => (
      <OnContentPage pack={pack}>
        <EventPhotosNote
          magic={magic}
          photos={[...SAMPLE_SHOTS, ...SAMPLE_SHOTS].map((url, i) => ({ id: String(i), url, isVideo: false, href: '#photo' }))}
          wallHref="#wall"
          boothHref="#booth"
        />
      </OnContentPage>
    ),
  },
  {
    id: 'challenges-empty',
    title: 'Challenges, none set',
    where: '/e/:slug/challenges',
    audience: 'guest',
    render: ({ magic, pack }) => <OnContentPage pack={pack}><ChallengesEmptyNote magic={magic} boothHref="#booth" /></OnContentPage>,
  },
];
