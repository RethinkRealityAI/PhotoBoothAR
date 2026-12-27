/**
 * submit-post — guest post submission for the multi-tenant platform.
 *
 * Two actions (JSON POST body):
 *   { action: 'init', eventSlug, sessionId, mediaType, contentType, ext }
 *     -> validates event is live, enforces the plan-tier post cap
 *        (403 { error: 'post_limit_reached' } when at/over), rate-limits per
 *        (event, session) [429 quota_exceeded], per (event, IP)
 *        [429 rate_limited] and per event/day [429 event_daily_cap], and
 *        returns a signed upload URL token: { path, token }.
 *   { action: 'finalize', eventSlug, sessionId, path, mediaType, ... }
 *     -> verifies the uploaded object (tenant-scoped path, size cap) and
 *        inserts the public.posts row via service role, then mints that post's
 *        delete token: { post, deleteToken? }. Honors events.config.moderation:
 *        'pre' inserts approved=false. Idempotent per object: a repeat
 *        finalize of a path that already has a post returns that post (no
 *        deleteToken), and the plan cap is re-checked here [403
 *        post_limit_reached] — init's check alone could be replayed past.
 *        With Photo AI on for the event (migration 068) the photo is looked at
 *        first: it goes in approved=false with a post_checks row, photo-ai is
 *        called after the guest has their answer, and it publishes the photo
 *        about two seconds later. `check: 'running'` says so. `post.approved`
 *        in the answer stays what the HOST's moderation mode means, so a guest
 *        is not told "waiting for the host" over a two-second look.
 *   { action: 'untag', eventSlug, postId, name }
 *     -> takes one tagged name off a photo (people[], migration 061):
 *        { people }. Anyone may REMOVE a name — a guest taking their own name
 *        off a photo someone else posted has no account to prove who they
 *        are, and removal can only ever reduce what the wall shows. Nothing
 *        can be ADDED this way; rate-limited per IP.
 *   { action: 'delete_post', eventSlug, postId, deleteToken, sessionId? }
 *     -> a guest removing their OWN moment: removes the storage object first,
 *        then the row: { deleted: true }. Deliberately NOT gated on the event
 *        being live — the wall closes, the right to withdraw your own photo
 *        does not.
 *
 * Anonymous guests never get direct write access to posts/storage; this
 * function is the only write path and enforces tenancy + quotas.
 *
 * SECURITY NOTE ON delete_post — READ BEFORE HARDENING ANYTHING ELSE.
 * Ownership is proved by a per-post SECRET (`post_secrets`, migration 035),
 * minted at finalize and returned exactly once, to the device that made the
 * post. It is never written onto the posts row and never leaves this function
 * again.
 *
 * It has to be a secret held off the posts row because the obvious cheaper
 * proof — matching the caller's session id against `posts.session_id`, which is
 * what shipped first — is forgeable by anyone looking at the wall:
 * `posts_public_read` (migration 003) lets anon SELECT every approved,
 * non-hidden post of a public event, the wall reads `select('*')` (src/lib/db.ts
 * fetchPostsResult), fetchLeaderboard selects session_id by name, and realtime
 * `postgres_changes` delivers the WHOLE ROW regardless of the client's column
 * list — which is why narrowing the SELECT could never have fixed it.
 *
 * Consequence, stated plainly: a post created BEFORE migration 035 has no
 * secret row, so a guest can no longer self-delete it (403 not_yours). Keeping
 * the old proof alive for those rows would mean keeping the hole open for them,
 * and the client only offers a Remove control where it holds a token — so the
 * closed door is visible rather than a button that lies.
 *
 * `sessionId` stays an accepted OPTIONAL field: when a caller sends one it is
 * checked against the row as a belt-and-braces extra, but it is no longer proof
 * of anything on its own.
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from '@supabase/supabase-js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const POSTS_BUCKET = 'posts';
const QUOTA_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const QUOTA_MAX_POSTS = 30;
/** Per-IP hourly cap. Deliberately well above the per-session cap: an event
 *  venue's guests usually share ONE NAT'd public IP, so this must hold a whole
 *  party, while still bounding a single abusive IP rotating session ids. */
// 600, not 150 (Dec 2026 audit): a 200-guest wedding on one venue Wi-Fi
// (or one carrier's CGNAT) could reach 150 in a busy hour and start getting
// 429s mid-party. 600 still stops one IP rotating session ids at scale.
const IP_QUOTA_MAX = 600;
/** Absolute per-event daily ceiling — applies to EVERY tier, including
 *  unlimited ones (an abuse backstop, not a plan limit). */
