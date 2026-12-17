/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A pad to sign a Pop-up card by hand, with a finger, pen or mouse.
 *
 * Strokes are kept as points (in pad units, 0..1 across the width), so a
 * change of ink repaints the whole signature and an undo drops the last
 * stroke. `exportPng` draws the strokes again at a fixed resolution on a
 * transparent canvas, trims to the ink (lib/popupCard.ts inkBounds) and
 * returns a PNG small enough for the card (INK_MAX_BYTES), or null when
 * nothing was drawn.
 *
 * `touch-action: none` sits on the canvas itself so a phone never scrolls
 * or zooms mid-stroke (the lesson from the card gestures: it must be on the
 * element that receives the pointer, not an ancestor).
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Eraser, Undo2 } from 'lucide-react';
import { INK_MAX_BYTES, inkBounds, type SignInk } from '../../../lib/popupCard';

type Pt = [number, number, number]; // x, y (pad units), pressure 0..1
type Stroke = Pt[];

export interface SignPadHandle {
  exportPng(): Promise<Blob | null>;
  clear(): void;
}

/** Pad shape: wide enough for a name and a short line. */
const ASPECT = 2.4;
const EXPORT_W = 1200;

function strokeStyle(ctx: CanvasRenderingContext2D, ink: SignInk, w: number, h: number): string | CanvasGradient {
  if (!ink.foil) return ink.hex;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, ink.hex);
  g.addColorStop(0.45, '#FFF6D6');
  g.addColorStop(0.7, ink.hex);
  g.addColorStop(1, ink.hex);
  return g;
}

function drawStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], ink: SignInk, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = strokeStyle(ctx, ink, w, h);
  ctx.fillStyle = ctx.strokeStyle;
  const base = w * 0.0085;
  for (const s of strokes) {
    if (s.length === 1) {
      ctx.beginPath();
      ctx.arc(s[0][0] * w, s[0][1] * w, base * 0.6, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    // Midpoint quadratic smoothing, width following pressure.
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1];
      const b = s[i];
      const c = s[i + 1] ?? b;
      ctx.beginPath();
      const mx0 = i === 1 ? a[0] : (a[0] + b[0]) / 2;
      const my0 = i === 1 ? a[1] : (a[1] + b[1]) / 2;
      ctx.moveTo(mx0 * w, my0 * w);
      ctx.quadraticCurveTo(b[0] * w, b[1] * w, ((b[0] + c[0]) / 2) * w, ((b[1] + c[1]) / 2) * w);
      ctx.lineWidth = base * (0.65 + 0.7 * b[2]);
      ctx.stroke();
    }
  }
}

export default function SignPad({
  ink,
  onInkChange,
  ref,
}: {
  ink: SignInk;
  /** true once anything is drawn, false after clearing. */
  onInkChange: (has: boolean) => void;
  ref?: Ref<SignPadHandle>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<Stroke[]>([]);
  const active = useRef<{ id: number; stroke: Stroke } | null>(null);
  const [count, setCount] = useState(0);

  const repaint = useCallback(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    drawStrokes(ctx, strokes.current, ink, c.width, c.height);
  }, [ink]);

  // Size the backing store to the element at device pixel ratio.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const fit = () => {
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(c.clientWidth * dpr));
      c.width = w;
      c.height = Math.round(w / ASPECT);
      repaint();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
  }, [repaint]);

  useEffect(repaint, [repaint]);

  const toPt = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    const pressure = e.pointerType === 'mouse' || e.pressure === 0 ? 0.5 : e.pressure;
    return [(e.clientX - r.left) / r.width, ((e.clientY - r.top) / r.width), pressure];
  };

  const changed = () => {
    setCount(strokes.current.length);
    onInkChange(strokes.current.length > 0);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (active.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const s: Stroke = [toPt(e)];
    active.current = { id: e.pointerId, stroke: s };
    strokes.current = [...strokes.current, s];
    repaint();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current;
    if (!a || a.id !== e.pointerId) return;
    a.stroke.push(toPt(e));
    repaint();
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current;
    if (!a || a.id !== e.pointerId) return;
    active.current = null;
    changed();
  };

  const clear = useCallback(() => {
    strokes.current = [];
    active.current = null;
    repaint();
    setCount(0);
    onInkChange(false);
  }, [repaint, onInkChange]);

  const undo = () => {
    strokes.current = strokes.current.slice(0, -1);
    repaint();
    changed();
  };

  useImperativeHandle(
    ref,
    () => ({
      clear,
      async exportPng() {
        if (strokes.current.length === 0) return null;
        const w = EXPORT_W;
        const h = Math.round(w / ASPECT);
        const full = document.createElement('canvas');
        full.width = w;
        full.height = h;
        const fctx = full.getContext('2d');
        if (!fctx) return null;
        drawStrokes(fctx, strokes.current, ink, w, h);
        const box = inkBounds(fctx.getImageData(0, 0, w, h).data, w, h, 18);
        if (!box) return null;
        const out = document.createElement('canvas');
        out.width = box.w;
        out.height = box.h;
        out.getContext('2d')?.drawImage(full, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
        const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/png'));
        return blob && blob.size <= INK_MAX_BYTES ? blob : null;
      },
    }),
    [clear, ink],
  );

  return (
    <div className="flex flex-col gap-2">
      <div
        className="relative overflow-hidden rounded-2xl"
        style={{
          background: 'linear-gradient(180deg,#fbf6ea,#f3ead6)',
          boxShadow: 'inset 0 0 0 1px rgba(120,90,40,0.2)',
        }}
      >
        <canvas
          ref={canvasRef}
          className="block w-full cursor-crosshair"
          style={{ aspectRatio: `${ASPECT}`, touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          aria-label="Signature pad: draw your signature"
          role="img"
        />
        {count === 0 && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center font-sans text-[13px] text-[#8a7a5c]">
            Sign here with your finger
          </span>
        )}
        <span className="pointer-events-none absolute bottom-[22%] left-[8%] right-[8%] h-px bg-[#b9a77f]/60" aria-hidden />
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={undo}
          disabled={count === 0}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/[0.06] px-4 font-sans text-[12px] text-brand-fg disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
        </button>
        <button
          type="button"
          onClick={clear}
          disabled={count === 0}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/[0.06] px-4 font-sans text-[12px] text-brand-fg disabled:opacity-40"
        >
          <Eraser className="h-3.5 w-3.5" aria-hidden /> Clear
        </button>
      </div>
    </div>
  );
}
