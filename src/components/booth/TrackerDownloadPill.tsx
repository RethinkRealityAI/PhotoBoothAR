/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Slow Wi-Fi: the guest has picked something worn on the face and the face
 * tracker is still downloading. Says it is coming and how far it is, instead
 * of a camera that silently ignores the choice. The manager publishes a
 * percentage only after 5 s, so good Wi-Fi never shows this.
 */
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles } from 'lucide-react';

export default function TrackerDownloadPill({ percent }: { percent: number | null }) {
  return (
    <AnimatePresence>
      {percent !== null && (
        <motion.div
          key="tracker-download"
          role="status"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.25 }}
          className="relative flex items-center gap-2 px-3.5 py-2 rounded-full overflow-hidden glass-strong border border-gold-400/25"
        >
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 origin-left transition-transform duration-700 w-full"
            style={{ background: 'color-mix(in srgb, var(--color-accent) 30%, transparent)', transform: `scaleX(${percent / 100})` }}
          />
          <Sparkles className="relative w-4 h-4 text-gold-300 animate-pulse" />
          <span className="relative font-label text-[10px] uppercase tracking-wide text-champagne/90 tabular-nums">
            {percent < 100 ? `Slow Wi-Fi. Your look is on its way: ${percent}%` : 'Almost ready, get your pose on'}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
