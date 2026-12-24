/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * WallSearch — find photos on the live wall by hashtag or by name (platform
 * walls only).
 *
 * Opens with suggestions instead of an empty box: the guest themself first
 * ("That's you", when we know their name and photos name them), then the most
 * used hashtags and the most tagged people, each with a count. Typing narrows
 * the chips and shows the matching photos as a grid; a tap opens the wall's
 * own lightbox on top. With smart search on (Photo AI), plain words also find
 * what is in a picture, and those things get chips of their own, without a '#'.
 * Every rule is lib/postTags (tested); this is only UI.
 *
 * A dialog (useDialog → aria-modal), so the wall's keyboard paging stands down
 * while it is open, and Escape closes it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Download, Hash, Image as ImageIcon, Search, Sparkles, UserRound, X, Play } from 'lucide-react';
import type { Post } from '../../types';
import { useDialog } from '../../lib/useDialog';
import { haptic } from '../../lib/haptics';
import { parseSearch, searchPosts, searchSuggestions, type TagCount } from '../../lib/postTags';
import { usePhotoAi } from '../../lib/photoAi/client';
import { BeamyNote, MagicScope, themeMagic } from '../magic/Magic';
import { useEvent } from '../../events/EventContext';

const px = (n: number) => ({ fontSize: `calc(${n}px * var(--wall-scale, 1))` });

interface Props {
  posts: readonly Post[];
  /** The query to open on (a chip tapped in the lightbox), or ''. */
  initialQuery: string;
  /** Names we know for this guest (their booth name, cover names). */
  viewerNames: readonly string[];
  onOpenPost: (post: Post) => void;
  onClose: () => void;
  /** Opens "Save photos" with these results picked. Absent = no button. */
  onSaveResults?: (ids: string[]) => void;
}

