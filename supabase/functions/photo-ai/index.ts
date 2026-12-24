/**
 * photo-ai: everything Beamwall asks an AI about guests' photos.
 *
 * POST JSON, `action` =
 *   'check'        { postId }
 *        Looks at one new photo: safe to show, search tags, quality, caption
 *        ideas. Called by submit-post right after it saves the post. Anyone may
 *        call it, because it can only act on a photo that is still waiting
 *        (post_checks.status = 'checking', claimed once). -> { status }
 *   'captions'     { eventSlug, sessionId, image: { data, mimeType }, place?, avoid? }
 *        Caption ideas for a photo the guest has not posted yet, asked for by a
 *        tap; `avoid` = ideas already shown. Nothing is stored. -> { captions: string[] }
 *   'photo_ideas'  { postId, deleteToken }
 *        The guest's own photo: where its check stands, and its caption ideas.
 *        -> { status, approved, captions, message }
 *   'edit_caption' { postId, deleteToken, message }
 *        The guest rewrites the caption on their own photo. New words get a
 *        quick safety check first. -> { message }
 *   'story'        { mapSlug, day }
 *        The travel diary for one day of a map, written once and kept.
 *        -> { story } | { story: null, reason }
 *
 * WHO MAY: public.photo_ai_for(slug) (migration 068) decides per event and per
 * feature. Ownership of a photo is the per-post secret of migration 035.
 *
 * FAILS OPEN: a party never waits on Google. A check that errors, times out or
 * hits the daily limit lets the photo out as 'skipped'; if this function dies
 * mid-way, photo_ai_sweep() does the same within two minutes.
 *
 * NEVER: recognise people, log guests' words or pictures, or send a guest's
 * name to the trip story.
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from '@supabase/supabase-js';
import { geminiUsage, logAiCall, NO_USAGE, type AiFeature, type TokenUsage } from './aiLog.ts';
import {
  CAPTION_MAX, CAPTION_PROMPT, CAPTION_SCHEMA, CHECK_PROMPT, CHECK_SCHEMA, STORY_PROMPT, STORY_SCHEMA,
  TEXT_CHECK_PROMPT, TEXT_CHECK_SCHEMA, avoidText, checkText, cleanCaptions, fenced, readCheck, readGemini, type GeminiOutcome,
} from './prompt.ts';
import { STORY_MIN_PHOTOS, readStory, storyStops, storyText, type StoryPin } from './story.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const POSTS_BUCKET = 'posts';
const MODEL_DEFAULT = 'gemini-3.5-flash-lite';
const IMAGE_TIMEOUT_MS = 12_000;
/** Together with the download this stays under the sweep's 45 seconds. */
const VIDEO_TIMEOUT_MS = 25_000;
const TEXT_TIMEOUT_MS = 8_000;
const STORY_TIMEOUT_MS = 20_000;
/** Bigger clips are not looked at: they would not fit in this function's memory. */
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_B64 = 3_000_000; // a caption request sends a small preview
const DAILY_MAX_DEFAULT = 5000;

const HOUR = 60 * 60 * 1000;
const CAPTIONS_PER_SESSION = 15;
const CAPTIONS_PER_IP = 200; // one venue shares one address
const CAPTIONS_PER_DAY = 1500;
const EDITS_PER_POST = 12;
const STORY_PER_IP = 30;
const STORY_BUILDS_PER_DAY = 60;
/** A day still being lived is rewritten at most this often. */
const STORY_REFRESH_MS = 20 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_MIME_RE = /^image\/(png|jpeg|webp)$/i;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function serviceClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}
type Client = ReturnType<typeof serviceClient>;

function clientIp(req: Request): string {
  const first = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  return first && first.length <= 64 ? first : 'unknown';
}

/** Runs after the answer is sent, without the runtime stopping it. */
function later(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(p);
}

/** Fixed-window counter in guest_quota (the same table and pattern as submit-post). */
async function bumpQuota(sb: Client, eventSlug: string, key: string, windowMs: number, max: number): Promise<boolean> {
  const { data: q, error } = await sb.from('guest_quota').select('window_start, post_count')
    .eq('event_id', eventSlug).eq('session_id', key).maybeSingle();
  if (error) throw error;
  if (!q || Date.now() - new Date(q.window_start).getTime() > windowMs) {
    const { error: e } = await sb.from('guest_quota').upsert(
      { event_id: eventSlug, session_id: key, window_start: new Date().toISOString(), post_count: 1 },
      { onConflict: 'event_id,session_id' },
    );
    if (e) throw e;
    return true;
  }
  if (q.post_count >= max) return false;
  const { error: e } = await sb.from('guest_quota').update({ post_count: q.post_count + 1 })
    .eq('event_id', eventSlug).eq('session_id', key);
  if (e) throw e;
  return true;
}

