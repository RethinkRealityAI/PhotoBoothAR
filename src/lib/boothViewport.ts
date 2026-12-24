/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Booth viewport lock — keeps the platform booth inside the phone's real
 * visible viewport on iOS.
 *
 * Why this exists: index.html deliberately omits `maximum-scale` (WCAG 1.4.4
 * — the rest of the site stays zoomable), and iOS ignores `user-scalable=no`
 * anyway. The AppShell is `h-screen` (100vh), which on iOS Safari is the
 * LARGE viewport, taller than what is visible while the toolbars show — so
 * the document could scroll by that difference, a pinch zoomed the whole
 * booth, a double-tap zoomed it, and focusing a 14px input auto-zoomed it.
 * A camera screen must not move under the guest's thumb.
 *
 * While a lock is held:
 *   · html/body cannot scroll or rubber-band (overflow hidden, overscroll
 *     none, body pinned `position: fixed; inset: 0` — the iOS-proof form);
 *   · with `zoom: true`, iOS's proprietary `gesture*` events and any
 *     multi-touch `touchmove` are cancelled (pinch), and a second quick tap
 *     on NON-interactive surface is cancelled (double-tap zoom) — buttons are
 *     never touched, so two fast taps on a control both land;
 *   · `html[data-viewport-lock]` is set, which src/index.css uses to lift
 *     every input to 16px (iOS zooms on focus below that) — including inputs
 *     in dialogs portalled outside the booth root;
 *   · with `zoom: true` as well, for phones that OVERRIDE the page's zoom
 *     settings (Samsung Internet and Chrome both have an accessibility switch
 *     that ignores the viewport meta and touch-action): a second finger is
 *     refused as it lands, a one-finger drag on anything that does not scroll
 *     is refused too (once the browser owns a drag, a second finger's pinch
 *     can no longer be cancelled), and if the page still ends up zoomed the
 *     body is shrunk back into the visible part of the screen (`fitToVisible`);
 *   · when a field loses focus the page is scrolled back to the top, because
 *     iOS scrolls the layout viewport to reveal the keyboard and leaves it.
 * Everything is restored exactly on release, and locks nest (ref-counted),
 * so a StrictMode double-mount or an overlapping route change cannot leave
 * the document frozen.
 *
 * DOM access goes through the minimal interfaces below so the whole thing is
 * testable in vitest's node environment with plain fakes.
 */
import { useEffect, useRef } from 'react';

/** Inline styles applied while locked, per element. */
export const LOCK_STYLES = {
  html: { overflow: 'hidden', 'overscroll-behavior': 'none' },
  body: {
    overflow: 'hidden',
    'overscroll-behavior': 'none',
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    width: '100%',
  },
} as const;

export const LOCK_ATTR = 'data-viewport-lock';

/** Two taps closer together than this (ms, px) are a double-tap. */
export const DOUBLE_TAP_MS = 320;
export const DOUBLE_TAP_PX = 32;

/** Targets whose own taps must never be cancelled. */
export const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, label, summary, [role="button"], [role="switch"], [role="tab"], [role="slider"], [contenteditable="true"]';

/** A pinch is any touch move with more than one finger down. */
export function shouldBlockTouchMove(touchCount: number): boolean {
  return touchCount > 1;
}

/** Page zoom below this is rounding, not a zoom. */
export const ZOOMED_SCALE = 1.02;

/** What the browser is showing of the page (`window.visualViewport`). */
export interface VisibleArea { scale: number; offsetLeft: number; offsetTop: number }

/**
 * The transform that puts a body pinned to the layout viewport exactly over
 * the zoomed-in part of it, so the whole booth is on screen at its normal
 * size. Null when the page is not zoomed.
 */
export function fitToVisible(v: VisibleArea): string | null {
  if (!Number.isFinite(v.scale) || v.scale < ZOOMED_SCALE) return null;
  return `translate(${v.offsetLeft}px, ${v.offsetTop}px) scale(${1 / v.scale})`;
}

