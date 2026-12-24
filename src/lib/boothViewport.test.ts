import { afterEach, describe, expect, it } from 'vitest';
import {
  DOUBLE_TAP_MS,
  LOCK_ATTR,
  _lockDepth,
  dragBelongsToPage,
  fitToVisible,
  isDoubleTapZoom,
  isPlatformBooth,
  lockViewport,
  lockZoom,
  ZOOM_LOCK_TOUCH_ACTION,
  lockedViewportContent,
  shouldBlockTouchMove,
  type LockDocument,
  type LockElement,
  type LockWindow,
} from './boothViewport';

function fakeEl(initial: Record<string, string> = {}): LockElement & { props: Map<string, string>; attrs: Set<string> } {
  const props = new Map(Object.entries(initial));
  const attrs = new Set<string>();
  return {
    props,
    attrs,
    style: {
      getPropertyValue: (n) => props.get(n) ?? '',
      getPropertyPriority: () => '',
      setProperty: (n, v) => { props.set(n, v); },
      removeProperty: (n) => { const v = props.get(n) ?? ''; props.delete(n); return v; },
    },
    setAttribute: (n) => { attrs.add(n); },
    removeAttribute: (n) => { attrs.delete(n); },
  };
}

type Handler = (e: unknown) => void;
function fakeDoc() {
  const html = fakeEl({ overflow: 'auto' });
  const body = fakeEl();
  const listeners = new Map<string, Set<Handler>>();
  const doc: LockDocument = {
    documentElement: html,
    body,
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(fn as Handler);
    },
    removeEventListener: (t, fn) => { listeners.get(t)?.delete(fn as Handler); },
  };
  const fire = (t: string, e: unknown) => { for (const fn of listeners.get(t) ?? []) fn(e); };
  const count = (t: string) => listeners.get(t)?.size ?? 0;
  return { doc, html, body, fire, count };
}

function fakeWin() {
  const scrolls: [number, number][] = [];
  const timers = new Map<number, () => void>();
  let id = 0;
  const win: LockWindow = {
    scrollTo: (x, y) => { scrolls.push([x, y]); },
    setTimeout: (fn) => { id += 1; timers.set(id, fn); return id; },
    clearTimeout: (i) => { timers.delete(i); },
  };
  const flush = () => { for (const [k, fn] of [...timers]) { timers.delete(k); fn(); } };
  return { win, scrolls, flush };
}

function touchEvent(over: Partial<{ touches: number; x: number; y: number; t: number; target: unknown }>) {
  const e = {
    touches: { length: over.touches ?? 0 },
    changedTouches: { length: 1, 0: { clientX: over.x ?? 100, clientY: over.y ?? 100 } },
    timeStamp: over.t ?? 0,
    target: over.target ?? null,
    cancelable: true,
    prevented: false,
    preventDefault() { this.prevented = true; },
  };
  return e;
}

afterEach(() => {
  // Every test releases what it took; a leak here would poison the next.
  expect(_lockDepth()).toEqual({ depth: 0, zoomDepth: 0 });
});

describe('pure gesture rules', () => {
  it('blocks only multi-finger moves (a pinch), never a one-finger scroll', () => {
    expect(shouldBlockTouchMove(0)).toBe(false);
    expect(shouldBlockTouchMove(1)).toBe(false);
    expect(shouldBlockTouchMove(2)).toBe(true);
  });

  it('a quick second tap in the same spot on plain surface is a zoom double-tap', () => {
    expect(isDoubleTapZoom({ t: 0, x: 10, y: 10 }, { t: 200, x: 14, y: 12 }, false)).toBe(true);
  });

  it('never cancels a tap on a control, a slow tap, a far tap, or the first tap', () => {
    expect(isDoubleTapZoom({ t: 0, x: 10, y: 10 }, { t: 200, x: 10, y: 10 }, true)).toBe(false);
    expect(isDoubleTapZoom({ t: 0, x: 10, y: 10 }, { t: DOUBLE_TAP_MS + 1, x: 10, y: 10 }, false)).toBe(false);
    expect(isDoubleTapZoom({ t: 0, x: 10, y: 10 }, { t: 100, x: 80, y: 10 }, false)).toBe(false);
    expect(isDoubleTapZoom(null, { t: 100, x: 10, y: 10 }, false)).toBe(false);
    expect(isDoubleTapZoom({ t: 500, x: 10, y: 10 }, { t: 100, x: 10, y: 10 }, false)).toBe(false);
  });
});

