/**
 * Every destination as a card: its newest photos on white paper with its
 * sticker, in the order of the trip, then the stops still ahead. A card opens
 * that place's photo wall (./PlaceWall).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Download, Sparkles, Images, BookOpen } from 'lucide-react';
import { flagEmoji, type MapFeed } from './geo';
import MapPhoto from './MapPhoto';
import StopSticker from './StopSticker';
import { stayLabel, type TripStop } from './tripMap';

const BEAMY = '/mascot/beamy-greet.webp';
/** Pictures a card turns through. */
const TURN = 4;
const TURN_MS = 3600;

function Cover({ stop, turn }: { stop: TripStop; turn: number }) {
  const pics = stop.place.media.filter((m) => m.kind === 'image').slice(0, TURN);
  if (pics.length === 0) return <span className="ww-dest-pic is-on"><MapPhoto media={stop.place.media[0]} width={480} /></span>;
  const on = turn % pics.length;
  return (
    <>
      {pics.map((m, i) => (
        // only the picture on show and the next one are fetched
        i === on || i === (on + 1) % pics.length || i === (on - 1 + pics.length) % pics.length
          ? <span key={m.id} className={`ww-dest-pic${i === on ? ' is-on' : ''}`}><MapPhoto media={m} width={480} /></span>
          : null
      ))}
    </>
  );
}

export default function PlacesView({ feed, stops, drawn, still, boothHref, onOpen, onStory, onAllPhotos, onSave, onPostcard, onSnap, passport, credits }: {
  feed: MapFeed;
  stops: readonly TripStop[];
  drawn: (key: string) => string | null;
  /** Something lies on top: the covers stop turning. */
  still: boolean;
  boothHref: string;
  onOpen: (key: string) => void;
  onStory: (() => void) | null;
  onAllPhotos: () => void;
  onSave: () => void;
  onPostcard: () => void;
  onSnap: () => void;
  passport: ReactNode;
  credits: ReactNode;
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (still) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, TURN_MS / 3);
    return () => window.clearInterval(t);
  }, [still]);
  const { places, countries, media } = feed.stats;

  return (
    <main className="ww-page" aria-labelledby="wwPlacesTitle">
      <div className="ww-page-in">
        <div className="ww-page-head">
          <div>
            <h1 id="wwPlacesTitle" className="ww-display">Destinations</h1>
            <p>{media > 0
              ? `${media} ${media === 1 ? 'photo' : 'photos'} from ${places} ${places === 1 ? 'place' : 'places'} in ${countries} ${countries === 1 ? 'country' : 'countries'}`
              : 'The world is waiting for its first photo.'}</p>
          </div>
          {media > 0 && (
            <div className="ww-page-do">
              {onStory && <button type="button" className="ww-btn ww-btn-sm" onClick={onStory}><BookOpen size={16} />Trip story</button>}
              <button type="button" className="ww-btn ww-btn-sm" onClick={onAllPhotos}><Images size={16} />All photos</button>
              <button type="button" className="ww-btn ww-btn-sm" onClick={onSave}><Download size={16} />Save photos</button>
              <button type="button" className="ww-btn ww-btn-sm" onClick={onPostcard}><Sparkles size={16} />Postcard</button>
            </div>
          )}
        </div>

        {stops.length === 0 ? (
          <div className="ww-empty">
            <img src={BEAMY} alt="" />
            <b className="ww-display">Nothing pinned yet</b>
            <p className="ww-note">Take a photo in the booth and pin it. It lands here for everyone.</p>
            <Link className="ww-btn ww-btn-primary" to={boothHref} onClick={onSnap}><Camera size={18} />Open the booth</Link>
          </div>
        ) : (
          <ol className="ww-dests">
            {stops.map((s, i) => (
              <li key={s.key} style={{ animationDelay: `${Math.min(i, 9) * 55}ms` }}>
                <button type="button" className={`ww-dest${s.done ? '' : ' is-ahead'}`} onClick={() => onOpen(s.key)}>
                  <span className="ww-dest-top">
                    {s.done
                      ? <span className="ww-dest-pics"><Cover stop={s} turn={Math.floor((tick + i) / 3)} /></span>
                      : <StopSticker place={s.place} drawn={drawn(s.key)} />}
                    <i className="ww-dest-n" aria-label={`Stop ${s.n}`}>{s.n}</i>
                    {s.done && <span className="ww-dest-art" aria-hidden><StopSticker place={s.place} drawn={drawn(s.key)} /></span>}
                  </span>
                  <span className="ww-dest-words">
                    <b>{s.place.city}</b>
                    <small>
                      <span aria-hidden>{flagEmoji(s.place.countryCode)} </span>
                      {s.done
                        ? [`${s.place.media.length} ${s.place.media.length === 1 ? 'photo' : 'photos'}`, stayLabel(s.place.firstSeen, s.place.lastSeen, s.place.lng)].filter(Boolean).join(' · ')
                        : 'Still ahead'}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
        {passport}
        {credits}
      </div>
    </main>
  );
}
