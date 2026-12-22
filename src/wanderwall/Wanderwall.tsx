/**
 * Wanderwall (/wanderwall, /wanderwall/:slug): the live global photo map.
 *
 * Instead of a live wall, a live globe: every photo an event's guests pin lands
 * on the place it was taken. Beamy walks the planet, a tapped city flies in and
 * raises the photo as a hologram (with a toon 3D landmark beside it when the
 * place is a famous one), and a new pin beams down on every open globe.
 *
 * Photos are taken in the event's ordinary booth (every Look works); its Sent!
 * screen links here with `?pin=<postId>`, and this page asks where the shot
 * was taken. Any event with `events.config.map.enabled` has a map.
 *
 * The 3D scene is ./globe (vanilla three.js, ported from MEDIALIFE's "Where is
 * Bobo?"); this file is the UI around it. Pure logic: ./geo. Data: ./mapData.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Camera, ChevronLeft, ChevronRight, Download, List, LocateFixed, MapPin, Maximize2, Play, Route, Search, Share2, Sparkles, Square, Volume2, VolumeX, X,
} from 'lucide-react';
import { track } from '../lib/telemetry';
import { mapHref } from '../lib/guestFlow';
import { LANDMARKS, type Landmark } from './landmarkData';
import {
  agoLabel, buildFeed, flagEmoji, landmarkPlace, nearestCity, nearestLandmarks, passportStamps, placeHintLandmarks, placeKey, placeTag, searchCities, searchLandmarks, stampDate,
  type CityRow, type FeedMedia, type FeedPlace, type MapFeed, type MapPin as Pin, type MapPost, type PickedPlace,
} from './geo';
import {
  DEFAULT_MAP_EVENT, fetchMapEvent, fetchMapRows, loadCities, myShots, pinPost, rememberSource, sourceSlug, subscribeMapPins, visitSource,
  type MapEvent, type MyShot,
} from './mapData';
import { postcardPlan, renderPostcard } from './postcard';
import type { Globe } from './globe/globe';
import { sfx } from './globe/sfx';
import countriesJson from './countries.json';
import './wanderwall.css';

const COUNTRIES = countriesJson as unknown as Record<string, [string, number, number]>;
const BEAMY = '/mascot/beamy-greet.webp';
const LAST_PLACE_KEY = 'wanderwall.lastPlace';
const POLL_MS = 45_000;
/** Country buttons the place picker shows before "More countries". */
const FIRST_COUNTRIES = 4;

const BEAMY_LINES = [
  'Tap a glowing pin to fly there!',
  'I have walked this whole planet. Twice.',
  'Snap a photo and I will beam it down.',
  'Where to next?',
  'Every pin is a real moment.',
];

function readLastPlace(): PickedPlace | null {
  try {
    const raw = localStorage.getItem(LAST_PLACE_KEY);
    const p = raw ? (JSON.parse(raw) as PickedPlace) : null;
    return p && typeof p.lat === 'number' && typeof p.lng === 'number' && typeof p.cc === 'string' ? p : null;
  } catch {
    return null;
  }
}

function cityPlace(c: CityRow): PickedPlace {
  return { lat: c[3], lng: c[4], place: '', city: c[0], country: COUNTRIES[c[2]]?.[0] ?? c[2], cc: c[2] };
}

const samePlace = (a: PickedPlace | null, b: PickedPlace) => !!a && a.place === b.place && a.city === b.city && a.cc === b.cc;

/* ── "Where was this?" ─────────────────────────────────────────────────────── */

