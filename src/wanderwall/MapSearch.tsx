/**
 * Search the map: a place, a name, a hashtag or, with smart search on, what is
 * in a picture. Opens on ideas (places first), then shows what matches as
 * pictures with their place. Every rule is ./mapFind (tested).
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Search, UserRound, X } from 'lucide-react';
import { useDialog } from '../lib/useDialog';
import { track } from '../lib/telemetry';
import type { GalleryItem } from './gallery';
import { agoLabel, flagEmoji } from './geo';
import { findCities, findPhotos, indexPhotos, mapIdeas, type Idea } from './mapFind';
import MapPhoto from './MapPhoto';
import { sfx } from './globe/sfx';

const PAGE = 90;

export default function MapSearch({ items, things, startQuery, covered, onQuery, onOpen, onFly, onClose }: {
  items: readonly GalleryItem[];
  /** Smart search is on for this map. */
  things: boolean;
  /** What was typed last time, so closing and coming back loses nothing. */
  startQuery: string;
  /** The gallery is open on top: it has the keyboard. */
  covered: boolean;
  onQuery: (q: string) => void;
  /** Open one of the found photos; the rest are a swipe away. */
  onOpen: (found: GalleryItem[], id: string) => void;
  onFly: (placeKey: string) => void;
  onClose: () => void;
}) {
  const closeNow = useRef(onClose);
  closeNow.current = onClose;
  const close = useCallback(() => closeNow.current(), []);
  const { panelRef, dialogProps } = useDialog<HTMLElement>(close, 'Search the map', !covered);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState(startQuery);
  const [shown, setShown] = useState(PAGE);
  // On a phone the ideas come first: the keyboard would cover them.
  useEffect(() => { (window.matchMedia('(pointer: fine)').matches ? inputRef : titleRef).current?.focus({ preventScroll: true }); }, []);

  const q = useDeferredValue(query).trim();
  const index = useMemo(() => indexPhotos(items, { things }), [items, things]);
  const ideas = useMemo(() => mapIdeas(index), [index]);
  const found = useMemo(() => findPhotos(index, q), [index, q]);
  const cities = useMemo(() => findCities(index, q), [index, q]);

  const latest = useMemo(() => [...items].sort((a, b) => b.media.seenAt.localeCompare(a.media.seenAt)).slice(0, 12), [items]);

  const type = (value: string) => { setQuery(value); setShown(PAGE); onQuery(value); };
  const pick = (idea: Idea, kind: string) => {
    sfx.tap();
    type(idea.query);
    inputRef.current?.blur();
    track('wanderwall_search_idea', { kind });
  };

  const chips = (list: readonly Idea[], kind: 'place' | 'thing' | 'person') => (
    <div className="ww-chips">
      {list.map((i, n) => (
        <button key={i.query} type="button" className={`ww-chip ww-idea is-${kind}`} style={{ animationDelay: `${Math.min(n, 12) * 28}ms` }} onClick={() => pick(i, kind)}>
          {kind === 'place' && <span aria-hidden>{flagEmoji(i.cc ?? '') || '📍'}</span>}
          {kind === 'thing' && <span className="ww-idea-pic" aria-hidden><MapPhoto media={i.sample.media} width={96} /></span>}
          {kind === 'person' && <UserRound size={15} aria-hidden />}
          <span className="ww-idea-label">{i.label}</span><small>{i.count}</small>
        </button>
      ))}
    </div>
  );

  const pictures = (list: readonly GalleryItem[], all: GalleryItem[]) => (
    <ul className={`ww-found${list.length <= 2 ? ' is-few' : ''}`}>
      {list.map((i, n) => {
        const where = i.media.place || i.city;
        const around = i.media.place ? i.city : i.country;
        return (
          <li key={i.media.id} style={{ animationDelay: `${Math.min(n, 14) * 22}ms` }}>
            <button type="button" onClick={() => { sfx.select(); onOpen(all, i.media.id); }} aria-label={`Open the photo at ${where}${i.media.credit ? `, by ${i.media.credit}` : ''}, ${agoLabel(i.media.seenAt)}`}>
              <span className="ww-found-pic"><MapPhoto media={i.media} width={360} />{i.media.mine && <em>Yours</em>}</span>
              <b>{where}</b>
              {around !== where && <small>{around}</small>}
              {i.media.credit !== '' && <small>by {i.media.credit}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <div className="ww-scrim" onClick={close} />
      <section ref={panelRef} {...dialogProps} className="ww-sheet ww-glass is-search">
        <div className="ww-sheet-head">
          <h2 ref={titleRef} tabIndex={-1} className="ww-display">Find a photo</h2>
          <button type="button" className="ww-icon" onClick={close} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="ww-search ww-find-box">
          <Search size={19} aria-hidden />
          <input
            ref={inputRef} type="search" enterKeyHint="search" autoComplete="off" autoCapitalize="off"
            value={query} onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            placeholder={things ? 'Try sunset, a city or a name' : 'Try a city, a sight or a name'}
            aria-label="Search the map"
          />
          {query !== '' && (
            <button type="button" className="ww-find-clear" onClick={() => { type(''); inputRef.current?.focus(); }} aria-label="Clear search"><X size={17} /></button>
          )}
        </div>
        <div className="ww-sheet-body">
          {q === '' ? (
            <div key="ideas" className="ww-ideas">
              <h3 className="ww-h">Places</h3>
              {chips(ideas.places, 'place')}
              {ideas.things.length > 0 && <><h3 className="ww-h">In the photos</h3>{chips(ideas.things, 'thing')}</>}
              {ideas.people.length > 0 && <><h3 className="ww-h">Taken by</h3>{chips(ideas.people, 'person')}</>}
              <h3 className="ww-h">Just in</h3>
              {pictures(latest, latest)}
            </div>
          ) : (
            <>
              {cities.length > 0 && (
                <div className="ww-places ww-find-cities">
                  {cities.map((c) => (
                    <button key={c.key} type="button" className="ww-place" onClick={() => onFly(c.key)}>
                      <span className="ww-emoji" aria-hidden>{flagEmoji(c.cc) || '📍'}</span>
                      <span className="ww-find-city"><b>Fly to {c.city}</b><small>{c.country} · {c.count} {c.count === 1 ? 'photo' : 'photos'}</small></span>
                      <ChevronRight size={16} aria-hidden />
                    </button>
                  ))}
                </div>
              )}
              <h3 className="ww-h" aria-live="polite">{found.length === 0 ? 'No photos' : `${found.length} ${found.length === 1 ? 'photo' : 'photos'}`}</h3>
              {found.length === 0 ? (
                <div className="ww-find-none">
                  <img src="/mascot/beamy-greet.webp" alt="" />
                  <div>
                    <b className="ww-display">Nothing for “{q}” yet</b>
                    <p className="ww-note">Try one of these instead.</p>
                    {chips(ideas.things.length > 0 ? ideas.things.slice(0, 6) : ideas.places.slice(0, 6), ideas.things.length > 0 ? 'thing' : 'place')}
                  </div>
                </div>
              ) : (
                pictures(found.slice(0, shown), found)
              )}
              {found.length > shown && (
                <button type="button" className="ww-btn ww-find-more" onClick={() => setShown((s) => s + PAGE)}>Show more</button>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
