/**
 * The map's gallery: every photo full screen, one swipe (or arrow, or key)
 * apart, across places. "All photos" shows them as a grid by place. The globe
 * waits underneath and flies to the photo's place on "Show on map".
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Download, LayoutGrid, MapPin, Play, Share2, X } from 'lucide-react';
import { transformedUrl } from '../lib/mediaUrl';
import { canShareFiles, collectFiles, downloadBlob, shareFiles, type CollectedFile } from '../lib/bulkSave';
import { shareableVideo } from '../lib/mp4Export';
import { isIos } from '../lib/pwa/install';
import { LANDMARKS } from './landmarkData';
import { agoLabel, flagEmoji, type FeedMedia } from './geo';
import { filterItems, galleryFilters, groupByPlace, indexOfPhoto, stripWindow, type GalleryFilter, type GalleryItem } from './gallery';
import { sfx } from './globe/sfx';

/** Full pictures are kept for the photo on screen and this many either side. */
const NEAR = 2;

const KEEP_LABEL = { idle: 'Download', busy: 'Getting it…', ready: 'Tap to save', saved: 'Saved', failed: 'Try again' };

/** A small copy of a photo; the photo itself if the resizer cannot serve one. */
function Thumb({ media, width }: { media: FeedMedia; width: number }) {
  const [full, setFull] = useState(false);
  if (media.kind === 'video') {
    return <><video src={media.url} muted playsInline preload="metadata" /><span className="ww-play"><Play size={10} fill="currentColor" /></span></>;
  }
  const small = full ? null : transformedUrl(media.url, { width });
  return <img src={small ?? media.url} alt="" loading="lazy" decoding="async" onError={() => setFull(true)} />;
}

/** Saving the photo on screen. `ready` = an iPhone wants one more tap before it opens its share sheet. */
type Keep = { id: string; state: 'busy' | 'saved' | 'failed' } | { id: string; state: 'ready'; file: CollectedFile };

