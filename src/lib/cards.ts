/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Typed client helpers for greeting cards / video guestbook (Phase 5).
 *
 * Host side (session-authed, member RLS): create/list cards, manage
 * contributions, publish/unpublish/send-email via the card-publish edge fn.
 * Guest side (anon key): contribute meta + init/upload/finalize via
 * card-contribute, and the public viewer read via card-view. Edge-function
 * error bodies are decoded FunctionsHttpError-style like managerApi.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { ListResult } from './db';
import type { CardTemplateId } from './cardTemplates';

export const CARDS_BUCKET = 'cards';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type CardStatus = 'collecting' | 'published' | 'rendered';
/** The closed set lives in the PURE lib/cardTemplates.ts (node-testable — this
 *  module reaches the Supabase client, so tests can't import it). */
export type { CardTemplateId };
export type ContributionMediaType = 'photo' | 'video' | 'text';

export interface CardRow {
  id: string;
  event_id: string;
  org_id: string;
  public_id: string;
  contribute_token: string;
  title: string;
  recipient_name: string | null;
  recipient_email: string | null;
  template: string;
  theme: Record<string, unknown>;
  status: CardStatus | string;
  contribution_deadline: string | null;
  published_at: string | null;
  created_at: string;
  /** Scheduled delivery (migration 047). Absent on rows read before it. */
  deliver_at?: string | null;
  deliver_time_zone?: string | null;
  delivery_state?: string | null;
  delivery_error?: string | null;
  delivered_at?: string | null;
  /** How the card arrives — reveal / email style / look (migration 049,
   *  lib/cardPresentation.ts). Absent on rows read before it. */
  presentation?: Record<string, unknown>;
  /** Filled by listCards via a nested count. */
  contribution_count?: number;
}

export interface ContributionRow {
  id: string;
  card_id: string;
  contributor_name: string | null;
  message: string | null;
  media_type: ContributionMediaType | null;
  media_path: string | null;
  duration_seconds: number | null;
  /** Pop-up signature extras (064). Absent on rows read before it. */
  style?: Record<string, unknown> | null;
  ink_path?: string | null;
  voice_path?: string | null;
  voice_seconds?: number | null;
  sort_order: number;
  approved: boolean;
  hidden: boolean;
  created_at: string;
}

/** Public metadata for the contribute page (card-contribute 'meta'). */
export interface ContributeMeta {
  title: string;
  recipientName: string | null;
  eventName: string | null;
  deadline: string | null;
  /** 'collecting' | 'closed' (deadline passed) | 'published' | 'rendered' */
  status: string;
  template: string;
  /** Event look snapshot (see lib/cardTheme.ts). Optional: an older deployment
   *  of card-contribute omits it, and the page stays platform-neutral. */
  theme?: Record<string, unknown>;
  /** Pop-up cards: the host unlocked the showpiece designs + foil inks (064).
   *  Absent from an older deployment = not unlocked. */
  showpiece?: boolean;
}

/** Viewer payload (card-view). */
export interface CardViewData {
  title: string;
  recipientName: string | null;
  template: string;
  theme: Record<string, unknown>;
  publishedAt: string | null;
  eventName: string | null;
  /** 1h signed MP4 of the keepsake film — present only when the card has a
   *  finished render. Absent/null whenever there is none (or signing failed),
   *  so the viewer's film affordance simply doesn't appear. */
  filmUrl?: string | null;
  /** Host's presentation choice (lib/cardPresentation.ts normalises it).
   *  Absent from a card-view deployment older than migration 049. */
  presentation?: Record<string, unknown>;
  /** Pop-up cards: showpiece designs + foil inks unlocked (064). */
  showpiece?: boolean;
  /** Pop-up cards: the event's own pop-up kit (events.config.popupKit: a kit
   *  id or the kit itself; lib/popupKit.ts validates it). Absent = stock design. */
  popupKit?: unknown;
}

