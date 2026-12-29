/**
 * find-place: "Can't find it? Add it" on the Wanderwall.
 *
 * Guests have no account, so this is open (verify_jwt OFF) and metered.
 *
 * POST { op: 'find', eventSlug, query, near?: { city, country, cc }, sessionId? }
 *   -> 200 { places: Place[], status: 'ok' | 'private' | 'unsafe' | 'unclear' | 'not_found' }
 *   The model reads the words and says where the place is; the position is
 *   checked against our own city list (toRow). Public geocoders (Nominatim,
 *   Photon) answer 403 to Supabase's edge network, so none is used.
 *
 * POST { op: 'art', placeId, postId?, token? }
 *   -> 200 { artState, pictureUrl, modelState, modelUrl }
 *   Draws the place's little landmark the first time a photo is really pinned
 *   there (postId + token prove it), then builds a 3D model from the drawing
 *   when Meshy has credits to spare. Later calls only move a build along.
 *
 * POST { op: 'stickers' }
 *   -> 200 { added, painted: string[], failed: string[] }
 *   Every city on a map gets a painted sticker (table map_stickers). Takes no
 *   input: the work list comes from the maps themselves (stickers.ts). Called
 *   by the map-stickers cron job (071) and by a phone that just pinned.
 *
 * -> 400 invalid_body · 403 map_off · 404 not_found · 429 rate_limited ·
 *    502 find_failed · 503 ai_not_configured
 *
 * Secrets: GEMINI_API_KEY (needed) · MESHY_API_KEY (optional) ·
 * GEMINI_MODEL_PLACE, GEMINI_MODEL_PLACE_ART (optional model overrides) ·
 * WANDERWALL_ART_PER_DAY, WANDERWALL_3D_PER_DAY, WANDERWALL_STICKERS_PER_DAY
 * (0 switches any of them off).
 */
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from '@supabase/supabase-js';
import {
  RESPONSE_SCHEMA, SYSTEM_PROMPT, artPrompt, cleanNear, cleanQuery, fold, readAnswer, toRow, userPrompt,
  type Candidate, type CityRow, type Near, type Status,
} from './place.ts';
import { cleanSticker, readPng, writePng } from './png.ts';
import {
  missingStickers, nextToPaint, stickerKey, stickerPrompt, type MapStop, type StickerRow,
} from './stickers.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const MESHY = 'https://api.meshy.ai/openapi/v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Meshy credits that must be left before a build is started. */
const MESHY_FLOOR = 40;

