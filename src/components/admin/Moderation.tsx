/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Wall Moderation — review, show/hide, and delete guest photo posts.
 * Realtime via subscribeToPosts; controls what the projected wall displays.
 */
import { useEffect, useState, useCallback, useRef, useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Trash2, RefreshCw, Check, X, Wifi, Play } from 'lucide-react';
import EventBackground from '../ui/EventBackground';
import { fetchPostsResult, fetchUnapprovedPosts, setPostApproved, setPostHidden, deletePost, subscribeToPosts, setPostTagging } from '../../lib/db';
import { postTagging, withoutPerson, withoutTag } from '../../lib/postTags';
import { useEvent } from '../../events/EventContext';
import { useStudioBase } from './studioBase';
import { themeMagic } from '../magic/Magic';
import { WallEmptyNote } from '../magic/moments/hostEvent';
import { standingOf, STANDING_LABEL, type Standing } from '../../lib/photoAi/moderation';
import { heldReason } from '../../lib/photoAi/spec';
import { useHeldPhotos } from '../photoAi/useHeldPhotos';
import WaitingTray from '../photoAi/WaitingTray';
import type { WaitingPhoto } from '../photoAi/WaitingCard';
import type { Post } from '../../types';

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

const newestFirst = (a: Post, b: Post) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime();

