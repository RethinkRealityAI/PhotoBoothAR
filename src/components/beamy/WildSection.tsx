/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Already out in the wild": real guest photos and clips on the homepage.
 * A hand of three prints per city of the Wanderwall trip (chips, a tap on a
 * side print, or a slow change by itself until the visitor takes over), then
 * a row of prints from real parties. Data and words: lib/realMoments.
 *
 * Light by design: nothing here loads until the section is near, only clips
 * on screen play, and a clip that may not play (iOS Low Power Mode) simply
 * stays on its first picture. Clips are content, so they play under reduced
 * motion; the change of city by itself does not.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PARTIES, TRIP, WILD_COPY, type RealMoment } from '../../lib/realMoments';

/** How long a city stays before the next one comes up by itself. */
const CITY_MS = 6500;

/** True while the element is within `margin` of the screen. */
function useNear(ref: { current: Element | null }, margin: string): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const io = new IntersectionObserver((es) => setNear(es[es.length - 1].isIntersecting), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return near;
}

/** One print: the photo, with its clip playing over it while it is on screen. */
function Print({ m, play = true, className = '', style }: { m: RealMoment; play?: boolean; className?: string; style?: CSSProperties }) {
  const box = useRef<HTMLSpanElement | null>(null);
  const vid = useRef<HTMLVideoElement | null>(null);
  const seen = useNear(box, '0px');
  const [loaded, setLoaded] = useState(false);
  const go = seen && play && m.clip !== undefined;
  useEffect(() => { if (go) setLoaded(true); }, [go]);
  useEffect(() => {
    const v = vid.current;
    if (v === null) return;
    if (go) void v.play().catch(() => undefined);
    else v.pause();
  }, [go, loaded]);
  return (
    <span ref={box} className={`bw-print ${className}`} style={style}>
      <img src={m.photo} alt={m.alt} loading="lazy" decoding="async" draggable={false} />
      {loaded && m.clip !== undefined && <video ref={vid} src={m.clip} muted loop playsInline preload="auto" aria-hidden tabIndex={-1} />}
    </span>
  );
}

export function WildTrip({ reduced, phone }: { reduced: boolean; phone: boolean }) {
  const [city, setCity] = useState(0);
  const [front, setFront] = useState(0);
  const [taken, setTaken] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const seen = useNear(box, '-20% 0px');
  useEffect(() => {
    if (taken || reduced || !seen) return;
    const id = window.setTimeout(() => { setCity((c) => (c + 1) % TRIP.length); setFront(0); }, CITY_MS);
    return () => window.clearTimeout(id);
  }, [city, taken, reduced, seen]);
  // The next city's prints are fetched while this one shows, so a change never deals empty cards.
  useEffect(() => {
    if (!seen) return;
    const next = TRIP[(city + 1) % TRIP.length];
    for (const src of [...next.moments.map((mo) => mo.photo), next.sticker]) new Image().src = src;
  }, [city, seen]);
  const stop = TRIP[city];
  return (
    <div ref={box} className={`bw-wild ${phone ? 'is-phone' : ''}`}>
      <div role="group" aria-label="Cities" className={`bw-in flex gap-2 ${phone ? 'bw-faq-chips -mx-5 overflow-x-auto px-5 pb-1' : 'flex-wrap'}`}>
        {TRIP.map((t, k) => (
          <button
            key={t.id}
            type="button"
            className="bw-glass-chip shrink-0 whitespace-nowrap"
            aria-pressed={k === city}
            onClick={() => { setTaken(true); setCity(k); setFront(0); }}
          >
            {t.city}
          </button>
        ))}
      </div>
      <div className="bw-hand" key={stop.id}>
        <img className="bw-hand-sticker" src={stop.sticker} alt="" loading="lazy" decoding="async" draggable={false} />
        {stop.moments.map((mo, k) => {
          const at = (k - front + 3) % 3; // 0 middle, 1 right, 2 left
          return (
            <button
              key={mo.id}
              type="button"
              className="bw-hand-card bw-focus"
              data-at={at}
              aria-pressed={at === 0}
              aria-label={at === 0 ? mo.alt : `Bring to the front: ${mo.alt}`}
              onClick={() => { setTaken(true); setFront(k); }}
            >
              <Print m={mo} play={at === 0} />
            </button>
          );
        })}
      </div>
      <p className="bw-hand-place" aria-live="off">
        <MapPin size={15} aria-hidden /> {stop.city === stop.country ? stop.city : `${stop.city}, ${stop.country}`}
      </p>
    </div>
  );
}

export function WildCta() {
  return (
    <Link to="/wanderwall" className="bw-btn bw-btn-glass">
      {WILD_COPY.cta} <ArrowRight size={18} aria-hidden />
    </Link>
  );
}

export function WildParties({ phone }: { phone: boolean }) {
  return (
    <div className={phone ? 'mt-12' : 'mt-16'}>
      <div className="bw-in">
        <h3 className="bw-h3">{WILD_COPY.parties}</h3>
        <p className="bw-body mt-1.5">{WILD_COPY.partiesLine}</p>
      </div>
      <ul className={`bw-party-row ${phone ? '-mx-5 px-5' : ''}`}>
        {PARTIES.map((p, k) => (
          <li key={p.id} className="bw-in" style={{ ['--i' as string]: k }}><Print m={p} /></li>
        ))}
      </ul>
    </div>
  );
}