interface Features { safety: boolean; search: boolean; highlights: boolean; captions: boolean; story: boolean }

async function featuresFor(sb: Client, slug: string): Promise<Features> {
  const { data, error } = await sb.rpc('photo_ai_for', { p_slug: slug });
  if (error) throw error;
  const f = (data ?? {}) as Record<string, unknown>;
  return { safety: f.safety === true, search: f.search === true, highlights: f.highlights === true, captions: f.captions === true, story: f.story === true };
}

/** True once today's calls, over all events, reach the platform's own ceiling. */
async function overDailyLimit(sb: Client): Promise<boolean> {
  const [{ data: setting }, { count, error }] = await Promise.all([
    sb.from('platform_settings').select('value').eq('key', 'photo_ai').maybeSingle(),
    sb.from('ai_calls').select('id', { count: 'exact', head: true })
      .gte('created_at', new Date(Date.now() - 24 * HOUR).toISOString())
      .in('feature', ['photo_check', 'caption', 'trip_story']),
  ]);
  if (error) return false;
  const max = (setting?.value as { dailyMax?: unknown } | null)?.dailyMax;
  return (count ?? 0) >= (typeof max === 'number' && max >= 0 ? max : DAILY_MAX_DEFAULT);
}

// ── Gemini ──────────────────────────────────────────────────────────────────

function modelName(): string {
  const raw = Deno.env.get('GEMINI_MODEL_PHOTO')?.trim().replace(/^["']|["']$/g, '');
  return raw && /^[a-z0-9.-]+$/i.test(raw) ? raw : MODEL_DEFAULT;
}

interface Ask {
  feature: AiFeature;
  system: string;
  parts: Record<string, unknown>[];
  schema: unknown;
  maxTokens: number;
  timeoutMs: number;
  resolution?: 'MEDIA_RESOLUTION_LOW' | 'MEDIA_RESOLUTION_MEDIUM';
  eventSlug: string;
  orgId: string | null;
  meta?: Record<string, string | number | boolean | null>;
}

async function askGemini(sb: Client, ask: Ask): Promise<GeminiOutcome> {
  const model = modelName();
  const startedAt = Date.now();
  let usage: TokenUsage = NO_USAGE;
  let out: GeminiOutcome;
  const key = Deno.env.get('GEMINI_API_KEY')?.trim().replace(/^["']|["']$/g, '');
  if (!key) {
    out = { kind: 'error', code: 'no_key' };
  } else {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: ask.system }] },
          contents: [{ role: 'user', parts: ask.parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: ask.schema,
            maxOutputTokens: ask.maxTokens,
            ...(ask.resolution ? { mediaResolution: ask.resolution } : {}),
          },
          // We need its verdict on borderline pictures, not a refusal to look.
          // Google's own hard limits still apply and come back as 'blocked'.
          safetySettings: ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT']
            .map((c) => ({ category: `HARM_CATEGORY_${c}`, threshold: 'BLOCK_NONE' })),
        }),
        signal: AbortSignal.timeout(ask.timeoutMs),
      });
      const text = await res.text();
      let body: unknown = null;
      try { body = JSON.parse(text); } catch { /* not JSON: the status says enough */ }
      usage = geminiUsage(body);
      out = readGemini(res.status, body);
      if (out.kind === 'error') console.error('[photo-ai] gemini', ask.feature, out.code, (body as { error?: { message?: string } } | null)?.error?.message ?? '');
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError');
      out = { kind: 'error', code: timedOut ? 'timeout' : 'network' };
      if (!timedOut) console.error('[photo-ai] gemini fetch', ask.feature, e);
    }
  }
  later(logAiCall(sb, {
    feature: ask.feature,
    model,
    ok: out.kind !== 'error',
    errorCode: out.kind === 'error' ? out.code : null,
    eventSlug: ask.eventSlug,
    orgId: ask.orgId,
    latencyMs: Date.now() - startedAt,
    usage,
    meta: { ...ask.meta, blocked: out.kind === 'blocked' },
  }));
  return out;
}