const EVENT_DAILY_MAX = 2000;
/** Events with NO upload rate limits at all (the three backstops above are
 *  skipped). Owner-approved, one slug at a time. It lives here and not in
 *  events.config because a host can write their own config. */
const UNMETERED_EVENTS = new Set(['solstice-voyage', 'brendan-39']); // Dapo, 2026-12-24 and 2026-12-27
/** Self-deletes per (event, session) per hour. A guest clearing out a night's
 *  worth of shots stays well inside it; a loop does not. */
const DELETE_QUOTA_MAX = 30;
/** Self-deletes per (event, IP) per hour. This is the one that matters: the
 *  session bucket is keyed on the session id the CALLER supplies, so a client
 *  deleting other guests' posts would open a fresh bucket for every victim.
 *  Set above a whole family sharing a venue's NAT but far below a wall. */
const DELETE_IP_QUOTA_MAX = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8MB
const MAX_VIDEO_BYTES = 60 * 1024 * 1024; // 60MB
/** Ceiling for an event's own events.config.uploadMaxMb (mirrors
 *  src/lib/uploadLimits.ts UPLOAD_MAX_MB; the posts bucket's file_size_limit
 *  must be at least this). */
const UPLOAD_MAX_MB = 1024;

/** Video cap for an event: its config.uploadMaxMb when larger than the default. */
function maxVideoBytesFor(config: unknown): number {
  const v = (config && typeof config === 'object') ? (config as Record<string, unknown>).uploadMaxMb : undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) return MAX_VIDEO_BYTES;
  return Math.max(MAX_VIDEO_BYTES, Math.min(UPLOAD_MAX_MB, Math.floor(v)) * 1024 * 1024);
}
/** Floors (Dec 2026 audit): production accepted two 0-byte MP4s from
 *  53 ms / 94 ms taps and showed them on the wall as blank tiles. A real
 *  booth photo is tens of KB and a real clip far more than 2 KB. */
const MIN_IMAGE_BYTES = 1024;
const MIN_VIDEO_BYTES = 2048;

/* The per-tier post cap and the legacy-slug list used to live here — the last
 * of five hand-kept mirrors of ENTITLEMENTS across the Deno functions.
 * public.resolve_features_raw (migration 028) owns them now.
 *
 * The abuse backstops below are NOT plan limits and deliberately stay local:
 * QUOTA_MAX_POSTS, IP_QUOTA_MAX, EVENT_DAILY_MAX and the byte ceilings bound
 * what one session, one venue or one event can do in an hour regardless of
 * what they paid, and no feature flag may raise them. */

const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp'];
const VIDEO_EXTS = ['webm', 'mp4'];
const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Does `supplied` prove ownership of the post `stored` was minted for?
 *
 * MIRRORS `tokensMatch` in src/lib/postDelete.ts (tested in postDelete.test.ts)
 * — Deno cannot import from src/, so that test file is the contract both halves
 * are written against, exactly as mediaUrl.test.ts holds objectKeyForUrl below.
 * Same two rules: a malformed or missing operand is `false` rather than a throw
 * (the client sends whatever JSON it likes), and the comparison reads every
 * position of both operands instead of exiting at the first difference, so its
 * duration does not describe how much of a guess was right.
 */
function tokensMatch(stored: unknown, supplied: unknown): boolean {
  if (typeof stored !== 'string' || !UUID_RE.test(stored)) return false;
  if (typeof supplied !== 'string' || !UUID_RE.test(supplied)) return false;
  const a = stored.toLowerCase();
  const b = supplied.toLowerCase();
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i % b.length);
  }
  return diff === 0;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function serviceClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );
}

type Client = ReturnType<typeof serviceClient>;

/** Runs after the answer is sent, without the runtime stopping it. */
function later(p: Promise<unknown>): void {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt && typeof rt.waitUntil === 'function') rt.waitUntil(p);
}

/**
 * Photo AI for this event: should a new photo be looked at, and held until it
 * has been? Any problem reading the switch means NO: a guest's photo never
 * depends on this feature.
 */
async function photoAiPlan(sb: Client, eventSlug: string): Promise<{ check: boolean; hold: boolean }> {
  const { data, error } = await sb.rpc('photo_ai_for', { p_slug: eventSlug });
  if (error) {
    console.warn('[submit-post] photo_ai_for failed, posting without a check', error.message);
    return { check: false, hold: false };
  }
  const f = (data ?? {}) as Record<string, unknown>;
  const hold = f.safety === true;
  return { check: hold || f.search === true || f.highlights === true || f.captions === true, hold };
}

