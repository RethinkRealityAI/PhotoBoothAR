/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photo AI, the browser's half of the wire: every read and write any screen
 * needs. Nothing here throws; a failure is a value the caller can word.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { fileToImagePart } from '../imageInput';
import { supabase } from '../supabase';
import {
  NO_PHOTO_AI, readFeatures, readPicks, readPlatform, readTripStory,
  type HighlightPicks, type PhotoAiFeatures, type PhotoAiPlatform, type PhotoAiSummary, type TripStory,
} from './spec';

// ── What is on for this event ───────────────────────────────────────────────

const known = new Map<string, Promise<PhotoAiFeatures>>();

/** Asked once per event and visit. A failed read is "off" now and asked again next time. */
export function fetchPhotoAi(slug: string): Promise<PhotoAiFeatures> {
  const hit = known.get(slug);
  if (hit) return hit;
  const ask = (async () => {
    try {
      const { data, error } = await supabase.rpc('photo_ai_for', { p_slug: slug });
      if (error) throw error;
      return readFeatures(data);
    } catch (e) {
      console.warn('[photoAi] photo_ai_for', e);
      known.delete(slug);
      return NO_PHOTO_AI;
    }
  })();
  known.set(slug, ask);
  return ask;
}

/** After a host or an admin changed a switch. */
export function forgetPhotoAi(): void {
  known.clear();
}

/** All off until the answer arrives, so nothing flashes in and out. Pass '' to ask nothing (legacy events). */
export function usePhotoAi(slug: string): PhotoAiFeatures {
  const [features, setFeatures] = useState<PhotoAiFeatures>(NO_PHOTO_AI);
  useEffect(() => {
    let live = true;
    setFeatures(NO_PHOTO_AI);
    if (slug !== '') void fetchPhotoAi(slug).then((f) => { if (live) setFeatures(f); });
    return () => { live = false; };
  }, [slug]);
  return features;
}

/** Is Photo AI offered on this event at all (platform switch and rollout list)? */
export async function fetchPhotoAiOffered(slug: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('photo_ai_offered', { p_slug: slug });
  if (error) console.warn('[photoAi] photo_ai_offered', error);
  return data === true;
}

// ── The photo-ai function ───────────────────────────────────────────────────

export type PhotoAiResult<T> = { ok: true; value: T } | { ok: false; error: string };

