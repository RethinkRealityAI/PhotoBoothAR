/**
 * Hands one shot to the background queue (lib/pinQueue): a fresh one from the
 * review screen, or one this phone still had from an earlier visit
 * (lib/unsentShots). Lives outside Booth because the shot outlives it.
 */
import { track } from '../../lib/telemetry';
import { postSendFailed, postSent } from '../../lib/funnelEvents';
import { submitPostDetailed, type SubmitPostResult } from '../../lib/db';
import { createOnePost, pinQueue, type PinOutcome, type SendOutcome } from '../../lib/pinQueue';
import { addCompletedChallenge, savePhoto } from '../../lib/session';
import { waitsForCheck } from '../../lib/photoAi/landing';
import { shotKeeper, type UnsentShot } from '../../lib/unsentShots';
import { lookAtPhoto } from './useLandings';

/** The upload waits for the phone's own storage at most this long. */
const NOTE_MS = 1000;
const soon = (p: Promise<void>) => Promise.race([p, new Promise<void>((r) => { setTimeout(r, NOTE_MS); })]);

export function queueShot(
  shot: UnsentShot,
  blob: Blob,
  opts: { timeoutMs: number; photoAi: () => Parameters<typeof waitsForCheck>[1] },
): void {
  const { eventId, place, key } = shot;
  const one = createOnePost<SubmitPostResult>();
  const thumbUrl = URL.createObjectURL(blob);
  let counted = false;
  const note = (p: Partial<UnsentShot>) => { Object.assign(shot, p); return shotKeeper.note(shot); };

  pinQueue.add({
    place,
    placeKey: shot.placeKey,
    thumbUrl,
    isVideo: shot.isVideo,
    timeoutMs: opts.timeoutMs,
    send: async (): Promise<SendOutcome> => {
      // Sent on an earlier visit: only the pin is missing.
      if (shot.post) return { ok: true, postId: shot.post.id, token: shot.post.token, pendingApproval: shot.post.pendingApproval };
      const { post, error, deleteToken, checking } = await one.attempt(() => submitPostDetailed(eventId, { ...shot.input, blob }, {
        createOnce: one.create,
        uploadedPath: shot.path,
        needsToken: place !== null,
        onUploaded: (path) => soon(note({ path })),
      }));
      if (!post) {
        track(...postSendFailed(error ?? 'unknown', shot.media));
        return { ok: false, error: error ?? 'network' };
      }
      const pendingApproval = post.approved === false;
      if (!counted) {
        counted = true; // two attempts can bring the same post home
        track(...postSent(shot.media, Date.now() - shot.createdAt, pendingApproval));
        savePhoto(eventId, {
          id: post.id,
          image_url: post.image_url,
          media_type: shot.isVideo ? 'video' : 'image',
          message: shot.input.message,
          createdAt: Date.now(),
          // This device's only copy of its proof (see Booth `keep`).
          deleteToken,
        });
        if (shot.input.challengeId) addCompletedChallenge(eventId, shot.input.challengeId);
        // On the wall it has arrived; for the map the pin is still to come.
        if (place === null || !deleteToken) void shotKeeper.drop(key);
        else void note({ post: { id: post.id, token: deleteToken, pendingApproval } });
      }
      // No token = this phone cannot prove the photo is its own, which
      // only pinning asks for: on the wall the photo is simply there.
      return deleteToken || place === null
        ? { ok: true, postId: post.id, token: deleteToken ?? '', pendingApproval, checking: waitsForCheck(checking, opts.photoAi()) }
        : { ok: false, error: 'not_yours' };
    },
    look: (sentPost) => lookAtPhoto(sentPost.id, sentPost.token),
    pin: async (sentPost, where): Promise<PinOutcome> => {
      const { pinPost } = await import('../../wanderwall/mapData');
      const res = await pinPost(sentPost, where);
      if (res.ok === false) return { ok: false, error: res.error };
      void shotKeeper.drop(key);
      track('wanderwall_pinned', { place: shot.placeKey, landmark: where.place !== '', from: 'booth' });
      return { ok: true };
    },
    save: () => {
      const a = document.createElement('a');
      a.href = thumbUrl;
      a.download = shot.filename;
      a.click();
    },
    release: () => {
      void shotKeeper.drop(key); // arrived, or the guest let it go
      URL.revokeObjectURL(thumbUrl);
    },
  });
}

/** Carry on with the shots an earlier visit to this booth could not send. */
export async function resumeUnsentShots(eventId: string, opts: { timeoutFor: (blob: Blob) => number; photoAi: () => Parameters<typeof waitsForCheck>[1] }): Promise<void> {
  for (const { shot, blob } of await shotKeeper.claim(eventId)) {
    track('unsent_shot_resumed', { media: shot.media, minutes: Math.round((Date.now() - shot.createdAt) / 60_000), had_file: shot.path !== null, had_post: shot.post !== null });
    queueShot(shot, blob, { timeoutMs: opts.timeoutFor(blob), photoAi: opts.photoAi });
  }
}
