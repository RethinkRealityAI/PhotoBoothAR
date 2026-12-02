/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The shared "magic" kit: quick create's polish (components/host/create,
 * styles/createMagic.css) made reusable for every other host, guest and
 * platform moment. Owner, 2026-12-01: "excite and delight … all these
 * micro-interactions, moments, all have to feel cool, magical". Four pieces:
 *
 *   • MagicScope       a positioned root that carries the theme's colours and
 *                      the motion policy; optionally paints the ambient field.
 *   • BeamyNote        Beamy with a speech bubble, a title, a line and actions:
 *                      the replacement for an icon-in-a-circle empty state.
 *   • MagicCelebration a one-shot burst with Beamy for a success moment
 *                      (went live, paid, sent). Never blocks a tap.
 *   • BeamyLoader      Beamy bobbing over a soft glow in place of a spinner.
 *   • LivelyBeamy      (./LivelyBeamy) his themed idle antics, wrapped around
 *                      every drawing of him; MagicScope stamps the theme.
 *
 * Cost: CSS-only motion (transform/opacity), one 17 KB still that the service
 * worker keeps. No canvas, no WebGL, no new dependency. Under reduced motion
 * everything softens (lib/beamyMotion: fewer, slower, no bounce); nothing
 * here names the reduced-motion media query.
 *
 * LEGACY: these are for platform surfaces. A caller shared with the frozen
 * coded events gates on `source === 'db'` (guest) or the `/host/` studio base
 * (admin tabs) before rendering any of it.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import MagicField, { kitMagic, MagicBurst, type KitMagic } from '../host/create/MagicField';
import { motionAttrs } from '../../lib/beamyMotion';
import { usePrefersReducedMotion } from '../wall/wallHooks';
import LivelyBeamy from './LivelyBeamy';

export { kitMagic, LivelyBeamy, MagicBurst, MagicField };
export type { KitMagic };

/** The cut-out still (public/mascot, 17 KB). A plain file, so it paints even when a chunk fails. */
export const BEAMY_STILL = '/mascot/beamy-greet.webp';

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * The magic for an event's theme: its pack's particles and colours. `theme`
 * is `events.config.theme` or `EventTheme` (anything with a `pack`). With no
 * pack, the event's own accent colours (when given) tint the brand sparkle,
 * so a custom-branded event still gets its colours.
 */
export function themeMagic(theme: unknown, accents?: readonly (string | null | undefined)[]): KitMagic {
  const pack = typeof theme === 'object' && theme !== null && typeof (theme as { pack?: unknown }).pack === 'string'
    ? (theme as { pack: string }).pack
    : null;
  const base = kitMagic({ pack });
  if (pack !== null) return base;
  const own = (accents ?? []).filter((c): c is string => typeof c === 'string' && HEX.test(c));
  if (own.length === 0) return base;
  return {
    kind: 'sparkle',
    colors: ['#FFFFFF', ...own],
    vars: {
      ['--qc-a' as string]: own[0],
      ['--qc-b' as string]: own[1] ?? own[0],
      ['--qc-c' as string]: own[2] ?? own[0],
    },
  };
}

/**
 * A positioned root for magic. Sets the glow colours and the motion policy;
 * with `field` it also paints the ambience behind its children (keep `count`
 * low on a page people work in: 10-16 reads as atmosphere, 30+ as an event).
 */