function timeAgo(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return `${Math.round(diff)}s ago`;
  if (diff < 3600) return `${Math.round(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

/* ------------------------------------------------------------------ */
/* Post Card                                                            */
/* ------------------------------------------------------------------ */

interface PostCardProps {
  post: Post;
  onRefresh: () => void;
  onDelete: (id: string) => void;
  onUpdate: (p: Post) => void;
  /** Platform studio: show the photo's tags with a remove control each. */
  canEditTags?: boolean;
  /** Where the photo really is: on the wall, hidden, or not approved yet. */
  standing: Standing;
}

function PostCard({ post, onRefresh, onDelete, onUpdate, canEditTags = false, standing }: PostCardProps) {
  const { eventId } = useEvent();
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Not approved yet: the button lets it onto the wall instead of hiding it. */
  const waiting = standing !== 'live' && standing !== 'hidden';
  /** Hidden without ever being approved (left out by the host): keep it covered. */
  const covered = !post.approved && (post.hidden || standing === 'checking' || standing === 'held');

  const toggleHidden = async () => {
    setBusy(true);
    // Un-hiding a photo nobody approved would only put it back in the queue:
    // "Show" means on the wall.
    if (!post.approved && (post.hidden || waiting)) {
      const shown = await setPostApproved(eventId, post.id);
      if (shown) onUpdate({ ...post, approved: true, hidden: false });
      setBusy(false);
      return;
    }
    const ok = await setPostHidden(eventId, post.id, !post.hidden);
    if (ok) onUpdate({ ...post, hidden: !post.hidden });
    setBusy(false);
  };

  const tagging = postTagging(post);
  const [tagError, setTagError] = useState(false);
  /** Take one name or hashtag off the photo (it leaves every wall at once). */
  const removeTag = async (kind: 'person' | 'tag', value: string) => {
    setBusy(true);
    setTagError(false);
    const next = kind === 'person'
      ? { people: withoutPerson(tagging.people, value), tags: tagging.tags }
      : { people: tagging.people, tags: withoutTag(tagging.tags, value) };
    const ok = await setPostTagging(eventId, post.id, next);
    if (ok) onUpdate({ ...post, ...next });
    else setTagError(true);
    setBusy(false);
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setBusy(true);
    const ok = await deletePost(eventId, post.id);
    if (ok) onDelete(post.id);
    setBusy(false);
  };

  return (
    <div
      className={`relative rounded-2xl border overflow-hidden flex flex-col transition-all duration-300 ${
        post.hidden
          ? 'border-white/8 opacity-50 bg-noir-800/30'
          : 'border-gold-400/20 glass'
      }`}
    >
      {/* Thumbnail */}
      <div className="relative overflow-hidden">
        {post.media_type === 'video' ? (
          <video
            src={post.image_url}
            muted
            playsInline
            preload="metadata"
            className={`w-full aspect-[9/16] object-cover transition-all ${post.hidden ? 'grayscale' : ''}${covered ? ' blur-2xl scale-125' : ''}`}
          />
        ) : (
          <img
            src={post.image_url}
            alt={post.guest_name ?? 'Guest photo'}
            className={`w-full aspect-[9/16] object-cover transition-all ${post.hidden ? 'grayscale' : ''}${covered ? ' blur-2xl scale-125' : ''}`}
            loading="lazy"
          />
        )}
        {/* Video play glyph */}
        {post.media_type === 'video' && !post.hidden && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-10 h-10 rounded-full bg-noir-900/60 backdrop-blur-sm flex items-center justify-center">
              <Play className="w-4 h-4 text-ivory fill-ivory" />
            </div>
          </div>
        )}
        {/* Media type badge */}
        {post.media_type === 'video' && (
          <div className="absolute top-2 right-2 text-[10px] font-label uppercase tracking-widest px-2 py-0.5 rounded-full bg-noir-800/80 text-blue-300">
            Video
          </div>
        )}
        {post.hidden && (
          <div className="absolute inset-0 flex items-center justify-center bg-noir-900/60 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-1">
              <EyeOff className="w-6 h-6 text-champagne/40" />
              <span className="text-[10px] font-label uppercase tracking-widest text-champagne/40">Hidden</span>
            </div>
          </div>
        )}
        {/* Status badge */}
        <div className={`absolute top-2 left-2 text-[10px] font-label uppercase tracking-widest px-2 py-0.5 rounded-full ${post.hidden ? 'bg-noir-800/80 text-champagne/40' : waiting ? 'bg-amber-950/85 text-amber-300' : 'bg-emerald-900/80 text-emerald-400'}`}>
          {STANDING_LABEL[standing]}
        </div>
      </div>

      {/* Info */}
      <div className="p-3 flex flex-col gap-2">
        <div>
          <p className="font-sans text-xs text-ivory font-medium leading-tight truncate">
            {post.guest_name ?? 'Anonymous Guest'}
          </p>
          <p className="font-sans text-[10px] text-champagne/40 mt-0.5">{timeAgo(post.created_at)}</p>
        </div>
        {post.message && (
          <p className="font-sans text-[10px] text-champagne/60 italic line-clamp-2 leading-relaxed">
            "{post.message}"
          </p>
        )}
        {canEditTags && (tagging.people.length > 0 || tagging.tags.length > 0) && (
          <ul className="flex flex-wrap gap-1" aria-label="Tags on this photo">
            {[
              ...tagging.people.map((v) => ({ kind: 'person' as const, v, label: v })),
              ...tagging.tags.map((v) => ({ kind: 'tag' as const, v, label: `#${v}` })),
            ].map(({ kind, v, label }) => (
              <li key={`${kind}:${v}`}>
                <button
                  type="button"
                  onClick={() => void removeTag(kind, v)}
                  disabled={busy}
                  aria-label={`Remove ${label} from this photo`}
                  title="Remove this tag"
                  className="inline-flex items-center gap-1 min-h-11 max-w-full rounded-full px-2.5 text-xs font-sans text-champagne/85 bg-white/[0.06] border border-white/10 hover:text-red-300 hover:border-red-400/40 transition-colors disabled:opacity-40"
                >
                  <span className="truncate">{label}</span>
                  <X className="w-3.5 h-3.5 shrink-0" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {tagError && <p role="alert" className="text-xs text-red-300">Couldn’t remove that tag. Try again.</p>}
        {/* Actions: every target ≥44px, text ≥12px. While a delete is being
            confirmed the row turns into the confirmation (Delete + Cancel), so
            the destructive tap gets its own words instead of a bare ✓ squeezed
            beside Hide on a two-column phone grid. */}
        {confirmDelete ? (
          <div className="flex gap-1.5 mt-1" role="group" aria-label="Confirm delete">
            <button
              onClick={handleDelete}
              disabled={busy}
              className="flex-1 min-h-11 flex items-center justify-center gap-1.5 rounded-xl bg-red-500/25 text-red-300 hover:bg-red-500/40 text-xs font-label uppercase tracking-wider transition-colors disabled:opacity-40"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden />
              Delete
            </button>
            <button
              onClick={() => setConfirmDelete(false)}
              aria-label="Cancel delete"
              title="Cancel"
              className="min-h-11 min-w-11 flex items-center justify-center rounded-xl glass text-champagne/60 hover:text-ivory transition-colors"
            >
              <X className="w-4 h-4" aria-hidden />
            </button>
          </div>
        ) : (
          <div className="flex gap-1.5 mt-1">
            <button
              onClick={toggleHidden}
              disabled={busy}
              aria-label={post.hidden || waiting ? 'Show on the wall' : 'Hide from the wall'}
              className={`flex-1 min-h-11 flex items-center justify-center gap-1.5 rounded-xl text-xs font-label uppercase tracking-wider transition-colors ${
                post.hidden || waiting
                  ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                  : 'bg-red-500/15 text-red-300 hover:bg-red-500/25'
              } disabled:opacity-40`}
            >
              {post.hidden || waiting ? <Eye className="w-4 h-4 shrink-0" aria-hidden /> : <EyeOff className="w-4 h-4 shrink-0" aria-hidden />}
              {post.hidden || waiting ? 'Show' : 'Hide'}
            </button>
            <button
              onClick={handleDelete}
              disabled={busy}
              aria-label="Delete post"
              title="Delete"
              className="min-h-11 min-w-11 flex items-center justify-center glass rounded-xl text-champagne/50 hover:text-red-400 transition-colors disabled:opacity-30"
            >
              <Trash2 className="w-4 h-4" aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main Moderation                                                      */
/* ------------------------------------------------------------------ */

export default function Moderation({ controls }: {
  /** The event studio's own wall controls, shown under what is waiting. */
  controls?: ReactNode;
} = {}) {
  const { eventId, basePath, config } = useEvent();
  const studioBase = useStudioBase();
  const platform = studioBase.startsWith('/host/');
  const navigate = useNavigate();
  const magic = useMemo(() => themeMagic(config.theme, config.accentHexes), [config.theme, config.accentHexes]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  /** The post read failed — distinct from an event with nothing to moderate. */
  const [loadFailed, setLoadFailed] = useState(false);
  const unsubRef = useRef<(() => void) | null>(null);
  /** The read of unapproved photos failed: an unseen queue is not an empty one. */
  const [waitingFailed, setWaitingFailed] = useState(false);
  const checks = useHeldPhotos(eventId, platform);
  const { refresh: refreshChecks, refreshSoon } = checks;
  /** Photos the database confirmed are waiting for the host's own yes. Until it
   *  has, an unapproved photo counts as being checked, so one that is about to
   *  go up by itself never flashes past as a question. */
  const [forHost, setForHost] = useState<ReadonlySet<string>>(new Set());
  const postsRef = useRef(posts);
  postsRef.current = posts;

  const load = useCallback(async () => {
    setLoading(true);
    // fetchPosts returns [] on error; this screen moderates guest content, so
    // "the query failed" must not render as "no posts to review".
    const { rows, failed } = await fetchPostsResult(eventId, { includeHidden: true });
    setLoadFailed(failed);
    // Newest first
    setPosts(rows.sort(newestFirst));
    setLoading(false);
    if (platform) void refreshChecks();
  }, [eventId, platform, refreshChecks]);

  // Beside every read of the checks, read what is not approved: it finds photos
  // the big list missed, and notices when the live connection has gone quiet.
  const { reads, checking: checkingIds } = checks;
  useEffect(() => {
    if (!platform || loading || reads === 0) return;
    let live = true;
    void (async () => {
      const rows = await fetchUnapprovedPosts(eventId);
      if (!live) return;
      setWaitingFailed(rows === null);
      if (rows === null) return;
      const now = new Map(rows.map((p) => [p.id, p]));
      setForHost(new Set(rows.filter((p) => !checkingIds.has(p.id)).map((p) => p.id)));
      const have = postsRef.current;
      if (have.some((p) => !p.approved && !p.hidden && !now.has(p.id))) {
        // Decided somewhere else and we were not told: read the list again.
        const fresh = await fetchPostsResult(eventId, { includeHidden: true });
        if (live && !fresh.failed) setPosts(fresh.rows.sort(newestFirst));
        return;
      }
      const missing = rows.filter((p) => !have.some((x) => x.id === p.id));
      if (missing.length > 0) setPosts((prev) => [...prev, ...missing.filter((p) => !prev.some((x) => x.id === p.id))].sort(newestFirst));
    })();
    return () => { live = false; };
    // `reads` is the clock; the set it came with is the one to compare against.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reads, loading, platform, eventId]);

  // Realtime subscription
  useEffect(() => {
    load();
    const unsub = subscribeToPosts(eventId, {
      onInsert: (p) => {
        setConnected(true);
        setPosts((prev) => {
          if (prev.some((x) => x.id === p.id)) return prev;
          return [p, ...prev];
        });
        if (platform && !p.approved && !p.hidden) refreshSoon(800);
      },
      onUpdate: (p) => {
        setConnected(true);
        setPosts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
        // The check just finished with it: held, or on to the host's own yes.
        if (platform && !p.approved && !p.hidden) refreshSoon();
      },
      onDelete: (id) => {
        setConnected(true);
        setPosts((prev) => prev.filter((x) => x.id !== id));
      },
    });
    unsubRef.current = unsub;
    // Mark connected after a tick (subscription fires immediately on success)
    const tid = setTimeout(() => setConnected(true), 1200);
    return () => {
      clearTimeout(tid);
      unsub();
    };
  }, [eventId, load, platform, refreshSoon]);

  const handleUpdate = useCallback((p: Post) => {
    setPosts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
  }, []);

  const handleDelete = useCallback((id: string) => {
    setPosts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  // ── Where every photo stands ──
  const { held, checking } = checks;
  const reasons = useMemo(() => new Map((held ?? []).map((h) => [h.post_id, h.reason])), [held]);
  const open = useMemo(() => ({ held: new Set(reasons.keys()), checking }), [reasons, checking]);
  const standing = (p: Post): Standing => {
    const s = standingOf(p, open);
    return platform && s === 'approval' && !forHost.has(p.id) ? 'checking' : s;
  };
  // Held photos come from their own read, so one the post list missed still shows.
  const waiting: WaitingPhoto[] = platform ? [
    ...(held ?? [])
      .filter((h) => !posts.some((p) => p.id === h.post_id && (p.approved || p.hidden)))
      .map((h) => ({
        id: h.post_id, url: h.image_url, video: h.media_type === 'video', guest: h.guest_name, message: h.message,
        createdAt: h.created_at, reason: heldReason(h.reason), veiled: true,
      })),
    ...posts.filter((p) => standing(p) === 'approval').map((p) => ({
      id: p.id, url: p.image_url, video: p.media_type === 'video', guest: p.guest_name, message: p.message,
      // Covered while the reasons are not known: it may be one the check held.
      createdAt: p.created_at, reason: null, veiled: held === null,
    })),
  ] : [];
  const checkingNow = platform ? posts.filter((p) => standing(p) === 'checking').length : 0;
  const decide = useCallback(async (id: string, show: boolean) => {
    // Held photos go through the check's own door, which records the decision.
    const ok = reasons.has(id) ? await checks.decide(id, show)
      : show ? await setPostApproved(eventId, id) : await setPostHidden(eventId, id, true);
    if (ok) setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, ...(show ? { approved: true, hidden: false } : { hidden: true }) } : p)));
    return ok;
  }, [reasons, checks.decide, eventId]);
  // What waits is in the tray above; the grid is everything else.
  const grid = platform ? posts.filter((p) => !['held', 'approval'].includes(standing(p))) : posts;

  const visible = posts.filter((p) => standing(p) === 'live').length;
  const hidden = posts.filter((p) => p.hidden).length;
  const videos = posts.filter((p) => p.media_type === 'video').length;

  return (
    <div className="absolute inset-0 overflow-y-auto hide-scrollbar">
      <EventBackground density={24} />
      <div className="relative z-10 p-6 md:p-8 flex flex-col gap-6">

        {/* Header */}
        <header className="flex items-center justify-between animate-rise-in">
          <div>
            {/* Platform: "AR Studio" named a paid add-on (same swap as Settings). */}
            <p className={`font-label uppercase tracking-luxe mb-1 ${platform ? 'text-[11px] text-champagne/50' : 'text-[10px] text-champagne/40'}`}>
              {platform ? 'Your wall' : 'AR Studio'}
            </p>
            <h1 className="font-serif italic text-3xl text-foil-static">Wall Moderation</h1>
            <p className="font-sans text-xs text-champagne/45 mt-1">
              Controls what guests see on the projected photo wall.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Realtime indicator */}
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-label uppercase tracking-widest ${connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-champagne/10 text-champagne/30'}`}>
              <Wifi className={`w-3 h-3 ${connected ? 'animate-pulse' : ''}`} />
              {connected ? 'Live' : 'Connecting…'}
            </div>
            <button
              onClick={load}
              disabled={loading}
              aria-label="Refresh posts"
              title="Refresh"
              className="min-h-11 min-w-11 flex items-center justify-center glass rounded-xl text-champagne/40 hover:text-gold-300 transition-colors disabled:opacity-30"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {waitingFailed && !loadFailed && (
          <div role="alert" className="glass rounded-2xl border border-amber-400/30 px-4 py-3 flex flex-wrap items-center gap-3">
            <p className="font-sans text-[13px] text-amber-200/90 leading-relaxed">
              We could not see which photos are waiting for you. There may be some.
            </p>
            <button onClick={load} className="min-h-11 rounded-full px-5 bg-white/[0.08] font-sans text-[13px] font-medium text-brand-fg">Try again</button>
          </div>
        )}
        {platform && !loading && <WaitingTray photos={waiting} checking={checkingNow} onDecide={decide} magic={magic} />}
        {controls}

        {/* Stats bar */}
        {!loading && posts.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 glass rounded-2xl border border-gold-400/10">
            <div className="flex items-center gap-2">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse-glow" />
              <span className="font-label uppercase tracking-widest text-[10px] text-champagne/60">
                <span className="font-sans font-bold text-emerald-400 text-base mr-1">{visible}</span>
                Showing on wall
              </span>
            </div>
            <div className="w-px h-8 bg-white/10" />
            <div className="flex items-center gap-2">
              <EyeOff className="w-3.5 h-3.5 text-champagne/30" />
              <span className="font-label uppercase tracking-widest text-[10px] text-champagne/40">
                <span className="font-sans font-bold text-champagne/50 text-base mr-1">{hidden}</span>
                Hidden
              </span>
            </div>
            <div className="w-px h-8 bg-white/10" />
            <div className="flex items-center gap-2">
              <span className="font-label uppercase tracking-widest text-[10px] text-champagne/40">
                <span className="font-sans font-bold text-gold-400 text-base mr-1">{posts.length}</span>
                Total
              </span>
            </div>
            {videos > 0 && (
              <>
                <div className="w-px h-8 bg-white/10" />
                <div className="flex items-center gap-2">
                  <Play className="w-3.5 h-3.5 text-blue-300" />
                  <span className="font-label uppercase tracking-widest text-[10px] text-champagne/40">
                    <span className="font-sans font-bold text-blue-300 text-base mr-1">{videos}</span>
                    Videos
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Posts grid */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="glass rounded-2xl border border-gold-400/10 aspect-[9/16] animate-pulse" />
            ))}
          </div>
        ) : posts.length === 0 && loadFailed ? (
          <div role="alert" className="glass rounded-2xl border border-amber-400/30 p-16 text-center">
            <p className="font-serif italic text-2xl text-foil-static mb-2">Couldn’t load the posts</p>
            <p className="font-sans text-sm text-champagne/60">
              This is not confirmation that guests haven’t posted — the query failed.
            </p>
            <button
              onClick={load}
              className="mt-5 min-h-11 rounded-xl px-5 bg-white/[0.06] font-label uppercase tracking-luxe text-[10px] text-brand-fg"
            >
              Try again
            </button>
          </div>
        ) : posts.length === 0 && platform ? (
          // Every host sees this before the doors open: Beamy, a test shot,
          // and the way to the guest link (the Share tab).
          <WallEmptyNote magic={magic} boothHref={`${basePath}/booth`} onShare={() => navigate(`${studioBase}/share`)} />
        ) : posts.length === 0 ? (
          <div className="glass rounded-2xl border border-gold-400/10 p-16 text-center">
            <p className="font-serif italic text-2xl text-foil-static mb-2">No posts yet</p>
            <p className="font-sans text-sm text-champagne/40">
              Guest photos will appear here in real-time as they are submitted at the booth.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {grid.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                standing={standing(post)}
                onRefresh={load}
                onUpdate={handleUpdate}
                onDelete={handleDelete}
                canEditTags={platform}
              />
            ))}
          </div>
        )}

        <div className="h-6" />
      </div>
    </div>
  );
}