export interface TapPoint { t: number; x: number; y: number }

/**
 * True when `next` completes a double-tap that the browser would turn into a
 * zoom — and only on non-interactive surface (a control's second tap is a
 * real tap the guest meant).
 */
export function isDoubleTapZoom(prev: TapPoint | null, next: TapPoint, interactive: boolean): boolean {
  if (interactive || prev === null) return false;
  const dt = next.t - prev.t;
  if (dt < 0 || dt > DOUBLE_TAP_MS) return false;
  return Math.hypot(next.x - prev.x, next.y - prev.y) <= DOUBLE_TAP_PX;
}

/* ── Minimal DOM shapes (real DOM satisfies them; tests pass fakes) ───── */

export interface LockStyle {
  getPropertyValue(name: string): string;
  getPropertyPriority(name: string): string;
  setProperty(name: string, value: string, priority?: string): void;
  removeProperty(name: string): string;
}
export interface LockElement {
  style: LockStyle;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}
type Listener = (e: never) => void;
export interface LockMeta {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}
export interface LockDocument {
  documentElement: LockElement;
  /** Optional so older fakes still satisfy it; the real DOM always has it. */
  querySelector?(selector: string): LockMeta | null;
  defaultView?: { visualViewport?: VisibleArea | null } | null;
  body: LockElement | null;
  addEventListener(type: string, fn: Listener, opts?: AddEventListenerOptions): void;
  removeEventListener(type: string, fn: Listener, opts?: EventListenerOptions): void;
}
export interface LockVisualViewport extends VisibleArea {
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
}
export interface LockWindow {
  /** Optional: absent in old browsers and in the older test fakes. */
  visualViewport?: LockVisualViewport | null;
  scrollTo(x: number, y: number): void;
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

export interface ViewportLockOptions {
  /** Also block pinch and double-tap zoom (the booth). False = scroll only. */
  zoom: boolean;
  /** Called once per lock if the page got zoomed anyway, with the zoom. */
  onZoomed?: (scale: number) => void;
}

interface TouchLike {
  touches?: { length: number; [i: number]: { clientX: number; clientY: number } | undefined };
  changedTouches?: { length: number; [i: number]: { clientX: number; clientY: number } | undefined };
  target?: unknown;
  timeStamp?: number;
  cancelable?: boolean;
  preventDefault(): void;
}

function isInteractive(target: unknown): boolean {
  const el = target as { closest?: (sel: string) => unknown } | null;
  if (el === null || typeof el !== 'object' || typeof el.closest !== 'function') return false;
  try {
    return el.closest(INTERACTIVE_SELECTOR) !== null;
  } catch {
    return false;
  }
}

/**
 * The viewport meta while zoom is locked. Android browsers (Chrome, Samsung
 * Internet) zoom the booth on a pinch even with the touch listeners below,
 * leaving only the camera feed on screen with every control pushed out of
 * view (Dapo, Dec 4 2026). They do honour `maximum-scale=1, user-scalable=no`,
 * so the booth sets it while it is open and puts the site's own (zoomable,
 * WCAG 1.4.4) value back when it closes. iOS ignores it: the gesture/touch
 * listeners cover iOS.
 */
export function lockedViewportContent(original: string): string {
  const kept = original
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '' && !/^(maximum-scale|minimum-scale|user-scalable)\s*=/i.test(p));
  return [...kept, 'maximum-scale=1', 'user-scalable=no'].join(', ');
}

function lockViewportMeta(doc: LockDocument): () => void {
  let meta: LockMeta | null = null;
  try { meta = doc.querySelector?.('meta[name="viewport"]') ?? null; } catch { meta = null; }
  if (meta === null) return () => {};
  const original = meta.getAttribute('content');
  if (original === null) return () => {};
  const m = meta;
  m.setAttribute('content', lockedViewportContent(original));
  return () => { m.setAttribute('content', original); };
}

