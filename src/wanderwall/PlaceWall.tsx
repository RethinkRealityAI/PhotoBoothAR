/** One destination's own wall: its sticker over its newest photo, its sights as
 *  round pictures, and every photo at its own proportions. A photo opens full
 *  screen and swipes to the next. Adding photos is the bar at the bottom. */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ChevronLeft, ChevronRight, Download, Ellipsis, Globe2, ImagePlus, Share2 } from 'lucide-react';
import { flagEmoji } from './geo';
import { galleryItems, type GalleryItem } from './gallery';
import MapPhoto from './MapPhoto';
import PhotoRows from './PhotoRows';
import StopSticker from './StopSticker';
import { stayLabel, type TripStop } from './tripMap';

/** Round sights in the one row a phone has room for, "All" included. */
const ONE_ROW = 6;

export default function PlaceWall({ stop, before, after, drawn, boothHref, onOpen, onGo, onGlobe, onShare, onSave, onSnap, onUpload, onPastTitle }: {
  stop: TripStop;
  before: TripStop | null;
  after: TripStop | null;
  drawn: (key: string) => string | null;
  boothHref: string;
  onOpen: (of: GalleryItem[], id: string) => void;
  onGo: (key: string) => void;
  onGlobe: () => void;
  onShare: () => void;
  /** Save these photos (the sight on show, or the whole place). */
  onSave: (of: GalleryItem[]) => void;
  onSnap: () => void;
  /** Add photos from the phone, taken here. Null = this event takes none. */
  onUpload: (() => void) | null;
  /** The city's name went under the top bar (true) or is on the page (false). */
  onPastTitle: (past: boolean) => void;
}) {
  const { place } = stop;
  const [sight, setSight] = useState<string | null>(null);
  const items = useMemo(() => galleryItems([place]), [place]);
  const sights = useMemo(() => {
    const at = new Map<string, GalleryItem[]>();
    for (const i of items) if (i.media.place) at.set(i.media.place, [...(at.get(i.media.place) ?? []), i]);
    return [...at]
      .map(([name, of]) => ({ name, count: of.length, face: (of.find((i) => i.media.kind === 'image') ?? of[0]).media }))
      .sort((a, b) => b.count - a.count);
  }, [items]);
  const [allSights, setAllSights] = useState(false);
  const folded = sights.length + 1 > ONE_ROW && !allSights;
  const cover = items.find((i) => i.media.kind === 'image')?.media ?? null;
  const shown = sight === null ? items : items.filter((i) => i.media.place === sight);
  const top = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    setSight(null);
    setAllSights(false);
    page.current?.scrollTo({ top: 0 });
    top.current?.focus({ preventScroll: true });
  }, [stop.key]);
  useEffect(() => {
    const [title, root] = [top.current, page.current];
    if (!title || !root) return;
    // the top bar covers the page's first 64 px
    const io = new IntersectionObserver(([e]) => onPastTitle(!e.isIntersecting), { root, rootMargin: '-64px 0px 0px' });
    io.observe(title);
    return () => { io.disconnect(); onPastTitle(false); };
  }, [stop.key, onPastTitle]);

  return (
    <main ref={page} className="ww-page is-wall" aria-labelledby="wwWallTitle">
      {cover && <div key={stop.key} className="ww-wall-cover" aria-hidden><MapPhoto media={cover} width={240} /></div>}
      <div className="ww-page-in">
        <header className="ww-wall-head">
          <div className="ww-wall-words">
            <p>{[`Stop ${stop.n}`, `${flagEmoji(place.countryCode)} ${place.country === place.city ? '' : place.country}`.trim()].filter(Boolean).join(' · ')}</p>
            <h1 id="wwWallTitle" ref={top} tabIndex={-1} className="ww-display">{place.city}</h1>
            <p>{stop.done
              ? [`${items.length} ${items.length === 1 ? 'photo' : 'photos'}`, stayLabel(place.firstSeen, place.lastSeen, place.lng)].filter(Boolean).join(' · ')
              : 'Still ahead'}</p>
          </div>
          <span key={stop.key} className="ww-wall-art" aria-hidden><StopSticker place={place} drawn={drawn(stop.key)} /></span>
          <div className="ww-wall-do ww-glass">
            <button type="button" onClick={onGlobe}><Globe2 size={18} aria-hidden />On the globe</button>
            {stop.done && <button type="button" onClick={() => onSave(shown)} aria-label={sight === null ? 'Save photos' : `Save the photos of ${sight}`}><Download size={18} aria-hidden />Save {sight === null ? 'all' : shown.length}</button>}
            {stop.done && <button type="button" onClick={onShare}><Share2 size={18} aria-hidden />Share</button>}
          </div>
        </header>

        {sights.length > 1 && (
          <div className="ww-sights" style={{ '--n': Math.min(ONE_ROW, Math.max(4, sights.length + 1)) } as CSSProperties} role="group" aria-label={`Sights in ${place.city}`}>
            <button type="button" className="ww-sight" aria-pressed={sight === null} onClick={() => setSight(null)}>
              <span className="ww-sight-face"><b>{items.length}</b></span><span>All</span>
            </button>
            {(folded ? sights.slice(0, ONE_ROW - 2) : sights).map(({ name, count, face }) => (
              <button key={name} type="button" className="ww-sight" aria-pressed={sight === name} aria-label={`${name}, ${count} ${count === 1 ? 'photo' : 'photos'}`} onClick={() => setSight(sight === name ? null : name)}>
                <span className="ww-sight-face"><MapPhoto media={face} width={160} /><i>{count}</i></span><span>{name}</span>
              </button>
            ))}
            {folded && (
              <button type="button" className="ww-sight" aria-expanded={false} onClick={() => setAllSights(true)}>
                <span className="ww-sight-face"><Ellipsis size={22} aria-hidden /></span><span>{sights.length - ONE_ROW + 2} more</span>
              </button>
            )}
          </div>
        )}

        {stop.done
          ? <PhotoRows key={`${stop.key}|${sight ?? ''}`} photos={shown} size="wall" label={sight ?? place.city} onOpen={(id) => onOpen(shown, id)} />
          : (
            <div className="ww-empty">
              <img src="/mascot/beamy-greet.webp" alt="" />
              <b className="ww-display">Nobody has been here yet</b>
              <p className="ww-note">Be the first to pin a photo in {place.city}.</p>
              <Link className="ww-btn ww-btn-primary" to={boothHref} onClick={onSnap}><Camera size={18} />Open the booth</Link>
              {onUpload && <button type="button" className="ww-btn" onClick={onUpload}><ImagePlus size={18} />Upload a photo</button>}
            </div>
          )}

        {(before || after) && (
          <nav className="ww-wall-nav" aria-label="Other stops">
            {before && (
              <button type="button" className="ww-place" onClick={() => onGo(before.key)}>
                <ChevronLeft size={18} aria-hidden /><span className="ww-wall-mini"><StopSticker place={before.place} drawn={drawn(before.key)} /></span>
                <span><small>The stop before</small><b>{before.place.city}</b></span>
              </button>
            )}
            {after && (
              <button type="button" className="ww-place is-next" onClick={() => onGo(after.key)}>
                <span><small>{after.done ? 'Next stop' : 'Still ahead'}</small><b>{after.place.city}</b></span>
                <span className="ww-wall-mini"><StopSticker place={after.place} drawn={drawn(after.key)} /></span><ChevronRight size={18} aria-hidden />
              </button>
            )}
          </nav>
        )}
      </div>
    </main>
  );
}
