/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * CropStage — the large, interactive 9:16 preview of an uploaded image inside
 * the chosen frame. Drag to pan, pinch / wheel to zoom (about the fingers or
 * the cursor), double-tap to zoom in or back to fill. Zooming out past "fill"
 * shows the whole photo, its natural proportions intact, over a soft blur of
 * itself; the photo is never stretched to fit.
 *
 * The image is positioned with `cropImageStyle` (percentages of the 9:16 box),
 * the exact transform `compositeUpload` bakes to the wall — so the stage is
 * truly WYSIWYG at any size, with no measuring or sub-pixel drift. Only the
 * gestures read the live box size, to convert pixels into frame fractions.
 */
import { useCallback, useRef, useState, PointerEvent, WheelEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Hand, Sparkles } from 'lucide-react';
import { UploadCrop } from '../booth/capture';
import {
  cropImageStyle, cropNeedsBackdrop, clampCrop, zoomAbout, SOFT_BACKDROP_STYLE, MAX_ZOOM,
} from './framePreview';

// Kept for callers that imported them from here.
export { clampCrop, MAX_ZOOM };

/** Two taps this close in time (ms) and space (px) are a double-tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 24;
/** A press that moves less than this (px) is a tap, not a drag. */
const TAP_SLOP_PX = 8;

interface Props {
  srcUrl: string;
  imgW: number;
  imgH: number;
  frameUrl: string | null;
  crop: UploadCrop;
  onChange: (crop: UploadCrop) => void;
}