describe('isPlatformBooth', () => {
  it('is a DB event in a platform build only', () => {
    expect(isPlatformBooth('db', '')).toBe(true);
    expect(isPlatformBooth('db', '  ')).toBe(true);
    expect(isPlatformBooth('code', '')).toBe(false);
    expect(isPlatformBooth(undefined, '')).toBe(false);
    // A VITE_EVENT legacy build is frozen whatever the event's source.
    expect(isPlatformBooth('db', 'hope-gala')).toBe(false);
  });
});

describe('lockViewport', () => {
  it('pins html/body, marks html and scrolls to the top, then restores exactly', () => {
    const { doc, html, body } = fakeDoc();
    const { win, scrolls } = fakeWin();
    const release = lockViewport(doc, win, { zoom: false });
    expect(html.props.get('overflow')).toBe('hidden');
    expect(html.props.get('overscroll-behavior')).toBe('none');
    expect(body.props.get('position')).toBe('fixed');
    expect(body.props.get('overflow')).toBe('hidden');
    expect(html.attrs.has(LOCK_ATTR)).toBe(true);
    expect(scrolls).toEqual([[0, 0]]);
    release();
    // The pre-existing inline value comes back; the ones we added are gone.
    expect(html.props.get('overflow')).toBe('auto');
    expect(html.props.has('overscroll-behavior')).toBe(false);
    expect(body.props.size).toBe(0);
    expect(html.attrs.has(LOCK_ATTR)).toBe(false);
  });

  it('nests: styles stay until the LAST release, and a double release is a no-op', () => {
    const { doc, body } = fakeDoc();
    const { win } = fakeWin();
    const a = lockViewport(doc, win, { zoom: true });
    const b = lockViewport(doc, win, { zoom: false });
    a();
    a();
    expect(body.props.get('position')).toBe('fixed');
    expect(_lockDepth()).toEqual({ depth: 1, zoomDepth: 0 });
    b();
    expect(body.props.size).toBe(0);
  });

  it('zoom lock cancels pinch + iOS gesture events and the zoom double-tap only', () => {
    const { doc, fire, count } = fakeDoc();
    const { win } = fakeWin();
    const release = lockViewport(doc, win, { zoom: true });

    const pinch = touchEvent({ touches: 2 });
    fire('touchmove', pinch);
    expect(pinch.prevented).toBe(true);
    const scroll = touchEvent({ touches: 1 });
    fire('touchmove', scroll);
    expect(scroll.prevented).toBe(false);

    const g = touchEvent({});
    fire('gesturestart', g);
    expect(g.prevented).toBe(true);

    const plain = { closest: () => null };
    const first = touchEvent({ t: 0, target: plain });
    const second = touchEvent({ t: 150, target: plain });
    fire('touchend', first);
    fire('touchend', second);
    expect(first.prevented).toBe(false);
    expect(second.prevented).toBe(true);

    const button = { closest: () => ({}) };
    const b1 = touchEvent({ t: 1000, target: button });
    const b2 = touchEvent({ t: 1100, target: button });
    fire('touchend', b1);
    fire('touchend', b2);
    expect(b2.prevented).toBe(false);

    release();
    expect(count('touchmove') + count('touchend') + count('gesturestart')).toBe(0);
  });

  it('scroll-only lock leaves pinch alone (the zoomable welcome page)', () => {
    const { doc, fire, count } = fakeDoc();
    const { win } = fakeWin();
    const release = lockViewport(doc, win, { zoom: false });
    expect(count('touchmove')).toBe(0);
    const pinch = touchEvent({ touches: 2 });
    fire('touchmove', pinch);
    expect(pinch.prevented).toBe(false);
    release();
  });

  it('puts the page back at the top after a field loses focus (iOS keyboard drift)', () => {
    const { doc, fire, count } = fakeDoc();
    const { win, scrolls, flush } = fakeWin();
    const release = lockViewport(doc, win, { zoom: false });
    fire('focusout', {});
    flush();
    expect(scrolls).toEqual([[0, 0], [0, 0]]);
    release();
    expect(count('focusout')).toBe(0);
  });
});

