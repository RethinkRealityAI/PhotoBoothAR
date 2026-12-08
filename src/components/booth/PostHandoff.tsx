/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Scan to get this photo" — the guest's end of the hand-off (lib/postHandoff).
 * Opened by the QR on a booth phone's Sent screen as `/e/<slug>/me?post=<id>`,
 * on the guest's OWN phone, with no account. It shows that one post, as the
 * public wall shows it (approved, not hidden: db.fetchPublicPost), keeps it on
 * this phone (so it stays in My photos below), offers Save / Share, and the
 * album email under THIS phone's session.
 *
 * Rendered by MyPhotos on platform events only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useEvent } from '../../events/EventContext';
import { fetchPublicPost } from '../../lib/db';
import { savePhoto } from '../../lib/session';
import { track } from '../../lib/telemetry';
import { postHandoffOpened, type HandoffState } from '../../lib/funnelEvents';
import type { Post } from '../../types';
import KeepShotActions from './KeepShotActions';
import AlbumOptIn from './AlbumOptIn';
import { BeamyLoader, BeamyNote } from '../magic/Magic';

type View = { state: 'loading' } | { state: 'ready'; post: Post } | { state: Exclude<HandoffState, 'ready'> };

export default function PostHandoff({ postId }: { postId: string }) {
  const { eventId } = useEvent();
  const [view, setView] = useState<View>({ state: 'loading' });
  const reported = useRef(false);

  const load = useCallback(async () => {
    setView({ state: 'loading' });
    const { post, failed } = await fetchPublicPost(eventId, postId);
    const next: View = failed ? { state: 'failed' } : post ? { state: 'ready', post } : { state: 'missing' };
    setView(next);
    if (!reported.current) {
      reported.current = true;
      track(...postHandoffOpened(next.state));
    }
    if (post) {
      // Kept on this phone: it now shows in My photos (and as "Yours" on the
      // wall) like a shot taken here. No delete token: only the phone that
      // took it can remove it from the wall.
      savePhoto(eventId, {
        id: post.id,
        image_url: post.image_url,
        media_type: post.media_type,
        createdAt: Date.parse(post.created_at) || Date.now(),
      });
    }
  }, [eventId, postId]);

  useEffect(() => { void load(); }, [load]);

  if (view.state === 'loading') {
    return <div className="mb-6 flex justify-center py-6"><BeamyLoader label="Finding your photo…" /></div>;
  }

  if (view.state !== 'ready') {
    return (
      <div className="mb-6 liquid-glass rounded-2xl px-5 py-6 text-brand-fg">
        <BeamyNote
          size="sm"
          line={view.state === 'failed' ? 'The signal dropped for a second.' : 'Nearly there!'}
          title={view.state === 'failed' ? 'We couldn’t reach the event' : 'Your photo isn’t on the wall yet'}
          body={view.state === 'failed'
            ? 'Check your connection and try again.'
            : 'If the hosts approve photos first, it shows up here as soon as they do.'}
        >
          <button
            type="button"
            onClick={() => { void load(); }}
            className="pressable inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/[0.08] px-4 font-label text-[11px] uppercase tracking-wide text-brand-fg"
          >
            <RefreshCw className="h-4 w-4" aria-hidden />
            Try again
          </button>
        </BeamyNote>
        <AlbumOptIn surface="handoff" look="page" className="mx-auto mt-5 max-w-sm" />
      </div>
    );
  }

  const { post } = view;
  const isVideo = post.media_type === 'video';
  return (
    <section aria-label="Your photo from the booth" className="mb-7 flex flex-col items-center gap-4 animate-rise-in">
      <p className="font-label text-[10px] uppercase tracking-luxe text-[color:var(--color-accent)]/80">
        Fresh from the booth
      </p>
      <div
        className="relative w-[min(70vw,280px)] overflow-hidden rounded-2xl glow-accent"
        style={{ boxShadow: '0 0 0 1px rgba(var(--accent-rgb),0.45), 0 18px 40px -16px rgba(0,0,0,0.7)' }}
        data-ph-block
      >
        {isVideo ? (
          <video src={post.image_url} controls playsInline muted loop autoPlay className="block w-full" style={{ aspectRatio: post.width && post.height ? `${post.width}/${post.height}` : '9/16' }} />
        ) : (
          <img src={post.image_url} alt="Your photo from the booth" className="block w-full" />
        )}
      </div>
      <KeepShotActions dataUrl={post.image_url} mediaType={isVideo ? 'video' : 'image'} className="w-full max-w-sm" />
      <AlbumOptIn surface="handoff" look="page" className="w-full max-w-sm" />
    </section>
  );
}
