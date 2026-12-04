/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Beamy's idle antics (owner, 2026-12-02: "pace and do some themed idle
 * animations while on the wall waiting, and same antics everywhere else we
 * see him"). A wrapper around any drawing of Beamy (the still, or the 3D
 * rig) that makes him do something that matches the event's theme:
 *
 *   • snow      he hops to catch three falling snowflakes
 *   • petals    he tosses petals up and they flutter down
 *   • confetti  he juggles three pieces of confetti
 *   • sparkle   he twirls while stars pop around him (the Beamwall look)
 *
 * and, with `pace`, waddle from side to side between antics.
 *
 * The theme is NOT a prop by default: the nearest ancestor that carries
 * `data-mg-kind` (MagicScope and the wall's waiting screen stamp it) picks
 * the antic through CSS custom properties (styles/createMagic.css, mg-*), so
 * this file needs no context, no hook and no theme import. That keeps it
 * safe inside ErrorBoundary's plain-markup fallbacks.
 *
 * Cost: CSS-only (transform/opacity), twelve tiny inline SVGs of which three
 * animate. Under reduced motion he holds still and the props only fade in
 * place: softened, never removed.
 */
import type { CSSProperties, ReactNode } from 'react';

export type AnticKind = 'snow' | 'petals' | 'confetti' | 'sparkle';

const KINDS: readonly AnticKind[] = ['snow', 'petals', 'confetti', 'sparkle'];

/** Per prop: custom properties the keyframes read, a colour, and a start offset (s). */
const PROPS: Record<AnticKind, readonly { vars: Record<string, string>; fill: string; delay: number }[]> = {
  // One flake per hop (the hops are 2.97 s apart on a 9 s loop).
  snow: [
    { vars: { '--px': '30%', '--py': '4%' }, fill: '#FFFFFF', delay: 0 },
    { vars: { '--px': '68%', '--py': '2%' }, fill: '#FFFFFF', delay: -6.03 },
    { vars: { '--px': '48%', '--py': '-6%' }, fill: '#FFFFFF', delay: -3.06 },
  ],
  // --px = where the toss peaks, --px2 = where it lands, --pr = its spin.
  petals: [
    { vars: { '--px': '6%', '--px2': '-22%', '--pr': '-260deg', '--py': '10%' }, fill: 'var(--qc-b, #F3D9FF)', delay: 0 },
    { vars: { '--px': '52%', '--px2': '60%', '--pr': '200deg', '--py': '-12%' }, fill: '#FFFFFF', delay: 0.12 },
    { vars: { '--px': '96%', '--px2': '124%', '--pr': '300deg', '--py': '14%' }, fill: 'var(--qc-c, #D4D6FF)', delay: 0.24 },
  ],
  confetti: [
    { vars: { '--px': '14%', '--py': '8%' }, fill: 'var(--qc-c, #D4D6FF)', delay: 0 },
    { vars: { '--px': '50%', '--py': '-22%' }, fill: 'var(--qc-b, #B98BD0)', delay: -0.8 },
    { vars: { '--px': '86%', '--py': '8%' }, fill: '#FFFFFF', delay: -1.6 },
  ],
  sparkle: [
    { vars: { '--px': '6%', '--py': '14%' }, fill: '#FFFFFF', delay: 0 },
    { vars: { '--px': '95%', '--py': '26%' }, fill: 'var(--qc-c, #D4D6FF)', delay: -1.1 },
    { vars: { '--px': '72%', '--py': '-8%' }, fill: '#FFFFFF', delay: -2.1 },
  ],
};

function Shape({ kind, fill }: { kind: AnticKind; fill: string }) {
  const style = { fill };
  switch (kind) {
    case 'snow':
      return (
        <svg viewBox="-10 -10 20 20" style={{ stroke: fill, strokeWidth: 2.2, strokeLinecap: 'round', fill: 'none' }}>
          <path d="M0,-9V9M-7.8,-4.5L7.8,4.5M-7.8,4.5L7.8,-4.5" />
        </svg>
      );
    case 'confetti':
      return <svg viewBox="-10 -10 20 20" style={style}><rect x="-8" y="-5" width="16" height="10" rx="2.5" /></svg>;
    case 'sparkle':
      return <svg viewBox="-10 -10 20 20" style={style}><path d="M0,-10L2,-2L10,0L2,2L0,10L-2,2L-10,0L-2,-2Z" /></svg>;
    case 'petals':
      return <svg viewBox="-10 -12 20 20" style={style}><path d="M0,6C7,2 8,-6 4,-10C1,-12 -1,-12 -4,-10C-8,-6 -7,2 0,6Z" /></svg>;
  }
}

function reducedNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function LivelyBeamy({ kind, pace = false, waddle = pace, range, fill = false, glow, reduced, className = '', children }: {
  /** Force one antic. Leave out to follow the nearest `data-mg-kind` ancestor (sparkle with none). */
  kind?: AnticKind;
  /** Walk from side to side. Give him room: he travels `range` each way. */
  pace?: boolean;
  /** Rock as if walking. Defaults to `pace`; set it alone when an ancestor carries `mg-pace`. */
  waddle?: boolean;
  /** How far he walks each way (any CSS length; % is of his own width). */
  range?: string;
  /** Fill a positioned parent (for a caller that already owns the box, like BeamyBuddy). */
  fill?: boolean;
  /** Drawn under him and outside the antics, so it stays on the ground when he hops. */
  glow?: ReactNode;
  /** The caller's reduced-motion reading, when it has one; otherwise read once per render. */
  reduced?: boolean;
  className?: string;
  /** The drawing of Beamy. */
  children: ReactNode;
}) {
  const soft = reduced ?? reducedNow();
  const kinds = kind ? [kind] : KINDS;
  return (
    <div
      className={`mg-lively${fill ? ' mg-fill' : ''}${pace ? ' mg-pace' : ''} ${className}`}
      data-mg-kind={kind}
      data-content-motion={soft ? 'soft' : 'full'}
      style={range ? ({ ['--mg-range' as string]: range } as CSSProperties) : undefined}
    >
      {glow}
      <div className={`mg-waddle${waddle ? ' mg-waddle-on' : ''}`}>
        <div className="mg-act">{children}</div>
      </div>
      <div className="mg-props" aria-hidden>
        {kinds.map((k) => PROPS[k].map((p, i) => (
          <span key={`${k}${i}`} className="mg-prop" data-k={k} style={{ ...p.vars, animationDelay: `${p.delay}s` } as CSSProperties}>
            <Shape kind={k} fill={p.fill} />
          </span>
        )))}
      </div>
    </div>
  );
}
