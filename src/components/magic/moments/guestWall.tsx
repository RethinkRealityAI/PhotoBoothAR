/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Presentational pieces for this stream's moments, plus their gallery
 * samples (see ./types). Props only: no data hooks, no supabase.
 *
 * Guest wall stream: the live wall (projector, TV, phone), its leaderboard
 * and the day-of manager console. Every piece here is PLATFORM ONLY; the
 * callers (wall/EmptyWall, wall/LeaderboardView, Wall) keep the frozen
 * legacy output when their platform signal is off.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Camera } from 'lucide-react';
import { BEAMY_STILL, BeamyLoader, BeamyNote, LivelyBeamy, MagicScope, type KitMagic } from '../Magic';
import BeamyBuddy from '../../host/create/BeamyBuddy';
import { ParticleShape } from '../../host/create/MagicField';
import { magicField } from '../../../lib/wizard/createMagic';
import { motionAttrs } from '../../../lib/beamyMotion';
import { beatClip, nextLineIndex, type GreeterClip } from '../../../lib/authBeamy';
import { usePrefersReducedMotion } from '../../wall/wallHooks';
import { QRPanel } from '../../wall/WallQRCodes';
import type { MagicSample } from './types';

/* ── The empty live wall ─────────────────────────────────────────────── */

/** Beamy's lines while the room waits for the first photo (under 60 characters each). */
export const WALL_WAITING_LINES = [
  'Who’s going first?',
  'Your photo lands right here.',
  'I saved the best spot for you.',
] as const;
/** Slow on purpose: a projector runs for hours, and a bubble that chatters is noise. */
const WAITING_LINE_MS = 9000;
const WAITING_CLIPS: readonly GreeterClip[] = ['Wave', 'Hop', 'SideEye'];

/** Three waiting frames, hand-placed so the group reads as a composition. */
const WAITING_FRAMES = [
  { left: 'calc(var(--fw) * 0.55)', rot: -7, delay: 0 },
  { left: '50%', rot: 2, delay: 2.4, middle: true },
  { left: 'calc(100% - var(--fw) * 0.55)', rot: 8, delay: 4.8 },
] as const;

/* Sizes are container units (the root is a size container), so the same
   composition fills a 1920×1080 projector, a laptop and a phone, and the
   gallery's scaled screen, without reading the browser viewport. Motion is
   transform/opacity only; under reduced motion ([data-content-motion=soft])
   it slows and shrinks instead of stopping. */