function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  return btoa(parts.join(''));
}

/** The posts-bucket key of a post's public address, or null (same rules as submit-post's objectKeyForUrl). */
function objectKey(url: unknown): string | null {
  const origin = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  const prefix = `${origin}/storage/v1/object/public/${POSTS_BUCKET}/`;
  if (typeof url !== 'string' || !origin || !url.startsWith(prefix)) return null;
  const key = url.slice(prefix.length).split(/[?#]/)[0];
  return !key || key.includes('..') || key.startsWith('/') ? null : key;
}

function mimeOf(key: string, isVideo: boolean): string {
  const ext = key.split('.').pop()?.toLowerCase();
  if (isVideo) return ext === 'mp4' ? 'video/mp4' : 'video/webm';
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
}

// ── check ───────────────────────────────────────────────────────────────────

async function finish(sb: Client, postId: string, status: 'ok' | 'flagged' | 'skipped', reason: string | null, more: Record<string, unknown> = {}): Promise<Response> {
  const { data, error } = await sb.rpc('finish_post_check', { p_post: postId, p_status: status, p_reason: reason, ...more });
  // the sweep will let the photo out
  if (error) throw error;
  return json(200, { status: data ?? status });
}

async function handleCheck(sb: Client, body: Record<string, unknown>): Promise<Response> {
  const { postId } = body;
  if (typeof postId !== 'string' || !UUID_RE.test(postId)) return json(400, { error: 'invalid_post_id' });

  const { data: claimed, error: claimErr } = await sb.from('post_checks')
    .update({ claimed_at: new Date().toISOString() })
    .eq('post_id', postId).eq('status', 'checking').is('claimed_at', null)
    .select('post_id, event_id, place').maybeSingle();
  if (claimErr) throw claimErr;
  if (!claimed) return json(200, { status: 'not_waiting' });

  try {
    const slug = claimed.event_id as string;
    const [features, { data: post, error: postErr }, { data: event }, over] = await Promise.all([
      featuresFor(sb, slug),
      sb.from('posts').select('image_url, media_type, message, guest_name').eq('id', postId).maybeSingle(),
      sb.from('events').select('name, org_id').eq('slug', slug).maybeSingle(),
      overDailyLimit(sb),
    ]);
    if (postErr) throw postErr;
    if (!post) return json(200, { status: 'gone' });
    if (over) return await finish(sb, postId, 'skipped', 'daily_limit');

    const isVideo = post.media_type === 'video';
    const key = objectKey(post.image_url);
    if (!key) return await finish(sb, postId, 'skipped', 'not_ours');
    // size first: a big clip must not be pulled into memory to find out it is big
    const slash = key.lastIndexOf('/');
    const { data: listed } = await sb.storage.from(POSTS_BUCKET).list(key.slice(0, slash), { search: key.slice(slash + 1), limit: 1 });
    const size = (listed?.[0]?.metadata as { size?: number } | null)?.size ?? 0;
    if (size > (isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) return await finish(sb, postId, 'skipped', 'too_large');

    const { data: file, error: dlErr } = await sb.storage.from(POSTS_BUCKET).download(key);
    if (dlErr || !file) return await finish(sb, postId, 'skipped', 'no_file');
    const bytes = new Uint8Array(await file.arrayBuffer());

    const out = await askGemini(sb, {
      feature: 'photo_check',
      system: CHECK_PROMPT,
      parts: [
        { inlineData: { mimeType: mimeOf(key, isVideo), data: toBase64(bytes) } },
        { text: checkText({
          eventName: (event?.name as string | undefined) ?? '',
          place: (claimed.place as string | null) ?? '',
          message: (post.message as string | null) ?? '',
          guestName: (post.guest_name as string | null) ?? '',
        }) },
      ],
      schema: CHECK_SCHEMA,
      maxTokens: 900,
      timeoutMs: isVideo ? VIDEO_TIMEOUT_MS : IMAGE_TIMEOUT_MS,
      resolution: isVideo ? 'MEDIA_RESOLUTION_LOW' : 'MEDIA_RESOLUTION_MEDIUM',
      eventSlug: slug,
      orgId: (event?.org_id as string | undefined) ?? null,
      meta: { video: isVideo, bytes: bytes.length },
    });

    if (out.kind === 'blocked') {
      return features.safety
        ? await finish(sb, postId, 'flagged', 'blocked')
        : await finish(sb, postId, 'skipped', 'blocked');
    }
    if (out.kind === 'error') return await finish(sb, postId, 'skipped', out.code);
    const result = readCheck(out.value);
    if (!result) return await finish(sb, postId, 'skipped', 'bad_answer');
    const flagged = features.safety && result.flagged;
    return await finish(sb, postId, flagged ? 'flagged' : 'ok', flagged ? result.reason : null, {
      p_score: features.highlights ? result.score : null,
      p_blurry: features.highlights ? result.blurry : null,
      p_tags: features.search ? result.tags : [],
      p_captions: features.captions ? result.captions : [],
    });
  } catch (e) {
    console.error('[photo-ai] check', e);
    return await finish(sb, postId, 'skipped', 'internal');
  }
}

// ── captions before posting ─────────────────────────────────────────────────

async function handleCaptions(sb: Client, body: Record<string, unknown>, ip: string): Promise<Response> {
  const { eventSlug, sessionId, image, place, avoid } = body;
  if (typeof eventSlug !== 'string' || !SLUG_RE.test(eventSlug)) return json(400, { error: 'invalid_event' });
  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) return json(400, { error: 'invalid_session_id' });
  const img = (image ?? {}) as { data?: unknown; mimeType?: unknown };
  if (typeof img.data !== 'string' || !img.data || img.data.length > MAX_IMAGE_B64
    || typeof img.mimeType !== 'string' || !IMAGE_MIME_RE.test(img.mimeType)) {
    return json(400, { error: 'invalid_image' });
  }
  const { data: event, error } = await sb.from('events').select('name, org_id, status').eq('slug', eventSlug).maybeSingle();
  if (error) throw error;
  if (!event || event.status !== 'live') return json(403, { error: 'event_not_live' });
  if (!(await featuresFor(sb, eventSlug)).captions) return json(403, { error: 'off' });
  const day = new Date().toISOString().slice(0, 10);
  if (!(await bumpQuota(sb, eventSlug, `cap:${sessionId}`, HOUR, CAPTIONS_PER_SESSION))
    || !(await bumpQuota(sb, eventSlug, `capip:${ip}`, HOUR, CAPTIONS_PER_IP))
    || !(await bumpQuota(sb, eventSlug, `capday:${day}`, 24 * HOUR, CAPTIONS_PER_DAY))
    || (await overDailyLimit(sb))) {
    return json(429, { error: 'rate_limited' });
  }
  const out = await askGemini(sb, {
    feature: 'caption',
    system: CAPTION_PROMPT,
    parts: [
      { inlineData: { mimeType: img.mimeType, data: img.data } },
      { text: `Event: ${fenced(String(event.name ?? ''))}\n${typeof place === 'string' && place.trim() ? `Taken at: ${fenced(place.slice(0, 120))}` : 'Taken at: not known'}${avoidText(avoid)}` },
    ],
    schema: CAPTION_SCHEMA,
    maxTokens: 300,
    timeoutMs: IMAGE_TIMEOUT_MS,
    resolution: 'MEDIA_RESOLUTION_LOW',
    eventSlug,
    orgId: (event.org_id as string | null) ?? null,
  });
  if (out.kind === 'error') return json(502, { error: 'ai_failed' });
  return json(200, { captions: out.kind === 'json' ? cleanCaptions((out.value as { captions?: unknown } | null)?.captions) : [] });
}

// ── the guest's own photo ───────────────────────────────────────────────────

interface OwnPost { id: string; event_id: string; approved: boolean; hidden: boolean; message: string | null }

/** The post, only for the device that holds its secret (migration 035). */
async function ownPost(sb: Client, body: Record<string, unknown>): Promise<OwnPost | Response> {
  const { postId, deleteToken } = body;
  if (typeof postId !== 'string' || !UUID_RE.test(postId)) return json(400, { error: 'invalid_post_id' });
  if (typeof deleteToken !== 'string' || !UUID_RE.test(deleteToken)) return json(400, { error: 'invalid_delete_token' });
  const { data: secret, error } = await sb.from('post_secrets').select('post_id').eq('post_id', postId).eq('token', deleteToken).maybeSingle();
  if (error) throw error;
  if (!secret) return json(403, { error: 'not_yours' });
  const { data: post, error: postErr } = await sb.from('posts').select('id, event_id, approved, hidden, message').eq('id', postId).maybeSingle();
  if (postErr) throw postErr;
  return post ? (post as OwnPost) : json(404, { error: 'post_not_found' });
}

async function handlePhotoIdeas(sb: Client, body: Record<string, unknown>): Promise<Response> {
  const post = await ownPost(sb, body);
  if (post instanceof Response) return post;
  const { data: check, error } = await sb.from('post_checks').select('status, captions').eq('post_id', post.id).maybeSingle();
  if (error) throw error;
  return json(200, {
    status: check?.status ?? 'none',
    approved: post.approved && !post.hidden,
    captions: check?.status === 'ok' ? check.captions : [],
    message: post.message ?? '',
  });
}

async function handleEditCaption(sb: Client, body: Record<string, unknown>): Promise<Response> {
  if (typeof body.message !== 'string') return json(400, { error: 'invalid_message' });
  const message = body.message.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CAPTION_MAX);
  const post = await ownPost(sb, body);
  if (post instanceof Response) return post;
  if (message === (post.message ?? '')) return json(200, { message });

  const [features, { data: event, error: evErr }, { data: check, error: chErr }] = await Promise.all([
    featuresFor(sb, post.event_id),
    sb.from('events').select('config, org_id').eq('slug', post.event_id).maybeSingle(),
    sb.from('post_checks').select('status, captions').eq('post_id', post.id).maybeSingle(),
  ]);
  if (evErr) throw evErr;
  if (chErr) throw chErr;
  if (!features.captions) return json(403, { error: 'off' });
  // A photo that was held back stays as the host will see it.
  if (check?.status === 'flagged') return json(403, { error: 'held' });
  if (!(await bumpQuota(sb, post.event_id, `cedit:${post.id}`, HOUR, EDITS_PER_POST))) return json(429, { error: 'rate_limited' });

  const ours = message === '' || ((check?.captions as string[] | undefined) ?? []).includes(message);
  if (!ours) {
    // The host approves every photo by hand: words they have not read cannot
    // appear on a photo they already let through.
    const mode = (event?.config as Record<string, unknown> | null)?.moderation;
    if (mode === 'pre' && post.approved) return json(403, { error: 'host_approves' });
    if (features.safety) {
      const out = await askGemini(sb, {
        feature: 'caption',
        system: TEXT_CHECK_PROMPT,
        parts: [{ text: fenced(message) }],
        schema: TEXT_CHECK_SCHEMA,
        maxTokens: 50,
        timeoutMs: TEXT_TIMEOUT_MS,
        eventSlug: post.event_id,
        orgId: (event?.org_id as string | null) ?? null,
        meta: { textOnly: true },
      });
      const flagged = out.kind === 'blocked' || (out.kind === 'json' && (out.value as { verdict?: unknown } | null)?.verdict === 'flag');
      if (flagged) return json(422, { error: 'not_suitable' });
    }
  }
  const { error } = await sb.from('posts').update({ message: message || null }).eq('id', post.id);
  if (error) throw error;
  return json(200, { message });
}

// ── trip story ──────────────────────────────────────────────────────────────

const STORY_COLS = 'map_id, day, status, title, body, photo_count, edited, updated_at';

function publicStory(row: Record<string, unknown>) {
  return { day: row.day, title: row.title, body: row.body, photoCount: row.photo_count, updatedAt: row.updated_at };
}

async function handleStory(sb: Client, body: Record<string, unknown>, ip: string): Promise<Response> {
  const { mapSlug, day } = body;
  if (typeof mapSlug !== 'string' || !SLUG_RE.test(mapSlug)) return json(400, { error: 'invalid_map' });
  if (typeof day !== 'string' || !DAY_RE.test(day) || !Number.isFinite(Date.parse(day))) return json(400, { error: 'invalid_day' });

  const [{ data: event, error: evErr }, features, { data: saved, error: savedErr }] = await Promise.all([
    sb.from('events').select('name, org_id, status, config').eq('slug', mapSlug).maybeSingle(),
    featuresFor(sb, mapSlug),
    sb.from('trip_stories').select(STORY_COLS).eq('map_id', mapSlug).eq('day', day).maybeSingle(),
  ]);
  if (evErr) throw evErr;
  if (savedErr) throw savedErr;
  if (!event || (event.status !== 'live' && event.status !== 'ended') || !features.story) return json(200, { story: null, reason: 'off' });
  if (saved?.status === 'hidden') return json(200, { story: null, reason: 'hidden' });
  const fresh = saved && (saved.edited || Date.now() - Date.parse(saved.updated_at as string) < STORY_REFRESH_MS);
  if (fresh) return json(200, { story: publicStory(saved) });

  // Photos of that local day are at most a day either side of it in UTC.
  const from = new Date(Date.parse(day) - 24 * HOUR).toISOString();
  const to = new Date(Date.parse(day) + 48 * HOUR).toISOString();
  const { data: rows, error: pinErr } = await sb.from('map_pins')
    .select('post_id, lat, lng, place, city, country, posts!inner(created_at, message, ai_tags, approved, hidden)')
    .eq('map_id', mapSlug)
    .eq('posts.approved', true).eq('posts.hidden', false)
    .gte('posts.created_at', from).lt('posts.created_at', to)
    .limit(1000);
  if (pinErr) throw pinErr;
  const pins: StoryPin[] = (rows ?? []).map((r) => {
    const p = r.posts as unknown as { created_at: string; message: string | null; ai_tags: string[] | null };
    return { postId: r.post_id, createdAt: p.created_at, lat: r.lat, lng: r.lng, place: r.place, city: r.city, country: r.country, tags: p.ai_tags ?? [], message: p.message ?? '' };
  });
  const stops = storyStops(pins, day);
  const photos = stops.reduce((n, s) => n + s.postIds.length, 0);
  if (photos < STORY_MIN_PHOTOS) return json(200, { story: null, reason: 'few_photos' });
  if (saved && saved.photo_count === photos) return json(200, { story: publicStory(saved) });

  const today = new Date().toISOString().slice(0, 10);
  if (!(await bumpQuota(sb, mapSlug, `storyip:${ip}`, HOUR, STORY_PER_IP))
    || !(await bumpQuota(sb, mapSlug, `storyday:${today}`, 24 * HOUR, STORY_BUILDS_PER_DAY))
    || (await overDailyLimit(sb))) {
    return saved ? json(200, { story: publicStory(saved) }) : json(429, { error: 'rate_limited' });
  }
  const mapTitle = ((event.config as { map?: { title?: unknown } } | null)?.map?.title);
  const out = await askGemini(sb, {
    feature: 'trip_story',
    system: STORY_PROMPT,
    parts: [{ text: storyText(day, typeof mapTitle === 'string' && mapTitle ? mapTitle : String(event.name ?? ''), stops) }],
    schema: STORY_SCHEMA,
    maxTokens: 1500,
    timeoutMs: STORY_TIMEOUT_MS,
    eventSlug: mapSlug,
    orgId: (event.org_id as string | null) ?? null,
    meta: { stops: stops.length, photos },
  });
  const story = out.kind === 'json' ? readStory(out.value, stops) : null;
  if (!story) return saved ? json(200, { story: publicStory(saved) }) : json(502, { error: 'ai_failed' });

  const row = { title: story.title, body: story.body, photo_count: photos, model: modelName(), updated_at: new Date().toISOString() };
  // A host may have edited or hidden it while we were writing: theirs stands.
  const write = saved
    ? sb.from('trip_stories').update(row).eq('map_id', mapSlug).eq('day', day).eq('edited', false).eq('status', 'ready')
    : sb.from('trip_stories').upsert({ map_id: mapSlug, day, ...row }, { onConflict: 'map_id,day', ignoreDuplicates: true });
  const { error: writeErr } = await write;
  if (writeErr) throw writeErr;
  const { data: now, error: nowErr } = await sb.from('trip_stories').select(STORY_COLS).eq('map_id', mapSlug).eq('day', day).maybeSingle();
  if (nowErr) throw nowErr;
  return json(200, now && now.status === 'ready' ? { story: publicStory(now) } : { story: null, reason: 'hidden' });
}

// ────────────────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }
  if (typeof body !== 'object' || body === null) return json(400, { error: 'invalid_json' });
  try {
    const sb = serviceClient();
    switch (body.action) {
      case 'check': return await handleCheck(sb, body);
      case 'captions': return await handleCaptions(sb, body, clientIp(req));
      case 'photo_ideas': return await handlePhotoIdeas(sb, body);
      case 'edit_caption': return await handleEditCaption(sb, body);
      case 'story': return await handleStory(sb, body, clientIp(req));
      default: return json(400, { error: 'unknown_action' });
    }
  } catch (err) {
    console.error('[photo-ai] internal error', err);
    return json(500, { error: 'internal' });
  }
});