export interface CardViewContribution {
  id: string;
  contributorName: string | null;
  message: string | null;
  mediaType: ContributionMediaType;
  durationSeconds: number | null;
  /** 1h signed media URL (null for text contributions). */
  url: string | null;
  sortOrder: number;
  /** Pop-up signature (064; absent from older deployments): style jsonb
   *  (lib/popupCard.ts normalizeSignStyle), a drawn signature and a voice
   *  note, both 1h signed URLs. */
  style?: Record<string, unknown> | null;
  inkUrl?: string | null;
  voiceUrl?: string | null;
  voiceSeconds?: number | null;
}

export type CardRenderStatus = 'queued' | 'rendering' | 'done' | 'failed';

/** card_renders row (member SELECT / service-role writes). */
export interface CardRenderRow {
  id: string;
  card_id: string;
  status: CardRenderStatus | string;
  provider: string;
  render_id: string | null;
  output_path: string | null;
  error: string | null;
  credits_charged: number;
  created_at: string;
  updated_at?: string;
}

export type CardsError =
  | 'card_not_found'
  | 'card_closed'
  | 'deadline_passed'
  | 'quota_exceeded'
  | 'upgrade_required'
  | 'forbidden'
  | 'unauthorized'
  | 'not_published'
  | 'card_not_published'
  | 'invalid_recipient'
  | 'email_not_configured'
  | 'email_failed'
  | 'object_too_large'
  | 'message_required'
  | 'insufficient_credits'
  | 'render_not_configured'
  | 'render_submit_failed'
  | 'render_not_found'
  | 'invalid_body'
  | 'invalid_send_at'
  | 'delivery_in_progress'
  | 'features_unavailable'
  | 'send_cap_reached'
  | 'internal'
  | 'network';

export interface CardsResult<T> {
  data: T | null;
  error: CardsError | null;
}

/** Invoke an edge fn, decoding non-2xx `{ error }` bodies (managerApi style). */
async function invokeCardsFn<T>(name: string, body: Record<string, unknown>): Promise<CardsResult<T>> {
  try {
    const { data, error } = await supabase.functions.invoke(name, { body });
    if (error) {
      if (error instanceof FunctionsHttpError) {
        try {
          const res = (await error.context.json()) as { error?: string };
          return { data: null, error: (res.error as CardsError) ?? 'internal' };
        } catch {
          return { data: null, error: 'internal' };
        }
      }
      return { data: null, error: 'network' };
    }
    return { data: (data ?? null) as T, error: null };
  } catch (e) {
    console.error(`[cards] ${name}`, e);
    return { data: null, error: 'network' };
  }
}

/* ------------------------------------------------------------------ */
/* Host: card CRUD (direct member-RLS access)                          */
/* ------------------------------------------------------------------ */

export interface CreateCardInput {
  title: string;
  recipientName?: string;
  recipientEmail?: string;
  template?: CardTemplateId | string;
  /** ISO timestamp; contributions close after this. */
  deadline?: string;
  /** Event look snapshot (lib/cardTheme.ts) so the public card can wear the
   *  event's colours — it renders outside EventProvider and has no other
   *  way to know them. */
  theme?: Record<string, unknown>;
  /** Starting presentation (lib/cardPresentation.ts); absent = the column default. */
  presentation?: Record<string, unknown>;
}

/** Insert a card for the event (member RLS). org_id is derived from the event. */
export async function createCard(eventSlug: string, input: CreateCardInput): Promise<CardRow | null> {
  const { data: event, error: evErr } = await supabase
    .from('events')
    .select('org_id')
    .eq('slug', eventSlug)
    .maybeSingle();
  if (evErr || !event) {
    console.error('[cards] createCard (event lookup)', evErr);
    return null;
  }
  const { data, error } = await supabase
    .from('cards')
    .insert({
      event_id: eventSlug,
      org_id: event.org_id as string,
      title: input.title.trim(),
      recipient_name: input.recipientName?.trim() || null,
      recipient_email: input.recipientEmail?.trim() || null,
      template: input.template ?? 'storybook',
      theme: input.theme ?? {},
      contribution_deadline: input.deadline || null,
      ...(input.presentation ? { presentation: input.presentation } : {}),
    })
    .select()
    .single();
  if (error) {
    console.error('[cards] createCard', error);
    return null;
  }
  return data as CardRow;
}