export default function CropStage({ srcUrl, imgW, imgH, frameUrl, crop, onChange }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  // Single-pointer pan baseline.
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  // Active pointers (for pinch) + the pinch baseline.
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinch = useRef<{ dist: number; crop: UploadCrop; mx: number; my: number } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const [active, setActive] = useState(false);
  const [touched, setTouched] = useState(false);

  /** A client point as a fraction of the box, from its centre (-0.5..0.5). */
  const fromCentre = (x: number, y: number) => {
    const b = boxRef.current?.getBoundingClientRect();
    if (!b || b.width === 0 || b.height === 0) return { px: 0, py: 0, bw: 1, bh: 1 };
    return { px: (x - b.left) / b.width - 0.5, py: (y - b.top) / b.height - 0.5, bw: b.width, bh: b.height };
  };

  const twoPoints = () => {
    const pts = [...pointers.current.values()];
    if (pts.length < 2) return null;
    return {
      dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      mx: (pts[0].x + pts[1].x) / 2,
      my: (pts[0].y + pts[1].y) / 2,
    };
  };

  const onPointerDown = useCallback(
    (e: PointerEvent) => {
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      setActive(true);
      setTouched(true);
      const two = twoPoints();
      if (pointers.current.size === 2 && two) {
        drag.current = null;
        pinch.current = { dist: two.dist || 1, crop, mx: two.mx, my: two.my };
      } else {
        drag.current = { x: e.clientX, y: e.clientY, ox: crop.offsetX, oy: crop.offsetY, moved: false };
      }
    },
    [crop],
  );

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      if (!pointers.current.has(e.pointerId)) return;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Two fingers → zoom about where they started, and pan with their midpoint.
      const two = twoPoints();
      if (two && pinch.current) {
        const p0 = pinch.current;
        const anchor = fromCentre(p0.mx, p0.my);
        const zoomed = zoomAbout(p0.crop, p0.crop.zoom * (two.dist / p0.dist), anchor.px, anchor.py, imgW, imgH);
        onChange(clampCrop({
          ...zoomed,
          offsetX: zoomed.offsetX + (two.mx - p0.mx) / anchor.bw,
          offsetY: zoomed.offsetY + (two.my - p0.my) / anchor.bh,
        }, imgW, imgH));
        return;
      }

      // One finger → pan (convert pixel delta → fraction of the live box).
      const box = boxRef.current;
      if (!drag.current || !box) return;
      const bw = box.clientWidth || 1;
      const bh = box.clientHeight || 1;
      const dxPx = e.clientX - drag.current.x;
      const dyPx = e.clientY - drag.current.y;
      if (Math.hypot(dxPx, dyPx) > TAP_SLOP_PX) drag.current.moved = true;
      onChange(
        clampCrop({ ...crop, offsetX: drag.current.ox + dxPx / bw, offsetY: drag.current.oy + dyPx / bh }, imgW, imgH),
      );
    },
    [crop, imgW, imgH, onChange],
  );

  const endPointer = useCallback((e: PointerEvent) => {
    const wasTap = pointers.current.size === 1 && drag.current !== null && !drag.current.moved && e.type === 'pointerup';
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) {
      drag.current = null;
      setActive(false);
    }
    if (!wasTap) return;
    // Double-tap: zoom in on the spot, or back out to fill when zoomed in.
    const now = performance.now();
    const prev = lastTap.current;
    if (prev && now - prev.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < DOUBLE_TAP_PX) {
      lastTap.current = null;
      if (crop.zoom > 1.05) {
        onChange(clampCrop({ ...crop, zoom: 1, offsetX: 0, offsetY: 0 }, imgW, imgH));
      } else {
        const { px, py } = fromCentre(e.clientX, e.clientY);
        onChange(zoomAbout({ ...crop, zoom: Math.max(crop.zoom, 1) }, 2, px, py, imgW, imgH));
      }
    } else {
      lastTap.current = { t: now, x: e.clientX, y: e.clientY };
    }
  }, [crop, imgW, imgH, onChange]);

  const onWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      setTouched(true);
      const { px, py } = fromCentre(e.clientX, e.clientY);
      onChange(zoomAbout(crop, crop.zoom * (e.deltaY < 0 ? 1.08 : 0.92), px, py, imgW, imgH));
    },
    [crop, imgW, imgH, onChange],
  );

  return (
    <div
      ref={boxRef}
      className="relative mx-auto h-full max-h-full aspect-[9/16] overflow-hidden rounded-2xl bg-noir-900 select-none touch-none cursor-grab active:cursor-grabbing"
      style={{
        border: '1px solid rgba(var(--accent-rgb),0.3)',
        boxShadow: '0 24px 70px -24px rgba(0,0,0,0.85), 0 0 0 1px rgba(var(--accent-rgb),0.08)',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onWheel={onWheel}
      role="application"
      aria-label="Photo position. Drag to move, pinch or scroll to zoom, double-tap to zoom in or fill."
    >
      {cropNeedsBackdrop(crop) && (
        <img src={srcUrl} alt="" aria-hidden draggable={false} style={SOFT_BACKDROP_STYLE} />
      )}
      <img
        src={srcUrl}
        alt=""
        draggable={false}
        className="will-change-transform"
        style={cropImageStyle(crop, imgW, imgH)}
      />
      {frameUrl && (
        <motion.img
          key={frameUrl}
          src={frameUrl}
          alt=""
          aria-hidden
          draggable={false}
          className="absolute inset-0 w-full h-full max-w-none pointer-events-none"
          initial={{ opacity: 0, scale: 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        />
      )}

      {/* Rule-of-thirds fit guides — fade in only while adjusting. */}
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-200"
        style={{ opacity: active ? 1 : 0 }}
      >
        <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
        <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
        <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
        <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />
      </div>

      {/* Instruction hint — top-center, dismisses on first interaction. */}
      <AnimatePresence>
        {frameUrl && !touched && (
          <motion.div
            key="hint"
            className="absolute inset-x-0 top-3 flex justify-center px-1 pointer-events-none"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.35 }}
          >
            <div className="glass-strong rounded-full px-3.5 py-2 flex items-center gap-2 border border-gold-400/25 shadow-lg max-w-none">
              <motion.span
                className="shrink-0 flex"
                animate={{ x: [0, 5, -5, 0] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              >
                <Hand className="w-3.5 h-3.5 text-gold-300" />
              </motion.span>
              <span className="font-label uppercase tracking-wide text-[10px] text-champagne/90 text-center leading-tight whitespace-nowrap">
                Drag · pinch to zoom
              </span>
            </div>
          </motion.div>
        )}
        {!frameUrl && (
          <motion.div
            key="noframe"
            className="absolute inset-x-0 top-3 flex justify-center px-1 pointer-events-none"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.35 }}
          >
            <div className="glass-strong rounded-full px-3.5 py-2 flex items-center gap-2 border border-gold-400/20 shadow-lg max-w-none">
              <Sparkles className="w-3.5 h-3.5 text-gold-300/80 shrink-0" />
              <span className="font-label uppercase tracking-wide text-[10px] text-champagne/80 text-center leading-tight whitespace-nowrap">
                Pick a frame
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