export default function WallSearch({ posts, initialQuery, viewerNames, onOpenPost, onClose, onSaveResults }: Props) {
  const { config, eventId } = useEvent();
  const things = usePhotoAi(eventId).search;
  const reduced = useReducedMotion() ?? false;
  const { panelRef, dialogProps } = useDialog<HTMLDivElement>(onClose, 'Search the wall');
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  useEffect(() => { setQuery(initialQuery); }, [initialQuery]);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  const q = useMemo(() => parseSearch(query), [query]);
  const results = useMemo(() => searchPosts(posts, q, { things }), [posts, q, things]);
  const chips = useMemo(
    () => searchSuggestions(posts, { query, viewerNames, limit: query.trim() === '' ? 8 : 6, things }),
    [posts, query, viewerNames, things],
  );
  const nothingTagged = chips.you === null && chips.tags.length === 0 && chips.people.length === 0 && chips.things.length === 0 && query.trim() === '';

  const pick = (value: string) => {
    haptic('select');
    setQuery(value);
    inputRef.current?.blur();
  };

  const stagger = (i: number) => (reduced
    ? {}
    : { initial: { opacity: 0, y: 8, scale: 0.94 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { delay: 0.03 * i, duration: 0.28, ease: [0.22, 1, 0.36, 1] as const } });

  const Icon = { tag: Hash, person: UserRound, thing: ImageIcon };
  const typed = { tag: '#', person: '@', thing: '' };
  const chip = (c: TagCount, kind: 'tag' | 'person' | 'thing', i: number) => {
    const Mark = Icon[kind];
    return (
    <motion.button
      key={`${kind}:${c.key}`}
      type="button"
      {...stagger(i)}
      onClick={() => pick(`${typed[kind]}${c.label}`)}
      className="wall-tab wall-glass pressable inline-flex items-center gap-1.5 rounded-full pl-3 pr-2 min-h-11 font-sans font-medium text-champagne hover:text-ivory transition-colors"
      style={px(14)}
    >
      <Mark className="h-4 w-4 opacity-80" aria-hidden />
      <span className="max-w-[16ch] truncate">{c.label}</span>
      <span className="rounded-full bg-white/10 px-2 py-0.5 tabular-nums text-champagne/80" style={px(12)}>{c.count}</span>
    </motion.button>
    );
  };

  return (
    <motion.div
      className="fixed inset-0 z-[55] flex flex-col bg-noir-900/80 backdrop-blur-md"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <MagicScope magic={magic} field glimmers count={12} className="flex-1 min-h-0 flex flex-col">
        <div
          ref={panelRef}
          {...dialogProps}
          onClick={(e) => e.stopPropagation()}
          className="relative mx-auto flex w-full max-w-5xl flex-1 min-h-0 flex-col px-4 pt-safe-top [--safe-top:1rem] pb-safe-bottom [--safe-bottom:1rem] outline-none"
        >
          {/* Search box */}
          <div className="flex items-center gap-2">
            <label className="wall-glass flex flex-1 min-w-0 items-center gap-2.5 rounded-full pl-4 pr-1.5 min-h-12 focus-within:ring-2 focus-within:ring-[color:var(--color-accent)]">
              <Search className="h-5 w-5 shrink-0 text-[color:var(--color-accent)]" aria-hidden />
              <input
                ref={inputRef}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCapitalize="off"
                // The pill wears the focus ring: the site-wide one draws a box inside it.
                style={{ outline: 'none' }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={things ? 'Try beach, cake or a name' : 'Search #hashtags or names'}
                aria-label={things ? 'Search the wall by what is in a photo, a hashtag or a name' : 'Search the wall by hashtag or name'}
                className="flex-1 min-w-0 bg-transparent font-sans text-[16px] text-ivory placeholder-champagne/50 outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query !== '' && (
                <button
                  type="button"
                  onClick={() => { setQuery(''); inputRef.current?.focus(); }}
                  aria-label="Clear search"
                  className="pressable grid h-10 w-10 place-items-center rounded-full text-champagne/80 hover:text-ivory"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </label>
            <button
              type="button"
              onClick={onClose}
              className="wall-glass pressable rounded-full px-4 min-h-12 font-sans font-medium text-champagne hover:text-ivory"
              style={px(14)}
            >
              Done
            </button>
          </div>

          <div className="mt-4 flex-1 min-h-0 overflow-y-auto overscroll-contain hide-scrollbar pb-24">
            {nothingTagged ? (
              <div className="mt-10">
                <BeamyNote
                  line="Nobody’s tagged a photo yet!"
                  title={<span className="font-serif italic text-2xl text-ivory">Tags will show up here</span>}
                  body={<span className="text-champagne/75">Tag friends and add hashtags when you post from the booth or upload. Then find every photo of them right here.</span>}
                />
              </div>
            ) : (
              <>
                {/* You first */}
                {chips.you && (
                  <motion.button
                    type="button"
                    {...stagger(0)}
                    onClick={() => pick(`@${chips.you?.label ?? ''}`)}
                    className="pressable mb-4 flex w-full items-center gap-3 rounded-3xl bg-foil glow-accent px-4 py-3 text-left text-[color:var(--on-accent)]"
                  >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/15">
                      <Sparkles className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-serif italic leading-tight" style={px(20)}>
                        {query.trim() === '' ? 'Photos of you' : `That’s you, ${chips.you.label}?`}
                      </span>
                      <span className="block font-sans opacity-80" style={px(13)}>
                        {chips.you.label} is in {chips.you.count} {chips.you.count === 1 ? 'photo' : 'photos'}
                      </span>
                    </span>
                  </motion.button>
                )}

                {chips.tags.length > 0 && (
                  <section className="mb-4" aria-label={query.trim() === '' ? 'Popular hashtags' : 'Matching hashtags'}>
                    <h3 className="mb-2 font-label uppercase tracking-wide text-champagne/65" style={px(11)}>
                      {query.trim() === '' ? 'Popular hashtags' : 'Hashtags'}
                    </h3>
                    <div className="flex flex-wrap gap-2">{chips.tags.map((c, i) => chip(c, 'tag', i + 1))}</div>
                  </section>
                )}
                {chips.people.length > 0 && (
                  <section className="mb-4" aria-label={query.trim() === '' ? 'People on the wall' : 'Matching people'}>
                    <h3 className="mb-2 font-label uppercase tracking-wide text-champagne/65" style={px(11)}>
                      {query.trim() === '' ? 'People on the wall' : 'People'}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {chips.people.map((c, i) => chip(c, 'person', chips.tags.length + i + 1))}
                    </div>
                  </section>
                )}

                {chips.things.length > 0 && (
                  <section className="mb-4" aria-label="Things in the photos">
                    <h3 className="mb-2 font-label uppercase tracking-wide text-champagne/65" style={px(12)}>In the photos</h3>
                    <div className="flex flex-wrap gap-2">
                      {chips.things.map((c, i) => chip(c, 'thing', chips.tags.length + chips.people.length + i + 1))}
                    </div>
                  </section>
                )}

                {/* Results */}
                {q.kind !== 'none' && (
                  <section aria-live="polite" aria-label="Photos found">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="font-label uppercase tracking-wide text-champagne/65" style={px(11)}>
                        {results.length === 0 ? 'No photos yet' : `${results.length} ${results.length === 1 ? 'photo' : 'photos'}`}
                      </h3>
                      {onSaveResults !== undefined && results.length > 0 && (
                        <button
                          type="button"
                          onClick={() => { haptic('tap'); onSaveResults(results.map((p) => p.id)); }}
                          className="wall-glass pressable inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-11 font-sans font-medium text-champagne hover:text-ivory"
                          style={px(13)}
                        >
                          <Download className="h-4 w-4" aria-hidden />
                          {results.length === 1 ? 'Save it' : `Save all ${results.length}`}
                        </button>
                      )}
                    </div>
                    {results.length === 0 ? (
                      <p className="font-sans text-champagne/70" style={px(14)}>
                        Nothing matches “{q.label}” yet. {things ? 'Try another word, a name or a hashtag.' : 'Try another name or hashtag above.'}
                      </p>
                    ) : (
                      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                        {results.slice(0, 120).map((p, i) => (
                          <motion.li key={p.id} {...(reduced ? {} : { initial: { opacity: 0, scale: 0.92 }, animate: { opacity: 1, scale: 1 }, transition: { delay: Math.min(i, 18) * 0.025, duration: 0.25 } })}>
                            <button
                              type="button"
                              onClick={() => { haptic('tap'); onOpenPost(p); }}
                              aria-label={p.guest_name ? `Photo by ${p.guest_name}` : 'Open photo'}
                              className="pressable relative block aspect-[3/4] w-full overflow-hidden rounded-2xl border border-white/10 bg-white/5"
                            >
                              {p.media_type === 'video' ? (
                                <>
                                  <video src={p.image_url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                                  <span className="absolute inset-0 grid place-items-center">
                                    <span className="grid h-9 w-9 place-items-center rounded-full bg-black/45"><Play className="h-4 w-4 fill-white text-white" aria-hidden /></span>
                                  </span>
                                </>
                              ) : (
                                <img src={p.image_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                              )}
                            </button>
                          </motion.li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </MagicScope>
    </motion.div>
  );
}