export default function Gallery({ items: every, startId, startGrid, covered, filePrefix, onClose, onShowOnMap, onShare, onSave, onKept }: {
  items: readonly GalleryItem[];
  startId: string | null;
  startGrid: boolean;
  /** Something lies on top (the save sheet): the keyboard is its own. */
  covered: boolean;
  /** What a downloaded photo is called. */
  filePrefix: string;
  /** Called with the photo that was on screen, or null from the grid. */
  onClose: (at: GalleryItem | null) => void;
  onShowOnMap: (at: GalleryItem) => void;
  onShare: (at: GalleryItem) => void;
  /** Pick many of these to save; `picked` start ticked. */
  onSave: (of: GalleryItem[], picked: GalleryItem[]) => void;
  onKept: (at: GalleryItem) => void;
}) {
  const [grid, setGrid] = useState(startGrid);
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const items = useMemo(() => filterItems(every, filter), [every, filter]);
  const filters = useMemo(() => galleryFilters(every), [every]);
  const groups = useMemo(() => groupByPlace(items), [items]);
  // The photo, not its position: a photo that lands while you look must not move you.
  const [atId, setAtId] = useState<string | null>(startId ?? every[0]?.media.id ?? null);
  const index = indexOfPhoto(items, atId);
  const at = items[index] ?? null;

  const rootRef = useRef<HTMLDivElement>(null);
  const pagerRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const indexRef = useRef(index);
  indexRef.current = index;

  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, [grid]);

  /* keep the pager on its photo: on open, on a filter, when photos land, on a turn of the phone */
  const count = items.length;
  const listKey = `${filter}|${count}|${items[0]?.media.id ?? ''}`;
  useLayoutEffect(() => {
    const el = pagerRef.current;
    if (grid || !el) return;
    const hold = () => { el.scrollTo({ left: indexRef.current * el.clientWidth, behavior: 'instant' }); };
    hold();
    const ro = new ResizeObserver(hold);
    ro.observe(el);
    return () => ro.disconnect();
  }, [grid, listKey]);

  const onScroll = () => {
    const el = pagerRef.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / el.clientWidth)));
    if (i !== indexRef.current) setAtId(items[i].media.id);
  };
  const go = useCallback((i: number) => {
    const el = pagerRef.current;
    if (!el || i < 0 || i >= count || i === indexRef.current) return;
    sfx.tap();
    // one step glides; a far jump would fly past pictures that are not loaded
    el.scrollTo({ left: i * el.clientWidth, behavior: Math.abs(i - indexRef.current) === 1 ? 'smooth' : 'instant' });
  }, [count]);

  /* Download the photo on screen. An iPhone files a download away in Files, so
     there it goes through the share sheet, whose Save Image puts it in Photos. */
  const [keep, setKeep] = useState<Keep | null>(null);
  const kept = keep !== null && keep.id === atId ? keep : null;
  const hand = async (item: GalleryItem, file: CollectedFile, again: boolean) => {
    const ios = isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0);
    const out = ios && canShareFiles() ? await shareFiles([file], {}) : 'unsupported';
    if (out === 'cancelled') { setKeep(null); return; }
    // the tap was used up while the file came down: ask for a fresh one, once
    if (out === 'failed' && !again) { setKeep({ id: item.media.id, state: 'ready', file }); return; }
    if (out !== 'shared') downloadBlob(new Blob([file.bytes.slice()], { type: file.type }), file.name);
    setKeep({ id: item.media.id, state: 'saved' });
    onKept(item);
  };
  const download = async (item: GalleryItem) => {
    if (kept?.state === 'busy') return;
    sfx.tap();
    if (kept?.state === 'ready') { await hand(item, kept.file, true); return; }
    const { id, url, kind, seenAt, place } = item.media;
    setKeep({ id, state: 'busy' });
    const got = await collectFiles(
      [{ id, url, kind, createdAt: Date.parse(seenAt) }],
      { filePrefix: `${filePrefix} ${place || item.city}`, prepareVideo: shareableVideo },
    ).catch(() => null);
    const file = got?.files[0];
    if (file) await hand(item, file, false);
    else setKeep({ id, state: 'failed' });
  };

  useEffect(() => {
    if (covered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose(grid ? null : at);
      } else if (!grid && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        go(indexRef.current + (e.key === 'ArrowRight' ? 1 : -1));
      } else if (e.key === 'Tab' && rootRef.current) {
        // the page behind is covered: keep the keyboard in here
        const all = [...rootRef.current.querySelectorAll<HTMLElement>('button, video[controls]')].filter((n) => n.offsetParent !== null && n.tabIndex >= 0);
        const first = all[0];
        const last = all[all.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [at, covered, go, grid, onClose]);

  /* the small pictures follow */
  useEffect(() => {
    if (grid) return;
    const el = stripRef.current;
    const on = el?.querySelector<HTMLElement>('.is-on');
    if (el && on) el.scrollTo({ left: on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [atId, grid]);

  const open = (id: string) => { sfx.select(); setAtId(id); setGrid(false); };
  const landmark = at?.media.place ? LANDMARKS.find((l) => l.name === at.media.place) ?? null : null;
  const strip = stripWindow(index, count);
  const backdrop = at && at.media.kind === 'image' ? transformedUrl(at.media.url, { width: 64 }) ?? at.media.url : null;

  if (grid || at === null) {
    return (
      <div ref={rootRef} className="ww-gal is-grid" role="dialog" aria-modal="true" aria-labelledby="wwGalTitle">
        <div className="ww-gal-head">
          <h2 id="wwGalTitle" className="ww-display">All photos <small>{count}</small></h2>
          {count > 0 && <button type="button" className="ww-btn ww-btn-sm" onClick={() => onSave([...every], filter === 'all' ? [] : items)}><Download size={16} />Save photos</button>}
          <button ref={closeRef} type="button" className="ww-icon" onClick={() => onClose(null)} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="ww-gal-scroll">
          {filters.length > 0 && (
            <div className="ww-chips" role="group" aria-label="Show">
              {filters.map((f) => (
                <button key={f.id} type="button" className={`ww-chip${filter === f.id ? ' is-on' : ''}`} aria-pressed={filter === f.id} onClick={() => { sfx.tap(); setFilter(f.id); }}>
                  {f.cc !== null && <span aria-hidden>{flagEmoji(f.cc)} </span>}{f.label} <small>{f.count}</small>
                </button>
              ))}
            </div>
          )}
          {groups.map((g) => (
            <section key={`${g.key}${g.start}`} className="ww-gal-group">
              <h3><span aria-hidden>{flagEmoji(g.cc) || '📍'}</span> {g.city} <small>{g.country}</small></h3>
              <div className="ww-gal-grid">
                {g.items.map((i) => (
                  <button key={i.media.id} type="button" className="ww-gal-tile" onClick={() => open(i.media.id)} aria-label={`Open ${i.media.place || i.city}${i.media.credit ? `, by ${i.media.credit}` : ''}`}>
                    <Thumb media={i.media} width={360} />
                    {i.media.mine && <span className="ww-gal-mine">Yours</span>}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="ww-gal" role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} of ${count}, ${at.city}`}>
      {backdrop !== null && <img key={backdrop} className="ww-gal-glow" src={backdrop} alt="" aria-hidden onError={(e) => { e.currentTarget.hidden = true; }} />}
      <div className="ww-gal-head">
        <button type="button" className="ww-icon" onClick={() => { sfx.tap(); setGrid(true); }} aria-label="All photos" title="All photos"><LayoutGrid size={18} /></button>
        <p className="ww-gal-count" aria-live="polite">{index + 1} of {count}</p>
        <button ref={closeRef} type="button" className="ww-icon" onClick={() => onClose(at)} aria-label="Close"><X size={18} /></button>
      </div>

      <div className="ww-gal-stage">
        <div ref={pagerRef} className="ww-gal-pager" onScroll={onScroll}>
          {items.map((i, n) => (
            <div key={i.media.id} className="ww-gal-slide" aria-hidden={n !== index}>
              {Math.abs(n - index) <= NEAR && (i.media.kind === 'video'
                ? <video key={n === index ? 'on' : 'off'} src={i.media.url} controls={n === index} autoPlay={n === index} loop playsInline preload={n === index ? 'auto' : 'metadata'} />
                : <img src={i.media.url} alt={i.media.description || `${i.media.place || i.city}${i.media.credit ? `, by ${i.media.credit}` : ''}`} width={i.media.width ?? undefined} height={i.media.height ?? undefined} draggable={false} />)}
            </div>
          ))}
        </div>
        {index > 0 && <button type="button" className="ww-icon ww-gal-arrow is-prev" onClick={() => go(index - 1)} aria-label="Previous photo"><ChevronLeft size={24} /></button>}
        {index < count - 1 && <button type="button" className="ww-icon ww-gal-arrow is-next" onClick={() => go(index + 1)} aria-label="Next photo"><ChevronRight size={24} /></button>}
      </div>

      <div className="ww-gal-foot">
        <div className="ww-gal-info">
          <div className="ww-gal-where">
            <b className="ww-display"><span aria-hidden>{flagEmoji(at.cc)}</span> {at.media.place || at.city}</b>
            <span>{[at.media.place ? at.city : at.country, at.media.credit, agoLabel(at.media.seenAt), at.media.mine ? 'yours' : ''].filter(Boolean).join(' · ')}</span>
            {(at.media.description || landmark) && <span className="ww-gal-line">{at.media.description ? `“${at.media.description}”` : landmark?.blurb}</span>}
          </div>
          <div className="ww-gal-do">
            <button type="button" className="ww-btn ww-btn-sm" onClick={() => { sfx.tap(); onShowOnMap(at); }}><MapPin size={16} />Show on map</button>
            <button type="button" className="ww-btn ww-btn-sm ww-gal-keep" onClick={() => void download(at)} aria-busy={kept?.state === 'busy'}>
              {kept?.state === 'saved' ? <Check size={16} /> : <Download size={16} />}
              <span aria-live="polite">{KEEP_LABEL[kept?.state ?? 'idle']}</span>
            </button>
            <button type="button" className="ww-icon" onClick={() => onShare(at)} aria-label="Share this photo" title="Share"><Share2 size={18} /></button>
          </div>
        </div>
        {count > 1 && (
          <div ref={stripRef} className="ww-gal-strip">
            {items.slice(strip.from, strip.to).map((i, k) => (
              <button key={i.media.id} type="button" className={`ww-thumb${strip.from + k === index ? ' is-on' : ''}`} onClick={() => go(strip.from + k)} aria-label={`Photo ${strip.from + k + 1}, ${i.media.place || i.city}`} aria-current={strip.from + k === index}>
                <Thumb media={i.media} width={140} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
