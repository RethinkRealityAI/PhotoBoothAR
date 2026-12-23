/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The front door's hero (welcome page and booth splash): a small deck of
 * finished prints from this event's booth. One in front, one tucked behind
 * each side, and every few seconds the next one comes forward. It shows what
 * a guest walks away with, with no phone drawn inside their phone.
 *
 * Tapping the front print is the same as the page's button; tapping a side
 * print, or a swipe, brings another forward. It is a picture for sighted
 * guests (aria-hidden, out of the tab order): the button says it in words.
 *
 * Sizes itself to the box it is given (9:16, as tall as fits), so a page
 * never scrolls for it. Motion is transform/opacity only (styles/frontDoor.css);
 * under reduced motion the deck stays flat and moves once round, slowly.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { printSlot, type Print } from '../../lib/printDeck';

const DWELL_MS = 4200;
const SWIPE_PX = 28;

/** The biggest 9:16 print the box holds, leaving room for the sides to show. */
function usePrintWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.floor(Math.min(el.clientHeight * (9 / 16), el.clientWidth * 0.72)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

export default function PrintDeck({ prints, to, linkState, onOpen }: {
  prints: readonly Print[];
  /** Where the front print leads, unless `onOpen` is given. */
  to?: string;
  linkState?: unknown;
  onOpen?: () => void;
}) {
  const navigate = useNavigate();
  const { ref, width } = usePrintWidth();
  const [active, setActive] = useState(0);
  const [turns, setTurns] = useState(0);
  const down = useRef<number | null>(null);
  const swiped = useRef(false);
  const n = prints.length;
  const front = n > 0 ? active % n : 0;

  useEffect(() => {
    if (n < 2) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced && turns >= n) return;
    const t = window.setTimeout(() => {
      if (!document.hidden) setActive((a) => a + 1);
      setTurns((k) => k + 1);
    }, DWELL_MS);
    return () => window.clearTimeout(t);
  }, [n, active, turns]);

  const release = (e: PointerEvent) => {
    const dx = down.current === null ? 0 : e.clientX - down.current;
    down.current = null;
    swiped.current = Math.abs(dx) > SWIPE_PX;
    if (swiped.current && n > 1) setActive((front + (dx < 0 ? 1 : n - 1)) % n);
  };
  const tap = (i: number) => {
    if (swiped.current) { swiped.current = false; return; }
    if (i !== front) { setActive(i); return; }
    if (onOpen) onOpen();
    else if (to) navigate(to, { state: linkState });
  };
  // A light tilt towards the pointer, on devices that have one.
  const lean = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--px', String(((e.clientX - r.left) / r.width - 0.5).toFixed(3)));
    e.currentTarget.style.setProperty('--py', String(((e.clientY - r.top) / r.height - 0.5).toFixed(3)));
  };
  const rest = (e: PointerEvent<HTMLDivElement>) => {
    down.current = null;
    e.currentTarget.style.removeProperty('--px');
    e.currentTarget.style.removeProperty('--py');
  };

  return (
    <div
      ref={ref}
      aria-hidden
      className="pd-box"
      onPointerDown={(e) => { down.current = e.clientX; swiped.current = false; }}
      onPointerUp={release}
      onPointerCancel={rest}
      onPointerMove={lean}
      onPointerLeave={rest}
    >
      <div className="pd-deck" style={{ width, height: Math.round(width * (16 / 9)) }}>
        <span className="pd-glow" />
        {n === 0 && <div className="pd-print pd-wait" data-slot="front" />}
        {prints.map((p, i) => (
          <div key={p.id} className="pd-print" data-slot={printSlot(i, front, n)} onClick={() => tap(i)}>
            <img src={p.photo} alt="" decoding="async" draggable={false} className="pd-photo" />
            {p.frame && <img src={p.frame} crossOrigin="anonymous" alt="" decoding="async" draggable={false} className="pd-frame" />}
          </div>
        ))}
      </div>
    </div>
  );
}