/** Asks photo-ai to look at the post. If the call is lost, photo_ai_sweep() publishes the photo. */
async function startPhotoCheck(authorization: string | null, postId: string): Promise<void> {
  try {
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/photo-ai`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorization ?? `Bearer ${Deno.env.get('SUPABASE_ANON_KEY') ?? ''}`,
      },
      body: JSON.stringify({ action: 'check', postId }),
    });
    if (!res.ok) console.warn('[submit-post] photo-ai answered', res.status);
    await res.body?.cancel();
  } catch (e) {
    console.warn('[submit-post] photo-ai not reached', e);
  }
}

/** Returns the event row whatever its status, or null if missing. */
async function getEventRow(sb: Client, eventSlug: unknown) {
  if (typeof eventSlug !== 'string' || !eventSlug) return null;
  const { data, error } = await sb
    .from('events')
    .select('id, slug, status, org_id, plan_tier, config')
    .eq('slug', eventSlug)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Returns the live event row, or null if missing / not live. */
async function getLiveEvent(sb: Client, eventSlug: unknown) {
  const data = await getEventRow(sb, eventSlug);
  if (!data || data.status !== 'live') return null;
  return data;
}

/** First hop of x-forwarded-for (the client, per Supabase edge routing). */
function clientIp(req: Request): string {
  const first = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
  return first && first.length <= 64 ? first : 'unknown';
}

/**
 * Sliding-ish window counter in guest_quota, keyed (event_id, key). Returns
 * true when the bump stayed within `max`, false when over. `key` is either a
 * raw guest session id (the original quota) or a ':'-prefixed bucket
 * ('ip:<addr>', 'day:<YYYY-MM-DD>') — SESSION_ID_RE forbids ':' so buckets can
 * never collide with real sessions. Same read-then-write pattern as before
 * (races can miscount by a hair; acceptable for abuse control).
 */
async function bumpQuota(
  sb: Client,
  eventSlug: string,
  key: string,
  windowMs: number,
  max: number,
): Promise<boolean> {
  const { data: quota, error } = await sb
    .from('guest_quota')
    .select('window_start, post_count')
    .eq('event_id', eventSlug)
    .eq('session_id', key)
    .maybeSingle();
  if (error) throw error;

  if (!quota) {
    const { error: insErr } = await sb
      .from('guest_quota')
      .upsert(
        { event_id: eventSlug, session_id: key, window_start: new Date().toISOString(), post_count: 1 },
        { onConflict: 'event_id,session_id' },
      );
    if (insErr) throw insErr;
    return true;
  }
  if (Date.now() - new Date(quota.window_start).getTime() > windowMs) {
    const { error: resetErr } = await sb
      .from('guest_quota')
      .update({ window_start: new Date().toISOString(), post_count: 1 })
      .eq('event_id', eventSlug)
      .eq('session_id', key);
    if (resetErr) throw resetErr;
    return true;
  }
  if (quota.post_count >= max) return false;
  const { error: bumpErr } = await sb
    .from('guest_quota')
    .update({ post_count: quota.post_count + 1 })
    .eq('event_id', eventSlug)
    .eq('session_id', key);
  if (bumpErr) throw bumpErr;
  return true;
}

function asUuidOrNull(value: unknown): string | null {
  return typeof value === 'string' && UUID_RE.test(value) ? value : null;
}

function asIntOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null;
}

/* ── Photo tags (migration 061) ──────────────────────────────────────────
 * MIRRORS src/lib/postTags.ts (normalizePersonName / normalizeTag / tagKey,
 * pinned by postTags.test.ts) — Deno cannot import from src/. Same caps
 * (10 names, 10 hashtags, 40 / 30 characters), same character rules, same
 * case-blind de-duplication. Junk in never fails a post: it is dropped. */
const MAX_POST_PEOPLE = 10;
const MAX_POST_TAGS = 10;
const PERSON_NAME_MAX = 40;
const HASHTAG_MAX = 30;
/** Name removals per (event, IP) per hour. */
const UNTAG_IP_QUOTA_MAX = 40;

function nameKey(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/^[\s@#]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PERSON_NAME_MAX)
    .trim();
}

function cleanTag(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, HASHTAG_MAX);
}

function cleanList(raw: unknown, clean: (v: unknown) => string, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw.slice(0, 50)) {
    const c = clean(v);
    const k = nameKey(c);
    if (c === '' || seen.has(k)) continue;
    seen.add(k);
    out.push(c);
    if (out.length >= max) break;
  }
  return out;
}

function trimmedOrNull(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim().slice(0, maxLen);
  return t.length > 0 ? t : null;
}

/**
 * The posts-bucket object key a public `image_url` was built from, or null.
 *
 * MIRRORS `publicObjectPath` in src/lib/mediaUrl.ts (tested in
 * mediaUrl.test.ts) — Deno cannot import from src/, so that test file is the
 * contract both halves are written against. Same three rules: the origin is
 * matched as a literal PREFIX (an indexOf would accept
 * `https://evil.example/?u=/storage/v1/object/public/posts/…`), the query and
 * fragment are dropped, and the key is never percent-decoded (decoding could
 * only ever manufacture a traversal out of `%2e%2e`).
 */
function objectKeyForUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url) return null;
  const origin = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
  if (!origin) return null;
  const prefix = `${origin}/storage/v1/object/public/${POSTS_BUCKET}/`;
  if (!url.startsWith(prefix)) return null;
  const rest = url.slice(prefix.length);
  const cut = rest.search(/[?#]/);
  const key = cut === -1 ? rest : rest.slice(0, cut);
  if (!key || key.includes('..') || key.startsWith('/')) return null;
  return key;
}

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------
async function handleInit(sb: Client, body: Record<string, unknown>, ip: string): Promise<Response> {
  const { eventSlug, sessionId, mediaType, contentType, ext } = body;

  const event = await getLiveEvent(sb, eventSlug);
  if (!event) return json(403, { error: 'event_not_live' });

  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
    return json(400, { error: 'invalid_session_id' });
  }
  if (mediaType !== 'image' && mediaType !== 'video') {
    return json(400, { error: 'invalid_media_type' });
  }
  const allowedExts = mediaType === 'image' ? IMAGE_EXTS : VIDEO_EXTS;
  if (typeof ext !== 'string' || !allowedExts.includes(ext.toLowerCase())) {
    return json(400, { error: 'invalid_ext' });
  }
  if (typeof contentType !== 'string' || !contentType.startsWith(`${mediaType}/`)) {
    return json(400, { error: 'invalid_content_type' });
  }

  // Server-side videoEnabled gate: the free tier cannot post video (mirrors
  // entitlementsFor() in src/lib/entitlements.ts — free videoEnabled=false;
  // essentials/premium/deluxe=true). Legacy slugs, and events whose org holds
  // an active Pro subscription, are exempt (same lift as the post cap below).
  // Both gates below now read ONE resolved feature set from the database
  // (migration 028) instead of a tier constant in this file. That is what makes
  // "grant video to this one customer" from /admin/features actually work at
  // the point it matters. The resolver reproduces every rule these constants
  // encoded — free has videoEnabled false, an active org Pro raises the floor
  // to premium, and the three legacy slugs short-circuit to deluxe (uncapped).
  const { data: featuresRaw, error: featErr } = await sb.rpc('resolve_features_raw', {
    p_org: event.org_id as string,
    p_event: event.id as string,
  });
  // FAIL CLOSED. This is the guest hot path, so the temptation is to let a
  // resolver blip through — but the resolver lives in the same Postgres as the
  // insert this guards. If it cannot answer, the write was not going to land
  // either, and failing open here means an unbounded post flood on a free event.
  if (featErr) {
    console.error('[submit-post] resolve_features_raw failed', featErr);
    return json(503, { error: 'features_unavailable' });
  }
  const features = (featuresRaw ?? {}) as Record<string, unknown>;

  if (mediaType === 'video' && features.videoEnabled !== true) {
    return json(403, { error: 'video_not_allowed' });
  }

  // Plan-tier post cap (free 25 / essentials 500 / premium+deluxe unlimited),
  // checked BEFORE the rate-limit bump so a capped event never burns quota.
  // An active org Pro subscription lifts the cap to premium-level (unlimited),
  // matching entitlementsFor() in src/lib/entitlements.ts.
  // maxPosts: null means UNLIMITED, which is why this is an explicit null check
  // and not a truthiness test — 0 would be a real (if unkind) cap.
  const cap = features.maxPosts;
  if (typeof cap === 'number' && Number.isFinite(cap)) {
    const { count, error: countErr } = await sb
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', event.slug);
    if (countErr) throw countErr;
    if ((count ?? 0) >= cap) return json(403, { error: 'post_limit_reached' });
  }

  // Beamwall Plus storage (060): an event running ON Plus (no Event Pass of
  // its own) shares the org's 15 GB of photos & videos. FAILS OPEN, unlike the
  // resolver above: the meter is a sum over storage that can be slow, and the
  // per-event daily ceiling below still bounds a flood, so a meter blip must
  // not stop a party mid-night.
  if (((event.plan_tier as string | null) ?? 'free') === 'free') {
    const { data: storage, error: storageErr } = await sb.rpc('org_plus_storage_raw', {
      p_org: event.org_id as string,
    });
    if (storageErr) {
      console.error('[submit-post] org_plus_storage_raw failed (failing open)', storageErr);
    } else {
      const s = (storage ?? {}) as { plus?: unknown; usedBytes?: unknown; limitBytes?: unknown };
      if (s.plus === true && typeof s.usedBytes === 'number' && typeof s.limitBytes === 'number'
        && s.usedBytes >= s.limitBytes) {
        return json(403, { error: 'storage_full' });
      }
    }
  }

  // Quotas: counted at INIT — signed URLs are the gate to storage, so init
  // spam can't fill the bucket unmetered (a failed upload still consumes
  // quota; acceptable). Three layers, all in guest_quota:
  //   1. per (event, session): 30/h  — the original quota, same keys as before.
  //   2. per (event, IP):     150/h  — 'ip:*' bucket; stops session-id rotation.
  //   3. per event/day:      2000/d  — 'day:*' bucket; absolute ceiling, ALL tiers.
  if (!UNMETERED_EVENTS.has(event.slug)) {
    if (!(await bumpQuota(sb, event.slug, sessionId, QUOTA_WINDOW_MS, QUOTA_MAX_POSTS))) {
      return json(429, { error: 'quota_exceeded' });
    }
    if (!(await bumpQuota(sb, event.slug, `ip:${ip}`, QUOTA_WINDOW_MS, IP_QUOTA_MAX))) {
      return json(429, { error: 'rate_limited' });
    }
    const day = new Date().toISOString().slice(0, 10);
    if (!(await bumpQuota(sb, event.slug, `day:${day}`, DAY_MS, EVENT_DAILY_MAX))) {
      return json(429, { error: 'event_daily_cap' });
    }
  }

  const path = `${event.slug}/${sessionId}/${crypto.randomUUID()}.${ext.toLowerCase()}`;
  const { data: signed, error: signErr } = await sb.storage
    .from(POSTS_BUCKET)
    .createSignedUploadUrl(path);
  if (signErr || !signed) throw signErr ?? new Error('sign_failed');

  return json(200, { path: signed.path, token: signed.token });
}

// ---------------------------------------------------------------------------
// finalize
// ---------------------------------------------------------------------------
async function handleFinalize(sb: Client, body: Record<string, unknown>, authorization: string | null): Promise<Response> {
  const {
    eventSlug,
    sessionId,
    path,
    message,
    guestName,
    experienceId,
    challengeId,
    width,
    height,
    mediaType,
    durationMs,
    people,
    tags,
    place,
  } = body;

  const event = await getLiveEvent(sb, eventSlug);
  if (!event) return json(403, { error: 'event_not_live' });

  if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
    return json(400, { error: 'invalid_session_id' });
  }
  if (mediaType !== 'image' && mediaType !== 'video') {
    return json(400, { error: 'invalid_media_type' });
  }

  // Tenancy: the object must live under this event+session prefix — prevents
  // cross-tenant path injection via a forged `path`.
  const prefix = `${event.slug}/${sessionId}/`;
  if (typeof path !== 'string' || !path.startsWith(prefix) || path.includes('..')) {
    return json(400, { error: 'invalid_path' });
  }
  const fileName = path.slice(prefix.length);
  if (!fileName || fileName.includes('/')) {
    return json(400, { error: 'invalid_path' });
  }

  // Verify the object exists and respects the size cap.
  const { data: objects, error: listErr } = await sb.storage
    .from(POSTS_BUCKET)
    .list(`${event.slug}/${sessionId}`, { search: fileName, limit: 100 });
  if (listErr) throw listErr;
  const object = objects?.find((o) => o.name === fileName);
  if (!object) return json(400, { error: 'object_not_found' });

  const size = (object.metadata as { size?: number } | null)?.size ?? 0;
  const maxBytes = mediaType === 'image' ? MAX_IMAGE_BYTES : maxVideoBytesFor(event.config);
  if (size > maxBytes) {
    // Don't leave oversized uploads lying around (best-effort).
    await sb.storage.from(POSTS_BUCKET).remove([path]);
    return json(400, { error: 'object_too_large' });
  }
  const minBytes = mediaType === 'image' ? MIN_IMAGE_BYTES : MIN_VIDEO_BYTES;
  // Only when storage reported a size: a missing size must never block a guest
  // (every live posts object carries one; the smallest real post is ~16 KB).
  const reportedSize = (object.metadata as { size?: unknown } | null)?.size;
  if (typeof reportedSize === 'number' && reportedSize < minBytes) {
    // An empty or truncated upload would render as a blank tile on every wall.
    await sb.storage.from(POSTS_BUCKET).remove([path]);
    return json(400, { error: 'media_too_small' });
  }

  const { data: pub } = sb.storage.from(POSTS_BUCKET).getPublicUrl(path);

  // REPLAY GUARD (audit H5). One init signs ONE object, but finalize used to
  // insert a new row every time it was called with that object's path — so one
  // init + N finalizes put N copies on the wall and walked straight past the
  // plan cap. A finalize for an object that already has a post now answers with
  // THAT post. It deliberately carries no deleteToken: the path is visible in
  // the post's public image_url, so anyone could replay it, and the token was
  // already handed (once) to the device that made the post. Migration 051's
  // unique index posts_image_url_key closes the concurrent-replay race below.
  const { data: already, error: alreadyErr } = await sb
    .from('posts')
    .select()
    .eq('event_id', event.slug)
    .eq('image_url', pub.publicUrl)
    .maybeSingle();
  if (alreadyErr) throw alreadyErr;
  if (already) return json(200, { post: already });

  // Plan cap, re-checked HERE (audit H5): init's check only bounds how many
  // uploads were signed, and posts committed by other guests since then count.
  // Same resolver, same fail-closed rule, same null-means-unlimited as init.
  const { data: capFeatures, error: capErr } = await sb.rpc('resolve_features_raw', {
    p_org: event.org_id as string,
    p_event: event.id as string,
  });
  if (capErr) {
    console.error('[submit-post] finalize: resolve_features_raw failed', capErr);
    return json(503, { error: 'features_unavailable' });
  }
  const finalizeCap = ((capFeatures ?? {}) as Record<string, unknown>).maxPosts;
  if (typeof finalizeCap === 'number' && Number.isFinite(finalizeCap)) {
    const { count: postCount, error: postCountErr } = await sb
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', event.slug);
    if (postCountErr) throw postCountErr;
    if ((postCount ?? 0) >= finalizeCap) {
      // The post can never land, so do not leave its object public (best-effort).
      await sb.storage.from(POSTS_BUCKET).remove([path]);
      return json(403, { error: 'post_limit_reached' });
    }
  }

  // 'builtin:*' experience ids (bundled experiences) are not DB rows — null them.
  const experience_id = asUuidOrNull(experienceId);
  const challenge_id = asUuidOrNull(challengeId);

  // Moderation mode (events.config.moderation, migration 014): 'pre' events
  // insert unapproved — the post reaches the wall only after a host/manager
  // approves. Absent / 'post' (default) keeps today's behavior.
  const moderation = (event.config as Record<string, unknown> | null)?.['moderation'];
  const hostApproves = moderation === 'pre';
  const ai = await photoAiPlan(sb, event.slug);

  const { data: post, error: insertErr } = await sb
    .from('posts')
    .insert({
      event_id: event.slug,
      image_url: pub.publicUrl,
      media_type: mediaType,
      duration_ms: asIntOrNull(durationMs),
      message: trimmedOrNull(message, 500),
      guest_name: trimmedOrNull(guestName, 80),
      experience_id,
      challenge_id,
      session_id: sessionId,
      width: asIntOrNull(width),
      height: asIntOrNull(height),
      approved: !hostApproves && !ai.hold,
      hidden: false,
      // Photo tags (061). Always written, as [] when absent, so the insert
      // shape does not depend on what the client sent.
      people: cleanList(people, cleanName, MAX_POST_PEOPLE),
      tags: cleanList(tags, cleanTag, MAX_POST_TAGS),
    })
    .select()
    .single();
  if (insertErr) {
    // 23505 on posts_image_url_key (051): a concurrent finalize of the same
    // object won the race. Answer like the replay guard above — its post, no
    // token.
    if ((insertErr as { code?: string }).code === '23505') {
      const { data: winner, error: winnerErr } = await sb
        .from('posts')
        .select()
        .eq('event_id', event.slug)
        .eq('image_url', pub.publicUrl)
        .maybeSingle();
      if (winnerErr) throw winnerErr;
      if (winner) return json(200, { post: winner });
    }
    throw insertErr;
  }

  // The photo's place in the check queue. If it cannot be written, nothing would
  // ever publish a held photo, so publish it now.
  let checking = false;
  if (ai.check) {
    const { error: checkErr } = await sb.from('post_checks').insert({
      post_id: post.id,
      event_id: event.slug,
      held: ai.hold,
      release: !hostApproves,
      place: trimmedOrNull(place, 120) ?? '',
    });
    checking = !checkErr;
    if (checkErr) {
      console.error('[submit-post] finalize: post_checks insert failed', checkErr);
      if (ai.hold && !hostApproves) {
        const { error: freeErr } = await sb.from('posts').update({ approved: true }).eq('id', post.id);
        if (freeErr) console.error('[submit-post] finalize: could not publish an unchecked post', freeErr);
      }
    } else {
      later(startPhotoCheck(authorization, post.id));
    }
  }

  // Mint this post's delete capability (migration 035) and hand it back HERE,
  // once. It is deliberately absent from every other payload: not on the posts
  // row, not on the wall read, not in the realtime frame — see the security note
  // at the top of this file for why session_id could not be that proof.
  //
  // A failure minting it must NOT fail the post. The row has already committed
  // and the object is already public; returning an error now would show the
  // guest "sending failed" for a photo that is on the wall, and would strand
  // them retrying a capture that already landed. The photo is the thing they
  // came for — deletability is the thing they may never use. So: log it, omit
  // deleteToken, and the client simply shows no Remove control for that entry.
  let deleteToken: string | null = null;
  const { data: secret, error: secretErr } = await sb
    .from('post_secrets')
    .insert({ post_id: post.id })
    .select('token')
    .single();
  if (secretErr) {
    console.error('[submit-post] finalize: post_secrets insert failed', secretErr);
  } else {
    deleteToken = (secret as { token?: string } | null)?.token ?? null;
  }

  // Quota is counted at init (signed-URL issuance), not here.
  return json(200, {
    post: { ...post, approved: !hostApproves },
    ...(deleteToken ? { deleteToken } : {}),
    ...(checking ? { check: 'running' } : {}),
  });
}

