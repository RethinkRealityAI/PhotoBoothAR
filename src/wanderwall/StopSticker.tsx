/** A place as a die-cut sticker: its illustration, else the drawing a guest's
 *  added place got, else its newest photo in a round white cut-out. */
import type { FeedPlace } from './geo';
import { flagEmoji } from './geo';
import MapPhoto from './MapPhoto';
import { stickerFor } from './tripMap';

export default function StopSticker({ place, drawn = null }: { place: FeedPlace; drawn?: string | null }) {
  const art = stickerFor(place) ?? drawn;
  if (art !== null) return <img className="ww-sticker" src={art} alt="" draggable={false} decoding="async" />;
  const photo = place.media.find((m) => m.kind === 'image') ?? place.media[0];
  return (
    <span className="ww-sticker is-round">
      {photo ? <MapPhoto media={photo} width={240} /> : <span className="ww-sticker-flag">{flagEmoji(place.countryCode) || '📍'}</span>}
    </span>
  );
}