/* ── Ref-counted lock ─────────────────────────────────────────────────── */

let depth = 0;
let fitDepth = 0;
/** Where the current one-finger touch began, when its drag scrolls nothing (booth only). */
let refusedDrag: { x: number; y: number } | null = null;
let releaseFit: (() => void) | null = null;
let zoomDepth = 0;
let saved: { el: LockElement; name: string; value: string; priority: string }[] = [];
let releaseListeners: (() => void) | null = null;
let releaseZoomListeners: (() => void) | null = null;

function applyStyles(el: LockElement, styles: Record<string, string>) {
  for (const [name, value] of Object.entries(styles)) {
    saved.push({ el, name, value: el.style.getPropertyValue(name), priority: el.style.getPropertyPriority(name) });
    el.style.setProperty(name, value);
  }
}

function addScrollListeners(doc: LockDocument, win: LockWindow): () => void {
  let pending: number | null = null;
  // iOS scrolls the layout viewport up to clear the keyboard and leaves it
  // there; put the booth back once the field lets go.
  const onFocusOut = () => {
    if (pending !== null) win.clearTimeout(pending);
    pending = win.setTimeout(() => { pending = null; win.scrollTo(0, 0); }, 60);
  };
  doc.addEventListener('focusout', onFocusOut as Listener);
  return () => {
    if (pending !== null) win.clearTimeout(pending);
    doc.removeEventListener('focusout', onFocusOut as Listener);
  };
}

/**
 * Pinch and double-tap zoom off for the whole document in every engine that
 * honours touch-action (Chromium/Samsung Internet, Firefox, iOS 13+). It sits
 * on <html> so portalled drawers and dialogs are covered too: Chromium keeps
 * a pinch-zoom restriction through nested scrollers, so scrolling panels
 * still scroll. Elements that run their own pinch (camera zoom, Decorate,
 * the upload crop) already use `touch-action: none` and keep working.
 */
export const ZOOM_LOCK_TOUCH_ACTION = 'pan-x pan-y';

function lockTouchAction(el: LockElement): () => void {
  const value = el.style.getPropertyValue('touch-action');
  const priority = el.style.getPropertyPriority('touch-action');
  el.style.setProperty('touch-action', ZOOM_LOCK_TOUCH_ACTION);
  return () => {
    if (value === '') el.style.removeProperty('touch-action');
    else el.style.setProperty('touch-action', value, priority);
  };
}

function addZoomListeners(doc: LockDocument): () => void {
  const block = (e: TouchLike) => { if (e.cancelable !== false) e.preventDefault(); };
  // On a page that scrolls (wall, upload) nothing corrects a zoom, so a guest
  // whose phone overrides the lock must stay able to pinch back OUT.
  const letZoomOut = () => fitDepth === 0
    && ((doc.defaultView?.visualViewport?.scale ?? 1) >= ZOOMED_SCALE);
  const onTouchMove = (e: TouchLike) => {
    if (shouldBlockTouchMove(e.touches?.length ?? 0)) { if (!letZoomOut()) block(e); return; }
    if (refusedDrag === null) return;
    const p = e.touches?.[0];
    if (p && Math.hypot(p.clientX - refusedDrag.x, p.clientY - refusedDrag.y) > DRAG_SLOP_PX) block(e);
  };
  let lastTap: TapPoint | null = null;
  const onTouchEnd = (e: TouchLike) => {
    // A finger still down means this was part of a multi-touch, not a tap.
    if ((e.touches?.length ?? 0) > 0) { lastTap = null; return; }
    const p = e.changedTouches?.[0];
    if (!p) return;
    const tap: TapPoint = { t: e.timeStamp ?? Date.now(), x: p.clientX, y: p.clientY };
    if (isDoubleTapZoom(lastTap, tap, isInteractive(e.target))) {
      block(e);
      lastTap = null;
      return;
    }
    lastTap = tap;
  };
  const opts: AddEventListenerOptions = { passive: false };
  const gestures = ['gesturestart', 'gesturechange', 'gestureend'] as const;
  for (const g of gestures) doc.addEventListener(g, block as Listener, opts);
  doc.addEventListener('touchmove', onTouchMove as Listener, opts);
  doc.addEventListener('touchend', onTouchEnd as Listener, opts);
  const restoreMeta = lockViewportMeta(doc);
  const restoreTouchAction = lockTouchAction(doc.documentElement);
  return () => {
    restoreTouchAction();
    restoreMeta();
    for (const g of gestures) doc.removeEventListener(g, block as Listener, opts);
    doc.removeEventListener('touchmove', onTouchMove as Listener, opts);
    doc.removeEventListener('touchend', onTouchEnd as Listener, opts);
  };
}

