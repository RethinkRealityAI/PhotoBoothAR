/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The host's hand on the album's Highlights: take a shot out (with Undo), add
 * one, or choose the one that opens the album. Mounted on Share & Print next to
 * the rest of the keepsake, only while Highlights is on for the event.
 *
 * What a host sees here is what guests see at /r/<slug>: same list, same order,
 * same number (lib/photoAi/highlights). Every change saves by itself.
 *
 * SAVING. The change shows at once; the save follows, one at a time, and a
 * newer change replaces one still waiting (it already contains it). A save that
 * fails puts the last SAVED list back and says so. The host's stored picks are
 * read first and nothing can be changed until that read has worked: an unread
 * list saved over would wipe it.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Loader2, Play, Plus, RotateCcw, Sparkles, Star, Undo2, X } from 'lucide-react';
import type { Post } from '../../../types';
import Modal from '../../../components/ui/Modal';
import PostImage from '../../../components/ui/PostImage';
import { BeamyNote, MagicScope, type KitMagic } from '../../../components/magic/Magic';
import { fetchPostsResult } from '../../../lib/db';
import { fetchHighlightPicks, fetchHighlights, saveHighlightPicks, type Highlight } from '../../../lib/photoAi/client';
import { HIGHLIGHTS_MAX, HIGHLIGHTS_MIN, applyPicks, highlightPosts, openWith } from '../../../lib/photoAi/highlights';
import { photoRows } from '../../../lib/photoAi/highlightLayout';
import { pickHighlight, type HighlightPicks } from '../../../lib/photoAi/spec';
import { useShapes } from '../../../lib/photoAi/useShapes';
import { toggleId } from '../../../lib/wallSave';

const TILE_WIDTH = 300;
/** Photos drawn in the picker at first; "Show more" adds as many again. */
const PAGE = 60;

const PRIMARY = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-foil px-4 font-sans text-sm font-semibold text-[color:var(--on-accent)] transition active:scale-[0.98] disabled:opacity-45 sm:px-6';
const QUIET = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full glass px-4 font-sans text-sm text-brand-fg transition-colors hover:text-accent-2 sm:px-5';
const ON_PHOTO = 'absolute grid h-11 w-11 place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-white';
const DOT = 'grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm transition';

interface List { picks: HighlightPicks; shown: Highlight[] }

const photoName = (p: Post) => `${p.media_type === 'video' ? 'clip' : 'photo'}${p.guest_name ? ` by ${p.guest_name}` : ''}`;

