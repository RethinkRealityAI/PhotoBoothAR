/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Generic visuals for runtime (DB-configured) events that have no coded
 * Logo/Background components. The wordmark renders the event name as a styled
 * text lockup (an admin-uploaded logo image overrides it via the existing
 * branding system), and the background is a subtle animated gradient driven
 * entirely by the CSS theme variables so it recolors with the event's theme.
 */
import type { ComponentType } from 'react';
import AuroraGradient from '../components/theme/backgrounds/AuroraGradient';

const WORDMARK_FONT_PX: Record<'sm' | 'md' | 'lg' | 'xl', number> = {
  sm: 24,
  md: 36,
  lg: 52,
  xl: 68,
};

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '✦';
}

export interface GenericVisuals {
  Wordmark: ComponentType<{ size?: 'sm' | 'md' | 'lg' | 'xl' }>;
  Mark: ComponentType;
  Emblem: ComponentType<{ size?: number; className?: string }>;
}

/** Long names are set smaller, so they fit their lines instead of losing their end. */
export function longNameScale(name: string): number {
  const n = name.trim().length;
  return n > 30 ? 0.72 : n > 18 ? 0.84 : 1;
}

/** Build a Wordmark/Mark/Emblem trio that renders the event name as text. */
export function createGenericVisuals(name: string): GenericVisuals {
  const initials = initialsOf(name);

  function GenericEmblem({ size = 34, className }: { size?: number; className?: string }) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-full select-none ${className ?? ''}`}
        style={{
          width: size,
          height: size,
          border: '1px solid rgba(var(--accent-rgb),0.55)',
          background: 'rgba(var(--accent-rgb),0.10)',
          color: 'var(--color-accent)',
          fontFamily: 'var(--font-serif)',
          fontStyle: 'italic',
          fontWeight: 600,
          fontSize: Math.max(10, Math.round(size * 0.42)),
          lineHeight: 1,
        }}
        aria-hidden
      >
        {initials}
      </span>
    );
  }

  function GenericWordmark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' | 'xl' }) {
    return (
      <span
        className="text-foil-static select-none"
        style={{
          fontFamily: 'var(--font-serif)',
          fontStyle: 'italic',
          fontWeight: 600,
          fontSize: Math.round(WORDMARK_FONT_PX[size] * longNameScale(name)),
          lineHeight: 1.12,
          maxWidth: '90vw',
          // Two balanced lines before anything is cut: a guest checks this name
          // to know they are at the right party.
          display: '-webkit-inline-box',
          WebkitBoxOrient: 'vertical',
          WebkitLineClamp: 2,
          overflow: 'hidden',
          overflowWrap: 'break-word',
          textWrap: 'balance',
          textAlign: 'center',
        }}
      >
        {name}
      </span>
    );
  }

  function GenericMark() {
    return <GenericEmblem size={36} />;
  }

  return { Wordmark: GenericWordmark, Mark: GenericMark, Emblem: GenericEmblem };
}

/**
 * Default ambient background for runtime events. Since Phase 2b this delegates
 * to the 'aurora' background template (src/components/theme/backgrounds) — the
 * same theme-variable-driven gradient look, now shared with the template
 * registry. Kept exported so existing imports keep working.
 */
export function DefaultBackground(props: { density?: number; className?: string; sparkle?: number }) {
  return <AuroraGradient {...props} />;
}
