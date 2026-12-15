/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The honouree's photos as polaroids pinned around the welcome page's phone
 * (events.config.splashPhotos, lib/splashPhotos). Sits behind the phone in
 * the phone's own box, so it follows the phone's size on every screen. Each
 * polaroid drops in once, then drifts gently; under reduced motion they are
 * simply there. Decorative: hidden from screen readers.
 */
import { motion, useReducedMotion } from 'motion/react';
import { collageSlots } from '../../lib/splashPhotos';

export default function SplashCollage({ photos }: { photos: readonly string[] }) {
  const reduce = useReducedMotion();
  const slots = collageSlots(photos.length);
  if (slots.length === 0) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-0">
      {slots.map((s, i) => (
        <motion.div
          key={photos[i]}
          className={`absolute w-[62%] ${s.side === 'left' ? '[left:var(--o)] lg:[left:var(--o-lg)]' : '[right:var(--o)] lg:[right:var(--o-lg)]'}`}
          style={{ top: `${s.top}%`, ['--o' as string]: `-${s.out}%`, ['--o-lg' as string]: `-${s.outLg}%` }}
          initial={reduce ? false : { opacity: 0, y: -28, rotate: s.rotate * 2.2, scale: 1.08 }}
          animate={reduce
            ? { opacity: 1, rotate: s.rotate }
            : { opacity: 1, y: [0, -5, 0], rotate: s.rotate, scale: 1 }}
          transition={reduce ? { duration: 0 } : {
            opacity: { duration: 0.5, delay: s.delay },
            rotate: { type: 'spring', stiffness: 120, damping: 14, delay: s.delay },
            scale: { duration: 0.6, delay: s.delay },
            y: { duration: 6 + i, delay: s.delay + 0.6, repeat: Infinity, ease: 'easeInOut' },
          }}
        >
          <div
            className="relative rounded-[3px] bg-[#FBF8F2] p-[6%] pb-[20%]"
            style={{ boxShadow: '0 14px 30px rgba(0,0,0,.42), 0 2px 6px rgba(0,0,0,.25)' }}
          >
            {/* A strip of gold tape holds it to the page. */}
            <span
              className="absolute left-1/2 top-[-7%] h-[13%] w-[42%] -translate-x-1/2 rotate-[-4deg] rounded-[2px] opacity-90"
              style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-accent-2, #F1CF77) 85%, white) 0%, var(--color-accent-2, #F1CF77) 55%, color-mix(in srgb, var(--color-accent-2, #F1CF77) 70%, black) 100%)' }}
            />
            <img src={photos[i]} alt="" draggable={false} decoding="async" className="block aspect-[4/5] w-full object-cover" />
          </div>
        </motion.div>
      ))}
    </div>
  );
}