/** Dashboard secrets sometimes arrive quoted or with a line break. */
const secret = (name: string) => Deno.env.get(name)?.trim().replace(/^["']|["']$/g, '') || null;
const modelId = (name: string, fallback: string) => {
  const raw = secret(name);
  return raw !== null && /^[a-z0-9.-]+$/i.test(raw) ? raw : fallback;
};
const perDay = (name: string, fallback: number) => {
  const raw = secret(name);
  return raw !== null && /^\d{1,4}$/.test(raw) ? Number(raw) : fallback;
};

function serviceClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
}
type Client = ReturnType<typeof serviceClient>;

const PUBLIC_COLS = 'id, name, city, country, cc, lat, lng, approx, emoji, blurb, picture_url, model_url';

/* ── limits: fixed windows in guest_quota, as submit-post keeps them ── */
async function within(sb: Client, slug: string, key: string, windowMs: number, max: number): Promise<boolean> {
  const { data, error } = await sb.from('guest_quota').select('window_start, post_count').eq('event_id', slug).eq('session_id', key).maybeSingle();
  if (error) throw error;
  const fresh = !data || Date.now() - new Date(data.window_start as string).getTime() > windowMs;
  if (!fresh && (data.post_count as number) >= max) return false;
  const { error: upErr } = await sb.from('guest_quota').upsert(
    fresh
      ? { event_id: slug, session_id: key, window_start: new Date().toISOString(), post_count: 1 }
      : { event_id: slug, session_id: key, window_start: data.window_start, post_count: (data.post_count as number) + 1 },
    { onConflict: 'event_id,session_id' },
  );
  if (upErr) throw upErr;
  return true;
}

/* ── finding ── */
async function askGemini(key: string, query: string, near: Near | null): Promise<{ status: Status; places: Candidate[] }> {
  const res = await fetch(`${GEMINI}/models/${modelId('GEMINI_MODEL_PLACE', 'gemini-3.5-flash-lite')}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt(query, near) }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA, temperature: 0.1, maxOutputTokens: 1024 },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`gemini_${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const text = (body.candidates?.[0]?.content?.parts ?? []).filter((p) => typeof p.text === 'string' && p.thought !== true).map((p) => p.text).join('');
  return readAnswer(JSON.parse(text));
}

/** Our own city list (GeoNames), the check on every position. Kept while the isolate lives. */
let cityList: Promise<CityRow[]> | null = null;
function cities(): Promise<CityRow[]> {
  cityList ??= fetch('https://beamwall.app/wanderwall/places.json', { signal: AbortSignal.timeout(8_000) })
    .then((r) => {
      if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`cities_${r.status}`);
      return r.json() as Promise<CityRow[]>;
    })
    .catch((e) => { cityList = null; throw e; });
  return cityList;
}

async function find(sb: Client, req: Request, body: Record<string, unknown>): Promise<Response> {
  const slug = typeof body.eventSlug === 'string' ? body.eventSlug : '';
  const query = cleanQuery(body.query);
  if (!SLUG_RE.test(slug) || query.length < 2) return json(400, { error: 'invalid_body' });
  const near = cleanNear(body.near);

  const { data: event, error } = await sb.from('events').select('config').eq('slug', slug).maybeSingle();
  if (error) throw error;
  if ((event?.config as { map?: { enabled?: unknown } } | null)?.map?.enabled !== true) return json(403, { error: 'map_off' });

  // the same words in the same country: already answered
  const term = `${near?.cc ?? ''}|${near ? fold(near.city) : ''}|${fold(query)}`;
  const { data: known } = await sb.from('map_places').select(PUBLIC_COLS).contains('terms', [term]).eq('hidden', false).limit(3);
  if (known && known.length > 0) return json(200, { status: 'ok', places: known });

  const key = secret('GEMINI_API_KEY');
  if (key === null) return json(503, { error: 'ai_not_configured' });

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || 'unknown';
  const who = typeof body.sessionId === 'string' && SESSION_RE.test(body.sessionId) ? `fp:${body.sessionId}` : `fpip:${ip}`;
  // Fails CLOSED, unlike the photo check: without the count this is an open tap on a paid API.
  const ok = (await within(sb, slug, who, MINUTE, 6))
    && (await within(sb, slug, `fpiph:${ip}`, 60 * MINUTE, 60))
    && (await within(sb, slug, 'fpday', DAY, 400));
  if (!ok) return json(429, { error: 'rate_limited' });

  const [answer, list] = await Promise.all([askGemini(key, query, near), cities()]);
  if (answer.status !== 'ok') return json(200, { status: answer.status, places: [] });

  const rows = answer.places.map((c) => toRow(c, list)).filter((row) => row !== null);
  if (rows.length === 0) return json(200, { status: 'not_found', places: [] });

  const places: Record<string, unknown>[] = [];
  for (const row of rows) {
    const { data: old } = await sb.from('map_places').select(`${PUBLIC_COLS}, terms, hidden`).eq('key', row.key).maybeSingle();
    if (old) {
      if (old.hidden) continue;
      const terms = [...new Set([...(old.terms as string[]), term])].slice(-20);
      await sb.from('map_places').update({ terms }).eq('id', old.id);
      const { terms: _t, hidden: _h, ...place } = old;
      places.push(place);
      continue;
    }
    const { data: made, error: insErr } = await sb.from('map_places').insert({ ...row, terms: [term] }).select(PUBLIC_COLS).single();
    if (insErr) { console.error('[find-place] insert', insErr); continue; }
    places.push(made);
  }
  return json(200, { status: places.length > 0 ? 'ok' : 'not_found', places });
}

/* ── the landmark: a drawing, then a model ── */
interface ArtRow {
  id: string; name: string; city: string; country: string; blurb: string; hidden: boolean;
  art_state: string; art_at: string | null; picture_url: string | null;
  model_state: string; model_at: string | null; model_task: string | null; model_url: string | null;
}
const ART_COLS = 'id, name, city, country, blurb, hidden, art_state, art_at, picture_url, model_state, model_at, model_task, model_url';
const artAnswer = (r: ArtRow) => json(200, { artState: r.art_state, pictureUrl: r.picture_url, modelState: r.model_state, modelUrl: r.model_url });

async function startedToday(sb: Client, col: 'art_at' | 'model_at'): Promise<number> {
  const { count, error } = await sb.from('map_places').select('id', { count: 'exact', head: true }).gt(col, new Date(Date.now() - DAY).toISOString());
  if (error) throw error;
  return count ?? 0;
}

async function store(sb: Client, path: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const { error } = await sb.storage.from('assets').upload(path, bytes, { contentType, upsert: true, cacheControl: '31536000' });
  if (error) throw error;
  return sb.storage.from('assets').getPublicUrl(path).data.publicUrl;
}

const artModel = () => modelId('GEMINI_MODEL_PLACE_ART', 'gemini-nano-banana-3');

async function draw(key: string, prompt: string): Promise<Uint8Array> {
  const res = await fetch(`${GEMINI}/interactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
    body: JSON.stringify({
      model: artModel(),
      input: [{ type: 'text', text: prompt }],
      response_format: { type: 'image', background: 'transparent', mime_type: 'image/png', aspect_ratio: '1:1', image_size: '1K' },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`gemini_art_${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const body = (await res.json()) as { steps?: { type?: string; content?: { type?: string; data?: string }[] }[] };
  const data = (body.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).find((c) => c.type === 'image')?.data;
  if (typeof data !== 'string' || data === '') throw new Error('gemini_art_empty');
  return Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
}

async function startModel(sb: Client, p: ArtRow): Promise<ArtRow> {
  const key = secret('MESHY_API_KEY');
  const cap = perDay('WANDERWALL_3D_PER_DAY', 5);
  if (key === null || cap === 0 || p.picture_url === null || p.model_state !== 'none') return p;
  if ((await startedToday(sb, 'model_at')) >= cap) return p;
  const auth = { Authorization: `Bearer ${key}` };
  const bal = await fetch(`${MESHY}/balance`, { headers: auth, signal: AbortSignal.timeout(8_000) });
  const left = bal.ok ? Number(((await bal.json()) as { balance?: unknown }).balance) : NaN;
  if (!(left >= MESHY_FLOOR)) { console.warn('[find-place] no 3D: Meshy balance', bal.status, left); return p; }
  // claim it, so two guests pinning at once start one build
  const { data: mine } = await sb.from('map_places').update({ model_state: 'building', model_at: new Date().toISOString() }).eq('id', p.id).eq('model_state', 'none').select(ART_COLS).maybeSingle();
  if (!mine) return p;
  const res = await fetch(`${MESHY}/image-to-3d`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ image_url: p.picture_url, should_texture: true, should_remesh: true, topology: 'triangle', target_polycount: 15000 }),
    signal: AbortSignal.timeout(20_000),
  });
  const task = res.ok ? ((await res.json()) as { result?: unknown }).result : null;
  if (typeof task !== 'string') console.error('[find-place] Meshy refused', res.status);
  const { data } = await sb.from('map_places').update(typeof task === 'string' ? { model_task: task } : { model_state: 'failed' }).eq('id', p.id).select(ART_COLS).single();
  return (data as ArtRow | null) ?? p;
}

async function pollModel(sb: Client, p: ArtRow): Promise<ArtRow> {
  const key = secret('MESHY_API_KEY');
  if (key === null || p.model_task === null) return p;
  const res = await fetch(`${MESHY}/image-to-3d/${p.model_task}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return p;
  const t = (await res.json()) as { status?: string; model_urls?: { glb?: string } };
  let change: Record<string, unknown> | null = null;
  if (t.status === 'SUCCEEDED' && typeof t.model_urls?.glb === 'string') {
    const glb = await fetch(t.model_urls.glb, { signal: AbortSignal.timeout(40_000) });
    if (!glb.ok) return p;
    const bytes = new Uint8Array(await glb.arrayBuffer());
    change = { model_state: 'ready', model_url: await store(sb, `_platform/wanderwall/places/${p.id}.glb`, bytes, 'model/gltf-binary') };
  } else if (t.status === 'FAILED' || t.status === 'CANCELED' || t.status === 'EXPIRED') change = { model_state: 'failed' };
  if (change === null) return p;
  const { data } = await sb.from('map_places').update(change).eq('id', p.id).select(ART_COLS).single();
  return (data as ArtRow | null) ?? p;
}

async function art(sb: Client, body: Record<string, unknown>): Promise<Response> {
  const placeId = typeof body.placeId === 'string' && UUID_RE.test(body.placeId) ? body.placeId : null;
  if (placeId === null) return json(400, { error: 'invalid_body' });
  const load = async () => (await sb.from('map_places').select(ART_COLS).eq('id', placeId).maybeSingle()).data as ArtRow | null;
  let place = await load();
  if (place === null || place.hidden) return json(404, { error: 'not_found' });
  if (place.model_state === 'building') return artAnswer(await pollModel(sb, place));
  // a drawing that never came back (the isolate died) may be tried again
  const busy = place.art_state === 'drawing' && Date.now() - new Date(place.art_at ?? 0).getTime() < 5 * MINUTE;
  if (place.art_state === 'ready' || busy) return artAnswer(place);

  // Drawing costs money, so it takes a photo really pinned to this place.
  const postId = typeof body.postId === 'string' && UUID_RE.test(body.postId) ? body.postId : null;
  const token = typeof body.token === 'string' && UUID_RE.test(body.token) ? body.token : null;
  if (postId === null || token === null) return artAnswer(place);
  const [{ data: owned }, { data: pin }] = await Promise.all([
    sb.from('post_secrets').select('post_id').eq('post_id', postId).eq('token', token).maybeSingle(),
    sb.from('map_pins').select('place, city').eq('post_id', postId).maybeSingle(),
  ]);
  if (!owned || !pin || pin.place !== place.name || pin.city !== place.city) return json(403, { error: 'not_yours' });

  const key = secret('GEMINI_API_KEY');
  const cap = perDay('WANDERWALL_ART_PER_DAY', 40);
  if (key === null || cap === 0 || (await startedToday(sb, 'art_at')) >= cap) return artAnswer(place);
  // claim it: only one of two guests pinning at once still matches the row as read
  let claim = sb.from('map_places').update({ art_state: 'drawing', art_at: new Date().toISOString() }).eq('id', placeId).eq('art_state', place.art_state);
  if (place.art_at !== null) claim = claim.eq('art_at', place.art_at);
  const { data: mine } = await claim.select('id').maybeSingle();
  if (!mine) return artAnswer((await load()) ?? place);

  try {
    const picture_url = await store(sb, `_platform/wanderwall/places/${placeId}.png`, await draw(key, artPrompt(place)), 'image/png');
    const { data } = await sb.from('map_places').update({ art_state: 'ready', picture_url }).eq('id', placeId).select(ART_COLS).single();
    place = (data as ArtRow | null) ?? place;
  } catch (e) {
    console.error('[find-place] drawing', e);
    await sb.from('map_places').update({ art_state: 'failed' }).eq('id', placeId);
    return artAnswer({ ...place, art_state: 'failed' });
  }
  try {
    place = await startModel(sb, place);
  } catch (e) {
    console.error('[find-place] 3D start', e); // the drawing stands on its own
  }
  return artAnswer(place);
}

/* ── city stickers ── */
/** Two at a time: unpacking and cutting out a picture is most of the CPU time one call may use. */
const STICKERS_PER_CALL = 2;
/** The longest side a sticker is stored at: twice the size any screen shows it. */
const STICKER_SIDE = 520;
/** One 1K picture of the default model (Google's price list, Dec 2026). */
const STICKER_USD = 0.0336;
const STICKER_COLS = 'key, city, country, cc, lat, lng, km, subject, source, art_state, art_at, attempts';

/** Every city somebody pinned a photo in, and every planned stop of a map that is on. */
async function mapStops(sb: Client): Promise<MapStop[]> {
  const [pins, events] = await Promise.all([
    sb.from('map_pins').select('city, cc, lat, lng').neq('city', '').order('created_at', { ascending: false }).limit(1000),
    sb.from('events').select('config').eq('config->map->>enabled', 'true').limit(500),
  ]);
  if (pins.error) throw pins.error;
  if (events.error) throw events.error;
  const seen = new Map<string, MapStop>();
  for (const p of pins.data as Omit<MapStop, 'planned'>[]) {
    const key = stickerKey(p.cc, p.city);
    if (!seen.has(key)) seen.set(key, { ...p, planned: false });
  }
  const planned: MapStop[] = [];
  for (const e of events.data as { config: { map?: { route?: unknown } } }[]) {
    const route = e.config.map?.route;
    if (!Array.isArray(route)) continue;
    for (const s of route.slice(0, 60) as Record<string, unknown>[]) {
      if (typeof s?.name === 'string' && typeof s.cc === 'string' && typeof s.lat === 'number' && typeof s.lng === 'number') {
        planned.push({ city: s.name, cc: s.cc, lat: s.lat, lng: s.lng, planned: true });
      }
    }
  }
  return [...seen.values(), ...planned];
}

/** Small and quick to load: the storage service turns the cut-out into WebP; the PNG itself is the fallback. */
async function storeSticker(sb: Client, key: string, png: Uint8Array): Promise<string> {
  const base = `_platform/wanderwall/stickers/${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
  const url = await store(sb, `${base}.png`, png, 'image/png');
  try {
    const small = await fetch(`${url.replace('/object/public/', '/render/image/public/')}?width=${STICKER_SIDE}&height=${STICKER_SIDE}&resize=contain&quality=82`, {
      headers: { Accept: 'image/webp' }, signal: AbortSignal.timeout(15_000),
    });
    if (small.ok && small.headers.get('content-type') === 'image/webp') {
      return await store(sb, `${base}.webp`, new Uint8Array(await small.arrayBuffer()), 'image/webp');
    }
    console.warn('[find-place] sticker stays a PNG', small.status, small.headers.get('content-type'));
  } catch (e) {
    console.warn('[find-place] sticker stays a PNG', e);
  }
  return url;
}

/** One city: claimed, painted, cleaned, stored. False = this try failed (or somebody else has it). */
async function paintSticker(sb: Client, key: string, row: StickerRow): Promise<boolean> {
  let claim = sb.from('map_stickers')
    .update({ art_state: 'painting', art_at: new Date().toISOString(), attempts: row.attempts + 1 })
    .eq('key', row.key).eq('art_state', row.art_state).eq('attempts', row.attempts);
  if (row.art_at !== null) claim = claim.eq('art_at', row.art_at);
  const { data: mine, error } = await claim.select('key').maybeSingle();
  if (error) throw error;
  if (!mine) return false;

  const started = Date.now();
  let painted = false;
  let problem: string | null = null;
  try {
    const picture = await draw(key, stickerPrompt(row));
    painted = true;
    const picture_url = await storeSticker(sb, row.key, await writePng(cleanSticker(await readPng(picture), STICKER_SIDE)));
    const { error: upErr } = await sb.from('map_stickers').update({ art_state: 'ready', picture_url, error: null }).eq('key', row.key);
    if (upErr) throw upErr;
  } catch (e) {
    console.error('[find-place] sticker', row.key, e);
    problem = (e instanceof Error ? e.message : 'failed').slice(0, 200);
    // a city painted before keeps the picture it has
    await sb.from('map_stickers').update({ art_state: 'failed', error: problem }).eq('key', row.key);
  }
  // paid for once the model answered, whatever became of the picture
  const { error: logErr } = await sb.from('ai_calls').insert({
    feature: 'place_art', provider: 'google', model: artModel(), ok: problem === null,
    error_code: problem === null ? null : problem.split(':')[0].slice(0, 60),
    latency_ms: Date.now() - started, cost_usd: painted ? STICKER_USD : null, meta: { kind: 'city_sticker', source: row.source },
  });
  if (logErr) console.warn('[ai_calls] insert failed', logErr.message);
  return problem === null;
}

async function stickers(sb: Client): Promise<Response> {
  const load = async (): Promise<StickerRow[]> => {
    const { data, error } = await sb.from('map_stickers').select(STICKER_COLS).order('created_at').limit(2000);
    if (error) throw error;
    return data as StickerRow[];
  };
  let [rows, stops] = await Promise.all([load(), mapStops(sb)]);
  let added = 0;
  // the city list is only fetched when a stop has no sticker of its own name
  if (stops.some((s) => !rows.some((r) => r.key === stickerKey(s.cc, s.city)))) {
    const [list, checked] = await Promise.all([
      cities(),
      sb.from('map_places').select('cc, city').eq('hidden', false).limit(2000),
    ]);
    if (checked.error) throw checked.error;
    const missing = missingStickers(stops, rows, list, new Set((checked.data as { cc: string; city: string }[]).map((p) => stickerKey(p.cc, p.city))));
    if (missing.length > 0) {
      const { error } = await sb.from('map_stickers').upsert(missing.map((m) => ({ ...m, source: 'trip' })), { onConflict: 'key', ignoreDuplicates: true });
      if (error) throw error;
      added = missing.length;
      rows = await load();
    }
  }

  const key = secret('GEMINI_API_KEY');
  const cap = perDay('WANDERWALL_STICKERS_PER_DAY', 40);
  if (key === null || cap === 0) return json(200, { added, painted: [], failed: [] });
  const dayAgo = Date.now() - DAY;
  const tripToday = rows.filter((r) => r.source === 'trip' && r.art_at !== null && Date.parse(r.art_at) > dayAgo).length;
  const due = nextToPaint(rows, STICKERS_PER_CALL, { now: Date.now(), tripLeftToday: cap - tripToday });
  const done = await Promise.all(due.map((r) => paintSticker(sb, key, r)));
  return json(200, { added, painted: due.filter((_, i) => done[i]).map((r) => r.key), failed: due.filter((_, i) => !done[i]).map((r) => r.key) });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  let body: Record<string, unknown>;
  try {
    const raw = await req.json();
    if (!raw || typeof raw !== 'object') throw new Error('not an object');
    body = raw as Record<string, unknown>;
  } catch {
    return json(400, { error: 'invalid_body' });
  }
  try {
    if (body.op === 'find') return await find(serviceClient(), req, body);
    if (body.op === 'art') return await art(serviceClient(), body);
    if (body.op === 'stickers') return await stickers(serviceClient());
    return json(400, { error: 'invalid_body' });
  } catch (e) {
    console.error('[find-place]', body.op, e);
    return json(502, { error: 'find_failed' });
  }
});