const WAITING_CSS = `
.ww-root { container-type: size; }
/* The content box is its own size container, so every cq size below is
   measured against the room actually left for it (between the header and
   the challenge pill on a live wall), not the whole screen. */
.ww-stage { container-type: size; }
/* A wide, short screen (a phone on its side) lays out in a row. */
@container (min-aspect-ratio: 3 / 2) { .ww-stage { flex-direction: row; } }
/* Short rooms (a small phone once the header, tab bar and challenge pill are
   taken out) tighten the column so the button never reaches the pill. */
@container (max-height: 600px) and (max-width: 759px) {
  .ww-frames { --fw: clamp(44px, min(12.5cqw, 15cqh), 520px); }
  .ww-beamy { height: clamp(56px, min(22cqw, 16cqh), 720px) !important; }
  .ww-cta { margin-top: 14px !important; }
}
@container (max-height: 470px) {
  .ww-hint { display: none; }
  .ww-frames { --fw: clamp(40px, min(12.5cqw, 12cqh), 520px); margin-bottom: 12px !important; }
  .ww-beamy { height: clamp(52px, 14cqh, 720px) !important; }
  .ww-bubble { font-size: 13px !important; margin-bottom: 6px !important; }
}
/* The smallest phones and a phone on its side: the frames step out and the
   title fits the height. */
@container (max-height: 380px) {
  .ww-frames { display: none; }
  .ww-title { font-size: max(20px, min(11cqh, 6cqw)) !important; }
}
.ww-halo {
  position: absolute; left: 50%; top: 50%;
  width: min(130cqw, 170cqh); aspect-ratio: 1;
  translate: -50% -50%;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--qc-b) 24%, transparent) 0%, color-mix(in srgb, var(--qc-a) 9%, transparent) 38%, transparent 66%);
  animation: ww-breathe 9s ease-in-out infinite;
  pointer-events: none;
}
@keyframes ww-breathe { 0%, 100% { opacity: 0.55; transform: scale(1); } 50% { opacity: 1; transform: scale(1.06); } }
.ww-frames {
  --fw: clamp(68px, min(12.5cqw, 23cqh), 520px);
  position: relative;
  width: calc(var(--fw) * 2.9);
  height: calc(var(--fw) * 1.65);
}
.ww-frame {
  position: absolute; bottom: 0;
  width: var(--fw); aspect-ratio: 3 / 4;
  margin-left: calc(var(--fw) * -0.5);
  border-radius: calc(var(--fw) * 0.07);
  border: 1px solid color-mix(in srgb, var(--qc-c) 50%, transparent);
  background: linear-gradient(160deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02) 55%, color-mix(in srgb, var(--qc-b) 16%, transparent));
  box-shadow:
    0 calc(var(--fw) * 0.12) calc(var(--fw) * 0.26) calc(var(--fw) * -0.1) rgba(0,0,0,0.6),
    0 0 calc(var(--fw) * 0.22) calc(var(--fw) * -0.06) color-mix(in srgb, var(--qc-c) 40%, transparent);
  overflow: hidden;
  transform: rotate(var(--rot));
  animation: ww-float 11s ease-in-out infinite;
  animation-delay: var(--delay);
}
.ww-frame[data-middle] { --fw2: calc(var(--fw) * 1.18); width: var(--fw2); margin-left: calc(var(--fw2) * -0.5); z-index: 1; }
.ww-frame::after {
  content: ''; position: absolute; inset: -10% -80%;
  background: linear-gradient(105deg, transparent 42%, rgba(255,255,255,0.18) 50%, transparent 58%);
  transform: translateX(-60%);
  animation: ww-sheen 8s ease-in-out infinite;
  animation-delay: var(--delay);
}
@keyframes ww-float {
  0%, 100% { transform: translate3d(0, 0, 0) rotate(var(--rot)); }
  50% { transform: translate3d(0, calc(var(--fw) * -0.07), 0) rotate(calc(var(--rot) + 1.5deg)); }
}
@keyframes ww-sheen { 0%, 55% { transform: translateX(-60%); } 100% { transform: translateX(60%); } }
.ww-hint { animation: ww-pulse 4.5s ease-in-out infinite; }
@keyframes ww-pulse { 0%, 100% { opacity: 0.6; } 50% { opacity: 1; } }
[data-content-motion="soft"] .ww-halo { animation-duration: 18s; }
[data-content-motion="soft"] .ww-frame { animation-name: ww-float-soft; animation-duration: 16s; }
[data-content-motion="soft"] .ww-frame::after { animation-duration: 14s; }
[data-content-motion="soft"] .ww-hint { animation-duration: 9s; }
@keyframes ww-float-soft {
  0%, 100% { transform: translate3d(0, 0, 0) rotate(var(--rot)); }
  50% { transform: translate3d(0, calc(var(--fw) * -0.03), 0) rotate(var(--rot)); }
}
`;

/** The theme's particles alone (no aurora: the wall paints its own glow). */
function WaitingParticles({ magic, count = 14 }: { magic: KitMagic; count?: number }) {
  return (
    <div className="qc-particles pointer-events-none absolute inset-0 overflow-hidden" data-kind={magic.kind} aria-hidden>
      {magicField(count).map(([x, s, t, d, w], i) => (
        <span
          key={i}
          style={{
            left: `${x}%`,
            // Bigger on a projector: particles sized for a phone vanish at 4K.
            ['--s' as string]: `calc(${s} * max(1, var(--wall-scale, 1)))`,
            ['--t' as string]: `${t}s`,
            ['--d' as string]: `${d}s`,
            ['--w' as string]: w,
          }}
        >
          <ParticleShape kind={magic.kind} color={magic.colors[i % magic.colors.length]} />
        </span>
      ))}
    </div>
  );
}

