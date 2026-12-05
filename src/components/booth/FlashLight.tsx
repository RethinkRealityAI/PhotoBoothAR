/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The selfie camera's light (lib/boothFlash.ts). DOM only: photos and clips
 * are drawn on StageCanvas's own canvas, so this light can never show up in
 * a shot; it only lights the guest's face.
 *
 *   - 'flash': the whole screen turns a warm white for the shot, with a soft
 *     glow in the event's accent at the very edge, so even the flash feels
 *     like the event.
 *   - 'ring': a bright border around the screen while a video records, like a
 *     ring light: the guest is lit and can still see themselves.
 */
import { AnimatePresence, motion } from 'motion/react';
import { SCREEN_FLASH } from '../../lib/boothFlash';

export type FlashLightState = 'off' | 'flash' | 'ring';

export default function FlashLight({ state }: { state: FlashLightState }) {
  return (
    <AnimatePresence>
      {state === 'flash' && (
        <motion.div
          key="screen-flash"
          aria-hidden
          data-flash="screen"
          className="pointer-events-none fixed inset-0 z-[60]"
          style={{
            background: 'radial-gradient(120% 90% at 50% 42%, #ffffff 0%, #fffdf8 55%, #fff6e8 100%)',
            boxShadow: 'inset 0 0 70px 10px rgba(var(--accent-rgb),0.35)',
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: SCREEN_FLASH.fadeMs / 1000, ease: 'easeOut' } }}
          transition={{ duration: SCREEN_FLASH.rampMs / 1000, ease: 'easeOut' }}
        />
      )}
      {state === 'ring' && (
        <motion.div
          key="ring-light"
          aria-hidden
          data-flash="ring"
          className="pointer-events-none fixed inset-0 z-[45]"
          style={{
            // A thick warm-white border with a soft inner falloff; the accent
            // glows faintly on its inside edge.
            boxShadow: [
              'inset 0 0 0 clamp(18px, 5.5vmin, 44px) #fffaf2',
              'inset 0 0 0 calc(clamp(18px, 5.5vmin, 44px) + 2px) rgba(var(--accent-rgb),0.55)',
              'inset 0 0 calc(clamp(18px, 5.5vmin, 44px) * 2.4) calc(clamp(18px, 5.5vmin, 44px) * 0.9) rgba(255,250,240,0.85)',
            ].join(', '),
          }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        />
      )}
    </AnimatePresence>
  );
}