/** Every card of the event (member RLS), newest first, with contribution counts.
 *  Result-shaped so a failed read is not reported to the host as "no cards yet"
 *  — see ListResult in db.ts. */
export async function listCardsResult(eventSlug: string): Promise<ListResult<CardRow>> {
  const { data, error } = await supabase
    .from('cards')
    .select('*, card_contributions(count)')
    .eq('event_id', eventSlug)
    .order('created_at', { ascending: false });
  if (error) {
    console.error('[cards] listCards', error);
    return { rows: [], failed: true };
  }
  const rows = ((data ?? []) as (CardRow & { card_contributions?: { count: number }[] })[]).map((row) => {
    const { card_contributions, ...card } = row;
    return { ...card, contribution_count: card_contributions?.[0]?.count ?? 0 };
  });
  return { rows, failed: false };
}

export async function listCards(eventSlug: string): Promise<CardRow[]> {
  return (await listCardsResult(eventSlug)).rows;
}

export interface UpdateCardInput {
  /** Keepsake style guests will see. Host-only: guests never pick this. */
  template?: string;
  /** Refreshed event look snapshot. */
  theme?: Record<string, unknown>;
  title?: string;
  recipientName?: string | null;
  recipientEmail?: string | null;
  /** Reveal / email style / look (lib/cardPresentation.ts). Like `template`,
   *  it restyles an already-published card the next time it is opened. */
  presentation?: Record<string, unknown>;
}

/**
 * Patch a card (member RLS). Returns the updated row, or null on failure so
 * callers can leave their optimistic state alone and surface an error.
 *
 * Changing `template` re-styles an ALREADY-PUBLISHED card the next time a guest
 * opens it — deliberate: a host who dislikes the look should be able to fix it
 * without re-collecting every contribution or re-sending the email.
 */
export async function updateCard(cardId: string, patch: UpdateCardInput): Promise<CardRow | null> {
  const row: Record<string, unknown> = {};
  if (patch.template !== undefined) row.template = patch.template;
  if (patch.theme !== undefined) row.theme = patch.theme;
  if (patch.title !== undefined) row.title = patch.title.trim();
  if (patch.recipientName !== undefined) row.recipient_name = patch.recipientName?.trim() || null;
  if (patch.recipientEmail !== undefined) row.recipient_email = patch.recipientEmail?.trim() || null;
  if (patch.presentation !== undefined) row.presentation = patch.presentation;
  if (Object.keys(row).length === 0) return null;

  const { data, error } = await supabase
    .from('cards')
    .update(row)
    .eq('id', cardId)
    .select()
    .single();
  if (error) {
    console.error('[cards] updateCard', error);
    return null;
  }
  return data as CardRow;
}

export async function deleteCard(cardId: string): Promise<boolean> {
  const { error } = await supabase.from('cards').delete().eq('id', cardId);
  if (error) {
    console.error('[cards] deleteCard', error);
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Host: contribution moderation                                       */
/* ------------------------------------------------------------------ */

export async function listContributionsResult(cardId: string): Promise<ListResult<ContributionRow>> {
  const { data, error } = await supabase
    .from('card_contributions')
    .select('*')
    .eq('card_id', cardId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[cards] listContributions', error);
    return { rows: [], failed: true };
  }
  return { rows: (data as ContributionRow[]) ?? [], failed: false };
}

export async function listContributions(cardId: string): Promise<ContributionRow[]> {
  return (await listContributionsResult(cardId)).rows;
}

export async function updateContribution(
  id: string,
  patch: Partial<Pick<ContributionRow, 'hidden' | 'approved' | 'sort_order'>>,
): Promise<boolean> {
  const { error } = await supabase.from('card_contributions').update(patch).eq('id', id);
  if (error) {
    console.error('[cards] updateContribution', error);
    return false;
  }
  return true;
}

export async function deleteContribution(id: string): Promise<boolean> {
  const { error } = await supabase.from('card_contributions').delete().eq('id', id);
  if (error) {
    console.error('[cards] deleteContribution', error);
    return false;
  }
  return true;
}

/**
 * Studio previews: sign private 'cards' media paths for member viewing.
 * Requires the cards_bucket_member_read storage policy (007); when it's
 * unavailable the map comes back empty and the UI falls back to icons.
 */
export async function signContributionUrls(paths: string[], ttlSeconds = 3600): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!paths.length) return map;
  const { data, error } = await supabase.storage.from(CARDS_BUCKET).createSignedUrls(paths, ttlSeconds);
  if (error || !data) {
    if (error) console.warn('[cards] signContributionUrls', error);
    return map;
  }
  for (const s of data) {
    if (s.path && s.signedUrl && !s.error) map.set(s.path, s.signedUrl);
  }
  return map;
}

