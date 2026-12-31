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
import { printSlot, type Print, type PrintSlot } from '../../lib/printDeck';

const DWELL_MS = 4200;
const SWIPE_PX = 28;

/** Where each slot rests: the same values as styles/frontDoor.css. */
const REST: Record<PrintSlot, { transform: string; zIndex: string; opacity: string }> = {
  front: { transform: 'translateX(0%) rotate(0deg) scale(1)', zIndex: '3', opacity: '1' },
  right: { transform: 'translateX(41%) rotate(6deg) scale(0.84)', zIndex: '2', opacity: '1' },
  left: { transform: 'translateX(-41%) rotate(-6deg) scale(0.84)', zIndex: '1', opacity: '1' },
  back: { transform: 'translateX(0%) rotate(0deg) scale(0.76)', zIndex: '0', opacity: '0' },
};

/** One turn of the deck, the way a hand does it: the next print is drawn clear
 *  to the side, and only then goes over the one that was in front. Swapping
 *  their order while they overlap would make one jump through the other. */
function turnKeyframes(from: PrintSlot, to: PrintSlot): Keyframe[] {
  const a = REST[from];
  const b = REST[to];
  let clear: string | null = null;
  if (to === 'front' && from !== 'back') clear = `translateX(${from === 'left' ? -68 : 68}%) rotate(${from === 'left' ? -7 : 7}deg) scale(0.9)`;
  if (from === 'front' && to !== 'back') clear = `translateX(${to === 'left' ? -24 : 24}%) rotate(${to === 'left' ? -3 : 3}deg) scale(0.92)`;
  if (!clear) return [{ ...a, zIndex: '0' }, { ...b, zIndex: '0' }];
  return [
    { ...a, easing: 'ease-in-out' },
    { transform: clear, zIndex: a.zIndex, opacity: '1', offset: 0.45 },
    { transform: clear, zIndex: b.zIndex, opacity: '1', offset: 0.45, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    { ...b },
  ];
}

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

/** A print's clip: loaded once it is first in front, silent, playing only
 *  there. The still below stays until pictures really move, so a phone that
 *  refuses to play (iOS Low Power Mode, until a touch) just shows the photo.
 *  It is the content of the print, so reduced motion does not stop it. */
function PrintClip({ src, playing }: { src: string; playing: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [wanted, setWanted] = useState(playing);
  const [running, setRunning] = useState(false);
  useEffect(() => { if (playing) setWanted(true); }, [playing]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !wanted) return;
    if (!playing) { el.pause(); return; }
    const go = () => { el.muted = true; void el.play().catch(() => {}); };
    go();
    window.addEventListener('pointerdown', go, { once: true });
    return () => window.removeEventListener('pointerdown', go);
  }, [playing, wanted]);
  return (
    <video
      ref={ref}
      src={wanted ? src : undefined}
      muted
      loop
      playsInline
      disablePictureInPicture
      preload="auto"
      onPlaying={() => setRunning(true)}
      className="pd-photo"
      style={{ opacity: running ? 1 : 0, transition: 'opacity 0.25s ease' }}
    />
  );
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

  // Play the turn whenever the front print changes (never on arrival).
  const deck = useRef<HTMLDivElement>(null);
  const shown = useRef({ front, n });
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { front, n };
    if (was.n !== n || was.front === front) return;
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1500 : 950;
    deck.current?.querySelectorAll<HTMLElement>('.pd-print').forEach((el, i) => {
      const from = printSlot(i, was.front, n);
      const to = printSlot(i, front, n);
      if (from !== to && typeof el.animate === 'function') el.animate(turnKeyframes(from, to), { duration });
    });
  }, [front, n]);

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
      <div ref={deck} className="pd-deck" style={{ width, height: Math.round(width * (16 / 9)) }}>
        <span className="pd-glow" />
        {n === 0 && <div className="pd-print pd-wait" data-slot="front" />}
        {prints.map((p, i) => (
          <div key={p.id} className="pd-print" data-slot={printSlot(i, front, n)} onClick={() => tap(i)}>
            <img src={p.photo} alt="" decoding="async" draggable={false} className="pd-photo" />
            {p.video && <PrintClip src={p.video} playing={printSlot(i, front, n) === 'front'} />}
            {p.frame && <img src={p.frame} crossOrigin="anonymous" alt="" decoding="async" draggable={false} className="pd-frame" />}
          </div>
        ))}
      </div>
    </div>
  );
}
