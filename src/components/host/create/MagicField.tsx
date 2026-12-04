/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The ambience behind quick create (styles/createMagic.css): two aurora glows
 * in the kit's colours, slow light glimmers, and falling particles that match
 * the kit's theme (snow for Christmas, petals for a wedding, confetti for a
 * birthday, sparkle for a holiday party and for the plain brand look). Plus
 * the one-shot burst for the reveal.
 *
 * CSS-only motion (transform/opacity), no canvas, no WebGL: it costs a
 * phone almost nothing. Deterministic layout (lib/wizard/createMagic).
 */
import type { CSSProperties } from 'react';
import { magicField } from '../../../lib/wizard/createMagic';
import { themePackById } from '../../../lib/themePacks';
import { PAINTED_SCENES } from '../../theme/ThemePackBackdrop';
import type { ParticleKind } from '../../theme/packs/PaintedBackdrop';
import type { EventKit } from '../../../lib/wizard/eventKits';

export interface KitMagic {
  kind: ParticleKind;
  /** Particle colours, brightest first. */
  colors: readonly string[];
  /** Page glows (--qc-a, --qc-b) and the rim light (--qc-c). */
  vars: CSSProperties;
}

const BRAND: KitMagic = {
  kind: 'sparkle',
  colors: ['#FFFFFF', '#D4D6FF', '#B9B6FF', '#F3D9FF'],
  vars: { ['--qc-a' as string]: '#6F78F0', ['--qc-b' as string]: '#B98BD0', ['--qc-c' as string]: '#D4D6FF' },
};

/** The magic for a kit: its painted scene's particles and its pack's colours. */
export function kitMagic(kit: Pick<EventKit, 'pack'>): KitMagic {
  const pack = themePackById(kit.pack);
  const scene = kit.pack ? PAINTED_SCENES[kit.pack] : undefined;
  if (!pack || !scene) return BRAND;
  return {
    kind: scene.particles,
    colors: scene.colors,
    vars: {
      ['--qc-a' as string]: pack.colors.accent3,
      ['--qc-b' as string]: pack.colors.accent,
      ['--qc-c' as string]: pack.colors.accent2,
    },
  };
}

export function ParticleShape({ kind, color }: { kind: ParticleKind; color: string }) {
  switch (kind) {
    case 'snow':
      return <svg viewBox="-10 -10 20 20"><circle r="9" fill={color} opacity="0.9" /></svg>;
    case 'confetti':
      return <svg viewBox="-10 -6 20 12"><rect x="-9" y="-5" width="18" height="10" rx="2" fill={color} /></svg>;
    case 'sparkle':
      return <svg viewBox="-10 -10 20 20" style={{ color }}><path d="M0,-10L2,-2L10,0L2,2L0,10L-2,2L-10,0L-2,-2Z" fill={color} /></svg>;
    case 'petals':
      return <svg viewBox="-8 -12 16 20"><path d="M0,6C7,2 8,-6 4,-10C1,-12 -1,-12 -4,-10C-8,-6 -7,2 0,6Z" fill={color} /></svg>;
  }
}

/** Full-bleed ambience; put it first inside a `relative` parent. */
export default function MagicField({ magic, count = 34, glimmers = true }: { magic: KitMagic; count?: number; glimmers?: boolean }) {
  return (
    <div className="qc-field" aria-hidden>
      <div className="qc-aurora qc-aurora-a" />
      <div className="qc-aurora qc-aurora-b" />
      {glimmers && (
        <div className="absolute inset-0">
          <span className="qc-glimmer" />
          <span className="qc-glimmer" />
          <span className="qc-glimmer" />
        </div>
      )}
      <div className="qc-particles absolute inset-0" data-kind={magic.kind}>
        {magicField(count).map(([x, s, t, d, w], i) => (
          <span
            key={i}
            style={{
              left: `${x}%`,
              ['--s' as string]: s,
              ['--t' as string]: `${t}s`,
              ['--d' as string]: `${d}s`,
              ['--w' as string]: w,
            }}
          >
            <ParticleShape kind={magic.kind} color={magic.colors[i % magic.colors.length]} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** A one-shot burst of the kit's particles from the top-middle of its parent. */
export function MagicBurst({ magic, count = 28 }: { magic: KitMagic; count?: number }) {
  return (
    <div className="qc-burst" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + ((i * 7) % 5) * 0.05;
        const dist = 160 + ((i * 53) % 7) * 34;
        return (
          <span
            key={i}
            style={{
              ['--x' as string]: `${Math.round(Math.cos(angle) * dist * 1.5)}px`,
              ['--y' as string]: `${Math.round(Math.sin(angle) * dist)}px`,
              ['--r' as string]: ((i * 97) % 540) - 270,
              ['--s' as string]: 0.7 + ((i * 13) % 6) / 6,
              ['--d' as string]: `${((i * 3) % 7) * 0.02}s`,
            }}
          >
            <ParticleShape kind={magic.kind} color={magic.colors[i % magic.colors.length]} />
          </span>
        );
      })}
    </div>
  );
}