// ---------------------------------------------------------------------------
// untag — take one name off a photo (migration 061)
// ---------------------------------------------------------------------------
async function handleUntag(
  sb: Client,
  body: Record<string, unknown>,
  ip: string,
): Promise<Response> {
  const { eventSlug, postId, name } = body;

  // Any status: taking your name off a photo is not a party-hours privilege,
  // exactly like delete_post.
  const event = await getEventRow(sb, eventSlug);
  if (!event) return json(404, { error: 'event_not_found' });
  if (typeof postId !== 'string' || !UUID_RE.test(postId)) {
    return json(400, { error: 'invalid_post_id' });
  }
  const target = nameKey(cleanName(name));
  if (target === '') return json(400, { error: 'invalid_name' });

  if (!(await bumpQuota(sb, event.slug, `untag:${ip}`, QUOTA_WINDOW_MS, UNTAG_IP_QUOTA_MAX))) {
    return json(429, { error: 'rate_limited' });
  }

  const { data: post, error: postErr } = await sb
    .from('posts')
    .select('id, people')
    .eq('id', postId)
    .eq('event_id', event.slug)
    .maybeSingle();
  if (postErr) throw postErr;
  if (!post) return json(404, { error: 'post_not_found' });

  const before = Array.isArray(post.people) ? (post.people as unknown[]).filter((p): p is string => typeof p === 'string') : [];
  const after = before.filter((p) => nameKey(p) !== target);
  // Already gone is done (a second tap, or the host got there first).
  if (after.length === before.length) return json(200, { people: before });

  const { error: updErr } = await sb
    .from('posts')
    .update({ people: after })
    .eq('id', postId)
    .eq('event_id', event.slug);
  if (updErr) throw updErr;
  return json(200, { people: after });
}