async function call<T>(body: Record<string, unknown>, read: (data: Record<string, unknown>) => T): Promise<PhotoAiResult<T>> {
  try {
    const { data, error } = await supabase.functions.invoke('photo-ai', { body });
    if (error) {
      if (error instanceof FunctionsHttpError) {
        const answer = (await error.context.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: answer?.error ?? 'network' };
      }
      return { ok: false, error: 'network' };
    }
    return { ok: true, value: read((data ?? {}) as Record<string, unknown>) };
  } catch (e) {
    console.warn('[photoAi]', body.action, e);
    return { ok: false, error: 'network' };
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Three caption ideas for a photo that has not been sent yet. Sends a 640 px copy; nothing is stored. */
export async function suggestCaptions(eventSlug: string, sessionId: string, photo: Blob, place = '', avoid: string[] = []): Promise<PhotoAiResult<string[]>> {
  const image = await fileToImagePart(photo, 640, 0.8);
  if (!image) return { ok: false, error: 'bad_image' };
  return call({ action: 'captions', eventSlug, sessionId, image, place, avoid }, (d) => strings(d.captions));
}

export interface PhotoIdeas {
  /** 'none' = this photo was never sent for a check. */
  status: 'none' | 'checking' | 'ok' | 'flagged' | 'skipped';
  /** On the wall or map now. */
  approved: boolean;
  captions: string[];
  message: string;
}

/** Where the guest's own photo stands, and its caption ideas. */
export function fetchPhotoIdeas(postId: string, deleteToken: string): Promise<PhotoAiResult<PhotoIdeas>> {
  return call({ action: 'photo_ideas', postId, deleteToken }, (d) => ({
    status: d.status === 'checking' || d.status === 'ok' || d.status === 'flagged' || d.status === 'skipped' ? d.status : 'none',
    approved: d.approved === true,
    captions: strings(d.captions),
    message: typeof d.message === 'string' ? d.message : '',
  }));
}

/**
 * Change the caption on the guest's own photo. Errors worth their own words:
 * 'not_suitable' (the safety check said no), 'host_approves' (this host reads
 * every photo first), 'held', 'rate_limited', 'off'.
 */
export function editCaption(postId: string, deleteToken: string, message: string): Promise<PhotoAiResult<string>> {
  return call({ action: 'edit_caption', postId, deleteToken, message }, (d) => (typeof d.message === 'string' ? d.message : ''));
}

/** Null value = no story for that day: `reason` in the server's words is folded into the error. */
export async function fetchTripStory(mapSlug: string, day: string): Promise<PhotoAiResult<TripStory>> {
  const res = await call({ action: 'story', mapSlug, day }, (d) => ({ story: readTripStory(d.story), reason: String(d.reason ?? 'none') }));
  if (res.ok === false) return res;
  return res.value.story ? { ok: true, value: res.value.story } : { ok: false, error: res.value.reason };
}

// ── Highlights ──────────────────────────────────────────────────────────────

export interface Highlight { postId: string; pinned: boolean }

/** Best first. Empty when the feature is off or nothing has been scored; null when it could not be read. */
export async function fetchHighlights(slug: string, limit = 24): Promise<Highlight[] | null> {
  const { data, error } = await supabase.rpc('event_highlights', { p_slug: slug, p_limit: limit });
  if (error) {
    console.warn('[photoAi] event_highlights', error);
    return null;
  }
  return ((data ?? []) as { post_id: string; pinned: boolean }[]).map((r) => ({ postId: r.post_id, pinned: r.pinned }));
}

export async function fetchHighlightPicks(slug: string): Promise<HighlightPicks | null> {
  const { data, error } = await supabase.from('app_settings').select('value').eq('event_id', slug).eq('key', 'highlights').maybeSingle();
  if (error) {
    console.warn('[photoAi] highlight picks', error);
    return null;
  }
  return readPicks(data?.value);
}

export async function saveHighlightPicks(slug: string, picks: HighlightPicks): Promise<boolean> {
  const { error } = await supabase.from('app_settings')
    .upsert({ event_id: slug, key: 'highlights', value: picks, updated_at: new Date().toISOString() }, { onConflict: 'event_id,key' });
  if (error) console.error('[photoAi] save highlight picks', error);
  return !error;
}

// ── Held photos ─────────────────────────────────────────────────────────────

export interface HeldPhoto {
  post_id: string;
  event_id: string;
  event_name: string | null;
  image_url: string;
  media_type: 'image' | 'video';
  guest_name: string | null;
  message: string | null;
  reason: string | null;
  created_at: string;
}

/** Photos waiting for a decision: one event for its host, every event (null) for platform admins. */
export async function fetchHeldPhotos(slug: string | null): Promise<HeldPhoto[] | null> {
  const { data, error } = await supabase.rpc('photo_ai_held', { p_slug: slug });
  if (error) {
    console.warn('[photoAi] photo_ai_held', error);
    return null;
  }
  return (data ?? []) as HeldPhoto[];
}

/** Photos the check is looking at this moment (a few seconds each). Null when the read failed. */
export async function fetchCheckingIds(slug: string): Promise<string[] | null> {
  const { data, error } = await supabase.from('post_checks').select('post_id').eq('event_id', slug).eq('status', 'checking').limit(200);
  if (error) {
    console.warn('[photoAi] post_checks', error);
    return null;
  }
  return (data ?? []).map((r) => r.post_id as string);
}

export async function decideHeldPhoto(postId: string, approve: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('photo_ai_decide', { p_post: postId, p_approve: approve });
  if (error) console.error('[photoAi] photo_ai_decide', error);
  return !error && data === true;
}

// ── Platform admin ──────────────────────────────────────────────────────────

export async function fetchPlatform(): Promise<PhotoAiPlatform | null> {
  const { data, error } = await supabase.from('platform_settings').select('value').eq('key', 'photo_ai').maybeSingle();
  if (error || !data) {
    console.warn('[photoAi] platform switch', error);
    return null;
  }
  return readPlatform(data.value);
}

export async function savePlatform(next: PhotoAiPlatform): Promise<boolean> {
  const { data, error } = await supabase.from('platform_settings').update({ value: next }).eq('key', 'photo_ai').select('key');
  if (error) console.error('[photoAi] save platform switch', error);
  forgetPhotoAi();
  return !error && (data?.length ?? 0) > 0;
}

export async function fetchSummary(days = 7): Promise<PhotoAiSummary | null> {
  const { data, error } = await supabase.rpc('photo_ai_summary', { p_days: days });
  if (error || !data) {
    console.warn('[photoAi] photo_ai_summary', error);
    return null;
  }
  return data as PhotoAiSummary;
}

export interface AdminTripStory extends TripStory { mapId: string; hidden: boolean; edited: boolean; updatedAt: string }

/** Stories already written: one map for its host, every map (null) for platform admins. */
export async function fetchTripStories(mapSlug: string | null): Promise<AdminTripStory[] | null> {
  let q = supabase.from('trip_stories').select('map_id, day, status, title, body, photo_count, edited, updated_at').order('updated_at', { ascending: false }).limit(200);
  if (mapSlug !== null) q = q.eq('map_id', mapSlug);
  const { data, error } = await q;
  if (error) {
    console.warn('[photoAi] trip_stories', error);
    return null;
  }
  return (data ?? []).flatMap((r) => {
    const story = readTripStory(r);
    return story ? [{ ...story, mapId: r.map_id as string, hidden: r.status === 'hidden', edited: r.edited === true, updatedAt: r.updated_at as string }] : [];
  });
}

export async function editTripStory(mapSlug: string, day: string, patch: { hidden?: boolean; title?: string; body?: TripStory['body'] }): Promise<boolean> {
  const { data, error } = await supabase.rpc('edit_trip_story', {
    p_map: mapSlug, p_day: day, p_hidden: patch.hidden ?? null, p_title: patch.title ?? null, p_body: patch.body ?? null,
  });
  if (error) console.error('[photoAi] edit_trip_story', error);
  return !error && data === true;
}