/* ------------------------------------------------------------------ */
/* Host: publish lifecycle (card-publish edge fn)                      */
/* ------------------------------------------------------------------ */

export interface PublishedCard {
  id: string;
  status: string;
  publishedAt: string | null;
  publicId: string;
}

export function publishCard(cardId: string): Promise<CardsResult<{ card: PublishedCard }>> {
  return invokeCardsFn('card-publish', { cardId, action: 'publish' });
}

export function unpublishCard(cardId: string): Promise<CardsResult<{ card: PublishedCard }>> {
  return invokeCardsFn('card-publish', { cardId, action: 'unpublish' });
}

export function sendCardEmail(cardId: string): Promise<CardsResult<{ sent: boolean }>> {
  return invokeCardsFn('card-publish', { cardId, action: 'send_email' });
}

/** card-publish's view of a card's delivery columns (047). */
export interface CardDeliveryView {
  deliverAt: string | null;
  deliverTimeZone: string | null;
  deliveryState: string | null;
  deliveryError: string | null;
  deliveredAt: string | null;
}

/** The CardRow patch a delivery view maps onto (snake_case columns). */
export function deliveryPatch(v: CardDeliveryView): Partial<CardRow> {
  return {
    deliver_at: v.deliverAt,
    deliver_time_zone: v.deliverTimeZone,
    delivery_state: v.deliveryState,
    delivery_error: v.deliveryError,
    delivered_at: v.deliveredAt,
  };
}

/**
 * Schedule the card to publish itself and email the recipient at `sendAt`
 * (UTC ISO). `timeZone` is the zone the host chose the time in — display
 * only. Errors: 'invalid_send_at' | 'invalid_recipient' | 'upgrade_required'.
 */
export function scheduleCardDelivery(
  cardId: string,
  sendAt: string,
  timeZone: string,
): Promise<CardsResult<{ delivery: CardDeliveryView }>> {
  return invokeCardsFn('card-publish', { cardId, action: 'schedule', sendAt, timeZone });
}

/** Cancel a pending schedule. 'delivery_in_progress' while a send runs. */
export function unscheduleCardDelivery(cardId: string): Promise<CardsResult<{ delivery: CardDeliveryView }>> {
  return invokeCardsFn('card-publish', { cardId, action: 'unschedule' });
}

/* ------------------------------------------------------------------ */
/* Host: keepsake-film render (card-render / card-render-status)        */
/* ------------------------------------------------------------------ */

/**
 * Start a premium MP4 keepsake-film render (deluxe / cardsPremiumRender; 30
 * credits). The card must already be published. Returns the queued/rendering
 * card_renders row, or an error:
 *   'upgrade_required'     → not a deluxe/legacy event (open the UpgradeModal)
 *   'card_not_published'   → publish the card first
 *   'insufficient_credits' → not enough credits
 *   'render_not_configured'→ the platform render backend is switched off
 */
export async function renderCard(cardId: string): Promise<CardsResult<CardRenderRow>> {
  const res = await invokeCardsFn<{ render: CardRenderRow }>('card-render', { cardId });
  return { data: res.data?.render ?? null, error: res.error };
}

/**
 * Poll a render. Returns the current card_renders row and — once the render is
 * done — a fresh 1h signed URL to download the MP4 from the private 'renders'
 * bucket (the client can't sign that bucket directly, so the edge fn does).
 */
