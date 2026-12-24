/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The Favourites chip of the More looks sheet: the guest's hearted Looks,
 * under the same headings as the tabs they lead, in an order they can change.
 *
 * Hold a tile (or just drag it with a mouse) and the others make room as it
 * passes over them, the way a phone's home screen does. A quick swipe still
 * scrolls the sheet. On a keyboard, Shift and an arrow key moves the focused
 * Look.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BeamyNote } from '../magic/Magic';
import { TAB_ICON } from './LookThumb';
import { looksForChip, type LookItem } from '../../lib/lookStrip';
import { haptic } from '../../lib/haptics';

const LIFT_MS = 280;
/** Further than this before the lift = a scroll (touch) or a drag (mouse). */
const SLOP_PX = 7;
/** Dragging this close to the list's top or bottom scrolls it. */
const EDGE_PX = 44;

export default function FavouriteLooks({ items, tile, onMove }: {
  items: LookItem[];
  tile: (item: LookItem) => ReactNode;
  onMove: (id: string, overId: string) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="px-2 pb-6 pt-4 text-brand-fg [text-shadow:none]">
        <BeamyNote
          line="Which ones do you love?"
          title="No favourites yet"
          body="Tap the heart on any look, or press and hold it in the booth. It will be waiting here, and first in its row."
          size="sm"
        />
      </div>
    );
  }
  const groups = looksForChip(items, 'all');
  return (
    <>
      {groups.some((g) => g.items.length > 1) && (
        <p id="fav-order-hint" className="mb-3 font-sans text-[13px] text-brand-muted/80">
          Hold and drag to change the order.
          <span className="sr-only"> On a keyboard, press Shift and an arrow key.</span>
        </p>
      )}
      {groups.map((g) => {
        const Icon = TAB_ICON[g.tab];
        return (
          <section key={g.tab} className="mb-5" aria-label={g.label}>
            <h3 className="mb-2.5 flex items-center gap-2 font-sans text-[12px] font-semibold uppercase tracking-[0.14em] text-brand-muted/80">
              <Icon className="h-3.5 w-3.5" />
              {g.label}
            </h3>
            <DragGrid items={g.items} tile={tile} onMove={onMove} />
          </section>
        );
      })}
    </>
  );
}

function DragGrid({ items, tile, onMove }: {
  items: LookItem[];
  tile: (item: LookItem) => ReactNode;
  onMove: (id: string, overId: string) => void;
}) {
  const reduced = useReducedMotion() ?? false;
  const gridRef = useRef<HTMLDivElement | null>(null);
  const slots = useRef(new Map<string, HTMLDivElement>());
  const [lifted, setLifted] = useState<string | null>(null);
  /** The press in progress. `lifted` turns true once it became a drag. */
  const press = useRef<{ id: string; pointer: number; x0: number; y0: number; x: number; y: number; dx: number; dy: number; lifted: boolean; timer: number } | null>(null);
  const swallowClick = useRef(false);

  // Once a tile is lifted the sheet must not scroll under it. The browser only
  // listens to a non-passive handler that was there before the touch began.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const hold = (e: TouchEvent) => { if (press.current?.lifted) e.preventDefault(); };
    grid.addEventListener('touchmove', hold, { passive: false });
    return () => grid.removeEventListener('touchmove', hold);
  }, []);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  /** Where a slot sits on screen, ignoring any animation it is in. */
  const slotAt = (el: HTMLDivElement) => {
    const grid = gridRef.current!.getBoundingClientRect();
    return { left: grid.left + el.offsetLeft, top: grid.top + el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  };
  const follow = () => {
    const p = press.current;
    const el = p ? slots.current.get(p.id) : undefined;
    if (!p || !el) return;
    const s = slotAt(el);
    (el.firstElementChild as HTMLElement).style.transform = `translate(${p.x - p.dx - s.left}px, ${p.y - p.dy - s.top}px) scale(1.08)`;
  };
  // After every reorder the lifted tile has a new slot: put it back under the finger.
  useEffect(follow, [items]);

  const lift = () => {
    const p = press.current;
    const el = p ? slots.current.get(p.id) : undefined;
    if (!p || !el || p.lifted) return;
    const s = slotAt(el);
    p.dx = p.x - s.left;
    p.dy = p.y - s.top;
    p.lifted = true;
    gridRef.current?.setPointerCapture(p.pointer);
    haptic('toggle');
    setLifted(p.id);
    follow();
  };
  const drop = () => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    window.clearTimeout(p.timer);
    if (!p.lifted) return;
    swallowClick.current = true;
    window.setTimeout(() => { swallowClick.current = false; }, 60);
    const inner = slots.current.get(p.id)?.firstElementChild as HTMLElement | undefined;
    if (inner) inner.style.transform = '';
    haptic('select');
    setLifted(null);
  };

  return (
    <div
      ref={gridRef}
      className="relative grid grid-cols-4 gap-x-2.5 gap-y-3.5"
      onPointerDown={(e) => {
        if (e.button !== 0 || press.current !== null || items.length < 2) return;
        const target = e.target as HTMLElement;
        if (target.closest('[data-heart]')) return;
        const id = target.closest<HTMLElement>('[data-fav]')?.dataset.fav;
        if (!id) return;
        press.current = {
          id, pointer: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: 0, dy: 0, lifted: false,
          timer: window.setTimeout(lift, LIFT_MS),
        };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p || p.pointer !== e.pointerId) return;
        const far = Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > SLOP_PX;
        if (!p.lifted) {
          if (!far) return;
          if (e.pointerType !== 'mouse') { window.clearTimeout(p.timer); press.current = null; return; }
          lift();
        }
        p.x = e.clientX;
        p.y = e.clientY;
        const list = gridRef.current?.closest('.overflow-y-auto');
        if (list) {
          const box = list.getBoundingClientRect();
          if (p.y > box.bottom - EDGE_PX) list.scrollTop += 6;
          else if (p.y < box.top + EDGE_PX) list.scrollTop -= 6;
        }
        follow();
        for (const [id, el] of slots.current) {
          if (id === p.id) continue;
          const s = slotAt(el);
          if (p.x > s.left && p.x < s.left + s.w && p.y > s.top && p.y < s.top + s.h) { onMove(p.id, id); break; }
        }
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[e.key];
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-fav]')?.dataset.fav;
        if (!e.shiftKey || step === undefined || !id) return;
        const at = items.findIndex((i) => i.exp.id === id);
        const over = items[Math.min(items.length - 1, Math.max(0, at + step))];
        e.preventDefault();
        if (over.exp.id !== id) onMove(id, over.exp.id);
      }}
    >
      {items.map((item) => {
        const up = lifted === item.exp.id;
        return (
          <motion.div
            key={item.exp.id}
            data-fav={item.exp.id}
            ref={(el: HTMLDivElement | null) => {
              if (el) slots.current.set(item.exp.id, el);
              else slots.current.delete(item.exp.id);
            }}
            // The lifted tile is placed by hand; the others glide into place.
            layout={up || reduced ? false : 'position'}
            transition={{ type: 'spring', stiffness: 520, damping: 40 }}
            className={`relative ${up ? 'z-10' : ''}`}
          >
            <div className={up ? 'drop-shadow-[0_12px_18px_rgba(0,0,0,0.55)]' : 'transition-transform duration-200'}>
              {tile(item)}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
