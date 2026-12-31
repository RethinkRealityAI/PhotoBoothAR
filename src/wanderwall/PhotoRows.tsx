import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GalleryItem } from './gallery';
import MapPhoto from './MapPhoto';
import { DEFAULT_RATIO, photoRows, wallLayout } from './storyView';

/** How far below the screen a picture starts loading. A clip costs many times
 *  a photo, so it waits until it is nearly on screen and never holds photos up. */
const AHEAD = { image: 700, video: 80 };
/** A few fixed sizes, so a turned phone finds its files again. */
const WIDTHS = [240, 360, 480, 720];

/** What actually scrolls: a margin around the window is not counted inside a scrolling page. */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p !== null; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}

function Tile({ item, drawnAt, style, label, onOpen, onRatio }: {
  item: GalleryItem;
  /** Its width on the page, in CSS pixels. */
  drawnAt: number;
  style: CSSProperties;
  label: string;
  onOpen: () => void;
  onRatio?: (ratio: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const [shown, setShown] = useState(false);
  const { kind } = item.media;
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) setNear(true); }, { root: scroller(el), rootMargin: `${AHEAD[kind]}px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [near, kind]);
  const need = drawnAt * Math.min(window.devicePixelRatio, 2);
  return (
    <button ref={ref} type="button" className={`ww-story-photo${shown ? ' is-shown' : ''}`} style={style} onClick={onOpen} aria-label={label}>
      {near && <MapPhoto media={item.media} width={WIDTHS.find((w) => w >= need) ?? 720} onRatio={onRatio} onShown={() => setShown(true)} />}
    </button>
  );
}

/** Photos in rows, each at its own proportions: a day of the trip story, a place's wall. */
export default function PhotoRows({ photos, onOpen, label, size = 'large' }: {
  photos: readonly GalleryItem[];
  onOpen: (id: string) => void;
  label: string;
  /** 'wall' = more, smaller photos per row, with a tall one leading now and then. */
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
  const gap = size === 'wall' ? 6 : 8;
  const blocks = size === 'wall'
    ? wallLayout(ratios, photos.map((p) => p.media.kind === 'video'), width, { gap, target: wide ? 270 : 205, maxHeight: wide ? 360 : 330, band: wide ? 500 : 430 })
    : photoRows(ratios, width, { gap, target: wide ? 290 : 235, maxHeight: wide ? 440 : 470 }).map((r) => ({ kind: 'row' as const, ...r }));
  const tile = (n: number, drawnAt: number, style: CSSProperties) => {
    const p = photos[n];
    return (
      <Tile
        key={p.media.id} item={p} drawnAt={drawnAt} style={style} onOpen={() => onOpen(p.media.id)}
        label={`Open ${p.media.kind === 'video' ? 'clip' : 'photo'} ${n + 1} of ${photos.length}, ${label}${p.media.credit ? `, by ${p.media.credit}` : ''}`}
        onRatio={known(p) === null ? (ratio) => setLearned((l) => (l[p.media.id] === ratio ? l : { ...l, [p.media.id]: ratio })) : undefined}
      />
    );
  };
  return (
    <div ref={boxRef} className="ww-story-photos" style={{ gap }}>
      {blocks.map((b) => (b.kind === 'row' ? (
        <div key={photos[b.at[0]].media.id} className="ww-story-row" style={{ width: b.width, gap }}>
          {b.at.map((n) => tile(n, b.height * ratios[n], { flexGrow: ratios[n], aspectRatio: ratios[n] }))}
        </div>
      ) : (
        <div key={photos[b.columns[0].at[0]].media.id} className="ww-story-row" style={{ gap, height: b.height }}>
          {b.columns.map((c) => (
            <div key={photos[c.at[0]].media.id} className="ww-story-col" style={{ gap, flexGrow: c.width }}>
              {c.at.map((n) => tile(n, c.width, { flexGrow: 1 / ratios[n] }))}
            </div>
          ))}
        </div>
      )))}
    </div>
  );
}