export async function fetchRenderStatus(
  renderId: string,
): Promise<CardsResult<{ render: CardRenderRow; downloadUrl: string | null }>> {
  return invokeCardsFn('card-render-status', { renderId });
}

/**
 * Signed-download helper: resolve a fresh 1h MP4 URL for a finished render via
 * card-render-status (the private 'renders' bucket has no member-read policy,
 * so direct client signing is not possible). Returns null when the render is
 * not yet done or on error.
 */
export async function renderDownloadUrl(renderId: string): Promise<string | null> {
  const { data } = await fetchRenderStatus(renderId);
  return data?.downloadUrl ?? null;
}

/** The most recent render for a card (member RLS on card_renders), if any. */
export async function latestRender(cardId: string): Promise<CardRenderRow | null> {
  const { data, error } = await supabase
    .from('card_renders')
    .select('*')
    .eq('card_id', cardId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error('[cards] latestRender', error);
    return null;
  }
  return (data as CardRenderRow | null) ?? null;
}

/* ------------------------------------------------------------------ */
/* Links                                                               */
/* ------------------------------------------------------------------ */

/** Shareable guest contribute URL (the token IS the credential — long-lived by design). */
export function contributeUrl(card: Pick<CardRow, 'public_id' | 'contribute_token'>, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}/c/${card.public_id}/contribute?t=${card.contribute_token}`;
}

/** Public viewer path for a card. */
export function viewerPath(publicId: string): string {
  return `/c/${publicId}`;
}

/* ------------------------------------------------------------------ */
/* Guest: contribute flow (card-contribute edge fn)                    */
/* ------------------------------------------------------------------ */

export async function fetchContributeMeta(token: string): Promise<CardsResult<ContributeMeta>> {
  const res = await invokeCardsFn<{ card: ContributeMeta }>('card-contribute', { action: 'meta', token });
  return { data: res.data?.card ?? null, error: res.error };
}

export function contributeInit(args: {
  token: string;
  sessionId: string;
  mediaType: 'photo' | 'video' | 'voice' | 'ink';
  contentType: string;
  ext: string;
}): Promise<CardsResult<{ path: string; token: string }>> {
  return invokeCardsFn('card-contribute', { action: 'init', ...args });
}

export interface FinalizeInput {
  token: string;
  sessionId: string;
  path?: string;
  contributorName?: string;
  message?: string;
  mediaType: ContributionMediaType;
  durationSeconds?: number;
  textOnly?: boolean;
  /** Pop-up signature (064). */
  style?: Record<string, unknown>;
  inkPath?: string;
  voicePath?: string;
  voiceSeconds?: number;
}

export function contributeFinalize(
  args: FinalizeInput,
): Promise<CardsResult<{ contribution: { id: string; contributorName: string | null; mediaType: string } }>> {
  return invokeCardsFn('card-contribute', { action: 'finalize', ...args });
}

function extForBlob(blob: Blob, isVideo: boolean): string {
  const t = blob.type;
  if (t.includes('png')) return 'png';
  if (t.includes('webp')) return 'webp';
  if (t.includes('jpeg') || t.includes('jpg')) return 'jpg';
  if (t.includes('webm')) return 'webm';
  if (t.includes('mp4')) return 'mp4';
  return isVideo ? 'webm' : 'jpg';
}

export interface SubmitContributionInput {
  contributorName: string;
  message?: string;
  mediaType: ContributionMediaType;
  /** Required for photo/video; ignored for text. */
  blob?: Blob;
  durationSeconds?: number;
  /** Pop-up signature: how it is written, a drawn signature (PNG) and a
   *  voice note. Only sent when present, so other cards post as before. */
  style?: Record<string, unknown>;
  ink?: Blob;
  voice?: { blob: Blob; seconds: number };
}

/**
 * Full guest submission: text-only finalizes directly; media runs
 * init → signed upload → finalize (submit-post pattern, 'cards' bucket).
 */
export async function submitContribution(
  token: string,
  sessionId: string,
  input: SubmitContributionInput,
): Promise<CardsResult<{ id: string }>> {
  // Pop-up extras upload first, each through its own init: a failure here
  // stops before anything else is sent.
  let inkPath: string | undefined;
  if (input.ink) {
    const up = await uploadContributionObject(token, sessionId, 'ink', input.ink, 'image/png', 'png');
    if (up.error || !up.data) return { data: null, error: up.error ?? 'internal' };
    inkPath = up.data;
  }
  let voicePath: string | undefined;
  if (input.voice) {
    const type = input.voice.blob.type || 'audio/webm';
    const up = await uploadContributionObject(token, sessionId, 'voice', input.voice.blob, type, extForAudio(type));
    if (up.error || !up.data) return { data: null, error: up.error ?? 'internal' };
    voicePath = up.data;
  }
  const extras = {
    ...(input.style ? { style: input.style } : {}),
    ...(inkPath ? { inkPath } : {}),
    ...(voicePath ? { voicePath, voiceSeconds: input.voice?.seconds } : {}),
  };

  if (input.mediaType === 'text') {
    const res = await contributeFinalize({
      token,
      sessionId,
      mediaType: 'text',
      textOnly: true,
      contributorName: input.contributorName,
      message: input.message,
      ...extras,
    });
    return { data: res.data ? { id: res.data.contribution.id } : null, error: res.error };
  }

  if (!input.blob) return { data: null, error: 'invalid_body' };
  const isVideo = input.mediaType === 'video';
  const contentType = input.blob.type || (isVideo ? 'video/webm' : 'image/jpeg');
  const ext = extForBlob(input.blob, isVideo);

  const up = await uploadContributionObject(token, sessionId, input.mediaType, input.blob, contentType, ext);
  if (up.error || !up.data) return { data: null, error: up.error ?? 'internal' };

  const fin = await contributeFinalize({
    token,
    sessionId,
    path: up.data,
    contributorName: input.contributorName,
    message: input.message,
    mediaType: input.mediaType,
    durationSeconds: input.durationSeconds,
    ...extras,
  });
  return { data: fin.data ? { id: fin.data.contribution.id } : null, error: fin.error };
}

/** init → signed upload; resolves to the stored path. */
async function uploadContributionObject(
  token: string,
  sessionId: string,
  mediaType: 'photo' | 'video' | 'voice' | 'ink',
  blob: Blob,
  contentType: string,
  ext: string,
): Promise<CardsResult<string>> {
  const init = await contributeInit({ token, sessionId, mediaType, contentType, ext });
  if (init.error || !init.data) return { data: null, error: init.error ?? 'internal' };
  const { error: upErr } = await supabase.storage
    .from(CARDS_BUCKET)
    .uploadToSignedUrl(init.data.path, init.data.token, blob, { contentType });
  if (upErr) {
    console.error('[cards] contribution upload', upErr);
    return { data: null, error: 'network' };
  }
  return { data: init.data.path, error: null };
}

/** The extension card-contribute accepts for a recorded voice note. */
function extForAudio(type: string): string {
  if (type.includes('mp4') || type.includes('aac')) return 'mp4';
  if (type.includes('ogg')) return 'ogg';
  return 'webm';
}

/** Host: unlock the showpiece pop-up designs + foil inks on one card. */
export function unlockShowpiece(cardId: string): Promise<CardsResult<{ unlocked: boolean; credits: number }>> {
  return invokeCardsFn('card-publish', { cardId, action: 'unlock_showpiece' });
}

/** Host: whether a card's showpiece is unlocked (member read, 064). A read
 *  error, e.g. before 064 is applied, reads as not unlocked. */
export async function fetchShowpieceUnlocked(cardId: string): Promise<boolean> {
  const { data, error } = await supabase.from('card_unlocks').select('card_id').eq('card_id', cardId).maybeSingle();
  if (error) return false;
  return Boolean(data);
}

/* ------------------------------------------------------------------ */
/* Guest: public viewer (card-view edge fn)                            */
/* ------------------------------------------------------------------ */

export async function viewCard(
  publicId: string,
): Promise<CardsResult<{ card: CardViewData; contributions: CardViewContribution[] }>> {
  return invokeCardsFn('card-view', { publicId });
}
