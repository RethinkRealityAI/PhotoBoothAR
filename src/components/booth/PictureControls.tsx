/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The booth's zoom and brightness buttons, for the stage's side rail
 * (platform booths; lib/boothPicture.ts has the rules). DOM only, never in a
 * photo or a clip.
 */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Sun } from 'lucide-react';
import { BRIGHTNESS_MAX, brightnessLabel, zoomLabel } from '../../lib/boothPicture';
import { haptic } from '../../lib/haptics';
import { track } from '../../lib/telemetry';

const CIRCLE = 'pressable liquid-glass-raised flex h-11 w-11 items-center justify-center rounded-full';
const LIT = { borderColor: 'var(--color-accent)', color: 'var(--color-accent)' };

/** One capsule: .5× (only where the phone goes wider than 1×) above the button that steps 1×, 2×, 3×. */
export function ZoomButton({ zoom, onStep, wide, onWide, wideOff = false }: {
  zoom: number; onStep: () => void; wide: number | null; onWide: () => void; wideOff?: boolean;
}) {
  if (wide === null) return <ZoomStep zoom={zoom} onStep={onStep} className={CIRCLE} />;
  const on = zoom < 1;
  const half = 'pressable flex h-11 w-11 items-center justify-center rounded-full';
  return (
    <div role="group" aria-label="Zoom" className="liquid-glass-raised flex w-11 flex-col items-center rounded-full">
      <button
        type="button"
        onClick={() => { haptic('select'); onWide(); }}
        aria-pressed={on}
        disabled={wideOff}
        aria-label={`Wide view, ${zoomLabel(wide)}`}
        title="Wide view"
        data-booth-wide={on ? 'on' : 'off'}
        className={`${half} font-sans text-[13px] font-semibold tabular-nums text-brand-fg disabled:opacity-40`}
        style={on ? { color: LIT.color } : undefined}
      >
        {zoomLabel(on ? zoom : wide)}
      </button>
      <ZoomStep zoom={Math.max(1, zoom)} onStep={onStep} className={half} />
    </div>
  );
}

function ZoomStep({ zoom, onStep, className }: { zoom: number; onStep: () => void; className: string }) {
  return (
    <button
      type="button"
      onClick={() => { haptic('select'); onStep(); }}
      aria-label={`Zoom: ${zoomLabel(zoom)}. Tap to change, or pinch the picture`}
      title="Zoom"
      data-booth-zoom={zoom}
      className={`${className} font-sans text-[13px] font-semibold tabular-nums text-brand-fg`}
      style={zoom !== 1 ? LIT : undefined}
    >
      {zoomLabel(zoom)}
    </button>
  );
}

export function BrightnessButton({ value, onChange }: { value: number; onChange: (ev: number) => void }) {
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion() ?? false;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => { haptic('tap'); setOpen((o) => !o); }}
        aria-expanded={open}
        aria-label={`Brightness: ${brightnessLabel(value)}`}
        title="Brightness"
        className={CIRCLE}
        style={open || value !== 0 ? LIT : undefined}
      >
        <Sun className="h-[18px] w-[18px]" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, x: reduced ? 0 : 8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: reduced ? 0 : 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="liquid-glass-raised right-[calc(100%+0.5rem)] top-0 flex h-11 w-60 items-center gap-2 rounded-full pl-4 pr-1"
            // `.liquid-glass-raised` sets position: relative and out-orders `absolute`.
            style={{ position: 'absolute' }}
          >
            <input
              type="range"
              min={-BRIGHTNESS_MAX}
              max={BRIGHTNESS_MAX}
              step={0.1}
              value={value}
              onChange={(e) => onChange(Math.round(Number(e.target.value) * 10) / 10)}
              onPointerUp={() => track('booth_brightness', { ev: value })}
              aria-label="Brightness"
              aria-valuetext={brightnessLabel(value)}
              className="studio-range min-w-0 flex-1 cursor-pointer appearance-none rounded-full"
              style={{ backgroundColor: 'rgba(255,255,255,0.35)', touchAction: 'none' }}
            />
            <button
              type="button"
              onClick={() => { haptic('select'); onChange(0); }}
              aria-pressed={value === 0}
              aria-label="Automatic brightness"
              className="flex h-11 w-12 shrink-0 items-center justify-center rounded-full font-sans text-[12px] font-semibold tabular-nums text-brand-fg"
              style={value === 0 ? { color: 'var(--color-accent)' } : undefined}
            >
              {brightnessLabel(value)}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
