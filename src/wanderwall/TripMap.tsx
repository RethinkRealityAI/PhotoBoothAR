/**
 * The trip as a flat, illustrated map: a sticker for every stop, a dotted trail
 * in the order the trip went, and Beamy riding a hot-air balloon from one to
 * the next while each stop's photos pop up. The easy way around the map when a
 * globe is more than you need.
 *
 * The coast and the trail are one canvas; stickers, photos and Beamy are HTML
 * placed over it. Everything is positioned by `draw()`, and the loop only runs
 * while something moves. Maths: ./tripMap (tested).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Globe2, Images, Pause, Play, ZoomOut } from 'lucide-react';
import { distanceKm, type MapFeed, type RouteStop } from './geo';
import { galleryItems, type GalleryItem } from './gallery';
import MapPhoto from './MapPhoto';
import StopSticker from './StopSticker';
import { sfx } from './globe/sfx';
import {
  easeInOut, legDots, legPoint, legSeconds, openSide, overviewCam, project, readLand, seam, spreadStops, stayLabel, stopZoom, thin, tripStops, unwrap,
  type LandRing, type Pt, type TripCam,
} from './tripMap';

const BALLOON = '/wanderwall/stickers/beamy-balloon.webp';
/** How long Beamy stays at a stop before the next leg, in seconds. */
const STAY = 3.6;
const POPS = 3;
/** Room a stop needs, in sticker sizes: its name hangs below it. */
const ROOM = 1.17;

/** Up to three photos to pop up at a stop: pictures before clips, spread over the visit. */
function popPhotos(items: readonly GalleryItem[]): GalleryItem[] {
  const pics = items.filter((i) => i.media.kind === 'image');
  const from = pics.length > 0 ? pics : items;
  if (from.length <= POPS) return [...from];
  return Array.from({ length: POPS }, (_, i) => from[Math.round((i * (from.length - 1)) / (POPS - 1))]);
}

interface Sim {
  w: number;
  h: number;
  dpr: number;
  cam: TripCam;
  goal: TripCam;
  over: TripCam;
  size: number;
  /** Beamy's place on the trip: 1.5 = halfway from the second stop to the third. */
  at: number;
  fly: { from: number; to: number; t: number; secs: number } | null;
  /** Seconds left at this stop while the trip plays. */
  stay: number;
  playing: boolean;
  /** Only the trail up to Beamy is lit (the trip is being replayed). */
  trailTo: boolean;
}

