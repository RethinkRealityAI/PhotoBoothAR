import { useEffect, useRef, useState } from 'react';
import type { GalleryItem } from './gallery';
import MapPhoto from './MapPhoto';
import { DEFAULT_RATIO, photoRows } from './storyView';

/** Photos in rows, each at its own proportions: a day of the trip story, a place's wall. */
export default function PhotoRows({ photos, onOpen, label, size = 'large' }: {
  photos: readonly GalleryItem[];
  onOpen: (id: string) => void;
  label: string;
  /** 'wall' = more, smaller photos per row. */
  size?: 'large' | 'wall';
}) {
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
  const rows = photoRows(ratios, width, size === 'wall'
    ? { gap: 8, target: wide ? 270 : 205, maxHeight: wide ? 360 : 330 }
    : { gap: 8, target: wide ? 290 : 235, maxHeight: wide ? 440 : 470 });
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