export default function HighlightsEditor({ eventSlug, magic }: { eventSlug: string; magic: KitMagic }) {
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [posts, setPosts] = useState<Post[]>([]);
  const [list, setList] = useState<List>({ picks: { pinned: [], removed: [] }, shown: [] });
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [undo, setUndo] = useState<{ line: string; back: List } | null>(null);
  const [picking, setPicking] = useState(false);

  /** The list as the database last confirmed it. */
  const stored = useRef(list);
  const newest = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let live = true;
    setLoad('loading');
    void Promise.all([
      fetchPostsResult(eventSlug).catch(() => ({ rows: [] as Post[], failed: true })),
      fetchHighlights(eventSlug, HIGHLIGHTS_MAX).catch(() => null),
      fetchHighlightPicks(eventSlug).catch(() => null),
    ]).then(([all, shown, picks]) => {
      if (!live) return;
      if (all.failed || shown === null || picks === null) { setLoad('failed'); return; }
      stored.current = { picks, shown };
      setPosts(all.rows);
      setList(stored.current);
      setSaving('idle');
      setUndo(null);
      setLoad('ready');
    });
    // Leaving the page never cancels a save: a change still waiting is written.
    return () => { live = false; };
  }, [eventSlug, attempt]);

  const change = useCallback((next: List, line: string | null) => {
    const mine = (newest.current += 1);
    setUndo(line === null ? null : { line, back: list });
    setList(next);
    setSaving('saving');
    queue.current = queue.current.then(async () => {
      if (mine !== newest.current) return;
      const ok = await saveHighlightPicks(eventSlug, next.picks).catch(() => false);
      if (ok) stored.current = next;
      if (mine !== newest.current) return;
      if (!ok) {
        setList(stored.current);
        setUndo(null);
        setSaving('failed');
        return;
      }
      setSaving('saved');
      // The database fills a freed place with the next best shot.
      const fresh = await fetchHighlights(eventSlug, HIGHLIGHTS_MAX).catch(() => null);
      if (fresh === null) return;
      stored.current = { picks: next.picks, shown: fresh };
      if (mine === newest.current) setList(stored.current);
    });
  }, [eventSlug, list]);

  const shownPosts = useMemo(() => highlightPosts(posts, list.shown.map((h) => h.postId)), [posts, list.shown]);
  const others = useMemo(() => {
    const inside = new Set(shownPosts.map((p) => p.id));
    return posts.filter((p) => !inside.has(p.id));
  }, [posts, shownPosts]);

  const edit = (picks: HighlightPicks, line: string) => change({ picks, shown: applyPicks(list.shown, picks) }, line);
  const takeOut = (p: Post) => edit(pickHighlight(list.picks, p.id, false), `Took out the ${photoName(p)}.`);
  const lead = (p: Post) => edit(openWith(list.picks, p.id), `The ${photoName(p)} opens the album now.`);
  const add = (ids: readonly string[]) => {
    setPicking(false);
    edit(ids.reduce((picks, id) => pickHighlight(picks, id, true), list.picks), ids.length === 1 ? 'Added 1 photo.' : `Added ${ids.length} photos.`);
  };
  /** The host's own photos always show, so they can never outnumber the places. */
  const room = HIGHLIGHTS_MAX - list.shown.filter((h) => h.pinned).length;

  const status = saving === 'saving' ? 'Saving…'
    : saving === 'failed' ? 'Couldn’t save that, so nothing changed. Check your connection and try again.'
      : saving === 'saved' ? 'Saved.'
        : null;

  return (
    <section aria-labelledby="highlights-editor-title" className="print:hidden liquid-glass rounded-3xl border border-accent/20 p-5 sm:p-6">
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 max-w-md">
            <h2 id="highlights-editor-title" className="flex items-center gap-2 font-display text-xl font-semibold text-brand-fg">
              <Sparkles className="h-5 w-5 text-accent-2" aria-hidden /> Highlights
            </h2>
            <p className="mt-1 font-sans text-sm leading-relaxed text-brand-muted/80">
              The best shots open your album. Take one out, add your own, or tap a star to choose the one that leads.
            </p>
          </div>
          {load === 'ready' && (
            <div className="flex flex-wrap gap-2">
              {others.length > 0 && (
                <button type="button" onClick={() => setPicking(true)} className={PRIMARY}>
                  <Plus className="h-4 w-4" aria-hidden /> Add photos
                </button>
              )}
              <a href={`/r/${eventSlug}`} target="_blank" rel="noopener" className={QUIET}>
                See the album <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
            </div>
          )}
        </header>

        {load === 'loading' && (
          <p role="status" className="flex min-h-24 items-center gap-2 font-sans text-sm text-brand-muted/70">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Finding the best shots…
          </p>
        )}
        {load === 'failed' && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl glass px-4 py-3">
            <p className="min-w-[12rem] flex-1 font-sans text-sm text-brand-fg">Couldn’t load your highlights. Nothing has been changed.</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={QUIET}>
              <RotateCcw className="h-4 w-4" aria-hidden /> Try again
            </button>
          </div>
        )}

        {load === 'ready' && (
          <>
            {shownPosts.length === 0 ? (
              <MagicScope magic={magic} className="py-4">
                <BeamyNote
                  line={posts.length === 0 ? 'I can’t wait to see them!' : 'Which ones do you love?'}
                  title={posts.length === 0 ? 'The best shots will gather here' : 'No highlights yet'}
                  body={posts.length === 0
                    ? 'As guests take photos, the best ones appear here by themselves.'
                    : 'New photos join by themselves as guests take them. You can also add your favourites now.'}
                />
              </MagicScope>
            ) : (
              <Shots posts={shownPosts} onTakeOut={takeOut} onLead={lead} />
            )}

            {shownPosts.length > 0 && shownPosts.length < HIGHLIGHTS_MIN && (
              <p className="font-sans text-sm text-brand-muted/80">
                The album shows its highlights once there are {HIGHLIGHTS_MIN}. You have {shownPosts.length}.
              </p>
            )}

            {/* Sticks to the bottom of the screen: on a phone the photo just
                changed can be a long way above the end of the list. */}
            {(status !== null || undo !== null) && (
              <div className={`sticky bottom-3 z-10 flex min-h-12 items-center gap-3 rounded-2xl border bg-black/75 px-4 py-1 backdrop-blur-md ${saving === 'failed' ? 'border-amber-400/60' : 'border-white/15'}`}>
                <p role={saving === 'failed' ? 'alert' : 'status'} className={`flex min-w-0 flex-1 items-center gap-2 py-2 font-sans text-sm ${saving === 'failed' ? 'text-amber-200' : 'text-brand-fg'}`}>
                  {saving === 'saving' && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
                  {saving === 'saved' && <Check className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden />}
                  <span>{undo !== null ? `${undo.line} ` : ''}{status}</span>
                </p>
                {undo !== null && (
                  <button type="button" onClick={() => change(undo.back, null)} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 font-sans text-sm font-semibold text-accent-2 hover:bg-white/10">
                    <Undo2 className="h-4 w-4" aria-hidden /> Undo
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {picking && createPortal(
        <div data-platform data-surface="night">
          <PhotoPicker posts={others} room={room} onAdd={add} onClose={() => setPicking(false)} />
        </div>,
        document.body,
      )}
    </section>
  );
}

/* ── The highlights, in the album's order, each at its own proportions ─────── */

function Shots({ posts, onTakeOut, onLead }: { posts: readonly Post[]; onTakeOut: (p: Post) => void; onLead: (p: Post) => void }) {
  const ref = useRef<HTMLUListElement>(null);
  const [width, setWidth] = useState(0);
  const { shapes } = useShapes(posts, TILE_WIDTH);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const read = () => setWidth(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // On a phone about three a row: each tile carries two 44px buttons.
  const { boxes, height } = photoRows(shapes, width, 8, [width < 560 ? 175 : 210]);
  return (
    <ul ref={ref} className="relative" style={{ height }}>
      {boxes.map((b, i) => {
        const p = posts[i];
        return (
          <li
            key={p.id}
            className={`absolute overflow-hidden rounded-2xl bg-black/30 transition-[left,top,width,height] duration-500 ease-out ${i === 0 ? 'ring-2 ring-[color:var(--color-accent)]' : ''}`}
            style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
          >
            {p.media_type === 'video'
              ? <video src={`${p.image_url}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" aria-label={photoName(p)} />
              : <PostImage src={p.image_url} alt={photoName(p)} whole displayWidth={TILE_WIDTH} className="h-full w-full object-cover" />}
            <button type="button" onClick={() => onTakeOut(p)} aria-label={`Take out this ${photoName(p)}`} title="Take out" className={`${ON_PHOTO} group right-0 top-0`}>
              <span className={`${DOT} group-hover:bg-black/85`}><X className="h-4 w-4" aria-hidden /></span>
            </button>
            {i === 0 ? (
              <span className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-foil px-2.5 py-1 font-sans text-xs font-semibold text-[color:var(--on-accent)]">
                <Star className="h-3 w-3 fill-current" aria-hidden /> Leads
              </span>
            ) : (
              <button type="button" onClick={() => onLead(p)} aria-label={`Open the album with this ${photoName(p)}`} title="Open the album with this one" className={`${ON_PHOTO} group bottom-0 left-0`}>
                <span className={`${DOT} group-hover:bg-black/85`}><Star className="h-4 w-4" aria-hidden /></span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* ── Adding from all photos ───────────────────────────────────────────────── */

function PhotoPicker({ posts, room, onAdd, onClose }: {
  /** Every photo that is not a highlight yet, newest first. */
  posts: readonly Post[];
  /** How many more of the host's own picks fit. */
  room: number;
  onAdd: (ids: string[]) => void;
  onClose: () => void;
}) {
  // A Set keeps the order of the taps, and that is the order they join in.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  const full = chosen.size >= room;
  return (
    <Modal title="Add to the highlights" onClose={onClose} maxWidthClass="max-w-4xl" dismissOnScrim={chosen.size === 0}>
      <p role="status" className="-mt-3 mb-4 font-sans text-sm leading-relaxed text-brand-muted/80">
        {full
          ? `That is all ${HIGHLIGHTS_MAX} places. ${chosen.size > 0 ? 'Tap a photo to let it go again.' : 'Take one of your own out first.'}`
          : 'Tap the ones you love. The photos you add come first in the album.'}
      </p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {posts.slice(0, limit).map((p) => {
          const on = chosen.has(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={photoName(p)}
                disabled={full && !on}
                onClick={() => setChosen((c) => toggleId(c, p.id))}
                className={`pressable relative block aspect-[3/4] w-full overflow-hidden rounded-2xl bg-white/5 transition disabled:opacity-40 ${on ? 'scale-[0.96] ring-[3px] ring-[color:var(--color-accent)]' : ''}`}
              >
                {p.media_type === 'video' ? (
                  <>
                    <video src={`${p.image_url}#t=0.1`} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" />
                    <span className="absolute bottom-1.5 left-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/50"><Play className="h-3.5 w-3.5 fill-white text-white" aria-hidden /></span>
                  </>
                ) : (
                  <PostImage src={p.image_url} alt="" whole displayWidth={160} className="pointer-events-none h-full w-full object-cover" />
                )}
                <span aria-hidden className={`absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full border-2 ${on ? 'border-transparent bg-foil text-[color:var(--on-accent)]' : 'border-white/80 bg-black/30 text-transparent'}`}>
                  <Check className="h-4 w-4" strokeWidth={3} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {posts.length > limit && (
        <div className="mt-4 flex justify-center">
          <button type="button" onClick={() => setLimit((n) => n + PAGE)} className={QUIET}>Show more ({posts.length - limit})</button>
        </div>
      )}
      <div className="sticky -bottom-6 -mx-6 -mb-6 mt-4 flex justify-center bg-gradient-to-t from-black/80 to-transparent px-6 pb-6 pt-8 md:-bottom-8 md:-mx-8 md:-mb-8 md:px-8">
        <button type="button" onClick={() => onAdd([...chosen])} disabled={chosen.size === 0} className={`${PRIMARY} w-full max-w-sm`}>
          <Plus className="h-4 w-4" aria-hidden />
          {chosen.size === 0 ? 'Pick photos to add' : chosen.size === 1 ? 'Add 1 photo' : `Add ${chosen.size} photos`}
        </button>
      </div>
    </Modal>
  );
}