// ---------------------------------------------------------------------------
// delete_post — a guest withdrawing their own moment
// ---------------------------------------------------------------------------
async function handleDeletePost(
  sb: Client,
  body: Record<string, unknown>,
  ip: string,
): Promise<Response> {
  const { eventSlug, postId, sessionId, deleteToken } = body;

  // NOT getLiveEvent: a guest must still be able to take their photo down after
  // the party ends, and an ended/archived event is exactly when they ask.
  const event = await getEventRow(sb, eventSlug);
  if (!event) return json(404, { error: 'event_not_found' });

  // sessionId is OPTIONAL now: the token is the proof (header note). It is still
  // validated when sent — a caller must not be able to slip a junk value past
  // the belt-and-braces equality below by making it unparseable — and the
  // explicit `string | null` keeps an `unknown` out of the filters further down.
  let callerSession: string | null = null;
  if (sessionId !== undefined && sessionId !== null) {
    if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) {
      return json(400, { error: 'invalid_session_id' });
    }
    callerSession = sessionId;
  }
  if (typeof postId !== 'string' || !UUID_RE.test(postId)) {
    return json(400, { error: 'invalid_post_id' });
  }
  if (typeof deleteToken !== 'string' || !UUID_RE.test(deleteToken)) {
    return json(400, { error: 'invalid_delete_token' });
  }

  const { data: post, error: postErr } = await sb
    .from('posts')
    .select('id, event_id, session_id, image_url')
    .eq('id', postId)
    .eq('event_id', event.slug)
    .maybeSingle();
  if (postErr) throw postErr;
  if (!post) return json(404, { error: 'post_not_found' });

  // OWNERSHIP — the whole endpoint rests on these six lines.
  //
  // `post_secrets` has RLS on with zero policies, so this read only works from
  // the service role: the token cannot be fetched by the browser, cannot be
  // SELECTed off the wall, and never appears in a realtime frame. NO row means
  // the post predates migration 035 — those stay closed to guest deletion
  // rather than falling back to the public session_id proof this replaced.
  const { data: secret, error: secretErr } = await sb
    .from('post_secrets')
    .select('token')
    .eq('post_id', postId)
    .maybeSingle();
  if (secretErr) throw secretErr;
  if (!secret || !tokensMatch(secret.token, deleteToken)) {
    return json(403, { error: 'not_yours' });
  }

  // Belt-and-braces, not proof: every shipped client still sends its session id,
  // and a mismatch there means something is wrong even though the token checked
  // out. Its ABSENCE can never block a legitimate delete.
  if (callerSession !== null && post.session_id !== callerSession) {
    return json(403, { error: 'not_yours' });
  }

  // Metered only once ownership holds, exactly as before. The session bucket now
  // keys on the ROW's session id rather than the caller-supplied one: for a real
  // guest those are the same string, and the old note ("the session bucket
  // cannot bound a caller who supplies someone else's session id") no longer
  // applies, because a caller who cannot produce the token never reaches here.
  const ownerKey = typeof post.session_id === 'string' && post.session_id
    ? post.session_id
    : postId;
  if (!(await bumpQuota(sb, event.slug, `del:${ownerKey}`, QUOTA_WINDOW_MS, DELETE_QUOTA_MAX))) {
    return json(429, { error: 'rate_limited' });
  }
  if (!(await bumpQuota(sb, event.slug, `delip:${ip}`, QUOTA_WINDOW_MS, DELETE_IP_QUOTA_MAX))) {
    return json(429, { error: 'rate_limited' });
  }

  // Storage FIRST, row second. The other order deletes the guest's proof that
  // anything is left while the object keeps serving from a public URL — the
  // exact thing a privacy-motivated delete is asking us to remove.
  const key = objectKeyForUrl(post.image_url);
  if (key) {
    // Re-assert the shape submit-post itself wrote: `<slug>/<sessionId>/<file>`.
    // The key comes from the row, not the caller, so this is belt-and-braces —
    // but a stored URL is still data, and a remove() is not a reversible call.
    // `post.session_id` is a string on every row reachable here: only a post
    // handleFinalize wrote has a `post_secrets` row, and finalize validates
    // sessionId against SESSION_ID_RE before it inserts.
    const expected = `${event.slug}/${post.session_id}/`;
    if (!key.startsWith(expected)) {
      console.error('[submit-post] delete_post: key outside its own prefix', key);
      return json(400, { error: 'invalid_path' });
    }
    const { error: rmErr } = await sb.storage.from(POSTS_BUCKET).remove([key]);
    if (rmErr) {
      // Keep the row: the moment stays visible and retryable rather than
      // vanishing from the wall while the file is still public. (A key that is
      // simply already gone is NOT an error — remove() reports no rows, not a
      // failure — so a retry after a half-finished delete still completes.)
      console.error('[submit-post] delete_post: storage remove failed', rmErr);
      return json(502, { error: 'storage_failed' });
    }
  }
  // key === null: the URL is not one of our public posts objects (an
  // externally-hosted legacy row). Nothing to remove; the row still goes.

  // Last-line tenancy check, in the statement itself: id + event slug always,
  // plus the caller's session id when it sent one (every shipped client does).
  // The session clause is deliberately conditional — it was a proof once, and a
  // token-bearing caller that omits it must not silently delete zero rows.
  let del = sb.from('posts').delete().eq('id', postId).eq('event_id', event.slug);
  if (callerSession !== null) del = del.eq('session_id', callerSession);
  const { data: gone, error: delErr } = await del.select('id');
  if (delErr) throw delErr;
  // Zero rows is not success (a no-match DELETE returns no error at all).
  if ((gone?.length ?? 0) === 0) return json(404, { error: 'post_not_found' });

  return json(200, { deleted: true });
}

// ---------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json(405, { error: 'method_not_allowed' });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  try {
    const sb = serviceClient();
    switch (body.action) {
      case 'init':
        return await handleInit(sb, body, clientIp(req));
      case 'finalize':
        return await handleFinalize(sb, body, req.headers.get('Authorization'));
      case 'delete_post':
        return await handleDeletePost(sb, body, clientIp(req));
      case 'untag':
        return await handleUntag(sb, body, clientIp(req));
      default:
        return json(400, { error: 'unknown_action' });
    }
  } catch (err) {
    console.error('[submit-post] internal error', err);
    return json(500, { error: 'internal' });
  }
});