describe('viewport meta while zoom is locked (Android pinch, Dec 4 2026)', () => {
  const SITE = 'width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content';
  it('adds maximum-scale=1 and user-scalable=no, keeping the rest', () => {
    expect(lockedViewportContent(SITE)).toBe(`${SITE}, maximum-scale=1, user-scalable=no`);
  });
  it('replaces existing zoom settings instead of duplicating them', () => {
    expect(lockedViewportContent('width=device-width, maximum-scale=5, user-scalable=yes'))
      .toBe('width=device-width, maximum-scale=1, user-scalable=no');
  });
  it('sets the meta on a zoom lock and restores the site value on release', () => {
    const doc = fakeDoc();
    let content = SITE;
    const meta = { getAttribute: () => content, setAttribute: (_: string, v: string) => { content = v; } };
    const d: LockDocument = { ...doc.doc, querySelector: () => meta };
    const win: LockWindow = { scrollTo() {}, setTimeout: () => 0, clearTimeout() {} };
    const release = lockViewport(d, win, { zoom: true });
    expect(content).toContain('user-scalable=no');
    release();
    expect(content).toBe(SITE);
  });
  it('a scroll-only lock (welcome page) leaves the meta alone', () => {
    const doc = fakeDoc();
    let content = SITE;
    const meta = { getAttribute: () => content, setAttribute: (_: string, v: string) => { content = v; } };
    const d: LockDocument = { ...doc.doc, querySelector: () => meta };
    const win: LockWindow = { scrollTo() {}, setTimeout: () => 0, clearTimeout() {} };
    const release = lockViewport(d, win, { zoom: false });
    expect(content).toBe(SITE);
    release();
  });
});

describe('zoom-only lock on every guest page (Dec 5 2026)', () => {
  const SITE = 'width=device-width, initial-scale=1.0';
  function withMeta() {
    const d = fakeDoc();
    let content = SITE;
    const meta = { getAttribute: () => content, setAttribute: (_: string, v: string) => { content = v; } };
    const doc: LockDocument = { ...d.doc, querySelector: () => meta };
    return { ...d, doc, content: () => content };
  }

  it('blocks pinch, sets html touch-action and the meta, leaves scrolling alone', () => {
    const d = withMeta();
    const release = lockZoom(d.doc);
    expect(d.html.props.get('touch-action')).toBe(ZOOM_LOCK_TOUCH_ACTION);
    expect(d.content()).toContain('user-scalable=no');
    expect(d.html.props.get('overflow')).toBe('auto');
    expect(d.body.props.has('position')).toBe(false);
    expect(d.html.attrs.has(LOCK_ATTR)).toBe(false);
    const pinch = touchEvent({ touches: 2 });
    d.fire('touchmove', pinch);
    expect(pinch.prevented).toBe(true);
    release();
    expect(d.html.props.has('touch-action')).toBe(false);
    expect(d.content()).toBe(SITE);
    expect(d.count('touchmove')).toBe(0);
  });

  it('restores a touch-action the page already had', () => {
    const d = withMeta();
    d.html.props.set('touch-action', 'manipulation');
    const release = lockZoom(d.doc);
    expect(d.html.props.get('touch-action')).toBe(ZOOM_LOCK_TOUCH_ACTION);
    release();
    expect(d.html.props.get('touch-action')).toBe('manipulation');
  });

  it('nests with the booth lock: zoom stays blocked until both let go', () => {
    const d = withMeta();
    const win: LockWindow = { scrollTo() {}, setTimeout: () => 0, clearTimeout() {} };
    const guest = lockZoom(d.doc);
    const booth = lockViewport(d.doc, win, { zoom: true });
    expect(d.count('touchmove')).toBe(1);
    booth();
    expect(d.html.props.get('touch-action')).toBe(ZOOM_LOCK_TOUCH_ACTION);
    expect(d.content()).toContain('user-scalable=no');
    guest();
    guest();
    expect(d.html.props.has('touch-action')).toBe(false);
    expect(d.content()).toBe(SITE);
  });
});

