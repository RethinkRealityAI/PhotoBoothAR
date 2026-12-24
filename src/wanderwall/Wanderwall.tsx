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
  BookOpen, Camera, ChevronLeft, ChevronRight, Download, Images, List, MapPin, Maximize2, Play, Route, Search, Share2, Sparkles, Square, Volume2, VolumeX, X,
} from 'lucide-react';
import { track } from '../lib/telemetry';
import { mapHref } from '../lib/guestFlow';
import { transformedUrl } from '../lib/mediaUrl';
import { fetchPhotoAi, usePhotoAi } from '../lib/photoAi/client';
import { dayLabel, localDay } from '../lib/photoAi/tripDays';
import { LANDMARKS } from './landmarkData';
import {
  agoLabel, buildFeed, flagEmoji, passportStamps, photoSpot, placeKey, placeTag, stampDate,
  type FeedMedia, type FeedPlace, type MapFeed, type MapPin as Pin, type MapPost, type PickedPlace,
} from './geo';
import {
  DEFAULT_MAP_EVENT, fetchAddedPlaces, fetchMapEvent, fetchMapRows, myShots, nudgeModel, PIN_PROBLEM, pinPost, rememberSource, sourceSlug, subscribeMapPins, visitSource,
  type MapEvent, type MyShot,
} from './mapData';
import type { FoundPlace } from './placeFinder';
import PlacePicker from './PlacePicker';
import Gallery from './Gallery';
import { galleryItems, type GalleryItem } from './gallery';
import MapPhoto from './MapPhoto';
import MapSearch from './MapSearch';
import TripStory from './TripStory';
import { placeList, storyDay, storyDays, storyPath, storyProblem, storyShots } from './storyView';
import { postcardPlan, renderPostcard } from './postcard';
import type { Globe } from './globe/globe';
import { sfx } from './globe/sfx';
import './wanderwall.css';
import './photoAi.css';

const BEAMY = '/mascot/beamy-greet.webp';
const POLL_MS = 45_000;

