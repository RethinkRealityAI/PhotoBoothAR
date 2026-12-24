/**
 * The trip story: each day on the map as a page of a travel journal, with that
 * day's own photos. The words come from the photo-ai function (written once per
 * day, then kept); while a new page is being written Beamy writes it in front
 * of you. What to show is ./storyView (tested).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ChevronDown, ChevronLeft, ChevronRight, MapPin, Share2, X } from 'lucide-react';
import { transformedUrl } from '../lib/mediaUrl';
import { fetchTripStory, type PhotoAiResult } from '../lib/photoAi/client';
import type { TripStory as Story } from '../lib/photoAi/spec';
import { dayLabel, type TripDay } from '../lib/photoAi/tripDays';
import { track } from '../lib/telemetry';
import { useDialog } from '../lib/useDialog';
import type { GalleryItem } from './gallery';
import { DEFAULT_RATIO, dayParts, photoRows, placeList, storyProblem, storyStops } from './storyView';
import MapPhoto from './MapPhoto';
import { sfx } from './globe/sfx';

const BEAMY = '/mascot/beamy-greet.webp';
/** A saved page answers well inside this: only a page being written shows Beamy at work. */
const WRITING_AFTER_MS = 450;

/** Photos in rows, each at its own proportions. */
function StoryPhotos({ photos, onOpen, label }: { photos: readonly GalleryItem[]; onOpen: (id: string) => void; label: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [learned, setLearned] = useState<Record<string, number>>({});
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const read = () => setWidth(Math.floor(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const known = (i: GalleryItem) => (i.media.width !== null && i.media.height !== null && i.media.width > 0 && i.media.height > 0 ? i.media.width / i.media.height : null);
  const ratios = photos.map((p) => known(p) ?? learned[p.media.id] ?? DEFAULT_RATIO);
  const wide = width >= 520;
  const rows = photoRows(ratios, width, { gap: 8, target: wide ? 290 : 235, maxHeight: wide ? 440 : 470 });
  return (
    <div ref={boxRef} className="ww-story-photos">
      {rows.map((r) => (
        <div key={photos[r.at[0]].media.id} className="ww-story-row" style={{ width: r.width }}>
          {r.at.map((n) => {
            const p = photos[n];
            return (
              <button
                key={p.media.id} type="button" className="ww-story-photo"
                style={{ flexGrow: ratios[n], aspectRatio: ratios[n] }}
                onClick={() => onOpen(p.media.id)}
                aria-label={`Open photo ${n + 1} of ${photos.length}, ${label}${p.media.credit ? `, by ${p.media.credit}` : ''}`}
              >
                <MapPhoto
                  media={p.media} width={720}
                  onRatio={known(p) === null ? (ratio) => setLearned((l) => (l[p.media.id] === ratio ? l : { ...l, [p.media.id]: ratio })) : undefined}
                />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Three lines of handwriting, drawn on the paper below. */
const INK = [
  'M10 22c5-12 9-10 8-1s6 6 9-2 7-6 6 1 6 5 10-1 5-8 8-1 7 3 11-2 6-5 8 1 8 3 12-1 5-6 9 0 6 4 11-2 7-5 9 1 8 3 13-2 5-4 9 0 7 3 12-1 6-4 9 0 7 3 13-2',
  'M10 48c4-9 9-8 9 0s7 5 10-2 6-6 8 1 7 4 11-2 6-5 9 1 7 3 10-2 6-5 10 1 7 3 12-2 6-4 8 1 9 3 13-2 6-4 9 1 7 2 12-2 6-3 10 1 8 1 12-1',
  'M10 74c5-10 9-9 8 0s7 5 10-2 7-5 8 1 7 4 10-2 6-5 10 1 6 3 11-2 6-4 9 1 7 2 11-2 6-3 9 1',
];

/** Beamy writing the page: the day's own photos, a sheet of paper and a pencil that does not stop. */
function Writing({ day, photos }: { day: TripDay; photos: readonly GalleryItem[] }) {
  const lines = [
    day.photos > 0 ? `Looking through ${day.photos} photos` : 'Looking through the photos',
    ...day.places.slice(0, 3).map((p) => `Back to ${p}`),
    'Finding the right words',
    'Almost there',
  ];
  const [at, setAt] = useState(0);
  const last = lines.length - 1;
  useEffect(() => {
    const t = window.setInterval(() => setAt((n) => Math.min(n + 1, last)), 1500);
    return () => window.clearInterval(t);
  }, [last]);
  return (
    <div className="ww-writing" role="status">
      <div className="ww-writing-desk" aria-hidden>
        {photos.slice(0, 3).map((p, i) => <span key={p.media.id} className={`ww-writing-pic is-${i}`}><MapPhoto media={p.media} width={240} /></span>)}
        <img className="ww-writing-beamy" src={BEAMY} alt="" />
        <div className="ww-writing-page">
          <svg viewBox="0 0 200 92" width="200" height="92" fill="none">
            {INK.map((d, i) => <path key={d} style={{ animationName: `ww-ink-${i}` }} pathLength={1} d={d} />)}
          </svg>
          {/* one pencil a line: each runs along the very path being drawn */}
          {INK.map((d, i) => (
            <span key={d} className="ww-writing-pencil" style={{ offsetPath: `path("${d}")`, animationName: `ww-pencil-${i}` }}>
              <svg viewBox="0 0 40 40" width="38" height="38"><path d="M3 37l3-10L28 5l7 7-22 22z" fill="#ffc56b" /><path d="M28 5l3-3q2-1 4 1l2 2q2 2 1 4l-3 3z" fill="#ff8fc8" /><path d="M3 37l3-10 7 7z" fill="#fff3dc" /><path d="M3 37l1.4-4.6 3.2 3.2z" fill="#1a1740" /></svg>
            </span>
          ))}
        </div>
      </div>
      <p key={at} className="ww-writing-line">{lines[at]}</p>
    </div>
  );
}

export default function TripStory({ slug, days, startDay, items, boothHref, covered, dayItems, onFly, onOpenPhoto, onShare, onClose }: {
  slug: string;
  /** Newest first, at least one. */
  days: readonly TripDay[];
  startDay: string;
  /** Every photo on the map: a story only shows what is still among them. */
  items: readonly GalleryItem[];
  boothHref: string;
  /** The gallery is open on top: it has the keyboard. */
  covered: boolean;
  /** A day's own photos, oldest first. */
  dayItems: (day: string) => GalleryItem[];
  onFly: (to: GalleryItem) => void;
  onOpenPhoto: (list: GalleryItem[], id: string) => void;
  onShare: (day: string, title: string) => void;
  onClose: () => void;
}) {
  const closeNow = useRef(onClose);
  closeNow.current = onClose;
  const close = useCallback(() => closeNow.current(), []);
  const { panelRef, dialogProps } = useDialog<HTMLElement>(close, 'Trip story', !covered);
  const scrollRef = useRef<HTMLDivElement>(null);
  // the title, not the first button: a page opened from a link would show its focus ring
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  const [day, setDay] = useState(startDay);
  const [daysOpen, setDaysOpen] = useState(false);
  const [pages, setPages] = useState<Record<string, PhotoAiResult<Story>>>({});
  const [slow, setSlow] = useState(false);

  const index = Math.max(0, days.findIndex((d) => d.day === day));
  const today = days[index];
  const later = days[index - 1];
  const earlier = days[index + 1];
  const page = pages[day];
  const photosOfDay = useMemo(() => dayItems(day), [dayItems, day]);

  /* one page at a time; a page that was read stays read */
  const asked = useRef(new Set<string>());
  const ask = useCallback((which: string) => {
    if (asked.current.has(which)) return;
    asked.current.add(which);
    void fetchTripStory(slug, which).then((res) => {
      if (res.ok === false) asked.current.delete(which);
      setPages((p) => ({ ...p, [which]: res }));
      track('wanderwall_story_page', { ok: res.ok, error: res.ok === false ? res.error : null });
    });
  }, [slug]);
  useEffect(() => {
    ask(day);
    setSlow(false);
    const t = window.setTimeout(() => setSlow(true), WRITING_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [day, ask]);
  const again = () => {
    sfx.tap();
    setPages(({ [day]: _gone, ...rest }) => rest);
    ask(day);
  };

  const go = (to: TripDay | undefined) => {
    if (!to || to.day === day) return;
    sfx.tap();
    setDaysOpen(false);
    setDay(to.day);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  };
  /* swipe sideways to turn the page: earlier days lie to the left, like the arrows */
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => { touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; };
  const onTouchEnd = (e: TouchEvent) => {
    const from = touch.current;
    touch.current = null;
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.x;
    const dy = e.changedTouches[0].clientY - from.y;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 2) go(dx < 0 ? later : earlier);
  };

  const story = page?.ok === true ? page.value : null;
  const problem = page?.ok === false ? storyProblem(page.error) : null;
  const stops = useMemo(() => (story ? storyStops(story, items) : []), [story, items]);
  const date = dayParts(day);
  const cover = (stops.flatMap((s) => s.photos)[0] ?? photosOfDay[0] ?? null);
  const glow = cover && cover.media.kind === 'image' ? transformedUrl(cover.media.url, { width: 64, resize: 'contain' }) ?? cover.media.url : null;
  const inStory = stops.flatMap((s) => s.photos);
  const several = days.length > 1;

  const dayButton = (d: TripDay, cls: string) => (
    <button key={d.day} type="button" className={`${cls}${d.day === day ? ' is-on' : ''}`} aria-pressed={d.day === day} onClick={() => go(d)}>
      <b>{dayLabel(d.day)}</b>{d.places.length > 0 && <small>{placeList(d.places, 2)}</small>}
    </button>
  );

  return (
    <>
      <div className="ww-scrim" onClick={close} />
      <section ref={panelRef} {...dialogProps} className={`ww-sheet ww-glass is-story${several ? ' has-days' : ''}`}>
        {glow !== null && <img key={glow} className="ww-story-glow" src={glow} alt="" aria-hidden onError={(e) => { e.currentTarget.hidden = true; }} />}
        <div className="ww-sheet-head">
          <h2 ref={titleRef} tabIndex={-1} className="ww-display">Trip story</h2>
          <button type="button" className="ww-icon" onClick={() => onShare(day, story?.title ?? `Trip story, ${dayLabel(day)}`)} aria-label="Share this day" title="Share"><Share2 size={18} /></button>
          <button type="button" className="ww-icon" onClick={close} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="ww-story">
          {several && (
            <nav className="ww-story-days" aria-label="Days">
              <div className="ww-story-turn">
                <button type="button" className="ww-icon" disabled={!earlier} onClick={() => go(earlier)} aria-label="Earlier day"><ChevronLeft size={20} /></button>
                <button type="button" className="ww-story-now" aria-expanded={daysOpen} onClick={() => { sfx.tap(); setDaysOpen((o) => !o); }}>
                  <b>{dayLabel(day)}</b><ChevronDown size={16} aria-hidden />
                </button>
                <button type="button" className="ww-icon" disabled={!later} onClick={() => go(later)} aria-label="Later day"><ChevronRight size={20} /></button>
              </div>
              {daysOpen && <div className="ww-chips ww-story-pick">{days.map((d) => dayButton(d, 'ww-chip'))}</div>}
              <div className="ww-story-rail">{days.map((d) => dayButton(d, 'ww-story-tab'))}</div>
            </nav>
          )}
          <div ref={scrollRef} className="ww-story-scroll" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <article key={day} className="ww-story-page" aria-busy={page === undefined}>
              <p className="ww-story-date"><b className="ww-display">{date.date}</b><span>{date.weekday}<br />{date.month}</span></p>

              {story && (
                <div key="told" className="ww-story-told">
                  <h3 className="ww-story-title ww-display">{story.title}</h3>
                  {story.body.intro !== '' && <p className="ww-story-intro">{story.body.intro}</p>}
                  <ol className="ww-story-stops">
                    {stops.map((s, i) => (
                      <li key={`${s.place}${i}`} className={`ww-story-stop${s.photos.length === 0 ? ' is-bare' : s.photos.length <= 2 ? ' is-side' : ''}`}>
                        <div className="ww-story-words">
                          {s.flyTo ? (
                            <button type="button" className="ww-story-place ww-display" onClick={() => onFly(s.flyTo as GalleryItem)} aria-label={`${s.place}, show on the globe`}>
                              {s.place.slice(0, s.place.lastIndexOf(' ') + 1)}
                              {/* the pin stays on the line of the last word */}
                              <span className="ww-story-last">{s.place.slice(s.place.lastIndexOf(' ') + 1)}<i aria-hidden><MapPin size={15} /></i></span>
                            </button>
                          ) : <h4 className="ww-story-place ww-display">{s.place}</h4>}
                          <p>{s.text}</p>
                        </div>
                        {s.photos.length > 0 && <StoryPhotos photos={s.photos} label={s.place} onOpen={(id) => { sfx.select(); onOpenPhoto(inStory, id); }} />}
                      </li>
                    ))}
                  </ol>
                  {story.body.closing !== '' && <p className="ww-story-closing">{story.body.closing}</p>}
                </div>
              )}

              {problem && (
                <div key="problem" className="ww-story-told">
                  <h3 className="ww-story-title ww-display">{problem.title}</h3>
                  <p className="ww-story-intro">{problem.body}{photosOfDay.length > 0 ? ' Here is the day in pictures.' : ''}</p>
                  {(problem.retry || problem.snap) && (
                    <div className="ww-story-do">
                      {problem.retry && <button type="button" className="ww-btn ww-btn-primary" onClick={again}>Try again</button>}
                      {problem.snap && <Link className="ww-btn ww-btn-primary" to={boothHref} onClick={() => { sfx.tap(); track('wanderwall_snap', { from: 'story' }); }}><Camera size={18} />Snap a photo</Link>}
                    </div>
                  )}
                  {photosOfDay.length > 0 && <StoryPhotos photos={photosOfDay} label={dayLabel(day)} onOpen={(id) => { sfx.select(); onOpenPhoto(photosOfDay, id); }} />}
                </div>
              )}

              {page === undefined && slow && <Writing day={today} photos={photosOfDay} />}
            </article>
            {page !== undefined && (earlier || later) && (
              <div className="ww-story-more">
                {earlier && <button type="button" className="ww-place" onClick={() => go(earlier)}><ChevronLeft size={18} aria-hidden /><span><small>Earlier</small><b>{dayLabel(earlier.day)}</b><small>{placeList(earlier.places)}</small></span></button>}
                {later && <button type="button" className="ww-place is-later" onClick={() => go(later)}><span><small>Later</small><b>{dayLabel(later.day)}</b><small>{placeList(later.places)}</small></span><ChevronRight size={18} aria-hidden /></button>}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