function PlacePicker({
  shots, initialShotId, hint, onClose, onPinned,
}: {
  shots: MyShot[];
  initialShotId: string | null;
  /** Name of the Frame the photo was shot with; places it names lead the list. */
  hint: string | null;
  onClose: () => void;
  onPinned: (shot: MyShot, pin: Pin) => void;
}) {
  const [shotId, setShotId] = useState(initialShotId ?? shots[0]?.id ?? null);
  const shot = shots.find((s) => s.id === shotId) ?? shots[0] ?? null;
  const hinted = useMemo(() => placeHintLandmarks(hint), [hint]);
  // The Frame names where the photo was taken, so it beats "same as last time".
  const [picked, setPicked] = useState<PickedPlace | null>(() => (hinted[0] ? landmarkPlace(hinted[0]) : readLastPlace()));
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState<string | null>(null);
  // Country buttons never scroll sideways: the first few show, "More" opens the rest.
  const [allCountries, setAllCountries] = useState(false);
  const [near, setNear] = useState<{ landmark: Landmark; km: number }[] | null>(null);
  const [nearCity, setNearCity] = useState<CityRow | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [cities, setCities] = useState<CityRow[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useMemo(() => readLastPlace(), []);

  // the city list is only needed for typed searches and "my city"
  useEffect(() => {
    if (query.trim().length < 2 || cities) return;
    let off = false;
    loadCities().then((c) => { if (!off) setCities(c); }).catch(() => { /* landmarks still search */ });
    return () => { off = true; };
  }, [query, cities]);

  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setLocError('This browser cannot share a location. Search for the place instead.');
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        const found = nearestLandmarks(lat, lng, 6, 120);
        setNear(found);
        setLocating(false);
        if (found[0] && found[0].km < 1.5) setPicked(landmarkPlace(found[0].landmark));
        loadCities()
          .then((c) => {
            setCities(c);
            const city = nearestCity(lat, lng, c);
            setNearCity(city);
            if (city && !(found[0] && found[0].km < 1.5)) setPicked((p) => p ?? cityPlace(city));
          })
          .catch(() => { /* landmarks alone are fine */ });
        track('wanderwall_located', { landmarks: found.length });
      },
      (err) => {
        setLocating(false);
        setLocError(err.code === err.PERMISSION_DENIED
          ? 'Location is switched off for this site. Search for the place instead.'
          : 'Could not find you just now. Search for the place instead.');
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  }, []);

  const countryChips = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of LANDMARKS) if (!seen.has(l.cc)) seen.set(l.cc, l.country);
    return [...seen.entries()];
  }, []);

  const q = query.trim();
  const landmarkHits = q ? searchLandmarks(q, 10) : [];
  const cityHits = q && cities ? searchCities(q, cities, 6) : [];
  const browse = !q ? LANDMARKS.filter((l) => (country ? l.cc === country : true)).slice(0, country ? 40 : 12) : [];

  const LandmarkRow = ({ l, km }: { l: Landmark; km?: number }) => {
    const p = landmarkPlace(l);
    return (
      <button type="button" className={`ww-place${samePlace(picked, p) ? ' is-on' : ''}`} onClick={() => { sfx.tap(); setPicked(p); }}>
        <span className="ww-emoji" aria-hidden>{l.emoji}</span>
        <span style={{ minWidth: 0 }}>
          <b>{l.name}</b>
          <small>{l.city}, {l.country}</small>
        </span>
        {km !== undefined && <span className="ww-km">{km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`}</span>}
      </button>
    );
  };
  const CityRowBtn = ({ c, label }: { c: CityRow; label?: string }) => {
    const p = cityPlace(c);
    return (
      <button type="button" className={`ww-place${samePlace(picked, p) ? ' is-on' : ''}`} onClick={() => { sfx.tap(); setPicked(p); }}>
        <span className="ww-emoji" aria-hidden>{flagEmoji(c[2]) || '📍'}</span>
        <span style={{ minWidth: 0 }}>
          <b>{c[0]}</b>
          <small>{label ?? [c[1], COUNTRIES[c[2]]?.[0] ?? c[2]].filter(Boolean).join(', ')}</small>
        </span>
      </button>
    );
  };

  const confirm = async () => {
    if (!shot || !picked || saving) return;
    setSaving(true);
    setError(null);
    const res = await pinPost(shot, picked);
    setSaving(false);
    if (res.ok === false) {
      setError(res.error === 'not_yours'
        ? 'This photo was taken on another device, so it can only be pinned from there.'
        : res.error === 'map_off'
          ? 'The map is switched off for this event.'
          : 'That did not go through. Check your connection and try again.');
      return;
    }
    try { localStorage.setItem(LAST_PLACE_KEY, JSON.stringify(picked)); } catch { /* storage blocked */ }
    onPinned(shot, res.pin);
  };

  return (
    <>
      <div className="ww-scrim" onClick={onClose} />
      <section className="ww-sheet is-pick ww-glass" role="dialog" aria-modal="true" aria-labelledby="wwPickTitle">
        <div className="ww-sheet-head">
          <h2 id="wwPickTitle" className="ww-display">Where was this?</h2>
          <button type="button" className="ww-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="ww-sheet-body">
          <div className="ww-pick">
            {shot && (
              <div className="ww-pick-shot">
                {shot.isVideo
                  ? <video src={shot.imageUrl} muted loop autoPlay playsInline />
                  : <img src={shot.imageUrl} alt="Your photo" />}
              </div>
            )}
            <div className="ww-pick-side">
              {shots.length > 1 && (
                <div className="ww-shots">
                  {shots.slice(0, 12).map((s) => (
                    <button key={s.id} type="button" className={`ww-thumb${s.id === shot?.id ? ' is-on' : ''}`} onClick={() => setShotId(s.id)} aria-label="Choose this photo">
                      {s.isVideo ? <video src={s.imageUrl} muted playsInline preload="metadata" /> : <img src={s.imageUrl} alt="" loading="lazy" />}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="ww-btn ww-btn-primary ww-pick-locate" onClick={locate} disabled={locating}>
                <LocateFixed size={18} />{locating ? 'Finding you…' : near ? 'Find me again' : 'Use my location'}
              </button>
            </div>
            <div className="ww-pick-rest">
              <p className="ww-note">Your exact position stays on this phone. Only the place you pick is saved.</p>
              {locError && <p className="ww-err">{locError}</p>}

              {hinted.length > 0 && !q && (
                <>
                  <h3 className="ww-h">From your Frame</h3>
                  <div className="ww-places">{hinted.map((l) => <LandmarkRow key={l.id} l={l} />)}</div>
                </>
              )}

              {last && !q && (
                <>
                  <h3 className="ww-h">Same as last time</h3>
                  <div className="ww-places">
                    <button type="button" className={`ww-place${samePlace(picked, last) ? ' is-on' : ''}`} onClick={() => setPicked(last)}>
                      <span className="ww-emoji" aria-hidden>{flagEmoji(last.cc) || '📍'}</span>
                      <span style={{ minWidth: 0 }}><b>{last.place || last.city}</b><small>{[last.place ? last.city : '', last.country].filter(Boolean).join(', ')}</small></span>
                    </button>
                  </div>
                </>
              )}

              {near && !q && (
                <>
                  <h3 className="ww-h">Near you</h3>
                  <div className="ww-places">
                    {nearCity && <CityRowBtn c={nearCity} label="Just the city" />}
                    {near.map((n) => <LandmarkRow key={n.landmark.id} l={n.landmark} km={n.km} />)}
                  </div>
                  {near.length === 0 && !nearCity && <p className="ww-note">No famous spots within reach. Search for your city below.</p>}
                </>
              )}

              <h3 className="ww-h">Find a place</h3>
              <div className="ww-search">
                <Search size={18} aria-hidden />
                <input
                  type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                  placeholder="Landmark or city" aria-label="Search for a landmark or city" autoComplete="off" enterKeyHint="search"
                />
              </div>

              {q ? (
                <div className="ww-places" style={{ marginTop: 10 }}>
                  {landmarkHits.map((l) => <LandmarkRow key={l.id} l={l} />)}
                  {cityHits.map((c) => <CityRowBtn key={`${c[0]}|${c[2]}|${c[3]}`} c={c} />)}
                  {landmarkHits.length === 0 && cityHits.length === 0 && (
                    <p className="ww-note">{q.length < 2 || cities ? 'Nothing by that name yet. Try the city.' : 'Searching…'}</p>
                  )}
                </div>
              ) : (
                <>
                  <div className="ww-chips" style={{ marginTop: 10 }}>
                    <button type="button" className={`ww-chip${country === null ? ' is-on' : ''}`} onClick={() => setCountry(null)}>Top spots</button>
                    {(allCountries ? countryChips : countryChips.slice(0, FIRST_COUNTRIES)).map(([cc, name]) => (
                      <button key={cc} type="button" className={`ww-chip${country === cc ? ' is-on' : ''}`} onClick={() => setCountry(cc)}>{flagEmoji(cc)} {name}</button>
                    ))}
                    {!allCountries && countryChips.length > FIRST_COUNTRIES && (
                      <button type="button" className="ww-chip" onClick={() => setAllCountries(true)} aria-expanded={false}>More countries</button>
                    )}
                  </div>
                  <div className="ww-places" style={{ marginTop: 10 }}>
                    {browse.map((l) => <LandmarkRow key={l.id} l={l} />)}
                  </div>
                </>
              )}
              {error && <p className="ww-err" role="alert">{error}</p>}
            </div>
          </div>
        </div>
        <div className="ww-sheet-foot">
          <p>
            {picked ? <><b>{flagEmoji(picked.cc)} {picked.place || picked.city}</b>{[picked.place ? picked.city : '', picked.country].filter(Boolean).join(', ')}</> : 'Pick a place to pin this photo.'}
          </p>
          <button type="button" className="ww-btn ww-btn-gold" disabled={!picked || !shot || saving} onClick={confirm}>
            <MapPin size={18} />{saving ? 'Pinning…' : 'Pin it'}
          </button>
        </div>
      </section>
    </>
  );
}

/* ── the page ──────────────────────────────────────────────────────────────── */

export default function Wanderwall() {
  const params = useParams();
  const slug = params.slug ?? DEFAULT_MAP_EVENT;
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  /** The linked event this guest came from (`?from=`, kept for this tab's
   *  visit): its booth is where "Snap a photo" leads back to. */
  const [source, setSource] = useState<string | null>(() => sourceSlug(search.get('from'), slug) ?? visitSource(slug) ?? null);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const globeRef = useRef<Globe | null>(null);

  const [event, setEvent] = useState<MapEvent | null>(null);
  const [eventError, setEventError] = useState<'missing' | 'unreachable' | 'off' | null>(null);
  const [rows, setRows] = useState<{ pins: Pin[]; posts: MapPost[] }>({ pins: [], posts: [] });
  const [loaded, setLoaded] = useState(false);
  const [globeReady, setGlobeReady] = useState(false);
  const [noWebgl, setNoWebgl] = useState(false);
  const [shots, setShots] = useState<MyShot[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [mediaIdx, setMediaIdx] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [picker, setPicker] = useState<{ shotId: string | null; hint?: string | null } | null>(null);
  const [viewer, setViewer] = useState<FeedMedia | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [bubble, setBubble] = useState<{ text: string; x: number; y: number } | null>(null);
  const [muted, setMuted] = useState(sfx.muted);
  const [tour, setTour] = useState<number | null>(null);
  const [postcard, setPostcard] = useState<{ status: 'making' | 'failed' } | { status: 'ready'; url: string; file: File } | null>(null);
  const [, setTick] = useState(0);

  const mine = useMemo(() => new Set(shots.map((s) => s.id)), [shots]);
  const feed: MapFeed = useMemo(
    () => buildFeed(rows.pins, rows.posts, { mine, route: event?.route }),
    [rows, mine, event],
  );
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const mediaPlaces = useMemo(() => feed.places.filter((p) => p.media.length > 0), [feed]);
  const place: FeedPlace | null = selected ? mediaPlaces.find((p) => p.key === selected) ?? null : null;
  const media: FeedMedia | null = place ? place.media[Math.min(mediaIdx, place.media.length - 1)] ?? null : null;
  const stamps = useMemo(() => passportStamps(feed), [feed]);
  const pinnedIds = useMemo(() => new Set(rows.pins.map((p) => p.post_id)), [rows]);
  const unpinned = useMemo(() => shots.filter((s) => !pinnedIds.has(s.id)), [shots, pinnedIds]);

  const say = useCallback((text: string, ms = 3200) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), ms);
  }, []);

  /* document chrome */
  useEffect(() => {
    const prev = document.title;
    document.title = event ? `${event.name} · Wanderwall` : 'Wanderwall · Beamwall';
    return () => { document.title = prev; };
  }, [event]);

  /* the event */
  useEffect(() => {
    let off = false;
    setEvent(null);
    setEventError(null);
    setLoaded(false);
    void fetchMapEvent(slug).then((res) => {
      if (off) return;
      if (!res.event) setEventError(res.error);
      else if (!res.event.enabled) setEventError('off');
      // This event's photos land on another event's map: that is its map.
      else if (res.event.wall !== null) {
        const here = new URLSearchParams(window.location.search);
        const pin = here.get('pin');
        const near = here.get('near');
        const to = mapHref(slug, res.event.wall);
        navigate(
          pin ? `${to}&pin=${encodeURIComponent(pin)}${near ? `&near=${encodeURIComponent(near)}` : ''}` : to,
          { replace: true },
        );
      } else setEvent(res.event);
    });
    // Remember the event the guest came from BEFORE reading their shots, so
    // a photo taken in a linked event's booth can be pinned here.
    const from = sourceSlug(new URLSearchParams(window.location.search).get('from'), slug);
    if (from !== null) rememberSource(slug, from);
    setSource(from ?? visitSource(slug) ?? null);
    setShots(myShots(slug));
    const onGallery = () => setShots(myShots(slug));
    window.addEventListener('gallery:changed', onGallery);
    return () => { off = true; window.removeEventListener('gallery:changed', onGallery); };
  }, [slug, navigate]);

  /* pins: first read, live changes, and a slow poll as the safety net */
  const refresh = useCallback(async () => {
    const res = await fetchMapRows(slug);
    if (!res.failed) setRows({ pins: res.pins, posts: res.posts });
    setLoaded(true);
    return res;
  }, [slug]);
  const knownRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!event) return;
    let off = false;
    void refresh().then((res) => { if (!off) knownRef.current = new Set(res.pins.map((p) => p.post_id)); });
    const unsub = subscribeMapPins(slug, (pin) => {
      const fresh = !knownRef.current.has(pin.post_id);
      knownRef.current.add(pin.post_id);
      void refresh().then(() => {
        if (off || !fresh) return;
        // someone, somewhere, just pinned a photo: beam it down
        const key = placeKey(pin.cc, pin.city, pin.place);
        window.setTimeout(() => {
          if (globeRef.current?.beam(key)) sfx.beam();
        }, 250);
      });
    });
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, POLL_MS);
    const ago = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => { off = true; unsub(); window.clearInterval(poll); window.clearInterval(ago); };
  }, [event, slug, refresh]);

  /* the globe */
  const selectRef = useRef<(key: string | null, idx?: number) => void>(() => {});
  useEffect(() => {
    if (!event || !canvasRef.current) return;
    let dead = false;
    let globe: Globe | null = null;
    const mobile = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 720;
    void import('./globe/globe')
      .then(({ createGlobe }) => createGlobe(canvasRef.current!, {
        // Content motion: the globe IS the page, so it keeps moving under
        // "reduce motion" (the UI around it softens instead).
        reduced: false,
        mobile,
        labels: labelsRef.current,
        hero: heroRef.current,
        home: event.route[0] ?? null,
        route: event.route,
        onSelect: (key) => selectRef.current(key),
        onHover: (key) => { if (key) sfx.hover(); },
        onBobo: () => {
          sfx.chirp();
          const g = globeRef.current;
          if (!g) return;
          const at = g.boboScreen();
          const text = BEAMY_LINES[Math.floor(Math.random() * BEAMY_LINES.length)];
          setBubble({ text, x: at.x + 18, y: at.y - 54 });
          window.setTimeout(() => setBubble((b) => (b?.text === text ? null : b)), 2800);
        },
        onArrive: () => sfx.arrive(),
        onLandmark: () => sfx.pop(),
        onBeamImpact: () => sfx.impact(),
      }))
      .then((g) => {
        if (dead) { g.destroy(); return; }
        globe = g;
        globeRef.current = g;
        g.setFeed(feedRef.current);
        setGlobeReady(true);
      })
      .catch((e) => {
        console.error('[wanderwall] globe', e);
        if (!dead) { setNoWebgl(true); setGlobeReady(true); }
      });
    return () => {
      dead = true;
      globeRef.current = null;
      globe?.destroy();
      setGlobeReady(false);
    };
  }, [event]);

  /* feed → globe, and the newest photo floats over its pin while nothing is open */
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !globeReady) return;
    g.setFeed(feed);
    const latest = mediaPlaces[0];
    if (!selected && latest && tour === null) g.preview(latest.key, latest.media[0]);
    else g.preview(null);
  }, [feed, globeReady, selected, mediaPlaces, tour]);

  /* open / close a place */
  const select = useCallback((key: string | null, idx = 0) => {
    const g = globeRef.current;
    const f = feedRef.current;
    const p = key ? f.places.find((x) => x.key === key && x.media.length > 0) : null;
    if (!p) {
      setSelected(null);
      g?.clearFocus();
      return;
    }
    sfx.select();
    sfx.whoosh();
    setListOpen(false);
    setSelected(p.key);
    setMediaIdx(idx);
    g?.endSummon();
    g?.focus(p.key);
    g?.showMedia(p.media[Math.min(idx, p.media.length - 1)]);
    track('wanderwall_place_opened', { place: p.key, photos: p.media.length });
  }, []);
  selectRef.current = select;

  const showAt = (idx: number) => {
    if (!place) return;
    sfx.tap();
    setMediaIdx(idx);
    globeRef.current?.showMedia(place.media[idx]);
  };

  /* the 3D centre moves into the space the card leaves */
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    const wide = window.innerWidth >= 720 && window.innerWidth > window.innerHeight * 1.1;
    if (!place) g.setShift({ x: 0, y: 0 });
    else if (wide) g.setShift({ x: -200, y: 0 });
    else g.setShift({ x: 0, y: Math.min(window.innerHeight * 0.26, 220) });
  }, [place, globeReady]);

  /* ?pin=<postId> (from the booth's Sent! screen) opens the place picker */
  const pinParam = search.get('pin');
  useEffect(() => {
    if (!pinParam || !event) return;
    if (shots.some((s) => s.id === pinParam)) setPicker({ shotId: pinParam, hint: search.get('near') });
    else if (loaded) say('That photo was taken on another device.');
    const next = new URLSearchParams(search);
    next.delete('pin');
    next.delete('from');
    next.delete('near');
    setSearch(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinParam, event, shots.length, loaded]);

  /* ?at=<placeKey> opens a place (share links) */
  const atParam = search.get('at');
  const atDone = useRef(false);
  useEffect(() => {
    if (!atParam || atDone.current || !globeReady || !loaded) return;
    atDone.current = true;
    if (mediaPlaces.some((p) => p.key === atParam)) window.setTimeout(() => select(atParam), 900);
  }, [atParam, globeReady, loaded, mediaPlaces, select]);

  const onPinned = useCallback((shot: MyShot, pin: Pin) => {
    setPicker(null);
    knownRef.current.add(pin.post_id);
    const key = placeKey(pin.cc, pin.city, pin.place);
    track('wanderwall_pinned', { place: key, landmark: pin.place !== '' });
    void refresh().then(() => {
      // let the new feed reach the globe, then the beam, then fly in
      window.setTimeout(() => {
        const g = globeRef.current;
        const where = pin.place || pin.city;
        if (g?.beam(key)) {
          sfx.beam();
          window.setTimeout(() => {
            const p = feedRef.current.places.find((x) => x.key === key);
            const idx = p ? Math.max(0, p.media.findIndex((m) => m.id === shot.id)) : 0;
            select(key, idx);
            sfx.fanfare();
          }, 1500);
        } else select(key);
        // A photo from an event that is not linked to this map lands on its own.
        say(pin.map_id !== undefined && pin.map_id !== slug ? `Pinned to ${where}, on that event's own map.` : `Pinned to ${where} ${flagEmoji(pin.cc)}`, 4200);
      }, 350);
    });
  }, [refresh, select, say, slug]);

  /* replay the trip: oldest place first */
  useEffect(() => {
    if (tour === null) return;
    const keys = feedRef.current.journey;
    if (tour >= keys.length) { setTour(null); select(null); return; }
    select(keys[tour]);
    const t = window.setTimeout(() => setTour((n) => (n === null ? null : n + 1)), 6500);
    return () => window.clearTimeout(t);
  }, [tour, select]);

  const share = async () => {
    if (!place) return;
    const url = `${window.location.origin}/wanderwall/${slug}?at=${encodeURIComponent(place.key)}`;
    const title = `${place.city} on Wanderwall`;
    sfx.tap();
    try {
      if (navigator.share) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); say('Link copied'); }
    } catch { /* the share sheet was closed */ }
  };

  /* the trip postcard: drawn on this device, shared or saved by the guest */
  const postcardRun = useRef(0);
  const makePostcard = () => {
    sfx.tap();
    setListOpen(false);
    setPostcard({ status: 'making' });
    const run = ++postcardRun.current;
    const title = slug === DEFAULT_MAP_EVENT ? 'Wanderwall' : event?.name ?? 'Wanderwall';
    const link = `beamwall.app/wanderwall${slug === DEFAULT_MAP_EVENT ? '' : `/${slug}`}`;
    renderPostcard(postcardPlan(feedRef.current, { title, link }), BEAMY)
      .then((blob) => {
        if (postcardRun.current !== run) return;
        const file = new File([blob], 'wanderwall-postcard.png', { type: 'image/png' });
        setPostcard({ status: 'ready', url: URL.createObjectURL(blob), file });
        sfx.fanfare();
        track('wanderwall_postcard_made', { photos: feedRef.current.stats.media });
      })
      .catch((e) => {
        console.error('[wanderwall] postcard', e);
        if (postcardRun.current === run) setPostcard({ status: 'failed' });
      });
  };
  const closePostcard = useCallback(() => {
    postcardRun.current += 1;
    setPostcard((p) => {
      if (p?.status === 'ready') URL.revokeObjectURL(p.url);
      return null;
    });
  }, []);
  const canSharePostcard = postcard?.status === 'ready' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [postcard.file] });
  const sharePostcard = async () => {
    if (postcard?.status !== 'ready') return;
    sfx.tap();
    try {
      await navigator.share({ files: [postcard.file], title: 'My Wanderwall' });
      track('wanderwall_postcard_shared');
    } catch { /* the share sheet was closed */ }
  };

  const openStamp = (cc: string, openKey: string | null) => {
    sfx.tap();
    if (openKey) { select(openKey); return; }
    const stop = event?.route.find((s) => s.cc === cc);
    if (!stop) return;
    setListOpen(false);
    select(null);
    globeRef.current?.summon({ lat: stop.lat, lng: stop.lng });
    say(`${stop.country}: still ahead. Be the first to pin it!`);
  };

  const toggleSound = () => { sfx.setMuted(!muted); setMuted(!muted); if (muted) sfx.tap(); };

  /* Escape closes the top layer */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (viewer) setViewer(null);
      else if (postcard) closePostcard();
      else if (picker) setPicker(null);
      else if (listOpen) setListOpen(false);
      else if (selected) { setTour(null); select(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer, postcard, closePostcard, picker, listOpen, selected, select]);

  // the booth the visitor came from, else the one the map leads with, else its own
  const boothHref = `/e/${source ?? event?.booth ?? slug}/booth`;
  const placeIdx = place ? mediaPlaces.findIndex((p) => p.key === place.key) : -1;
  const prevPlace = placeIdx >= 0 && mediaPlaces.length > 1 ? mediaPlaces[(placeIdx - 1 + mediaPlaces.length) % mediaPlaces.length] : null;
  const nextPlace = placeIdx >= 0 && mediaPlaces.length > 1 ? mediaPlaces[(placeIdx + 1) % mediaPlaces.length] : null;
  const landmark = media?.place ? LANDMARKS.find((l) => l.name === media.place) ?? null : null;
  const ready = globeReady && loaded;
  const empty = loaded && mediaPlaces.length === 0;

  if (eventError) {
    return (
      <div className="ww is-ready" data-brand="2">
        <div className="ww-sky" />
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24 }}>
          <div className="ww-glass ww-empty" style={{ borderRadius: 28, maxWidth: 420, padding: 32 }}>
            <img src={BEAMY} alt="" />
            <b className="ww-display">{eventError === 'unreachable' ? 'The map is out of reach' : 'No map here yet'}</b>
            <p className="ww-note">
              {eventError === 'unreachable'
                ? 'Check your connection and try again.'
                : eventError === 'off'
                  ? 'This event has not switched on its Wanderwall map.'
                  : 'There is no event at this address.'}
            </p>
            {eventError === 'unreachable'
              ? <button type="button" className="ww-btn ww-btn-primary" onClick={() => window.location.reload()}>Try again</button>
              : <Link className="ww-btn ww-btn-primary" to="/">Go to Beamwall</Link>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`ww${ready ? ' is-ready' : ''}${place ? ' has-card' : ''}${picker || listOpen || postcard ? ' has-sheet' : ''}`}
      data-brand="2"
    >
      <div className="ww-sky" aria-hidden />
      <canvas
        ref={canvasRef} className="ww-globe" role="img"
        aria-label="A 3D globe showing where each photo was taken. The Places list has the same information."
      />
      <div ref={labelsRef} className="ww-labels" aria-hidden />

      <header className="ww-top">
        <Link className="ww-brand ww-display" to="/" aria-label="Beamwall home">
          <img src="/icon-192.png" alt="" />
          <span>Wanderwall<br /><small>by Beamwall</small></span>
        </Link>
        <div className="ww-top-right">
          {/* Always in reach: the dock's Snap button hides behind cards and sheets. */}
          <Link className="ww-icon ww-icon-snap" to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap', { from: 'top' }); }} aria-label="Take a photo" title="Take a photo">
            <Camera size={18} />
          </Link>
          <button type="button" className="ww-icon" onClick={toggleSound} aria-pressed={!muted} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button type="button" className="ww-icon" onClick={() => { sfx.tap(); setListOpen(true); }} aria-label="All places">
            <List size={18} />
          </button>
        </div>
      </header>

      <section className="ww-hero" ref={heroRef} aria-labelledby="wwTitle">
        <p className="ww-eyebrow"><span className="ww-live" aria-hidden />Live{event ? ` · ${event.name}` : ''}</p>
        <h1 id="wwTitle" className="ww-title ww-display">Wander<span className="ww-grad">wall</span></h1>
        <p className="ww-sub">{event?.tagline || 'Every photo, pinned where it happened.'}</p>
        <dl className="ww-stats" aria-live="polite">
          <div><dt>Places</dt><dd>{feed.stats.places}</dd></div>
          <div><dt>Countries</dt><dd>{feed.stats.countries}</dd></div>
          <div><dt>Photos</dt><dd>{feed.stats.media}</dd></div>
          <div><dt>km</dt><dd>{feed.stats.km.toLocaleString('en-US')}</dd></div>
        </dl>
        <div className="ww-actions">
          {unpinned.length > 0 && (
            <button type="button" className="ww-btn ww-btn-gold" onClick={() => { sfx.tap(); setPicker({ shotId: unpinned[0].id }); }}>
              <MapPin size={17} />Pin {unpinned.length === 1 ? 'your photo' : `${unpinned.length} photos`}
            </button>
          )}
          {feed.journey.length > 1 && (
            <button type="button" className="ww-btn" onClick={() => { sfx.tap(); setTour(0); }}>
              <Route size={17} />Replay the trip
            </button>
          )}
          {feed.stats.media > 0 && (
            <button type="button" className="ww-btn" onClick={makePostcard}>
              <Sparkles size={17} />Trip postcard
            </button>
          )}
        </div>
      </section>

      {tour !== null && (
        <div className="ww-toast" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          Stop {Math.min(tour + 1, feed.journey.length)} of {feed.journey.length}
          <button type="button" onClick={() => { setTour(null); select(null); }} aria-label="Stop the replay" style={{ border: 0, background: 'none', display: 'grid', minWidth: 44, minHeight: 28, placeItems: 'center' }}><Square size={14} fill="currentColor" /></button>
        </div>
      )}

      <div className="ww-dock">
        {event && event.route.length > 0 && (
          <ol className="ww-route" aria-label="The route">
            {event.route.map((s, i) => {
              const hit = mediaPlaces.find((p) => p.countryCode === s.cc && Math.hypot(p.lat - s.lat, p.lng - s.lng) < 0.6);
              return (
                <li key={`${s.name}${i}`}>
                  <button
                    type="button" className={`ww-stop${hit ? ' is-lit' : ''}`}
                    onClick={() => { sfx.tap(); if (hit) select(hit.key); else { select(null); globeRef.current?.summon({ lat: s.lat, lng: s.lng }); say(`${s.name}: no photos yet. Be the first!`); } }}
                  >
                    <i>{i + 1}</i>{s.name}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        <Link className="ww-btn ww-btn-primary ww-snap" to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap'); }}>
          <Camera size={20} />{empty ? 'Take the first photo' : 'Snap a photo'}
        </Link>
      </div>

      {place && media && (
        <aside className="ww-card ww-glass" aria-labelledby="wwCardCity">
          <div className="ww-card-head">
            <span className="ww-flag" aria-hidden>{flagEmoji(place.countryCode)}</span>
            <div className="ww-card-where">
              <h2 id="wwCardCity" className="ww-display">{place.city}</h2>
              <p>{place.country}{place.media.length > 1 ? ` · ${place.media.length} photos` : ''}</p>
            </div>
            <button type="button" className="ww-icon" onClick={() => { setTour(null); select(null); }} aria-label="Close"><X size={18} /></button>
          </div>
          <div className="ww-card-body">
            <span className="ww-tag">{placeTag(place.city)}</span>
            {media.place && <p className="ww-landmark"><span aria-hidden>{landmark?.emoji ?? '📍'}</span>{media.place}</p>}
            <p className="ww-meta">{[media.credit, agoLabel(media.seenAt), media.mine ? 'yours' : ''].filter(Boolean).join(' · ')}</p>
            {media.description && <p className="ww-caption">“{media.description}”</p>}
            {landmark && <p className="ww-blurb">{landmark.blurb}</p>}
            {place.media.length > 1 && (
              <div className="ww-strip" role="list">
                {place.media.map((m, i) => (
                  <button key={m.id} type="button" role="listitem" className={`ww-thumb${m.id === media.id ? ' is-on' : ''}`} onClick={() => showAt(i)} aria-label={`Photo ${i + 1}${m.place ? `, ${m.place}` : ''}`}>
                    {m.kind === 'video' ? <video src={m.url} muted playsInline preload="metadata" /> : <img src={m.url} alt="" loading="lazy" />}
                    {m.kind === 'video' && <span className="ww-play"><Play size={10} fill="currentColor" /></span>}
                  </button>
                ))}
              </div>
            )}
            <div className="ww-card-actions">
              <button type="button" className="ww-btn ww-btn-primary ww-btn-sm" onClick={() => { sfx.tap(); setViewer(media); }}>
                <Maximize2 size={16} />{media.kind === 'video' ? 'Watch' : 'Open'}
              </button>
              <button type="button" className="ww-btn ww-btn-sm" onClick={share}><Share2 size={16} />Share</button>
              {media.mine && (
                <button type="button" className="ww-btn ww-btn-sm" onClick={() => { sfx.tap(); setPicker({ shotId: media.id }); }}><MapPin size={16} />Move</button>
              )}
            </div>
            <Link className="ww-btn ww-card-snap" to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap', { from: 'card' }); }}>
              <Camera size={17} />{shots.length > 0 ? 'Take another photo' : 'Add your photo'}
            </Link>
          </div>
          {prevPlace && nextPlace && tour === null && (
            <div className="ww-card-nav">
              <button type="button" onClick={() => select(prevPlace.key)}><ChevronLeft size={15} /><span>{prevPlace.city}</span></button>
              <button type="button" onClick={() => select(nextPlace.key)}><span>{nextPlace.city}</span><ChevronRight size={15} /></button>
            </div>
          )}
        </aside>
      )}

      {listOpen && (
        <>
          <div className="ww-scrim" onClick={() => setListOpen(false)} />
          <section className="ww-sheet is-narrow ww-glass" role="dialog" aria-modal="true" aria-labelledby="wwListTitle">
            <div className="ww-sheet-head">
              <h2 id="wwListTitle" className="ww-display">Places</h2>
              <button type="button" className="ww-icon" onClick={() => setListOpen(false)} aria-label="Close"><X size={18} /></button>
            </div>
            <div className="ww-sheet-body">
              {mediaPlaces.length === 0 ? (
                <div className="ww-empty">
                  <img src={BEAMY} alt="" />
                  <b className="ww-display">The world is waiting</b>
                  <p className="ww-note">Take a photo in the booth and pin it. It lands here for everyone.</p>
                  <Link className="ww-btn ww-btn-primary" to={boothHref}><Camera size={18} />Open the booth</Link>
                </div>
              ) : (
                <>
                {stamps.length > 0 && (
                  <>
                    <h3 className="ww-h" style={{ marginTop: 0 }}>
                      Passport · {stamps.filter((s) => s.stamped).length} of {stamps.length} {stamps.length === 1 ? 'country' : 'countries'}
                    </h3>
                    <ol className="ww-passport" aria-label="Countries on this trip">
                      {stamps.map((s, i) => (
                        <li key={s.cc}>
                          <button
                            type="button" className={`ww-stamp${s.stamped ? '' : ' is-ahead'}`} style={{ animationDelay: `${i * 70}ms` }}
                            onClick={() => openStamp(s.cc, s.openKey)}
                            aria-label={s.stamped ? `${s.country}: ${s.photos} ${s.photos === 1 ? 'photo' : 'photos'}` : `${s.country}: still ahead`}
                          >
                            <span aria-hidden>{flagEmoji(s.cc) || '📍'}</span>
                            <b>{s.country}</b>
                            <small>{s.stamped ? [stampDate(s.firstSeen), `${s.photos} ${s.photos === 1 ? 'photo' : 'photos'}`].filter(Boolean).join(' · ') : 'Still ahead'}</small>
                          </button>
                        </li>
                      ))}
                    </ol>
                    <h3 className="ww-h">Places</h3>
                  </>
                )}
                <ol className="ww-list">
                  {mediaPlaces.map((p) => (
                    <li key={p.key}>
                      <button type="button" className="ww-place" onClick={() => select(p.key)}>
                        {p.media[0].kind === 'video'
                          ? <span className="ww-emoji" aria-hidden>🎬</span>
                          : <img src={p.media[0].url} alt="" loading="lazy" />}
                        <span style={{ minWidth: 0 }}>
                          <b>{flagEmoji(p.countryCode)} {p.city}</b>
                          <small>{p.country} · {p.media.length} {p.media.length === 1 ? 'photo' : 'photos'}{p.lastSeen ? ` · ${agoLabel(p.lastSeen)}` : ''}</small>
                        </span>
                        <ChevronRight size={16} style={{ marginLeft: 'auto', flex: 'none', color: 'var(--ww-muted)' }} />
                      </button>
                    </li>
                  ))}
                </ol>
                <Link className="ww-btn ww-btn-primary" style={{ width: '100%', marginTop: 14 }} to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap', { from: 'places' }); }}>
                  <Camera size={18} />Snap a photo
                </Link>
                <button type="button" className="ww-btn" style={{ width: '100%', marginTop: 10 }} onClick={makePostcard}>
                  <Sparkles size={17} />Make a trip postcard
                </button>
                </>
              )}
              {noWebgl && <p className="ww-note" style={{ marginTop: 14 }}>This browser cannot draw the 3D globe, but every place is in this list.</p>}
              <p className="ww-note" style={{ marginTop: 18, fontSize: 11 }}>
                Map data: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>GeoNames</a> (CC BY 4.0), <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>Natural Earth</a>.
              </p>
            </div>
          </section>
        </>
      )}

      {picker && shots.length > 0 && (
        <PlacePicker shots={shots} initialShotId={picker.shotId} hint={picker.hint ?? null} onClose={() => setPicker(null)} onPinned={onPinned} />
      )}

      {postcard && (
        <>
          <div className="ww-scrim" onClick={closePostcard} />
          <section className="ww-sheet is-narrow ww-glass" role="dialog" aria-modal="true" aria-labelledby="wwPostcardTitle">
            <div className="ww-sheet-head">
              <h2 id="wwPostcardTitle" className="ww-display">Trip postcard</h2>
              <button type="button" className="ww-icon" onClick={closePostcard} aria-label="Close"><X size={18} /></button>
            </div>
            <div className="ww-sheet-body">
              <div className="ww-postcard">
                {postcard.status === 'ready' && <img src={postcard.url} alt="A postcard of this trip: its photos, places and distance" />}
                {postcard.status === 'making' && (
                  <div className="ww-postcard-wait" role="status"><img src={BEAMY} alt="" />Printing your postcard…</div>
                )}
                {postcard.status === 'failed' && (
                  <>
                    <p className="ww-err" role="alert">The postcard could not be made on this browser. Your photos are all still on the map.</p>
                    <button type="button" className="ww-btn" onClick={makePostcard}>Try again</button>
                  </>
                )}
                {postcard.status === 'ready' && (
                  <div className="ww-postcard-actions">
                    {canSharePostcard && (
                      <button type="button" className="ww-btn ww-btn-primary" onClick={sharePostcard}><Share2 size={17} />Share</button>
                    )}
                    <a
                      className={`ww-btn${canSharePostcard ? '' : ' ww-btn-primary'}`} href={postcard.url} download="wanderwall-postcard.png"
                      onClick={() => { sfx.tap(); track('wanderwall_postcard_saved'); }}
                    >
                      <Download size={17} />Save
                    </a>
                  </div>
                )}
                {postcard.status === 'ready' && <p className="ww-note">Made on this phone. Nothing is posted until you share it.</p>}
              </div>
            </div>
          </section>
        </>
      )}

      {viewer && (
        <div className="ww-viewer" role="dialog" aria-modal="true" aria-label={viewer.title} onClick={() => setViewer(null)}>
          {viewer.kind === 'video'
            ? <video src={viewer.url} controls autoPlay playsInline onClick={(e) => e.stopPropagation()} />
            : <img src={viewer.url} alt={viewer.description || viewer.title} />}
          <button type="button" className="ww-icon" onClick={() => setViewer(null)} aria-label="Close"><X size={18} /></button>
        </div>
      )}

      {bubble && <div className="ww-bubble" role="status" style={{ transform: `translate(${Math.round(bubble.x)}px, ${Math.round(bubble.y)}px)` }}>{bubble.text}</div>}
      {toast && tour === null && <div className="ww-toast" role="status" aria-live="polite">{toast}</div>}
      {noWebgl && !listOpen && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 8, pointerEvents: 'none' }}>
          <button type="button" className="ww-btn" style={{ pointerEvents: 'auto' }} onClick={() => setListOpen(true)}><List size={17} />See every place</button>
        </div>
      )}

      <p className="ww-credits">
        Map data: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a>, <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a>
      </p>

      <div className="ww-loader" aria-hidden={ready}>
        <img src={BEAMY} alt="" />
        <p>Spinning up the world…</p>
      </div>
    </div>
  );
}
