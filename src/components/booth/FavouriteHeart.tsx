/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The favourite heart: one drawing for the name pill, the strip's tiles and
 * the More looks sheet, in the event's accent.
 */
import { motion, useReducedMotion } from 'motion/react';
import { Heart } from 'lucide-react';

export function FavouriteHeart({ on, className = 'h-4 w-4' }: { on: boolean; className?: string }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.span
      aria-hidden
      className="flex"
      // A single pop as it fills; nothing on the first paint.
      initial={false}
      animate={{ scale: on && !reduced ? [1, 1.45, 1] : 1 }}
      transition={{ duration: reduced ? 0 : 0.38, ease: 'easeOut' }}
    >
      <Heart
        className={`${className} transition-colors`}
        strokeWidth={2.2}
        style={{ color: on ? 'var(--color-accent)' : 'currentColor', fill: on ? 'var(--color-accent)' : 'transparent' }}
      />
    </motion.span>
  );
}

/** The mark on a favourite's round tile in the strip. */
export function HeartBadge() {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.span
      aria-hidden
      data-testid="look-heart"
      initial={reduced ? false : { scale: 0 }}
      animate={{ scale: 1 }}
      transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 15 }}
      className="pointer-events-none absolute -right-1 -top-1 flex h-[22px] w-[22px] items-center justify-center rounded-full"
      style={{ background: 'var(--color-accent)', boxShadow: '0 0 0 2px rgba(5,6,11,0.6), 0 2px 6px rgba(0,0,0,0.5)' }}
    >
      <Heart className="h-3 w-3" strokeWidth={0} style={{ fill: 'var(--on-accent)' }} />
    </motion.span>
  );
}