const BEAMY_LINES = [
  'Tap a glowing pin to fly there!',
  'I have walked this whole planet. Twice.',
  'Snap a photo and I will beam it down.',
  'Where to next?',
  'Every pin is a real moment.',
];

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
  /** The full-screen gallery: which photo it opens on, whether as a grid, and
   *  the photos to swipe through when they are not all of them (a search, a story). */
  const [gallery, setGallery] = useState<{ id: string | null; grid: boolean; only?: GalleryItem[] } | null>(null);
  const [finding, setFinding] = useState(false);
  const lastFind = useRef('');
  /** The day the trip story is open on. */
  const [story, setStory] = useState<string | null>(null);
  const [added, setAdded] = useState<FoundPlace[]>([]);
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
  /** The sights photographed in the open city, each leading to its first photo. */
  const sights = useMemo(() => {
    const seen = new Map<string, { name: string; first: number; count: number }>();
    place?.media.forEach((m, i) => {
      if (!m.place) return;
      const s = seen.get(m.place);
      if (s) s.count += 1;
      else seen.set(m.place, { name: m.place, first: i, count: 1 });
    });
    return [...seen.values()];
  }, [place]);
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
    if (storyParam === null || storyDone.current || !event || !loaded || !globeReady) return;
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
  }, [storyParam, event, loaded, globeReady, slug, days, say]);
  const openStory = (from: string) => {
    sfx.tap();
    setTour(null);
    setListOpen(false);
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
    if (tour === null) return;
    const keys = feedRef.current.journey;
    if (tour >= keys.length) { setTour(null); select(null); return; }
    select(keys[tour]);
    const t = window.setTimeout(() => setTour((n) => (n === null ? null : n + 1)), 6500);
    return () => window.clearTimeout(t);
  }, [tour, select]);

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

  const openGallery = (id: string | null, grid: boolean) => {
    sfx.tap();
    setTour(null);
    setListOpen(false);
    setGallery({ id, grid });
    track('wanderwall_gallery', { grid, photos: allPhotos.length });
  };
  /** Closing on a photo leaves the globe on that photo when a place was open;
   *  a gallery opened from a search or a story goes back to it. */
  const closeGallery = (at: GalleryItem | null) => {
    setGallery(null);
    if (gallery?.only) return;
    if (at && selected && at.media.id !== media?.id) select(at.placeKey, at.indexInPlace);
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
      if (postcard) closePostcard();
      else if (picker) setPicker(null);
      else if (listOpen) setListOpen(false);
      else if (selected) { setTour(null); select(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [postcard, closePostcard, picker, listOpen, selected, select]);

  // the booth the visitor came from, else the one the map leads with, else its own
  const boothHref = `/e/${source ?? event?.booth ?? slug}/booth`;
  const placeIdx = place ? mediaPlaces.findIndex((p) => p.key === place.key) : -1;
  const prevPlace = placeIdx >= 0 && mediaPlaces.length > 1 ? mediaPlaces[(placeIdx - 1 + mediaPlaces.length) % mediaPlaces.length] : null;
  const nextPlace = placeIdx >= 0 && mediaPlaces.length > 1 ? mediaPlaces[(placeIdx + 1) % mediaPlaces.length] : null;
  const ours = media?.place ? LANDMARKS.find((l) => l.name === media.place) ?? null : null;
  const theirs = media?.place && place ? added.find((a) => a.place.place === media.place && a.place.city === place.city) ?? null : null;
  const landmark = ours ?? theirs;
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
      className={`ww${ready ? ' is-ready' : ''}${place ? ' has-card' : ''}${picker || listOpen || postcard || finding || story !== null ? ' has-sheet' : ''}`}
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
          {allPhotos.length > 0 && (
            <button type="button" className="ww-icon" onClick={() => { sfx.tap(); setTour(null); setFinding(true); track('wanderwall_search'); }} aria-label="Search the map" title="Search">
              <Search size={18} />
            </button>
          )}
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
        <div className={`ww-actions${tellsStories ? ' has-story' : ''}`}>
          {unpinned.length > 0 && (
            <button type="button" className="ww-btn ww-btn-gold" onClick={() => { sfx.tap(); setPicker({ shotId: unpinned[0].id }); }}>
              <MapPin size={17} />Pin {unpinned.length === 1 ? 'your photo' : `${unpinned.length} photos`}
            </button>
          )}
          {tellsStories && (
            <button type="button" className="ww-btn" onClick={() => openStory('hero')}>
              <BookOpen size={17} />Trip story
            </button>
          )}
          {allPhotos.length > 0 && (
            <button type="button" className="ww-btn" onClick={() => openGallery(null, true)}>
              <Images size={17} />All photos
            </button>
          )}
          {feed.journey.length > 1 && (
            <button type="button" className="ww-btn ww-replay" onClick={() => { sfx.tap(); setTour(0); }}>
              <Route size={17} />Replay the trip
            </button>
          )}
          {feed.stats.media > 0 && (
            <button type="button" className="ww-btn ww-hero-extra" onClick={makePostcard}>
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
            {sights.length > 1 && (
              <div className="ww-chips ww-sights" role="group" aria-label={`Places in ${place.city}`}>
                {sights.map((s) => (
                  <button key={s.name} type="button" className={`ww-chip${media.place === s.name ? ' is-on' : ''}`} aria-pressed={media.place === s.name} onClick={() => showAt(s.first)}>
                    {s.name}{s.count > 1 && <small> {s.count}</small>}
                  </button>
                ))}
              </div>
            )}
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
              <button type="button" className="ww-btn ww-btn-primary ww-btn-sm" onClick={() => openGallery(media.id, false)}>
                <Maximize2 size={16} />{media.kind === 'video' ? 'Watch' : 'Open'}
              </button>
              <button type="button" className="ww-btn ww-btn-sm" onClick={() => void share(place.key, place.city, media.id)}><Share2 size={16} />Share</button>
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
                {tellsStories && (
                  <button type="button" className="ww-story-entry" onClick={() => openStory('places')}>
                    <span className="ww-story-fan" aria-hidden>{dayItems(days[0].day).slice(0, 3).map((i) => <span key={i.media.id}><MapPhoto media={i.media} width={160} /></span>)}</span>
                    <span><b className="ww-display">Trip story</b><small>{dayLabel(days[0].day)}: {placeList(days[0].places, 2)}</small></span>
                    <ChevronRight size={18} aria-hidden />
                  </button>
                )}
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
                {tellsStories && feed.journey.length > 1 && (
                  <button type="button" className="ww-btn ww-replay-row" onClick={() => { sfx.tap(); setListOpen(false); setTour(0); }}>
                    <Route size={17} />Replay the trip
                  </button>
                )}
                <button type="button" className="ww-btn" style={{ width: '100%', marginTop: 10 }} onClick={makePostcard}>
                  <Sparkles size={17} />Make a trip postcard
                </button>
                </>
              )}
              {noWebgl && <p className="ww-note" style={{ marginTop: 14 }}>This browser cannot draw the 3D globe, but every place is in this list.</p>}
              <p className="ww-note" style={{ marginTop: 18, fontSize: 11 }}>
                Map data: <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>GeoNames</a> (CC BY 4.0), <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>Natural Earth</a>, <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'underline' }}>© OpenStreetMap contributors</a>.
              </p>
            </div>
          </section>
        </>
      )}

      {picker && shots.length > 0 && (
        <PlacePicker eventSlug={slug} shots={shots} initialShotId={picker.shotId} hint={picker.hint ?? null} confirmLabel="Pin it" busyLabel="Pinning…" onClose={() => setPicker(null)} onConfirm={pinShot} />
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
          onOpen={(found, id) => { setGallery({ id, grid: false, only: found }); track('wanderwall_search_opened', { found: found.length }); }}
          onFly={(key) => select(key)}
          onClose={() => setFinding(false)}
        />
      )}

      {story !== null && tellsStories && (
        <TripStory
          slug={slug} days={days} startDay={story} items={allPhotos} dayItems={dayItems} boothHref={boothHref} covered={gallery !== null}
          onFly={(to) => { closeStory(); select(to.placeKey, to.indexInPlace); }}
          onOpenPhoto={(list, id) => setGallery({ id, grid: false, only: list })}
          onShare={(day, title) => { track('wanderwall_story_shared'); void shareLink(storyPath(slug, DEFAULT_MAP_EVENT, day), title); }}
          onClose={closeStory}
        />
      )}

      {gallery && allPhotos.length > 0 && (
        <Gallery
          items={gallery.only ?? allPhotos} startId={gallery.id} startGrid={gallery.grid}
          onClose={closeGallery}
          onShowOnMap={(at) => { setGallery(null); if (story !== null) closeStory(); select(at.placeKey, at.indexInPlace); }}
          onShare={(at) => void share(at.placeKey, at.city, at.media.id)}
        />
      )}

      {bubble && <div className="ww-bubble" role="status" style={{ transform: `translate(${Math.round(bubble.x)}px, ${Math.round(bubble.y)}px)` }}>{bubble.text}</div>}
      {toast && tour === null && <div className="ww-toast" role="status" aria-live="polite">{toast}</div>}
      {noWebgl && !listOpen && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 8, pointerEvents: 'none' }}>
          <button type="button" className="ww-btn" style={{ pointerEvents: 'auto' }} onClick={() => setListOpen(true)}><List size={17} />See every place</button>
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