/**
 * The platform's empty live wall: Beamy beside three waiting frames, the
 * invitation, and the join QR (or, on a phone, a button to the booth). The
 * room looks at this for the first half hour of every event.
 */
export function WallWaiting({
  magic,
  particles,
  joinUrl,
  showOwnQR,
  boothHref,
  beamy3d = true,
  lines = WALL_WAITING_LINES,
  clear,
}: {
  magic: KitMagic;
  /** Paint the theme's particles. False when the wall already paints its own. */
  particles: boolean;
  joinUrl: string;
  /** Same contract as EmptyWall's: false when the footer already shows a join QR. */
  showOwnQR: boolean;
  /** Phones get a button to the booth in place of a QR they cannot scan. */
  boothHref?: string;
  /** Allow Beamy's 3D rig (BeamyBuddy still gates it to desktop + WebGL + idle). */
  beamy3d?: boolean;
  lines?: readonly string[];
  /** px at the top (wall header) and bottom (footer, phone tab bar, challenge
   *  pill) that the content must stay clear of. The content then sizes itself
   *  to the room left between them. Absent (gallery) = the whole screen. */
  clear?: { top: number; bottom: number };
}) {
  const reduced = usePrefersReducedMotion();
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (lines.length < 2) return;
    const t = window.setInterval(() => setAt((n) => nextLineIndex(n, lines.length)), WAITING_LINE_MS);
    return () => window.clearInterval(t);
  }, [lines.length]);
  const line = lines.length > 0 ? lines[at % lines.length] : undefined;
  return (
    <div {...motionAttrs(reduced)} data-mg-kind={magic.kind} className="qc-root ww-root absolute inset-0 overflow-hidden" style={magic.vars}>
      <style>{WAITING_CSS}</style>
      <div className="ww-halo" aria-hidden />
      {particles && <WaitingParticles magic={magic} />}

      <div
        className={`ww-stage flex w-full flex-col items-center justify-center px-5 @min-[760px]:flex-row ${clear ? 'absolute inset-x-0' : 'relative h-full'}`}
        style={{
          gap: 'clamp(14px, 3cqh, 44px) clamp(28px, 5cqw, 150px)',
          ...(clear
            ? { top: clear.top, bottom: clear.bottom }
            // Clear of the footer band when the footer is present.
            : { paddingBottom: showOwnQR ? 0 : 'calc(90px * min(var(--wall-scale, 1), 1.6))' }),
        }}
      >
        {/* Beamy and his line. He paces (his bubble walks with him) and does
            the theme's idle antics between the 3D clips. */}
        <div className="mg-pace flex shrink-0 flex-col items-center" style={{ ['--mg-range' as string]: 'clamp(16px, 4cqw, 120px)' } as CSSProperties}>
          {line && (
            <p
              key={line}
              className="qc-bubble ww-bubble relative mb-3 text-center"
              style={{ fontSize: 'max(14px, calc(22px * var(--wall-scale, 1)))', maxWidth: 'max(230px, calc(360px * var(--wall-scale, 1)))' }}
            >
              {line}
            </p>
          )}
          <div className="ww-beamy aspect-[360/330]" style={{ height: 'clamp(84px, min(38cqh, 22cqw), 720px)' }}>
            <BeamyBuddy
              clip={beatClip(WAITING_CLIPS[at % WAITING_CLIPS.length], reduced)}
              beat={at}
              live3d={beamy3d}
              waddle
              className="h-full"
            />
          </div>
        </div>

        {/* The frames and the invitation */}
        <div className="flex min-w-0 flex-col items-center text-center">
          <div className="ww-frames mb-[clamp(16px,4cqh,56px)]" aria-hidden>
            {WAITING_FRAMES.map((f, i) => (
              <div
                key={i}
                className="ww-frame grid place-items-center"
                data-middle={'middle' in f ? '' : undefined}
                style={{ left: f.left, ['--rot' as string]: `${f.rot}deg`, ['--delay' as string]: `${f.delay}s` } as CSSProperties}
              >
                {'middle' in f && (
                  <Camera className="h-[28%] w-[28%]" style={{ color: 'var(--qc-c)', opacity: 0.55 }} strokeWidth={1.4} />
                )}
              </div>
            ))}
          </div>

          <p className="ww-title font-serif italic text-foil-static" style={{ fontSize: 'max(26px, min(calc(54px * var(--wall-scale, 1)), 9cqw))', lineHeight: 1.12 }}>
            Be the first to capture a moment…
          </p>
          <p
            className="font-label uppercase tracking-luxe text-champagne/75"
            style={{ marginTop: 'calc(16px * var(--wall-scale, 1))', fontSize: 'max(11px, calc(18px * var(--wall-scale, 1)))' }}
          >
            Step into the booth and share your story
          </p>
          <p
            className="ww-hint font-label uppercase tracking-luxe text-champagne/70"
            style={{ marginTop: 'calc(10px * var(--wall-scale, 1))', fontSize: 'max(10px, calc(14px * var(--wall-scale, 1)))' }}
          >
            Your photo appears here the second you send it
          </p>

          {boothHref !== undefined && (
            <Link
              to={boothHref}
              className="ww-cta pressable mt-7 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-foil px-7 font-label uppercase tracking-luxe text-[11px] text-[color:var(--on-accent)] glow-accent sm:hidden"
            >
              <Camera className="h-4 w-4" aria-hidden /> Open the booth
            </Link>
          )}
        </div>

        {showOwnQR && (
          <div
            className={`shrink-0 ${boothHref !== undefined ? 'hidden sm:block' : ''}`}
            // Readable from the back of the room: the panel grows with the screen.
            style={{ zoom: 'max(1, var(--wall-scale, 1))' } as CSSProperties}
          >
            <QRPanel url={joinUrl} label="Scan to join the booth" variant="brand" />
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Wall loading ───────────────────────────────────────────────────── */

/** The wall's first read, on a platform wall: Beamy instead of a bare spinner. */
export function WallLoading({ magic }: { magic?: KitMagic }) {
  return (
    <MagicScope magic={magic} className="flex h-full items-center justify-center text-champagne">
      <BeamyLoader label="Getting the wall ready…" size="lg" />
    </MagicScope>
  );
}

/* ── Leaderboard, nobody on it yet ──────────────────────────────────── */

export interface InviteChallenge {
  id: string;
  emoji: string;
  title: string;
  points: number;
}

/**
 * The empty leaderboard's invitation: Beamy, what scores, the event's own
 * challenges (when the wall has them) and, on a phone, the booth.
 */
export function LeaderboardInvite({ challenges, boothHref, compact = false }: {
  challenges: readonly InviteChallenge[];
  boothHref?: string;
  /** The split screen's side panel: Beamy above the text, fewer chips. */
  compact?: boolean;
}) {
  const shown = challenges.slice(0, compact ? 3 : 4);
  const more = challenges.length - shown.length;
  return (
    <div className={`text-ivory/90 ${compact ? 'px-3 py-7' : 'px-6 py-10 sm:px-10'}`}>
      <BeamyNote
        line="Who’s taking the top spot?"
        title="The board is wide open"
        body={challenges.length > 0
          ? 'Every photo gets you on the board. Challenges score the points.'
          : 'Share a photo from the booth to get on the board.'}
        size={compact ? 'sm' : 'md'}
        layout={compact ? 'stack' : 'row'}
      >
        {shown.map((c) => (
          <span
            key={c.id}
            className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-white/[0.07] px-3 text-[12px] ring-1 ring-inset ring-white/15"
          >
            <span aria-hidden>{c.emoji}</span>
            <span className="truncate">{c.title}</span>
            <span className="shrink-0 opacity-70">· {c.points} pts</span>
          </span>
        ))}
        {more > 0 && <span className="text-[12px] opacity-70">+{more} more</span>}
        {boothHref !== undefined && (
          <Link
            to={boothHref}
            className="pressable inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-foil px-6 font-label uppercase tracking-luxe text-[11px] text-[color:var(--on-accent)] glow-accent sm:hidden"
          >
            <Camera className="h-4 w-4" aria-hidden /> Open the booth
          </Link>
        )}
      </BeamyNote>
    </div>
  );
}

/* ── Manager console ────────────────────────────────────────────────── */

/** Beamy on the console's access-code card. The role=alert line on the card carries the message. */
export function ConsoleKeyBeamy({ invalid }: { invalid: boolean }) {
  const reduced = usePrefersReducedMotion();
  const line = invalid ? 'Hmm, that code didn’t open it.' : 'Pop in your access code.';
  return (
    <div {...motionAttrs(reduced)} className="qc-root mx-auto mb-4 flex flex-col items-center" aria-hidden>
      <p key={line} className="qc-bubble relative mb-3 max-w-[240px] !text-[13px]">{line}</p>
      <LivelyBeamy reduced={reduced} glow={<div className="qc-beamy-glow" />}>
        <img src={BEAMY_STILL} alt="" width={360} height={330} decoding="async" className="qc-beamy relative h-20 w-auto drop-shadow-[0_14px_22px_rgba(10,8,40,0.45)]" />
      </LivelyBeamy>
    </div>
  );
}

const CONSOLE_EMPTY: Record<string, { line: string; title: string; body: string }> = {
  all: { line: 'All quiet for now.', title: 'No posts yet', body: 'They’ll appear here as guests share.' },
  pending: { line: 'Nothing waiting on you.', title: 'All caught up', body: 'Posts that need a look land here first.' },
  live: { line: 'The wall is waiting.', title: 'Nothing live yet', body: 'Approved posts show here.' },
  hidden: { line: 'Nothing tucked away.', title: 'Nothing hidden', body: 'Posts you hide from the wall show here.' },
};

/** The console's empty queue. Calm on purpose: a work screen, no particles. */
export function ConsoleEmpty({ filter }: { filter: string }) {
  const c = CONSOLE_EMPTY[filter] ?? { line: 'All quiet for now.', title: `Nothing ${filter} right now`, body: 'New posts appear here as guests share.' };
  return (
    <MagicScope className="mx-auto w-full max-w-xl text-brand-fg">
      <BeamyNote line={c.line} title={c.title} body={c.body} layout="row" />
    </MagicScope>
  );
}

/** The console's loading states: Beamy, quietly. */
export function ConsoleLoading({ label }: { label: string }) {
  return (
    <MagicScope className="text-brand-muted">
      <BeamyLoader label={label} size="md" />
    </MagicScope>
  );
}

/* ── Gallery helpers ────────────────────────────────────────────────── */

/**
 * A real-size screen scaled to the gallery's width, so a sample is seen at
 * the proportions it ships at (a 1920×1080 projector, a 390×844 phone).
 * `scale` is the wall's own --wall-scale for that screen (lib/wallRuntime).
 */
function ScaledScreen({ w, h, wallScale, maxW, children }: { w: number; h: number; wallScale: number; maxW?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.5);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setK(el.clientWidth / w);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);
  return (
    <div ref={box} className="relative mx-auto w-full overflow-hidden rounded-2xl bg-noir-900/70 ring-1 ring-white/10" style={{ aspectRatio: `${w} / ${h}`, maxWidth: maxW }}>
      <div
        className="absolute left-0 top-0 origin-top-left text-ivory"
        style={{ width: w, height: h, transform: `scale(${k})`, ['--wall-scale' as string]: wallScale } as CSSProperties}
      >
        {children}
      </div>
    </div>
  );
}

const SAMPLE_CHALLENGES: InviteChallenge[] = [
  { id: 'c1', emoji: '💃', title: 'Show us your best dance move', points: 20 },
  { id: 'c2', emoji: '🥂', title: 'Toast with a stranger', points: 15 },
  { id: 'c3', emoji: '🎂', title: 'Find the cake', points: 10 },
  { id: 'c4', emoji: '👯', title: 'Twin with a friend', points: 15 },
  { id: 'c5', emoji: '🕺', title: 'Group jump shot', points: 25 },
];

/** A leaderboard panel shell as the wall draws it, for the gallery. */
function BoardShell({ compact, children }: { compact?: boolean; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col items-center py-4 text-ivory">
      <h2 className={`font-serif italic text-foil-static ${compact ? 'text-3xl' : 'text-4xl'}`}>Leaderboard</h2>
      <div className="mt-2 mb-5 h-px w-32" style={{ background: 'linear-gradient(to right, transparent, rgba(255,255,255,0.45), transparent)' }} />
      <div className={`w-full ${compact ? 'max-w-[380px]' : 'max-w-3xl'} glass-strong overflow-hidden rounded-3xl`}>{children}</div>
    </div>
  );
}

export const SAMPLES: MagicSample[] = [
  {
    id: 'wall-empty-projector',
    title: 'Live wall, no photos yet (projector, 1920×1080)',
    where: '/e/:slug/wall',
    audience: 'guest',
    full: true,
    render: (ctx) => (
      <ScaledScreen w={1920} h={1080} wallScale={1.2}>
        {/* The still here: the 3D rig measures its canvas in screen pixels,
            which a scaled preview shrinks. On a real projector it plays. */}
        <WallWaiting magic={ctx.magic} particles joinUrl="https://beamwall.app/e/sample/welcome" showOwnQR beamy3d={false} />
      </ScaledScreen>
    ),
  },
  {
    id: 'wall-empty-phone',
    title: 'Live wall, no photos yet (phone)',
    where: '/e/:slug/wall',
    audience: 'guest',
    render: (ctx) => (
      <ScaledScreen w={390} h={700} wallScale={0.8} maxW={300}>
        <WallWaiting magic={ctx.magic} particles joinUrl="https://beamwall.app/e/sample/welcome" showOwnQR boothHref="/magic-preview" beamy3d={false} />
      </ScaledScreen>
    ),
  },
  {
    id: 'wall-loading',
    title: 'Live wall, first load',
    where: '/e/:slug/wall',
    audience: 'guest',
    render: (ctx) => <WallLoading magic={ctx.magic} />,
  },
  {
    id: 'leaderboard-empty',
    title: 'Leaderboard, no scores yet',
    where: '/e/:slug/wall (Leaderboard)',
    audience: 'guest',
    render: () => (
      <BoardShell>
        <LeaderboardInvite challenges={SAMPLE_CHALLENGES} boothHref="/magic-preview" />
      </BoardShell>
    ),
  },
  {
    id: 'leaderboard-empty-split',
    title: 'Leaderboard beside the wall, no scores yet',
    where: '/e/:slug/wall (Wall + Leaderboard)',
    audience: 'guest',
    render: () => (
      <BoardShell compact>
        <LeaderboardInvite challenges={SAMPLE_CHALLENGES} compact />
      </BoardShell>
    ),
  },
  {
    id: 'console-empty',
    title: 'Manager console, no posts yet',
    where: '/m/:slug',
    audience: 'host',
    render: () => (
      <div data-platform data-surface="night" className="flex w-full flex-col gap-6 text-brand-fg">
        <ConsoleEmpty filter="all" />
        <ConsoleEmpty filter="pending" />
      </div>
    ),
  },
  {
    id: 'console-entry',
    title: 'Manager console, access link invalid',
    where: '/m/:slug',
    audience: 'host',
    render: () => (
      <div data-platform data-surface="night" className="flex w-full flex-wrap items-start justify-center gap-6">
        <div className="liquid-glass w-full max-w-sm rounded-3xl p-8 text-center">
          <ConsoleKeyBeamy invalid />
          <p className="font-serif text-2xl text-foil-static">Manager console</p>
          <p className="mt-1 font-mono text-xs text-brand-muted/70">sample-event</p>
          <p className="mt-4 text-xs leading-relaxed text-red-300">This access link is invalid or has expired. Ask the event host for a new one.</p>
        </div>
        <div className="flex min-h-[200px] items-center justify-center">
          <ConsoleLoading label="Opening the console…" />
        </div>
      </div>
    ),
  },
];
