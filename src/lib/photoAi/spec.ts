/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photo AI, the pure half: the five features, how a host's switches are stored
 * (`events.config.photoAi`), the platform switch (`platform_settings.photo_ai`)
 * and the words for a held photo. No React, no Supabase. The database decides
 * what is on (`photo_ai_for`, migration 068); see docs/PHOTO-AI.md.
 */

export type PhotoAiFeature = 'safety' | 'search' | 'highlights' | 'captions' | 'story';
export type PhotoAiFeatures = Record<PhotoAiFeature, boolean>;

export const NO_PHOTO_AI: PhotoAiFeatures = { safety: false, search: false, highlights: false, captions: false, story: false };

export interface PhotoAiFeatureInfo {
  id: PhotoAiFeature;
  label: string;
  /** What it does, in one sentence a host can repeat to a guest. */
  what: string;
  /** Where to see it or use it. */
  how: string;
}

export const PHOTO_AI_FEATURES: readonly PhotoAiFeatureInfo[] = [
  {
    id: 'safety',
    label: 'Photo safety check',
    what: 'Looks at every new photo and clip for a couple of seconds and holds back anything unfit for a family screen.',
    how: 'Held photos wait for you in Moderation. You decide: show it or leave it out.',
  },
  {
    id: 'search',
    label: 'Smart search',
    what: 'Notes what is in each photo, like beach, sunset or cake, so anyone can find it.',
    how: 'Guests type a word in the search on the live wall or the map.',
  },
  {
    id: 'highlights',
    label: 'Highlights',
    what: 'Picks the best shots and leaves out blurry ones and near copies.',
    how: 'Your recap album opens with them. You can add or remove any photo.',
  },
  {
    id: 'captions',
    label: 'Caption ideas',
    what: 'Offers guests three short captions for their photo. They can edit them or write their own.',
    how: 'Guests tap "Suggest a caption" before they send, or edit it later in My photos.',
  },
  {
    id: 'story',
    label: 'Trip story',
    what: 'Turns each day on your map into a short travel diary with its photos.',
    how: 'Open the map and tap "Trip story". It needs Wanderwall and three photos in a day.',
  },
];