export function MagicScope({ magic, field = false, count = 14, glimmers = false, className = '', style, children }: {
  magic?: KitMagic;
  field?: boolean;
  count?: number;
  glimmers?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const reduced = usePrefersReducedMotion();
  const m = magic ?? kitMagic({ pack: null });
  return (
    <div {...motionAttrs(reduced)} data-mg-kind={m.kind} className={`qc-root relative ${className}`} style={{ ...m.vars, ...style }}>
      {field && <MagicField magic={m} count={count} glimmers={glimmers} />}
      {children}
    </div>
  );
}

const BEAMY_SIZE = { sm: 'h-16', md: 'h-24', lg: 'h-32' } as const;

/**
 * Beamy says something. Use it where a page would otherwise show an icon in
 * a circle and a grey sentence: an empty list, a "nothing yet", a sent state.
 * Text inherits the surrounding colour, so it sits on platform glass and on
 * an event's theme alike.
 */
export function BeamyNote({ line, title, body, children, size = 'md', layout = 'stack', className = '' }: {
  /** Beamy's speech bubble (keep it under about 60 characters). */
  line?: string;
  title?: ReactNode;
  body?: ReactNode;
  /** Buttons / links, rendered under the text. */
  children?: ReactNode;
  size?: keyof typeof BEAMY_SIZE;
  /** stack = Beamy above the text, centred. row = Beamy beside it from `sm` up. */
  layout?: 'stack' | 'row';
  className?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const row = layout === 'row';
  return (
    <div
      {...motionAttrs(reduced)}
      className={`mg-note flex flex-col items-center text-center gap-3 ${row ? 'sm:flex-row sm:items-center sm:text-left sm:gap-6' : ''} ${className}`}
    >
      <div className="relative flex shrink-0 flex-col items-center">
        {line && <p key={line} className="qc-bubble relative mb-3 max-w-[260px] !text-[14px]">{line}</p>}
        <LivelyBeamy reduced={reduced} glow={<div className="qc-beamy-glow" aria-hidden />}>
          <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} decoding="async" className={`qc-beamy relative w-auto ${BEAMY_SIZE[size]} drop-shadow-[0_14px_22px_rgba(10,8,40,0.45)]`} />
        </LivelyBeamy>
      </div>
      {(title || body || children) && (
        <div className={`min-w-0 ${row ? 'sm:flex-1' : ''}`}>
          {title && <p className="font-display text-lg font-semibold leading-snug">{title}</p>}
          {body && <p className="mt-1 text-sm leading-relaxed opacity-75">{body}</p>}
          {children && <div className={`mt-4 flex flex-wrap items-center gap-2 justify-center ${row ? 'sm:justify-start' : ''}`}>{children}</div>}
        </div>
      )}
    </div>
  );
}

/** How long a celebration stays up (ms). The burst itself is 1.6-1.8 s. */
export const CELEBRATION_MS = 3200;

/**
 * A success moment: a burst of the theme's particles from the upper middle
 * of the screen and Beamy popping up with a line. Fixed, `pointer-events:
 * none` and short, so it never stands between a person and their next tap.
 * Mount it with a changing `fire` (a counter or an id): each new truthy value
 * plays it once. `onDone` fires when it has cleared.
 */
export function MagicCelebration({ fire, magic, line, count = 34, beamy = true, onDone }: {
  fire: number | string | boolean | null | undefined;
  magic?: KitMagic;
  line?: string;
  count?: number;
  /** False = the burst alone, for a screen whose lower half holds text and buttons. */
  beamy?: boolean;
  onDone?: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState<typeof fire>(null);
  useEffect(() => {
    if (!fire) return;
    setShown(fire);
    const t = window.setTimeout(() => { setShown(null); onDone?.(); }, CELEBRATION_MS);
    return () => window.clearTimeout(t);
    // onDone is deliberately not a dependency: a new callback identity must not replay the burst.
  }, [fire]);
  if (!shown) return null;
  const m = magic ?? kitMagic({ pack: null });
  return (
    <div {...motionAttrs(reduced)} className="qc-root mg-celebrate" style={m.vars} aria-hidden>
      <MagicBurst key={String(shown)} magic={m} count={count} />
      {beamy && (
      <div className="mg-celebrate-beamy">
        {line && <p className="qc-bubble relative mb-2 max-w-[280px]">{line}</p>}
        <img src={BEAMY_STILL} alt="" width={360} height={330} className="h-24 w-auto drop-shadow-[0_16px_26px_rgba(10,8,40,0.5)]" />
      </div>
      )}
    </div>
  );
}

/** Beamy in place of a spinner. `label` is announced; the art is decorative. */
export function BeamyLoader({ label = 'Loading…', size = 'sm', className = '' }: { label?: string; size?: keyof typeof BEAMY_SIZE; className?: string }) {
  const reduced = usePrefersReducedMotion();
  return (
    <div {...motionAttrs(reduced)} role="status" aria-live="polite" className={`flex flex-col items-center gap-2 ${className}`}>
      <LivelyBeamy reduced={reduced} glow={<div className="qc-beamy-glow mg-pulse" aria-hidden />}>
        <img src={BEAMY_STILL} alt="" aria-hidden width={360} height={330} className={`qc-beamy relative w-auto ${BEAMY_SIZE[size]}`} />
      </LivelyBeamy>
      <span className="text-xs tracking-wide opacity-70">{label}</span>
    </div>
  );
}
