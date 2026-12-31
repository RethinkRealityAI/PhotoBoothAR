/**
 * Wanderwall (/wanderwall, /wanderwall/:slug): the live global photo map.
 *
 * Instead of a live wall, a live globe: every photo an event's guests pin lands
 * on the place it was taken. Beamy walks the planet, a tapped city flies in and
 * raises the photo as a hologram (with a toon 3D landmark beside it when the
 * place is a famous one), and a new pin beams down on every open globe.
 *
 * Three ways to look at the same photos, one tap apart (`?view=`): the globe,
 * the trip as a flat map of stickers (./TripMap), and the destinations as cards
 * that each open their own photo wall (./PlacesView, ./PlaceWall, `&place=`).
 *
 * Photos are taken in the event's ordinary booth (every Look works); its Sent!
 * screen links here with `?pin=<postId>`, and this page asks where the shot
 * was taken. Any event with `events.config.map.enabled` has a map.
 *
 * The 3D scene is ./globe (vanilla three.js, ported from MEDIALIFE's "Where is
 * Bobo?"); this file is the UI around it. Pure logic: ./geo. Data: ./mapData.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Camera, ChevronLeft, ChevronRight, Download, Globe2, ImagePlus, Images, LayoutGrid, Map as MapIcon, MapPin, Maximize2, Search, Share2, Square, Volume2, VolumeX, X,
} from 'lucide-react';
import { track } from '../lib/telemetry';
import { linkedMapHref, mapHref } from '../lib/guestFlow';
import { transformedUrl } from '../lib/mediaUrl';
import { themeMagic } from '../components/magic/Magic';
import { fetchPhotoAi, usePhotoAi } from '../lib/photoAi/client';
import { localDay } from '../lib/photoAi/tripDays';
import { pinQueue, settled } from '../lib/pinQueue';
import PinTray from '../components/booth/PinTray';
import { LANDMARKS } from './landmarkData';
import {
  agoLabel, buildFeed, flagEmoji, passportStamps, photoSpot, placeKey, stampDate,
  type FeedMedia, type FeedPlace, type MapFeed, type MapPin as Pin, type MapPost, type PickedPlace,
} from './geo';
import {
  DEFAULT_MAP_EVENT, fetchAddedPlaces, fetchMapEvent, fetchMapRows, fetchStickers, myShots, nudgeModel, PIN_PROBLEM, pinPost, rememberSource, sourceSlug, subscribeMapPins, visitSource,
  type MapEvent, type MyShot,
} from './mapData';
import type { FoundPlace } from './placeFinder';
import PlacePicker from './PlacePicker';
import Gallery from './Gallery';
import { galleryItems, saveable, type GalleryItem } from './gallery';
import MapPhoto from './MapPhoto';
import { skippedLine, sortPicks, type UploadRules } from './upload';
import { fetchUploadRules, queueUpload, readPick, type Pick } from './uploadClient';
import MapSearch from './MapSearch';
import TripStory from './TripStory';
import { storyDay, storyDays, storyPath, storyProblem, storyShots } from './storyView';
import { postcardPlan, renderPostcard } from './postcard';
import PlacesView from './PlacesView';
import PlaceWall from './PlaceWall';
import TripMap from './TripMap';
import { stickerFor, tripStops, type PaintedSticker, type TripStop } from './tripMap';
import type { Globe } from './globe/globe';
import { sfx } from './globe/sfx';
import './wanderwall.css';
import './photoAi.css';
import './views.css';

/** The live wall's own save sheet, fetched when somebody saves. */
const SaveSheet = lazy(() => import('../components/wall/WallSaveSheet').then((m) => ({ default: m.SaveSheet })));

const BEAMY = '/mascot/beamy-greet.webp';
const POLL_MS = 45_000;
/** A city without a sticker gets one painted in about a minute: how often, and how many times, to look again. */
const STICKER_POLL_MS = 40_000;
const STICKER_LOOKS = 6;

const BEAMY_LINES = [
  'Tap a glowing pin to fly there!',
  'I have walked this whole planet. Twice.',
  'Snap a photo and I will beam it down.',
  'Where to next?',
  'Every pin is a real moment.',
];

/** The three ways to look at the map; the globe is the address without `?view=`. */
type View = 'globe' | 'trip' | 'places';
const VIEWS: readonly { id: View; label: string; Icon: typeof Globe2 }[] = [
  { id: 'globe', label: 'Globe', Icon: Globe2 },
  { id: 'trip', label: 'Trip map', Icon: MapIcon },
  { id: 'places', label: 'Places', Icon: LayoutGrid },
];

/** A light copy of a photo for the save sheet; the photo itself when the resizer has none. */
function SaveTile({ url }: { url: string }) {
  const [full, setFull] = useState(false);
  const small = full ? null : transformedUrl(url, { width: 360 });
  return <img src={small ?? url} alt="" loading="lazy" decoding="async" onError={() => setFull(true)} className="pointer-events-none h-full w-full object-cover" />;
}

/* ── the page ──────────────────────────────────────────────────────────────── */