function record(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** The answer of `photo_ai_for`. Anything unreadable = everything off. */
export function readFeatures(raw: unknown): PhotoAiFeatures {
  const r = record(raw);
  return {
    safety: r.safety === true,
    search: r.search === true,
    highlights: r.highlights === true,
    captions: r.captions === true,
    story: r.story === true,
  };
}

export function anyPhotoAi(f: PhotoAiFeatures): boolean {
  return f.safety || f.search || f.highlights || f.captions || f.story;
}

/** The host's own switches from `events.config`: every feature is ON unless they turned it off. */
export function readHostSwitches(config: unknown): PhotoAiFeatures {
  const own = record(record(config).photoAi);
  const on = (k: PhotoAiFeature) => own[k] !== false;
  return { safety: on('safety'), search: on('search'), highlights: on('highlights'), captions: on('captions'), story: on('story') };
}

/** The `events.config` patch for one switch. Only "off" is stored, so an untouched event stays untouched. */
export function hostSwitchPatch(config: unknown, feature: PhotoAiFeature, on: boolean): { photoAi: Record<string, unknown> } {
  const { [feature]: _old, ...rest } = record(record(config).photoAi);
  return { photoAi: on ? rest : { ...rest, [feature]: false } };
}

// ── Platform switch ─────────────────────────────────────────────────────────

export type PhotoAiMode = 'off' | 'selected' | 'all';

export interface PhotoAiPlatform extends PhotoAiFeatures {
  mode: PhotoAiMode;
  /** Slugs of the events that have it while mode is 'selected'. */
  events: string[];
  /** AI calls a day over all events; past it photos go up unchecked. */
  dailyMax: number;
}

export const DAILY_MAX_DEFAULT = 5000;
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function readPlatform(raw: unknown): PhotoAiPlatform {
  const r = record(raw);
  const on = (k: PhotoAiFeature) => r[k] !== false;
  return {
    mode: r.mode === 'all' || r.mode === 'selected' ? r.mode : 'off',
    events: Array.isArray(r.events) ? [...new Set(r.events.filter((s): s is string => typeof s === 'string' && SLUG.test(s)))] : [],
    dailyMax: typeof r.dailyMax === 'number' && Number.isFinite(r.dailyMax) && r.dailyMax >= 0 ? Math.round(r.dailyMax) : DAILY_MAX_DEFAULT,
    safety: on('safety'), search: on('search'), highlights: on('highlights'), captions: on('captions'), story: on('story'),
  };
}

// ── Held photos ─────────────────────────────────────────────────────────────

const REASONS: Record<string, string> = {
  nudity: 'Looks like nudity',
  sexual: 'Looks sexual',
  violence: 'Looks violent',
  hate: 'May show a hate symbol or gesture',
  harassment: 'May insult or mock someone',
  drugs: 'May show drugs',
  self_harm: 'May show self-harm',
  private_info: 'May show private details, like a card or ID',
  other: 'May not suit a family screen',
  blocked: 'The AI would not look at it, which is rare',
};

/** Why a photo was held, in words for a host. */
export function heldReason(reason: string | null | undefined): string {
  return (reason && Object.hasOwn(REASONS, reason) ? REASONS[reason] : null) ?? REASONS.other;
}

export interface PhotoAiSummary {
  checked: number;
  skipped: number;
  flagged: number;
  decided: number;
  falseAlarms: number;
  waiting: number;
  costUsd: number;
}

/** Share of decided flags a person overturned, 0 to 1. Null until one has been decided. */
export function falseAlarmRate(s: Pick<PhotoAiSummary, 'decided' | 'falseAlarms'>): number | null {
  return s.decided > 0 ? s.falseAlarms / s.decided : null;
}

// ── Highlights: the host's own picks (app_settings 'highlights') ────────────

export interface HighlightPicks {
  pinned: string[];
  removed: string[];
}

const PICKS_MAX = 100;

export function readPicks(raw: unknown): HighlightPicks {
  const r = record(raw);
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))].slice(0, PICKS_MAX) : []);
  return { pinned: ids(r.pinned), removed: ids(r.removed) };
}

/** Adding a photo pins it; taking one out removes it. A photo is only ever in one of the two lists. */
export function pickHighlight(picks: HighlightPicks, postId: string, wanted: boolean): HighlightPicks {
  const without = (list: string[]) => list.filter((id) => id !== postId);
  return wanted
    ? { pinned: [...without(picks.pinned), postId].slice(-PICKS_MAX), removed: without(picks.removed) }
    : { pinned: without(picks.pinned), removed: [...without(picks.removed), postId].slice(-PICKS_MAX) };
}

// ── Trip story ──────────────────────────────────────────────────────────────

export interface TripStory {
  day: string;
  title: string;
  body: { intro: string; stops: { place: string; text: string; postIds: string[] }[]; closing: string };
  photoCount: number;
}

export function readTripStory(raw: unknown): TripStory | null {
  const r = record(raw);
  const b = record(r.body);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  if (str(r.day) === '' || str(r.title) === '' || !Array.isArray(b.stops)) return null;
  return {
    day: str(r.day),
    title: str(r.title),
    body: {
      intro: str(b.intro),
      stops: b.stops.map(record).map((s) => ({
        place: str(s.place),
        text: str(s.text),
        postIds: Array.isArray(s.postIds) ? s.postIds.filter((x): x is string => typeof x === 'string') : [],
      })),
      closing: str(b.closing),
    },
    photoCount: typeof r.photoCount === 'number' ? r.photoCount : typeof r.photo_count === 'number' ? r.photo_count : 0,
  };
}