export default function TripMap({ feed, route, drawn, covered, onOpenPlace, onOpenPhoto, onGlobe }: {
  feed: MapFeed;
  route: readonly RouteStop[];
  /** The drawing of a guest-added place, by city key. */
  drawn: (key: string) => string | null;
  /** Something lies on top (the gallery): stand still. */
  covered: boolean;
  onOpenPlace: (key: string) => void;
  onOpenPhoto: (of: GalleryItem[], id: string) => void;
  onGlobe: () => void;
}) {
  const stops = useMemo(() => tripStops(feed, route), [feed, route]);
  const done = useMemo(() => stops.filter((s) => s.done).length, [stops]);
  const last = Math.max(0, done - 1);
  const cut = useMemo(() => seam(stops.map((s) => s.place.lng)), [stops]);
  const spots = useMemo<Pt[]>(() => stops.map((s) => project(s.place.lat, unwrap(s.place.lng, cut))), [stops, cut]);
  const visited = useMemo(() => new Set(feed.countries), [feed.countries]);
  const photosOf = useMemo(() => {
    const all = galleryItems(feed.places);
    return new Map(stops.map((s) => [s.key, all.filter((i) => i.placeKey === s.key)]));
  }, [feed.places, stops]);

  /** The stop being shown, or null for the whole trip. */
  const [cur, setCur] = useState<number | null>(null);
  /** Where Beamy is flying to, while he is in the air. */
  const [flyingTo, setFlyingTo] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [land, setLand] = useState<{ fine: LandRing[]; coarse: LandRing[] } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const birdRef = useRef<HTMLDivElement>(null);
  const markRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sim = useRef<Sim>({
    w: 0, h: 0, dpr: 1, cam: { x: 0, y: 0, k: 1 }, goal: { x: 0, y: 0, k: 1 }, over: { x: 0, y: 0, k: 1 },
    size: 84, at: last, fly: null, stay: 0, playing: false, trailTo: false,
  });
  const raf = useRef(0);
  const live = useRef({ stops, spots, land, visited, last, covered });
  live.current = { stops, spots, land, visited, last, covered };

  /* the coastlines, near this trip only */
  useEffect(() => {
    let off = false;
    fetch('/wanderwall/flat.bin')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`flat.bin ${r.status}`))))
      .then((buf) => {
        const all = readLand(buf, cut);
        if (all === null) throw new Error('flat.bin is not a map');
        if (off) return;
        const xs = live.current.spots.map((p) => p.x);
        const ys = live.current.spots.map((p) => p.y);
        const reach = Math.max(34, (Math.max(...xs) - Math.min(...xs)) * 1.2, (Math.max(...ys) - Math.min(...ys)) * 1.2);
        const near = xs.length === 0 ? all : all.filter((r) =>
          r.box[2] > Math.min(...xs) - reach && r.box[0] < Math.max(...xs) + reach && r.box[3] > Math.min(...ys) - reach && r.box[1] < Math.max(...ys) + reach);
        setLand({ fine: near, coarse: near.map((r) => thin(r, 0.11)) });
      })
      // stops, trail and photos still work on a plain sea
      .catch((e) => console.error('[wanderwall] flat map', e));
    return () => { off = true; };
  }, [cut]);

  /** Stop positions in pixels from the map's origin at zoom `k`, and the sticker size there. */
  const placed = (k: number) => {
    const s = sim.current;
    const size = s.size * Math.min(1.45, Math.max(0.8, (k / s.over.k) ** 0.4));
    return { size, at: spreadStops(live.current.spots.map((p) => ({ x: p.x * k, y: p.y * k })), size * ROOM) };
  };

  const insets = () => {
    const { w, h } = sim.current;
    const short = h < 520;
    return { top: short ? 56 : 74, bottom: short ? 78 : w >= 900 ? 170 : 178, left: short ? 24 : 14, right: short ? 24 : 14 };
  };

  /** The camera that puts a stop in the middle of the free part of the screen, with room for its photos above. */
  const camFor = (i: number): TripCam => {
    const s = sim.current;
    const pad = insets();
    const k = stopZoom(s.over.k);
    const { at, size } = placed(k);
    const p = at[i];
    const y = s.h < 520 ? 0.25 : 0.45;
    return { x: p.x / k - (pad.left - pad.right) / 2 / k, y: (p.y - size * y) / k - (pad.top - pad.bottom) / 2 / k, k };
  };

  const draw = useCallback(() => {
    const s = sim.current;
    const c = canvasRef.current;
    const g = c?.getContext('2d');
    if (!c || !g || s.w === 0) return;
    const { stops: list, land: coast, visited: been, last: end } = live.current;
    const { cam, w, h, dpr } = s;
    const { k } = cam;
    const { at, size } = placed(k);
    const sx = (p: Pt) => p.x - cam.x * k + w / 2;
    const sy = (p: Pt) => p.y - cam.y * k + h / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);

    /* land: ripples in the sea, a paper edge, then cream or amber paper */
    if (coast) {
      const x0 = cam.x - w / 2 / k;
      const x1 = cam.x + w / 2 / k;
      const y0 = cam.y - h / 2 / k;
      const y1 = cam.y + h / 2 / k;
      const m = 30 / k;
      const all = new Path2D();
      const seen = new Path2D();
      for (const r of k > s.over.k * 1.6 ? coast.fine : coast.coarse) {
        if (r.box[2] < x0 - m || r.box[0] > x1 + m || r.box[3] < y0 - m || r.box[1] > y1 + m) continue;
        for (const path of been.has(r.cc) ? [all, seen] : [all]) {
          path.moveTo(r.xy[0], r.xy[1]);
          for (let i = 2; i < r.xy.length; i += 2) path.lineTo(r.xy[i], r.xy[i + 1]);
          path.closePath();
        }
      }
      const world = (dy: number) => g.setTransform(dpr * k, 0, 0, dpr * k, dpr * (w / 2 - cam.x * k), dpr * (h / 2 - cam.y * k + dy));
      g.lineJoin = 'round';
      world(0);
      for (const [px, a] of [[44, 0.07], [26, 0.09], [11, 0.16]]) {
        g.lineWidth = px / k;
        g.strokeStyle = `rgba(255,255,255,${a})`;
        g.stroke(all);
      }
      world(5);
      g.fillStyle = 'rgba(38,32,120,0.42)';
      g.fill(all);
      world(0);
      g.fillStyle = '#efeafb';
      g.fill(all);
      g.fillStyle = '#ffe2ae';
      g.fill(seen);
      g.lineWidth = 1.1 / k;
      g.strokeStyle = 'rgba(120,98,190,0.38)';
      g.stroke(all);
    }

    /* the trail */
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dot = Math.max(2.4, Math.min(4, size / 30));
    for (let i = 0; i + 1 < at.length; i++) {
      for (const d of legDots(at[i], at[i + 1], i, dot * 3.7)) {
        const lit = s.trailTo ? i + d.t <= s.at : i + 1 <= end;
        const x = sx(d);
        const y = sy(d);
        if (x < -9 || x > w + 9 || y < -9 || y > h + 9) continue;
        g.beginPath();
        g.arc(x, y + 1.2, dot + (lit ? 1.7 : 0.6), 0, 6.3);
        g.fillStyle = lit ? 'rgba(56,40,140,0.55)' : 'rgba(56,40,140,0.28)';
        g.fill();
        g.beginPath();
        g.arc(x, y, dot + (lit ? 0.7 : 0), 0, 6.3);
        g.fillStyle = lit ? '#fff' : 'rgba(255,255,255,0.62)';
        g.fill();
      }
    }

    /* stickers */
    list.forEach((_, i) => {
      const el = markRefs.current[i];
      if (!el) return;
      el.style.transform = `translate3d(${sx(at[i]).toFixed(1)}px, ${sy(at[i]).toFixed(1)}px, 0)`;
      el.style.setProperty('--s', `${size.toFixed(1)}px`);
    });

    /* Beamy: beside a sticker while he waits, over the trail while he flies */
    const bird = birdRef.current;
    if (bird && at.length > 0) {
      const i = Math.min(at.length - 1, Math.floor(s.at));
      const t = s.at - i;
      const p = t > 0 && i + 1 < at.length ? legPoint(at[i], at[i + 1], i, t) : at[i];
      const air = Math.min(1, Math.min(t, 1 - t) * 6);
      const next = at[Math.min(at.length - 1, i + 1)];
      const lean = s.fly ? (s.fly.to > s.fly.from ? 1 : -1) * Math.sign(next.x - at[i].x || 1) * air * 7 : 0;
      const by = t < 0.5 ? i : Math.min(at.length - 1, i + 1);
      const x = sx(p) + (1 - air) * size * 0.5 * openSide(at, by, size);
      const y = sy(p) - size * (0.12 + (1 - air) * 0.18);
      bird.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${lean.toFixed(2)}deg)`;
      bird.style.setProperty('--s', `${size.toFixed(1)}px`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastTick = useRef(0);
  const tick = useCallback((now: number) => {
    const s = sim.current;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTick.current) / 1000));
    lastTick.current = now;
    let busy = false;
    if (s.fly) {
      busy = true;
      s.fly.t = Math.min(1, s.fly.t + dt / s.fly.secs);
      s.at = s.fly.from + (s.fly.to - s.fly.from) * easeInOut(s.fly.t);
      if (s.playing) {
        // the camera rides along
        const k = s.goal.k;
        const { at, size } = placed(k);
        const i = Math.min(at.length - 1, Math.floor(s.at));
        const p = i + 1 < at.length ? legPoint(at[i], at[i + 1], i, s.at - i) : at[i];
        const pad = insets();
        const y = s.h < 520 ? 0.25 : 0.45;
        s.goal = { x: p.x / k - (pad.left - pad.right) / 2 / k, y: (p.y - size * y) / k - (pad.top - pad.bottom) / 2 / k, k };
      }
      if (s.fly.t >= 1) {
        s.at = s.fly.to;
        s.fly = null;
        arrived.current(s.at);
      }
    } else if (s.playing) {
      busy = true;
      s.stay -= dt;
      if (s.stay <= 0) leave.current(s.at);
    }
    const e = 1 - Math.exp(-dt * 3.4);
    const { cam, goal } = s;
    if (Math.abs(goal.k / cam.k - 1) > 0.0015 || Math.hypot(goal.x - cam.x, goal.y - cam.y) * cam.k > 0.4) {
      busy = true;
      cam.k *= (goal.k / cam.k) ** e;
      cam.x += (goal.x - cam.x) * e;
      cam.y += (goal.y - cam.y) * e;
    } else s.cam = { ...goal };
    draw();
    raf.current = busy && !live.current.covered ? requestAnimationFrame(tick) : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draw]);
  const kick = useCallback(() => {
    if (raf.current !== 0) return;
    lastTick.current = performance.now();
    raf.current = requestAnimationFrame(tick);
  }, [tick]);

  const flyTo = (i: number, secs: number) => {
    const s = sim.current;
    if (s.at === i) { s.fly = null; arrived.current(i); return; }
    s.fly = { from: s.at, to: i, t: 0, secs };
    setFlyingTo(i);
    sfx.whoosh(secs * 0.8);
  };
  const arrived = useRef<(i: number) => void>(() => {});
  arrived.current = (i) => {
    setFlyingTo(null);
    setCur(i);
    sfx.arrive();
    sim.current.stay = STAY;
  };
  /** The stay is over: on to the next stop, or back up to the whole trip. */
  const leave = useRef<(i: number) => void>(() => {});
  leave.current = (i) => {
    if (i >= last) { overview(); sfx.fanfare(); return; }
    const a = stops[i].place;
    const b = stops[i + 1].place;
    setCur(null);
    flyTo(i + 1, legSeconds(distanceKm(a.lat, a.lng, b.lat, b.lng)));
  };

  const stop = () => { sim.current.playing = false; setPlaying(false); };
  const overview = () => {
    const s = sim.current;
    stop();
    s.trailTo = false;
    s.goal = { ...s.over };
    s.fly = null;
    s.at = last;
    setFlyingTo(null);
    setCur(null);
    kick();
  };
  /** Show one stop (a tap, or the arrows). */
  const goTo = (i: number) => {
    const s = sim.current;
    if (i < 0 || i >= stops.length) return;
    sfx.tap();
    stop();
    s.trailTo = false;
    s.goal = camFor(i);
    setCur(null);
    flyTo(i, Math.min(1.9, 0.9 + Math.abs(i - s.at) * 0.25));
    kick();
  };
  const play = () => {
    const s = sim.current;
    sfx.tap();
    s.playing = true;
    setPlaying(true);
    s.trailTo = true;
    if (s.fly) {
      // already on the way somewhere: the trip carries on from there
    } else if (cur !== null && cur < last) s.stay = 0.4;
    else {
      s.fly = null;
      s.at = 0;
      s.goal = camFor(0);
      s.stay = STAY + 1;
      setFlyingTo(null);
      setCur(0);
    }
    kick();
  };

  /* size: the overview is worked out again; an untouched map follows it */
  useEffect(() => {
    const root = rootRef.current;
    const c = canvasRef.current;
    if (!root || !c) return;
    const fit = () => {
      const s = sim.current;
      const first = s.w === 0;
      const wasOver = first || Math.abs(s.goal.k / s.over.k - 1) < 0.01;
      s.w = root.clientWidth;
      s.h = root.clientHeight;
      if (s.w === 0 || s.h === 0) { s.w = 0; return; }
      s.dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(s.w * s.dpr);
      c.height = Math.round(s.h * s.dpr);
      s.size = s.h < 520 ? 62 : s.w < 600 ? 88 : s.w < 900 ? 108 : 118;
      // a phone on its side is too low for the whole trip: show the middle at a
      // readable size and let people drag
      s.over = overviewCam(live.current.spots, s.w, s.h < 520 ? s.h * 1.7 : s.h, insets(), s.size * ROOM);
      if (wasOver) {
        s.goal = { ...s.over };
        s.cam = first ? { ...s.over, k: s.over.k * 0.82 } : { ...s.over };
      }
      draw();
      kick();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(root);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots, draw, kick]);
  /* a new pin while the map stands idle: Beamy moves up to the newest stop */
  useEffect(() => {
    const s = sim.current;
    if (!s.playing && !s.fly && cur === null) s.at = last;
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, last, stops, draw]);
  useEffect(() => { if (!covered) kick(); }, [covered, kick]);
  useEffect(() => () => { cancelAnimationFrame(raf.current); raf.current = 0; }, []);

  /* drag, pinch, wheel */
  const touches = useRef(new Map<number, Pt>());
  const dragged = useRef(0);
  const zoomAt = (x: number, y: number, f: number) => {
    const s = sim.current;
    const k = Math.min(s.over.k * 9, Math.max(s.over.k * 0.7, s.cam.k * f));
    const mx = s.cam.x + (x - s.w / 2) / s.cam.k;
    const my = s.cam.y + (y - s.h / 2) / s.cam.k;
    s.cam = { x: mx - (x - s.w / 2) / k, y: my - (y - s.h / 2) / k, k };
  };
  const hold = () => {
    const s = sim.current;
    // never lose the trip off the edge
    const xs = spots.map((p) => p.x);
    const ys = spots.map((p) => p.y);
    s.cam.x = Math.min(Math.max(...xs) + 6, Math.max(Math.min(...xs) - 6, s.cam.x));
    s.cam.y = Math.min(Math.max(...ys) + 6, Math.max(Math.min(...ys) - 6, s.cam.y));
    s.goal = { ...s.cam };
    draw();
  };
  const onDown = (e: ReactPointerEvent) => {
    if (touches.current.size === 0) dragged.current = 0;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onMove = (e: ReactPointerEvent) => {
    const was = touches.current.get(e.pointerId);
    if (!was || spots.length === 0) return;
    const now = { x: e.clientX, y: e.clientY };
    const s = sim.current;
    dragged.current += Math.hypot(now.x - was.x, now.y - was.y);
    if (dragged.current > 6) {
      if (s.playing) { stop(); if (s.fly) s.trailTo = false; }
      if (!rootRef.current?.hasPointerCapture(e.pointerId)) rootRef.current?.setPointerCapture(e.pointerId);
      const other = [...touches.current].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const f = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y));
        zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, f);
      }
      const share = other ? 0.5 : 1;
      s.cam = { ...s.cam, x: s.cam.x - ((now.x - was.x) * share) / s.cam.k, y: s.cam.y - ((now.y - was.y) * share) / s.cam.k };
      hold();
    }
    touches.current.set(e.pointerId, now);
  };
  const onUp = (e: ReactPointerEvent) => { touches.current.delete(e.pointerId); };
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    // React's own wheel listener is passive; this one keeps the page still
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.ww-tm-panel')) return;
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0016));
      hold();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots]);
  const tapped = () => dragged.current <= 6;

  const shown = cur !== null ? stops[cur] ?? null : null;
  const next = flyingTo !== null ? stops[flyingTo] ?? null : null;
  const focus = shown ?? next;
  const pops = shown?.done ? popPhotos(photosOf.get(shown.key) ?? []) : [];

  return (
    <div
      ref={rootRef} className="ww-tm" role="region" aria-label="The trip on a flat map"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
    >
      <canvas ref={canvasRef} className="ww-tm-land" aria-hidden />
      <i className="ww-tm-cloud is-a" aria-hidden /><i className="ww-tm-cloud is-b" aria-hidden /><i className="ww-tm-cloud is-c" aria-hidden />

      {stops.map((s, i) => (
        <div key={s.key} ref={(el) => { markRefs.current[i] = el; }} className={`ww-tm-stop${s.done ? '' : ' is-ahead'}${i === cur ? ' is-on' : ''}`}>
          <button
            type="button" onClick={() => { if (!tapped()) return; if (i === cur && s.done) onOpenPlace(s.key); else goTo(i); }}
            aria-label={`Stop ${s.n}, ${s.place.city}${s.done ? `, ${s.place.media.length} ${s.place.media.length === 1 ? 'photo' : 'photos'}` : ', still ahead'}`}
          >
            <span className="ww-tm-art"><StopSticker place={s.place} drawn={drawn(s.key)} /></span>
            <span className="ww-tm-name"><i>{s.n}</i>{s.place.city}</span>
          </button>
          {i === cur && pops.map((p, n) => (
            <button
              key={p.media.id} type="button" className={`ww-tm-pop is-${pops.length === 1 ? 1 : n}`} style={{ animationDelay: `${0.12 + n * 0.16}s` }}
              onClick={() => { if (tapped()) { stop(); onOpenPhoto(photosOf.get(s.key) ?? [], p.media.id); } }}
              aria-label={`Open a photo from ${s.place.city}`}
            >
              <MapPhoto media={p.media} width={280} />
            </button>
          ))}
        </div>
      ))}

      {stops.length > 0 && <div ref={birdRef} className="ww-tm-bird" aria-hidden><img src={BALLOON} alt="" draggable={false} /></div>}

      {stops.length > 0 && (
        <div className="ww-tm-panel ww-glass" onPointerDown={(e) => e.stopPropagation()}>
          {focus === null ? (
            <>
              <div className="ww-tm-words">
                <b className="ww-display">{done > 0 ? 'The trip so far' : 'The trip ahead'}</b>
                <small>{done > 0
                  ? `${done} ${done === 1 ? 'stop' : 'stops'}${feed.stats.km > 0 ? ` · ${feed.stats.km.toLocaleString('en-US')} km` : ''}`
                  : `${stops.length} ${stops.length === 1 ? 'stop' : 'stops'} to go`}</small>
              </div>
              <button type="button" className="ww-icon" onClick={() => { stop(); onGlobe(); }} aria-label="Watch it on the globe" title="Watch it on the globe"><Globe2 size={19} /></button>
              {done > 1 && <button type="button" className="ww-btn ww-btn-primary" onClick={play}><Play size={16} fill="currentColor" />Play the trip</button>}
            </>
          ) : (
            <>
              <button type="button" className="ww-icon" disabled={focus.n <= 1} onClick={() => goTo(focus.n - 2)} aria-label="The stop before"><ChevronLeft size={20} /></button>
              <button type="button" className="ww-tm-words is-link" disabled={!focus.done} onClick={() => { stop(); onOpenPlace(focus.key); }}>
                <b className="ww-display">{shown ? focus.place.city : `Off to ${focus.place.city}`}</b>
                <small>
                  {focus.done
                    ? <><Images size={13} aria-hidden />{[`${focus.place.media.length} ${focus.place.media.length === 1 ? 'photo' : 'photos'}`, stayLabel(focus.place.firstSeen, focus.place.lastSeen, focus.place.lng)].filter(Boolean).join(' · ')}</>
                    : `Stop ${focus.n} · still ahead`}
                </small>
              </button>
              {done > 1 && (
                playing
                  ? <button type="button" className="ww-icon" onClick={() => { sfx.tap(); stop(); }} aria-label="Pause the trip"><Pause size={18} fill="currentColor" /></button>
                  : <button type="button" className="ww-icon" onClick={play} aria-label="Play the trip"><Play size={18} fill="currentColor" /></button>
              )}
              <button type="button" className="ww-icon" onClick={() => { sfx.tap(); overview(); }} aria-label="See the whole trip" title="The whole trip"><ZoomOut size={18} /></button>
              <button type="button" className="ww-icon" disabled={focus.n >= stops.length} onClick={() => goTo(focus.n)} aria-label="The next stop"><ChevronRight size={20} /></button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