/** A tap wobbles by a few pixels; refusing that move could cost an iPhone its click. */
export const DRAG_SLOP_PX = 8;

/** Controls that need their own one-finger drag. */
const DRAG_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

interface ScrollNode {
  parentElement: ScrollNode | null;
  scrollWidth: number; clientWidth: number;
  scrollHeight: number; clientHeight: number;
}

/** True when a one-finger drag starting here scrolls something (or edits a field). */
export function dragBelongsToPage(target: unknown, overflowOf: (el: ScrollNode) => { x: string; y: string }): boolean {
  const start = target as (ScrollNode & { closest?: (sel: string) => unknown }) | null;
  if (start === null || typeof start !== 'object' || typeof start.closest !== 'function') return true;
  if (start.closest(DRAG_SELECTOR) !== null) return true;
  for (let el: ScrollNode | null = start; el !== null; el = el.parentElement) {
    const roomX = el.scrollWidth > el.clientWidth + 1;
    const roomY = el.scrollHeight > el.clientHeight + 1;
    if (!roomX && !roomY) continue;
    const o = overflowOf(el);
    if ((roomX && /auto|scroll/.test(o.x)) || (roomY && /auto|scroll/.test(o.y))) return true;
  }
  return false;
}

/**
 * The booth's second line, for phones that ignore the page's zoom settings:
 * refuse the touches a zoom starts from, and undo the zoom if one gets through.
 */
function holdBoothInView(doc: LockDocument, win: LockWindow, body: LockElement, onZoomed?: (scale: number) => void): () => void {
  const opts: AddEventListenerOptions = { passive: false };
  const block = (e: TouchLike) => { if (e.cancelable !== false) e.preventDefault(); };
  const overflowOf = (el: ScrollNode) => {
    const s = getComputedStyle(el as unknown as Element);
    return { x: s.overflowX, y: s.overflowY };
  };
  const onTouchStart = (e: TouchLike) => {
    if ((e.touches?.length ?? 0) > 1) { block(e); return; }
    // Decided once per touch (the zoom lock's touchmove reads it), so a long
    // drag never re-walks the page.
    const p = e.touches?.[0];
    refusedDrag = p && !dragBelongsToPage(e.target, overflowOf) ? { x: p.clientX, y: p.clientY } : null;
  };
  doc.addEventListener('touchstart', onTouchStart as Listener, opts);

  const vv = win.visualViewport ?? null;
  let applied = false;
  let told = false;
  const fit = () => {
    if (vv === null) return;
    const transform = fitToVisible(vv);
    if (transform === null) {
      if (applied) { body.style.removeProperty('transform'); body.style.removeProperty('transform-origin'); applied = false; }
      return;
    }
    body.style.setProperty('transform-origin', '0 0');
    body.style.setProperty('transform', transform);
    applied = true;
    if (!told) { told = true; onZoomed?.(vv.scale); }
  };
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  fit(); // the guest may arrive already zoomed in from another page
  return () => {
    doc.removeEventListener('touchstart', onTouchStart as Listener, opts);
    refusedDrag = null;
    vv?.removeEventListener('resize', fit);
    vv?.removeEventListener('scroll', fit);
    if (applied) { body.style.removeProperty('transform'); body.style.removeProperty('transform-origin'); }
  };
}