export default function Wanderwall() {
  const params = useParams();
  const slug = params.slug ?? DEFAULT_MAP_EVENT;
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  /** This step of the history was made on this page, so "back" stays on it. */
  const stepped = (location.state as { ww?: boolean } | null)?.ww === true;
  const viewParam = search.get('view');
  const view: View = viewParam === 'trip' || viewParam === 'places' ? viewParam : 'globe';
  const viewRef = useRef(view);
  viewRef.current = view;
  const wallKey = view === 'places' ? search.get('place') : null;
  /** The 3D scene is only built once somebody looks at it. */
  const [globeWanted, setGlobeWanted] = useState(view === 'globe');
  useEffect(() => { if (view === 'globe') setGlobeWanted(true); }, [view]);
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
  /** Where the globe flies as soon as it is on screen. */
  const [flight, setFlight] = useState<{ key: string; idx: number } | { lat: number; lng: number; say: string } | null>(null);
  const [picker, setPicker] = useState<{ shotId: string | null; hint?: string | null } | null>(null);
  /** The full-screen gallery: which photo it opens on, whether as a grid, and
   *  the photos to swipe through when they are not all of them (a search, a story). */
  const [gallery, setGallery] = useState<{ id: string | null; grid: boolean; only?: GalleryItem[] } | null>(null);
  /** Saving many photos at once: which are on offer, and which start picked. */
  const [saving, setSaving] = useState<{ of: GalleryItem[]; picked: string[]; name: string } | null>(null);
  const [finding, setFinding] = useState(false);
  const lastFind = useRef('');
  /** The day the trip story is open on. */
  const [story, setStory] = useState<string | null>(null);
  const [added, setAdded] = useState<FoundPlace[]>([]);
  const [painted, setPainted] = useState<PaintedSticker[]>([]);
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
  const allPhotos = useMemo(() => galleryItems(mediaPlaces), [mediaPlaces]);
  const photoAi = usePhotoAi(event ? slug : '');
  const taken = useMemo(() => storyShots(rows.pins, rows.posts), [rows]);
  const days = useMemo(() => storyDays(taken, story), [taken, story]);
  const tellsStories = photoAi.story && days.length > 0;
  const dayItems = useCallback((day: string) => {
    const at = new Map(allPhotos.map((i) => [i.media.id, i]));
    return taken
      .filter((s) => localDay(s.createdAt, s.lng) === day)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .flatMap((s) => at.get(s.id) ?? []);
  }, [taken, allPhotos]);
  const stamps = useMemo(() => passportStamps(feed), [feed]);
  const stops = useMemo(() => tripStops(feed, event?.route), [feed, event]);
  const wallAt = wallKey === null ? -1 : stops.findIndex((s) => s.key === wallKey);
  const wall: TripStop | null = stops[wallAt] ?? null;
  const drawings = useMemo(
    () => new Map(added.flatMap((a) => (a.pictureUrl ? [[placeKey(a.place.cc, a.place.city, a.place.place), a.pictureUrl] as const] : []))),
    [added],
  );
  /** The picture a stop wears: its city's sticker, else what was drawn for a place a guest added there. */
  const arts = useMemo(
    () => new Map(stops.map((s) => [s.key, stickerFor(s.place, painted) ?? drawings.get(s.key.replace(/^stop:/, '')) ?? null])),
    [stops, painted, drawings],
  );
  const drawn = useCallback((key: string) => arts.get(key) ?? null, [arts]);
  const unpainted = useMemo(() => stops.filter((s) => stickerFor(s.place, painted) === null).map((s) => s.key).join('|'), [stops, painted]);
  const ready = loaded && (view !== 'globe' || globeReady);
  const pinnedIds = useMemo(() => new Set(rows.pins.map((p) => p.post_id)), [rows]);
  const jobs = useSyncExternalStore(pinQueue.subscribe, pinQueue.jobs, pinQueue.jobs);
  /** On their way to the map by themselves: nothing to ask the guest about. */
  const pinning = useMemo(() => new Set(jobs.map((j) => j.postId)), [jobs]);
  const unpinned = useMemo(() => shots.filter((s) => !pinnedIds.has(s.id) && !pinning.has(s.id)), [shots, pinnedIds, pinning]);

  const say = useCallback((text: string, ms = 3200) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? null : t)), ms);
  }, []);

  /** Switch views, or open a destination's wall. Each step is its own entry in
   *  the history, so the phone's back button undoes it. */
  const show = useCallback((v: View, key: string | null = null, opts: { replace?: boolean; state?: unknown } = {}) => {
    const next = new URLSearchParams(window.location.search);
    for (const k of ['view', 'place', 'g', 's', 'u', 'at', 'photo']) next.delete(k);
    if (v !== 'globe') next.set('view', v);
    if (key !== null) next.set('place', key);
    setSearch(next, { replace: opts.replace ?? false, state: opts.state ?? { ww: true } });
  }, [setSearch]);
  const openWall = useCallback((key: string, from: string) => {
    sfx.select();
    setTour(null);
    show('places', key);
    track('wanderwall_wall_opened', { place: key, from });
  }, [show]);
  /** On a place's wall, scrolled past its name: the top bar says it instead. */
  const [pastTitle, setPastTitle] = useState(false);
  const back = () => {
    sfx.tap();
    if (stepped) navigate(-1);
    else show('places', null, { replace: true });
  };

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
        // What the link asked to open (a pin, a photo, a story) goes along.
        navigate(linkedMapHref(mapHref(slug, res.event.wall), window.location.search), { replace: true });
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
          if (viewRef.current === 'globe' && globeRef.current?.beam(key)) sfx.beam();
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
    if (!event || !globeWanted || !canvasRef.current) return;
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
        thumb: (url) => transformedUrl(url, { width: 160 }),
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
  }, [event, globeWanted]);
  /* it rests while another view is on screen */
  useEffect(() => {
    globeRef.current?.setPaused(view !== 'globe');
    if (view !== 'globe') setTour(null);
  }, [view, globeReady]);

  /* feed → globe, and the newest photo floats over its pin while nothing is open */
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !globeReady) return;
    g.setFeed(feed);
    const latest = mediaPlaces[0];
    if (!selected && latest && tour === null) g.preview(latest.key, latest.media[0]);
    else g.preview(null);
  }, [feed, globeReady, selected, mediaPlaces, tour]);

  /* places guests added: their drawings and 3D models for the globe */
  useEffect(() => {
    if (!event) return;
    let off = false;
    void fetchAddedPlaces().then((list) => {
      if (off) return;
      setAdded(list);
      // collects a model that finished since anyone last looked
      for (const p of list.filter((x) => x.building).slice(0, 3)) void nudgeModel(p.id);
    });
    return () => { off = true; };
    // a new pin may be the first at a place somebody just added
  }, [event, rows.pins.length]);
  useEffect(() => {
    if (!globeReady) return;
    globeRef.current?.setAdded(added.map((a) => ({ place: a.place.place, city: a.place.city, picture: a.pictureUrl, model: a.modelUrl })));
  }, [added, globeReady]);

  /* painted city stickers: read once, then again while a city is waiting for its own */
  const hasEvent = event !== null;
  useEffect(() => {
    if (!hasEvent) return;
    let off = false;
    void fetchStickers().then((list) => { if (!off) setPainted(list); });
    return () => { off = true; };
  }, [hasEvent]);
  useEffect(() => {
    if (!hasEvent || unpainted === '') return;
    let looks = 0;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      looks += 1;
      if (looks >= STICKER_LOOKS) window.clearInterval(timer);
      // a failed read must not take away what is already on the map
      void fetchStickers().then((list) => { if (list.length > 0) setPainted(list); });
    }, STICKER_POLL_MS);
    return () => window.clearInterval(timer);
  }, [hasEvent, unpainted]);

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
    setFinding(false);
    setStory(null);
    setSelected(p.key);
    setMediaIdx(idx);
    g?.endSummon();
    g?.focus(p.key);
    g?.showMedia(p.media[Math.min(idx, p.media.length - 1)]);
    track('wanderwall_place_opened', { place: p.key, photos: p.media.length });
  }, []);
  selectRef.current = select;

  /** Shows a place on the globe from anywhere: the view changes first, then it flies. */
  const flyThere = useCallback((key: string, idx = 0) => {
    setFlight({ key, idx });
    if (viewRef.current !== 'globe') show('globe');
  }, [show]);
  useEffect(() => {
    if (flight === null || view !== 'globe' || !globeReady) return;
    setFlight(null);
    if ('key' in flight) select(flight.key, flight.idx);
    else {
      select(null);
      globeRef.current?.summon(flight);
      say(flight.say, 4200);
    }
  }, [flight, view, globeReady, select, say]);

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

  /* ?at=<placeKey> opens a place (share links); ?photo=<postId> opens on that
     photo, and finds its place by itself when `at` is missing or out of date */
  const atParam = search.get('at');
  const photoParam = search.get('photo');
  const atDone = useRef(false);
  useEffect(() => {
    if ((!atParam && !photoParam) || atDone.current || !globeReady || !loaded) return;
    const at = photoSpot(feed, photoParam, atParam);
    if (at === null) return; // not on the map yet: the next refresh may bring it
    atDone.current = true;
    window.setTimeout(() => select(at.key, at.index), 900);
  }, [atParam, photoParam, globeReady, loaded, feed, select]);

  /* ?story=YYYY-MM-DD opens the trip story on that day; anything else, on the newest */
  const storyParam = search.get('story');
  const storyDone = useRef(false);
  useEffect(() => {
    if (storyParam === null || storyDone.current || !event || !ready) return;
    let off = false;
    void fetchPhotoAi(slug).then((on) => {
      if (off) return;
      storyDone.current = true;
      const day = storyDay(storyParam) ?? days[0]?.day ?? null;
      if (!on.story) say(`${storyProblem('off').title}.`);
      else if (day === null) say('No day has a story here yet.');
      else setStory(day);
    });
    return () => { off = true; };
  }, [storyParam, event, ready, slug, days, say]);
  const openStory = (from: string) => {
    sfx.tap();
    setTour(null);
    setStory(days[0].day);
    track('wanderwall_story', { from, days: days.length });
  };
  const closeStory = () => {
    setStory(null);
    if (storyParam === null) return;
    const next = new URLSearchParams(search);
    next.delete('story');
    setSearch(next, { replace: true });
  };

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

  const pinShot = async (where: PickedPlace, shotId: string): Promise<string | null> => {
    const shot = shots.find((x) => x.id === shotId);
    if (!shot) return 'That photo is no longer on this device.';
    const res = await pinPost(shot, where);
    if (res.ok === false) return PIN_PROBLEM[res.error];
    onPinned(shot, res.pin);
    return null;
  };

  /* replay the trip: oldest place first */
  useEffect(() => {
    if (tour === null || view !== 'globe' || !globeReady) return;
    const keys = feedRef.current.journey;
    if (tour >= keys.length) { setTour(null); select(null); return; }
    select(keys[tour]);
    const t = window.setTimeout(() => setTour((n) => (n === null ? null : n + 1)), 6500);
    return () => window.clearTimeout(t);
  }, [tour, select, view, globeReady]);

  const share = (key: string, city: string, photoId: string | null) => shareLink(
    `/wanderwall/${slug}?at=${encodeURIComponent(key)}${photoId !== null ? `&photo=${encodeURIComponent(photoId)}` : ''}`,
    `${city} on Wanderwall`,
  );
  const shareLink = async (path: string, title: string) => {
    const url = `${window.location.origin}${path}`;
    sfx.tap();
    try {
      if (navigator.share) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); say('Link copied'); }
    } catch { /* the share sheet was closed */ }
  };

  const openGallery = (next: NonNullable<typeof gallery>) => {
    sfx.tap();
    setTour(null);
    setGallery(next);
    const at = new URLSearchParams(window.location.search);
    at.set('g', '1');
    // its own step in the history: the phone's back button closes the photo, not the page
    setSearch(at, { state: { ww: true } });
    track('wanderwall_gallery', { grid: next.grid, photos: (next.only ?? allPhotos).length });
  };
  const galleryStep = search.has('g');
  useEffect(() => {
    if (!galleryStep) { setGallery(null); return; }
    if (gallery !== null) return;
    // a reload, or forward again: the photo it was open on is not known any more
    const at = new URLSearchParams(window.location.search);
    at.delete('g');
    setSearch(at, { replace: true, state: location.state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [galleryStep]);
  const mapName = slug === DEFAULT_MAP_EVENT ? 'Wanderwall' : event?.name ?? 'Wanderwall';
  /** The save sheet is a step in the history too: back closes it, and only it. */
  const openSave = (of: GalleryItem[], picked: GalleryItem[], from: string, name = mapName) => {
    sfx.tap();
    setTour(null);
    setSaving({ of, picked: picked.map((i) => i.media.id), name });
    const at = new URLSearchParams(window.location.search);
    at.set('s', '1');
    setSearch(at, { state: { ww: true } });
    track('wanderwall_save_opened', { from, photos: of.length });
  };
  const saveStep = search.has('s');
  useEffect(() => {
    if (!saveStep) { setSaving(null); return; }
    if (saving !== null) return;
    const at = new URLSearchParams(window.location.search);
    at.delete('s');
    setSearch(at, { replace: true, state: location.state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveStep]);
  const closeSave = useCallback(() => navigate(-1), [navigate]);
  const savedMany = useCallback((count: number) => track('wanderwall_saved', { count }), []);
  const savePhotos = useMemo(() => saveable(saving?.of ?? []), [saving]);
  const saveMagic = useMemo(() => themeMagic(null, event?.accents), [event]);
  /** Closing on a photo leaves the globe on that photo when a place was open;
   *  a gallery opened from a wall, a search or a story goes back to it. */
  const closeGallery = (at: GalleryItem | null) => {
    const only = gallery?.only;
    setGallery(null);
    if (galleryStep) navigate(-1);
    if (only && view !== 'globe') return;
    if (at && selected && at.placeKey === selected && at.media.id !== media?.id) select(at.placeKey, at.indexInPlace);
    else if (at && selected && !only && at.placeKey !== selected) select(at.placeKey, at.indexInPlace);
  };

  /* ── photos and clips from the phone ──────────────────────────────────── */
  /** Posted to the event the camera button leads to, if its host takes uploads. */
  const target = event ? source ?? event.booth ?? slug : null;
  const targetAi = usePhotoAi(target ?? '');
  const [uploads, setUploads] = useState<UploadRules | null>(null);
  useEffect(() => {
    if (target === null) return;
    let off = false;
    setUploads(null);
    void fetchUploadRules(target).then((rules) => { if (!off) setUploads(rules); });
    return () => { off = true; };
  }, [target]);
  const fileInput = useRef<HTMLInputElement>(null);
  /** What is being placed: the photos read so far, how many are still coming, and where they were taken if we know. */
  const [upload, setUpload] = useState<{ picks: Pick[]; coming: number; place: PickedPlace | null; note: string | null } | null>(null);
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  /** Goes up when a batch is let go, so photos still being read are dropped. */
  const uploadRun = useRef(0);
  const uploadPlace = useRef<PickedPlace | null>(null);
  const askForFiles = (from: string, at: PickedPlace | null = null) => {
    sfx.tap();
    uploadPlace.current = at;
    fileInput.current?.click();
    track('wanderwall_upload_opened', { from });
  };
  const uploadStep = search.has('u');
  const letGo = useCallback(() => {
    uploadRun.current += 1;
    uploadRef.current?.picks.forEach((p) => URL.revokeObjectURL(p.thumbUrl));
    uploadRef.current = null;
    setUpload(null);
  }, []);
  useEffect(() => letGo, [letGo]);
  const filesPicked = async (files: File[]) => {
    if (uploads === null || files.length === 0) return;
    const { ok, skipped } = sortPicks(files, uploads);
    letGo();
    if (ok.length === 0) { say(skippedLine(skipped, uploads.maxMb) ?? '', 4200); return; }
    const run = uploadRun.current;
    setTour(null);
    setUpload({ picks: [], coming: ok.length, place: uploadPlace.current, note: null });
    const at = new URLSearchParams(window.location.search);
    at.set('u', '1');
    setSearch(at, { state: { ww: true } });
    // one at a time: thirty full photos opened together would empty a phone's memory
    let read = 0;
    for (const file of ok) {
      const pick = await readPick(file);
      if (uploadRun.current !== run) { if (pick) URL.revokeObjectURL(pick.thumbUrl); return; }
      if (pick) read += 1;
      else skipped.other += 1;
      setUpload((u) => u && { ...u, coming: u.coming - 1, picks: pick ? [...u.picks, pick] : u.picks });
    }
    const line = skippedLine(skipped, uploads.maxMb);
    if (read > 0) setUpload((u) => u && { ...u, note: line });
    else { if (line !== null) say(line, 5200); closeUpload(); }
  };
  const closeUpload = () => {
    letGo();
    if (new URLSearchParams(window.location.search).has('u')) navigate(-1);
  };
  useEffect(() => {
    if (!uploadStep) { if (uploadRef.current) letGo(); return; }
    if (uploadRef.current) return;
    // a reload, or forward again: the files are not known any more
    const at = new URLSearchParams(window.location.search);
    at.delete('u');
    setSearch(at, { replace: true, state: location.state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadStep]);
  const pinUploads = (where: PickedPlace, ids: string[]) => {
    if (upload === null || uploads === null) return;
    const go = upload.picks.filter((p) => ids.includes(p.id));
    const rest = upload.picks.filter((p) => !ids.includes(p.id));
    // so this map knows them as the visitor's own
    if (uploads.target !== slug) rememberSource(slug, uploads.target);
    go.forEach((p) => queueUpload(p, where, uploads.target, targetAi));
    sfx.select();
    track('wanderwall_uploaded', { photos: go.length, clips: go.filter((p) => p.isVideo).length, place: placeKey(where.cc, where.city, where.place) });
    // the queue owns the pictures it was given: letGo must not free them
    uploadRef.current = { ...upload, picks: rest, place: null, note: null };
    setUpload(uploadRef.current);
    if (rest.length === 0) closeUpload();
  };
  const landed = jobs.filter(settled).map((j) => j.postId).join('|');
  useEffect(() => { if (landed !== '' && event) void refresh(); }, [landed, event, refresh]);
  const showUploaded = (postId: string | null, key: string) => {
    pinQueue.clearDone();
    const at = photoSpot(feedRef.current, postId, key);
    if (at !== null) flyThere(at.key, at.index);
  };

  /* the trip postcard: drawn on this device, shared or saved by the guest */
  const postcardRun = useRef(0);
  const makePostcard = () => {
    sfx.tap();
    setPostcard({ status: 'making' });
    const run = ++postcardRun.current;
    const link = `beamwall.app/wanderwall${slug === DEFAULT_MAP_EVENT ? '' : `/${slug}`}`;
    renderPostcard(postcardPlan(feedRef.current, { title: mapName, link }), BEAMY)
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
    const key = openKey ?? stops.find((s) => !s.done && s.place.countryCode === cc)?.key ?? null;
    if (key !== null) openWall(key, 'passport');
  };

  const toggleSound = () => { sfx.setMuted(!muted); setMuted(!muted); if (muted) sfx.tap(); };

  /* Escape closes the top layer */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || saving) return; // the save sheet closes itself
      if (postcard) closePostcard();
      else if (picker) setPicker(null);
      else if (upload) closeUpload();
      else if (finding || story !== null || gallery) return; // these close themselves
      else if (wallKey !== null) back();
      else if (selected && view === 'globe') { setTour(null); select(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // the booth the visitor came from, else the one the map leads with, else its own
  const boothHref = `/e/${source ?? event?.booth ?? slug}/booth`;
  const placeIdx = place ? mediaPlaces.findIndex((p) => p.key === place.key) : -1;
  const prevPlace = placeIdx >= 0 && mediaPlaces.length > 1 ? mediaPlaces[(placeIdx - 1 + mediaPlaces.length) % mediaPlaces.length] : null;
  const nextPlace = placeIdx >= 0 && mediaPlaces.length > 1 ? mediaPlaces[(placeIdx + 1) % mediaPlaces.length] : null;
  const ours = media?.place ? LANDMARKS.find((l) => l.name === media.place) ?? null : null;
  const theirs = media?.place && place ? added.find((a) => a.place.place === media.place && a.place.city === place.city) ?? null : null;
  const landmark = ours ?? theirs;
  const empty = loaded && mediaPlaces.length === 0;
  /** Photos added from a place's own wall were taken there, until the guest says otherwise. */
  const wallPlace: PickedPlace | null = wall === null ? null
    : { lat: wall.place.lat, lng: wall.place.lng, place: '', city: wall.place.city, country: wall.place.country, cc: wall.place.countryCode };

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
      className={`ww${ready ? ' is-ready' : ''} view-${view}${place && view === 'globe' ? ' has-card' : ''}${picker || upload || postcard || finding || story !== null ? ' has-sheet' : ''}`}
      data-brand="2"
    >
      <div className="ww-sky" aria-hidden />
      <canvas
        ref={canvasRef} className="ww-globe" role="img"
        aria-label="A 3D globe showing where each photo was taken. The Places view has the same information."
      />
      <div ref={labelsRef} className="ww-labels" aria-hidden />

      <header className={`ww-top${wall && !pastTitle ? ' is-clear' : ''}`}>
        {wallKey !== null ? (
          <button type="button" className="ww-icon" onClick={back} aria-label="Back" title="Back"><ArrowLeft size={19} /></button>
        ) : (
          <Link className="ww-brand ww-display" to="/" aria-label="Beamwall home">
            <img src="/icon-192.png" alt="" />
            <span>Wanderwall<br /><small>by Beamwall</small></span>
          </Link>
        )}
        {wall && <b className={`ww-top-title ww-display${pastTitle ? ' is-on' : ''}`} aria-hidden>{wall.place.city}</b>}
        <div className="ww-top-right">
          {/* Only while a place card covers the dock and its own Snap button. */}
          <Link className="ww-icon ww-icon-snap" to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap', { from: 'top' }); }} aria-label="Take a photo" title="Take a photo">
            <Camera size={18} />
          </Link>
          {allPhotos.length > 0 && (
            <button type="button" className="ww-icon" onClick={() => { sfx.tap(); setTour(null); setFinding(true); track('wanderwall_search'); }} aria-label="Search the map" title="Search">
              <Search size={18} />
            </button>
          )}
          <button type="button" className="ww-icon" onClick={toggleSound} aria-pressed={!muted} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </header>

      <section className="ww-hero" ref={heroRef} aria-labelledby="wwTitle">
        <p className="ww-eyebrow"><span className="ww-live" aria-hidden />Live{event ? ` · ${event.name}` : ''}</p>
        <h1 id="wwTitle" className="ww-title ww-display">Wander<span className="ww-grad">wall</span></h1>
        <p className="ww-sub">{event?.tagline || 'Every photo, pinned where it happened.'}</p>
        {feed.stats.media > 0 && (
          <p className="ww-facts" aria-live="polite">
            <span><b>{feed.stats.places}</b> {feed.stats.places === 1 ? 'place' : 'places'}</span>
            <span><b>{feed.stats.media}</b> {feed.stats.media === 1 ? 'photo' : 'photos'}</span>
            {feed.stats.km > 0 && <span><b>{feed.stats.km.toLocaleString('en-US')}</b> km</span>}
          </p>
        )}
        {unpinned.length > 0 && (
          <div className="ww-actions">
            <button type="button" className="ww-btn ww-btn-gold" onClick={() => { sfx.tap(); setPicker({ shotId: unpinned[0].id }); }}>
              <MapPin size={17} />Pin {unpinned.length === 1 ? 'your photo' : `${unpinned.length} photos`}
            </button>
          </div>
        )}
      </section>

      {tour !== null && (
        <div className="ww-toast" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          Stop {Math.min(tour + 1, feed.journey.length)} of {feed.journey.length}
          <button type="button" onClick={() => { setTour(null); select(null); }} aria-label="Stop the replay" style={{ border: 0, background: 'none', display: 'grid', minWidth: 44, minHeight: 44, marginBlock: -8, placeItems: 'center' }}><Square size={14} fill="currentColor" /></button>
        </div>
      )}

      {event && loaded && view === 'trip' && (
        <TripMap
          feed={feed} route={event.route} drawn={drawn} covered={gallery !== null || story !== null || finding || postcard !== null}
          onOpenPlace={(key) => openWall(key, 'trip')}
          onOpenPhoto={(of, id) => openGallery({ id, grid: false, only: of })}
          onGlobe={() => { sfx.tap(); show('globe'); if (feed.journey.length > 1) setTour(0); }}
        />
      )}
      {event && loaded && view === 'places' && (wall ? (
        <PlaceWall
          stop={wall} before={stops[wallAt - 1] ?? null} after={stops[wallAt + 1] ?? null} drawn={drawn} boothHref={boothHref}
          onOpen={(of, id) => openGallery({ id, grid: false, only: of })}
          onGo={(key) => { sfx.tap(); show('places', key, { replace: true, state: location.state }); }}
          onGlobe={() => {
            if (wall.done) flyThere(wall.key);
            else { setFlight({ lat: wall.place.lat, lng: wall.place.lng, say: `${wall.place.city}: still ahead. Be the first to pin it!` }); show('globe'); }
          }}
          onShare={() => void shareLink(`/wanderwall/${slug}?view=places&place=${encodeURIComponent(wall.key)}`, `${wall.place.city} on Wanderwall`)}
          onSave={(of) => openSave(of, of, 'place', `${mapName} ${wall.place.city}`)}
          onSnap={() => { sfx.tap(); track('wanderwall_snap', { from: 'wall' }); }}
          onUpload={uploads === null ? null : () => askForFiles('wall', wallPlace)}
          onPastTitle={setPastTitle}
        />
      ) : (
        <PlacesView
          feed={feed} stops={stops} drawn={drawn} still={gallery !== null || story !== null || finding || postcard !== null} boothHref={boothHref}
          onOpen={(key) => openWall(key, 'places')}
          onStory={tellsStories ? () => openStory('places') : null}
          onAllPhotos={() => openGallery({ id: null, grid: true })}
          onSave={() => openSave(allPhotos, [], 'places')}
          onPostcard={makePostcard}
          onSnap={() => { sfx.tap(); track('wanderwall_snap', { from: 'places' }); }}
          passport={stamps.length > 0 && (
            <section aria-labelledby="wwPassport">
              <h2 id="wwPassport" className="ww-h">
                Passport · {stamps.filter((s) => s.stamped).length} of {stamps.length} {stamps.length === 1 ? 'country' : 'countries'}
              </h2>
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
            </section>
          )}
          credits={(
            <p className="ww-page-credits">
              Map data: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0), <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>.
            </p>
          )}
        />
      ))}

      <div className="ww-dock">
        <div className={`ww-bar${empty ? ' is-empty' : ''}${uploads ? ' has-upload' : ''}`}>
          <nav className="ww-tabs ww-glass" aria-label="Ways to look at the map">
            {VIEWS.map(({ id, label, Icon }) => (
              <button
                key={id} type="button" className="ww-tab" aria-current={view === id ? 'page' : undefined}
                onClick={() => { if (view === id && wallKey === null) return; sfx.tap(); show(id); track('wanderwall_view', { view: id }); }}
              >
                <Icon size={17} aria-hidden />{label}
              </button>
            ))}
          </nav>
          <div className="ww-add-photos">
            {uploads && (
              <button type="button" className="ww-btn ww-upload" onClick={() => askForFiles(wallPlace === null ? view : 'wall', wallPlace)} title="Upload photos">
                <ImagePlus size={20} aria-hidden /><span>Upload</span>
              </button>
            )}
            <Link className="ww-btn ww-btn-primary ww-snap" to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap', { view }); }}>
              <Camera size={20} aria-hidden /><span>{empty ? 'Take the first photo' : 'Snap a photo'}</span>
            </Link>
          </div>
        </div>
      </div>

      {place && media && (
        <aside className="ww-card ww-glass" aria-labelledby="wwCardCity">
          <div className="ww-card-head">
            <span className="ww-flag" aria-hidden>{flagEmoji(place.countryCode)}</span>
            <div className="ww-card-where">
              <h2 id="wwCardCity" className="ww-display">{place.city}</h2>
              <p>{[place.country === place.city ? '' : place.country, `${place.media.length} ${place.media.length === 1 ? 'photo' : 'photos'}`].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" className="ww-icon" onClick={() => { setTour(null); select(null); }} aria-label="Close"><X size={18} /></button>
          </div>
          <div className="ww-card-body">
            {media.place && <p className="ww-landmark"><span aria-hidden>{landmark?.emoji ?? '📍'}</span>{media.place}</p>}
            <p className="ww-meta">{[media.credit, agoLabel(media.seenAt), media.mine ? 'yours' : ''].filter(Boolean).join(' · ')}</p>
            {media.description
              ? <p className="ww-caption">“{media.description}”</p>
              : landmark && <p className="ww-blurb">{landmark.blurb}</p>}
            {place.media.length > 1 && (
              <div className="ww-strip" role="list">
                {place.media.map((m, i) => (
                  <button key={m.id} type="button" role="listitem" className={`ww-thumb${m.id === media.id ? ' is-on' : ''}`} onClick={() => showAt(i)} aria-label={`Photo ${i + 1}${m.place ? `, ${m.place}` : ''}`}>
                    <MapPhoto media={m} width={160} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="ww-card-actions">
            <button type="button" className="ww-btn ww-btn-primary ww-btn-sm" onClick={() => openGallery({ id: media.id, grid: false })}>
              <Maximize2 size={16} />{media.kind === 'video' ? 'Watch' : 'Open'}
            </button>
            {place.media.length > 1 && (
              <button type="button" className="ww-btn ww-btn-sm" onClick={() => openWall(place.key, 'card')}><Images size={16} />All {place.media.length}</button>
            )}
            <button type="button" className="ww-icon" onClick={() => void share(place.key, place.city, media.id)} aria-label="Share this photo" title="Share"><Share2 size={17} /></button>
            {media.mine && (
              <button type="button" className="ww-icon" onClick={() => { sfx.tap(); setPicker({ shotId: media.id }); }} aria-label="Move this photo to another place" title="Move"><MapPin size={17} /></button>
            )}
          </div>
          {prevPlace && nextPlace && tour === null && (
            <div className="ww-card-nav">
              <button type="button" onClick={() => select(prevPlace.key)}><ChevronLeft size={15} /><span>{prevPlace.city}</span></button>
              <button type="button" onClick={() => select(nextPlace.key)}><span>{nextPlace.city}</span><ChevronRight size={15} /></button>
            </div>
          )}
        </aside>
      )}

      {picker && shots.length > 0 && (
        <PlacePicker eventSlug={slug} shots={shots} initialShotId={picker.shotId} hint={picker.hint ?? null} confirmLabel="Pin it" busyLabel="Pinning…" onClose={() => setPicker(null)} onConfirm={pinShot} />
      )}

      {uploads && (
        <input
          ref={fileInput} type="file" multiple hidden accept={uploads.video ? 'image/*,video/*' : 'image/*'} aria-label="Photos to upload"
          onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void filesPicked(files); }}
        />
      )}
      {upload && upload.picks.length > 0 && (
        <PlacePicker
          eventSlug={slug} shots={upload.picks.map((p) => ({ id: p.id, imageUrl: p.thumbUrl, isVideo: p.isVideo }))}
          initialShotId={null} hint={null} initialPlace={upload.place} confirmLabel="Pin it" busyLabel="Pinning…"
          onClose={closeUpload} onConfirm={async () => null} many={{ coming: upload.coming, note: upload.note, onPin: pinUploads }}
        />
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

      {finding && allPhotos.length > 0 && (
        <MapSearch
          items={allPhotos} things={photoAi.search} startQuery={lastFind.current} covered={gallery !== null}
          onQuery={(q) => { lastFind.current = q; }}
          onOpen={(found, id) => { openGallery({ id, grid: false, only: found }); track('wanderwall_search_opened', { found: found.length }); }}
          onFly={(key) => { setFinding(false); flyThere(key); }}
          onClose={() => setFinding(false)}
        />
      )}

      {story !== null && tellsStories && (
        <TripStory
          slug={slug} days={days} startDay={story} items={allPhotos} dayItems={dayItems} boothHref={boothHref} covered={gallery !== null}
          onFly={(to) => { closeStory(); flyThere(to.placeKey, to.indexInPlace); }}
          onOpenPhoto={(list, id) => openGallery({ id, grid: false, only: list })}
          onShare={(day, title) => { track('wanderwall_story_shared'); void shareLink(storyPath(slug, DEFAULT_MAP_EVENT, day), title); }}
          onClose={closeStory}
        />
      )}

      {gallery && allPhotos.length > 0 && (
        <Gallery
          items={gallery.only ?? allPhotos} startId={gallery.id} startGrid={gallery.grid} covered={saving !== null} filePrefix={mapName}
          onClose={closeGallery}
          onShowOnMap={(at) => { setGallery(null); setStory(null); setFinding(false); show('globe'); flyThere(at.placeKey, at.indexInPlace); }}
          onShare={(at) => void share(at.placeKey, at.city, at.media.id)}
          onSave={(of, picked) => openSave(of, picked, 'gallery')}
          onKept={(at) => track('wanderwall_photo_saved', { kind: at.media.kind })}
        />
      )}
      {/* outside .ww, whose element resets would undo the sheet's own styles */}
      {saving && createPortal(
        <div data-platform className="relative z-[80]">
          <Suspense fallback={null}>
            <SaveSheet
              posts={savePhotos} mineIds={mine} preselect={saving.picked} viewportWidth={window.innerWidth} onClose={closeSave}
              magic={saveMagic} filePrefix={saving.name} shareTitle={mapName} from="map" archive="photos" onSaved={savedMany}
              picture={(p) => <SaveTile url={p.image_url} />}
            />
          </Suspense>
        </div>,
        document.body,
      )}

      {createPortal(
        <div data-platform data-surface="night" className="ww-tray pointer-events-none fixed inset-x-0 z-[60] flex justify-center" style={{ top: 'calc(74px + env(safe-area-inset-top, 0px))' }}>
          <PinTray
            eventId={target ?? slug} mapWall={slug} wallHref={boothHref} busyLine="You can keep looking around"
            visible={gallery === null && saving === null && picker === null && upload === null && story === null && !finding && postcard === null}
            onOpen={(job) => showUploaded(job.postId, job.placeKey)}
          />
        </div>,
        document.body,
      )}

      {bubble && <div className="ww-bubble" role="status" style={{ transform: `translate(${Math.round(bubble.x)}px, ${Math.round(bubble.y)}px)` }}>{bubble.text}</div>}
      {toast && tour === null && <div className="ww-toast" role="status" aria-live="polite">{toast}</div>}
      {noWebgl && view === 'globe' && (
        <div className="ww-no3d">
          <p className="ww-note">This browser cannot draw the 3D globe. Everything is on the trip map too.</p>
          <button type="button" className="ww-btn" onClick={() => show('trip')}><MapIcon size={17} />Open the trip map</button>
        </div>
      )}

      <p className="ww-credits">
        Map data: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a>, <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      </p>

      <div className="ww-loader" aria-hidden={ready}>
        <img src={BEAMY} alt="" />
        <p>Spinning up the world…</p>
      </div>
    </div>
  );
}
