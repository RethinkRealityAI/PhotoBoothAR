/** A light copy of a map photo at its own proportions; the photo itself when the resizer has none. */
import { useState } from 'react';
import { Play } from 'lucide-react';
import { transformedUrl } from '../lib/mediaUrl';
import type { FeedMedia } from './geo';

export default function MapPhoto({ media, width, alt = '', onRatio }: {
  media: FeedMedia;
  width: number;
  alt?: string;
  /** Told once the picture knows its own shape (width / height). */
  onRatio?: (ratio: number) => void;
}) {
  const [full, setFull] = useState(false);
  const tell = (w: number, h: number) => { if (w > 0 && h > 0) onRatio?.(w / h); };
  if (media.kind === 'video') {
    return (
      <>
        <video src={media.url} muted playsInline preload="metadata" aria-label={alt || undefined} onLoadedMetadata={(e) => tell(e.currentTarget.videoWidth, e.currentTarget.videoHeight)} />
        <span className="ww-play" aria-hidden><Play size={11} fill="currentColor" /></span>
      </>
    );
  }
  const small = full ? null : transformedUrl(media.url, { width, resize: 'contain' });
  return (
    <img
      src={small ?? media.url} alt={alt} loading="lazy" decoding="async" draggable={false}
      onError={() => setFull(true)} onLoad={(e) => tell(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
    />
  );
}