describe('phones that override the zoom lock (Dec 24 2026)', () => {
  const vvFake = (scale: number, offsetLeft = 0, offsetTop = 0) => {
    const fns = new Set<() => void>();
    return {
      scale, offsetLeft, offsetTop,
      addEventListener: (_: string, fn: () => void) => { fns.add(fn); },
      removeEventListener: (_: string, fn: () => void) => { fns.delete(fn); },
      fire: () => { for (const fn of fns) fn(); },
      count: () => fns.size,
    };
  };

  it('fits the booth over the visible part of a zoomed page, and leaves a normal one alone', () => {
    expect(fitToVisible({ scale: 1, offsetLeft: 0, offsetTop: 0 })).toBeNull();
    expect(fitToVisible({ scale: 1.004, offsetLeft: 0, offsetTop: 0 })).toBeNull();
    expect(fitToVisible({ scale: 2, offsetLeft: 100, offsetTop: 50 })).toBe('translate(100px, 50px) scale(0.5)');
  });

  it('undoes a zoom, follows it, lets go at 1x and reports it once', () => {
    const { doc, body } = fakeDoc();
    const vv = vvFake(2, 10, 20);
    const zooms: number[] = [];
    const release = lockViewport(doc, { ...fakeWin().win, visualViewport: vv }, { zoom: true, onZoomed: (z) => zooms.push(z) });
    expect(body.props.get('transform')).toBe('translate(10px, 20px) scale(0.5)');
    vv.scale = 4; vv.fire();
    expect(body.props.get('transform')).toBe('translate(10px, 20px) scale(0.25)');
    vv.scale = 1; vv.fire();
    expect(body.props.has('transform')).toBe(false);
    vv.scale = 3; vv.fire();
    release();
    expect(body.props.has('transform')).toBe(false);
    expect(vv.count()).toBe(0);
    expect(zooms).toEqual([2]);
  });

  it('a scroll-only lock (welcome page) never moves the body', () => {
    const { doc, body } = fakeDoc();
    const release = lockViewport(doc, { ...fakeWin().win, visualViewport: vvFake(2) }, { zoom: false });
    expect(body.props.has('transform')).toBe(false);
    release();
  });

  it('refuses a second finger as it lands, in the booth only', () => {
    const d = fakeDoc();
    const guest = lockZoom(d.doc);
    expect(d.count('touchstart')).toBe(0);
    const booth = lockViewport(d.doc, fakeWin().win, { zoom: true });
    const second = touchEvent({ touches: 2 });
    d.fire('touchstart', second);
    expect(second.prevented).toBe(true);
    booth();
    expect(d.count('touchstart')).toBe(0);
    guest();
  });

  it('refuses a one-finger drag that scrolls nothing, but not the wobble of a tap', () => {
    const d = fakeDoc();
    const release = lockViewport(d.doc, fakeWin().win, { zoom: true });
    const target = { parentElement: null, scrollWidth: 1, clientWidth: 1, scrollHeight: 1, clientHeight: 1, closest: () => null };
    const at = (y: number) => {
      const e = touchEvent({ target });
      e.touches = { length: 1, 0: { clientX: 100, clientY: y } } as typeof e.touches;
      return e;
    };
    d.fire('touchstart', at(100));
    const wobble = at(104);
    d.fire('touchmove', wobble);
    expect(wobble.prevented).toBe(false);
    const drag = at(130);
    d.fire('touchmove', drag);
    expect(drag.prevented).toBe(true);
    release();
  });

  it('lets a guest pinch back out on a page that nothing corrects', () => {
    const d = fakeDoc();
    const doc: LockDocument = { ...d.doc, defaultView: { visualViewport: vvFake(2) } };
    const release = lockZoom(doc);
    const pinch = touchEvent({ touches: 2 });
    d.fire('touchmove', pinch);
    expect(pinch.prevented).toBe(false);
    release();
  });

  it('a drag belongs to the page only where something scrolls or a field is under it', () => {
    const node = (over: string, room: boolean, parentElement: unknown = null, field = false) => ({
      over, parentElement, scrollWidth: room ? 200 : 100, clientWidth: 100, scrollHeight: 100, clientHeight: 100,
      closest: () => (field ? {} : null),
    });
    const overflowOf = (el: unknown) => ({ x: (el as { over: string }).over, y: 'visible' });
    expect(dragBelongsToPage(node('visible', false), overflowOf)).toBe(false);
    expect(dragBelongsToPage(node('hidden', true), overflowOf)).toBe(false);
    expect(dragBelongsToPage(node('visible', false, node('auto', true)), overflowOf)).toBe(true);
    expect(dragBelongsToPage(node('visible', false, null, true), overflowOf)).toBe(true);
  });
});
