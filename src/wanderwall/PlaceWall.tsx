/** One destination's own wall: its sticker, its sights, and every photo at its
 *  own proportions. A photo opens full screen and swipes to the next. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ChevronLeft, ChevronRight, Download, Globe2, ImagePlus, Share2 } from 'lucide-react';
import { flagEmoji } from './geo';
import { galleryItems, type GalleryItem } from './gallery';
import PhotoRows from './PhotoRows';
import StopSticker from './StopSticker';
import { stayLabel, type TripStop } from './tripMap';

export default function PlaceWall({ stop, before, after, drawn, boothHref, onOpen, onGo, onGlobe, onShare, onSave, onSnap, onUpload }: {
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
}) {
  const { place } = stop;
  const [sight, setSight] = useState<string | null>(null);
  const items = useMemo(() => galleryItems([place]), [place]);
  const sights = useMemo(() => {
    const n = new Map<string, number>();
    for (const i of items) if (i.media.place) n.set(i.media.place, (n.get(i.media.place) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const shown = sight === null ? items : items.filter((i) => i.media.place === sight);
  const top = useRef<HTMLHeadingElement>(null);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    setSight(null);
    page.current?.scrollTo({ top: 0 });
    top.current?.focus({ preventScroll: true });
  }, [stop.key]);

  return (
    <main ref={page} className="ww-page is-wall" aria-labelledby="wwWallTitle">
      <div className="ww-page-in">
        <header className="ww-wall-head">
          <span key={stop.key} className="ww-wall-art" aria-hidden><StopSticker place={place} drawn={drawn(stop.key)} /></span>
          <div className="ww-wall-words">
            <p>Stop {stop.n} · {flagEmoji(place.countryCode)} {place.country}</p>
            <h1 id="wwWallTitle" ref={top} tabIndex={-1} className="ww-display">{place.city}</h1>
            <p>{stop.done
              ? [`${items.length} ${items.length === 1 ? 'photo' : 'photos'}`, stayLabel(place.firstSeen, place.lastSeen, place.lng)].filter(Boolean).join(' · ')
              : 'Still ahead'}</p>
            <div className="ww-page-do">
              <button type="button" className="ww-btn ww-btn-sm" onClick={onGlobe}><Globe2 size={16} />On the globe</button>
              {stop.done && onUpload && <button type="button" className="ww-btn ww-btn-sm" onClick={onUpload}><ImagePlus size={16} />Add yours</button>}
              {stop.done && <button type="button" className="ww-btn ww-btn-sm" onClick={() => onSave(shown)}><Download size={16} />Save photos</button>}
              {stop.done && <button type="button" className="ww-btn ww-btn-sm" onClick={onShare}><Share2 size={16} />Share</button>}
            </div>
          </div>
        </header>

        {sights.length > 1 && (
          <div className="ww-chips ww-wall-sights" role="group" aria-label={`Sights in ${place.city}`}>
            <button type="button" className={`ww-chip${sight === null ? ' is-on' : ''}`} aria-pressed={sight === null} onClick={() => setSight(null)}>All <small>{items.length}</small></button>
            {sights.map(([name, n]) => (
              <button key={name} type="button" className={`ww-chip${sight === name ? ' is-on' : ''}`} aria-pressed={sight === name} onClick={() => setSight(sight === name ? null : name)}>{name} <small>{n}</small></button>
            ))}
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