/**
 * Zoom lock only: no pinch or double-tap zoom, page scrolling untouched.
 * Every platform guest page holds one (App.tsx `GuestZoomLock`) so a guest
 * cannot zoom the wall, upload, welcome or keepsake pages by accident; the
 * booth takes it through `lockViewport({ zoom: true })`. Ref-counted with
 * those, so nesting is safe. Returns its release; calling it twice is harmless.
 */
export function lockZoom(doc: LockDocument): () => void {
  if (zoomDepth === 0) releaseZoomListeners = addZoomListeners(doc);
  zoomDepth += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    zoomDepth -= 1;
    if (zoomDepth === 0) { releaseZoomListeners?.(); releaseZoomListeners = null; }
  };
}

/** Hold a zoom-only lock while mounted and `enabled`. */
export function useZoomLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    return lockZoom(document as unknown as LockDocument);
  }, [enabled]);
}

/**
 * Take a lock. Returns its release; calling a release twice is harmless.
 * The first lock saves and applies the styles; the last release restores
 * them. Zoom blocking is held while ANY zoom lock is.
 */
export function lockViewport(doc: LockDocument, win: LockWindow, opts: ViewportLockOptions): () => void {
  if (depth === 0) {
    saved = [];
    applyStyles(doc.documentElement, LOCK_STYLES.html);
    if (doc.body) applyStyles(doc.body, LOCK_STYLES.body);
    doc.documentElement.setAttribute(LOCK_ATTR, '');
    releaseListeners = addScrollListeners(doc, win);
    win.scrollTo(0, 0);
  }
  depth += 1;
  const releaseZoom = opts.zoom ? lockZoom(doc) : null;
  if (opts.zoom) {
    if (fitDepth === 0 && doc.body) releaseFit = holdBoothInView(doc, win, doc.body, opts.onZoomed);
    fitDepth += 1;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseZoom?.();
    if (opts.zoom) {
      fitDepth -= 1;
      if (fitDepth === 0) { releaseFit?.(); releaseFit = null; }
    }
    depth -= 1;
    if (depth > 0) return;
    releaseListeners?.();
    releaseListeners = null;
    // Restore in reverse so a property set twice unwinds to the original.
    for (const s of saved.reverse()) {
      if (s.value === '') s.el.style.removeProperty(s.name);
      else s.el.style.setProperty(s.name, s.value, s.priority);
    }
    saved = [];
    doc.documentElement.removeAttribute(LOCK_ATTR);
  };
}

/**
 * The booth refinements in this lane are for PLATFORM events only: a DB-backed
 * event (`source === 'db'`) in a platform build. A `VITE_EVENT` legacy build is
 * excluded even if its event somehow resolved from the DB — those three sites
 * are frozen.
 */
export function isPlatformBooth(
  source: string | undefined,
  legacyEvent: string = ((import.meta.env?.VITE_EVENT as string | undefined) ?? ''),
): boolean {
  return source === 'db' && legacyEvent.trim() === '';
}

/** Test seam: the current nesting depth. */
export function _lockDepth(): { depth: number; zoomDepth: number } {
  return { depth, zoomDepth };
}

/**
 * Hold a viewport lock while mounted and `enabled`. Callers gate `enabled` on
 * a platform event (`source === 'db'`) so legacy builds are untouched.
 */
export function useViewportLock(enabled: boolean, zoom: boolean, onZoomed?: (scale: number) => void): void {
  const told = useRef(onZoomed);
  told.current = onZoomed;
  useEffect(() => {
    if (!enabled || typeof document === 'undefined' || typeof window === 'undefined') return;
    return lockViewport(document as unknown as LockDocument, window as unknown as LockWindow, { zoom, onZoomed: (scale) => told.current?.(scale) });
  }, [enabled, zoom]);
}
