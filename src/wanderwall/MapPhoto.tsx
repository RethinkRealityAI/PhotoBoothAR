/** A light copy of a map photo at its own proportions; the photo itself when the resizer has none. */
import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { transformedUrl } from '../lib/mediaUrl';
import type { FeedMedia } from './geo';

/** Ship and venue Wi-Fi drops requests: wait, then ask again, a few times. */
const RETRY_MS = 2500;
const RETRIES = 3;

export default function MapPhoto({ media, width, alt = '', onRatio, onShown }: {
  media: FeedMedia;
  width: number;
  alt?: string;
  /** Told once the picture knows its own shape (width / height). */
  onRatio?: (ratio: number) => void;
  /** Told once there is a picture to see. */
  onShown?: () => void;
}) {
  const [full, setFull] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!failed || tries >= RETRIES) return;
    const t = window.setTimeout(() => { setFailed(false); setTries((n) => n + 1); }, RETRY_MS * (tries + 1));
    return () => window.clearTimeout(t);
  }, [failed, tries]);
  const tell = (w: number, h: number) => { if (w > 0 && h > 0) onRatio?.(w / h); };
  if (media.kind === 'video') {
    // #t: an iPhone draws no picture of a clip until it is asked for a moment in it.
    // Some phones never go past the metadata, so that already counts as shown.
    return (
      <>
        <video
          key={tries} src={`${media.url}#t=0.1`} muted playsInline preload="metadata" aria-label={alt || undefined}
          onLoadedMetadata={(e) => { tell(e.currentTarget.videoWidth, e.currentTarget.videoHeight); onShown?.(); }}
          onError={() => setFailed(true)}
        />
        <span className="ww-play" aria-hidden><Play size={11} fill="currentColor" /></span>
      </>
    );
  }
  const small = full ? null : transformedUrl(media.url, { width, resize: 'contain' });
  return (
    <img
      key={tries} src={small ?? media.url} alt={alt} loading="lazy" decoding="async" draggable={false}
      onError={() => { if (small !== null) setFull(true); else setFailed(true); }}
      onLoad={(e) => { tell(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight); onShown?.(); }}
    />
  );
}
