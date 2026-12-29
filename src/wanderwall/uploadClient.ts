/**
 * Sends photos and clips picked on the map: posts each one to the event the
 * map's camera button leads to, then pins it. The queue is the booth's own
 * (lib/pinQueue), so a lost connection, a retry and leaving the page all behave
 * the same in both.
 */
import { supabase } from '../lib/supabase';
import { getUploadSettings, submitPostDetailed, type SubmitPostResult } from '../lib/db';
import { normalizeResolvedFeatures } from '../lib/features';
import { createOnePost, pinQueue, type PinOutcome, type SendOutcome } from '../lib/pinQueue';
import { placeLine } from '../lib/photoAi/captionIdeas';
import { waitsForCheck } from '../lib/photoAi/landing';
import { anyPhotoAi, type PhotoAiFeatures } from '../lib/photoAi/spec';
import { getGuestName, savePhoto } from '../lib/session';
import { track } from '../lib/telemetry';
import { normalizeUploadMaxMb, uploadMaxMbFor } from '../lib/uploadLimits';
import { lookAtPhoto } from '../components/booth/useLandings';
import { placeKey, type PickedPlace } from './geo';
import { pinPost } from './mapData';
import { uploadTimeout, withoutPlace, type UploadRules } from './upload';

/** Whether visitors may upload to this event, by the host's own upload setting. Null = no. */
export async function fetchUploadRules(target: string): Promise<UploadRules | null> {
  const [settings, event, features] = await Promise.all([
    getUploadSettings(target),
    supabase.from('events').select('status, config').eq('slug', target).maybeSingle(),
    supabase.rpc('event_features', { p_slug: target }),
  ]);
  if (event.error) console.error('[wanderwall] upload rules', event.error);
  if (!event.data || event.data.status !== 'live' || settings === null) return null;
  // A passcode given on the event's upload page counts here too, for this visit.
  if (settings.open !== true && !unlocked(target)) return null;
  const config = (event.data.config ?? {}) as Record<string, unknown>;
  return {
    target,
    maxMb: uploadMaxMbFor(normalizeUploadMaxMb(config.uploadMaxMb)),
    video: normalizeResolvedFeatures(features.data).videoEnabled,
  };
}

function unlocked(target: string): boolean {
  try {
    return sessionStorage.getItem(`pbar.upload.${target}`) === '1';
  } catch {
    return false;
  }
}

export interface Pick {
  id: string;
  file: File;
  isVideo: boolean;
  thumbUrl: string;
}

/** A light picture for the sheet and the note. Null = this browser cannot open the file. */
export async function readPick(file: File): Promise<Pick | null> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  if (file.type.startsWith('video/')) return { id, file, isVideo: true, thumbUrl: URL.createObjectURL(file) };
  try {
    const bitmap = await createImageBitmap(file, { resizeWidth: 560, resizeQuality: 'medium' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const small = await new Promise<Blob | null>((r) => { canvas.toBlob(r, 'image/jpeg', 0.82); });
    return small ? { id, file, isVideo: false, thumbUrl: URL.createObjectURL(small) } : null;
  } catch {
    return null;
  }
}

function clipSize(url: string): Promise<{ width?: number; height?: number; durationMs?: number }> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const none = window.setTimeout(() => resolve({}), 8000);
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      window.clearTimeout(none);
      resolve({
        width: v.videoWidth || undefined, height: v.videoHeight || undefined,
        durationMs: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : undefined,
      });
    };
    v.onerror = () => { window.clearTimeout(none); resolve({}); };
    v.src = url;
  });
}

/** Hands one pick to the queue. The queue owns its thumbnail from here on. */
export function queueUpload(pick: Pick, place: PickedPlace, target: string, photoAi: PhotoAiFeatures): void {
  const key = placeKey(place.cc, place.city, place.place);
  const { file, isVideo, thumbUrl } = pick;
  // Several attempts at one file still make one post, and a file that is up stays up.
  const one = createOnePost<SubmitPostResult>();
  let path: string | null = null;
  pinQueue.add({
    place, placeKey: key, thumbUrl, isVideo, timeoutMs: uploadTimeout(file.size),
    send: async (): Promise<SendOutcome> => {
      const ready = isVideo ? { blob: await withoutPlace(file), ...(await clipSize(thumbUrl)) } : await redraw(file);
      const guestName = getGuestName(target);
      const { post, error, deleteToken, checking } = await one.attempt(() => submitPostDetailed(target, {
        ...ready,
        mediaType: isVideo ? 'video' : 'image',
        guestName: guestName || undefined,
        ...(anyPhotoAi(photoAi) ? { place: placeLine(place) } : {}),
      }, {
        createOnce: one.create,
        uploadedPath: path,
        needsToken: true,
        onUploaded: async (at) => { path = at; },
      }));
      if (!post) return { ok: false, error: error ?? 'network' };
      savePhoto(target, { id: post.id, image_url: post.image_url, media_type: isVideo ? 'video' : 'image', createdAt: Date.now(), deleteToken });
      return deleteToken
        ? { ok: true, postId: post.id, token: deleteToken, pendingApproval: post.approved === false, checking: waitsForCheck(checking, photoAi) }
        : { ok: false, error: 'not_yours' };
    },
    look: (sent) => lookAtPhoto(sent.id, sent.token),
    pin: async (sent, where): Promise<PinOutcome> => {
      const res = await pinPost(sent, where);
      if (res.ok === false) return { ok: false, error: res.error };
      track('wanderwall_pinned', { place: key, landmark: where.place !== '', from: 'upload' });
      return { ok: true };
    },
    save: () => {
      // it is already in the guest's own photos; this is the way out the note offers
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    },
    release: () => URL.revokeObjectURL(thumbUrl),
  });
}

/** Drawn again at wall size, which also leaves the photo's location behind. */
async function redraw(file: File): Promise<{ blob: Blob; width: number; height: number }> {
  const { compositeUpload } = await import('../components/booth/capture');
  const srcUrl = URL.createObjectURL(file);
  try {
    return await compositeUpload({ srcUrl, frameUrl: null, srcType: file.type });
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}
