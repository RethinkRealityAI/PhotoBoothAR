/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The setup wizard's reads and writes — thin glue over the stores the host
 * already uses (host.ts / db.ts). Every write is checked and reported; the
 * wizard never says "Saved" for a write that did not land.
 */
import { supabase } from '../supabase';
import type { Experience } from '../../types';
import { createEvent, goLiveResult, isSlugVisiblyTaken, updateEventConfig, type CreateEventError } from '../host';
import { slugify } from '../slug';
import { templateById } from '../eventTemplates';
import { initialEventConfig, slugProblem } from './occasions';
import { christmasLibraryIds, countPicks } from './defaultBooth';
import { kitConfigPatch, kitNeedsChristmasShelf, kitPicks, type EventKit } from './eventKits';
import { setWallSettings } from '../db';
import {
  createExperience, deleteExperience, fetchExperiences, fetchLibraryForEventResult, linkCatalogItem, unlinkCatalogItem,
} from '../db';
import { BUNDLED_PROP_MAP } from '../studio/bundledProps';
import { classicRow, diffPicks, paintRow, paintSpec, picksConfigPatch, picksFromEvent, wizardRefOf, type LookPicks } from './looks';
import type { WizardProgress } from './wizardModel';

export interface WizardEvent {
  id: string;
  slug: string;
  name: string;
  status: string;
  event_type: string;
  starts_at: string | null;
  config: Record<string, unknown>;
}

/** The event the wizard is setting up (member RLS: drafts included). */
export async function fetchWizardEvent(eventUuid: string): Promise<WizardEvent | null | 'failed'> {
  const { data, error } = await supabase
    .from('events')
    .select('id, slug, name, status, event_type, starts_at, config')
    .eq('id', eventUuid)
    .maybeSingle();
  if (error) {
    console.error('[wizard] fetchWizardEvent', error);
    return 'failed';
  }
  if (!data) return null;
  return { ...(data as Omit<WizardEvent, 'config'>), config: ((data as { config?: unknown }).config ?? {}) as Record<string, unknown> };
}

/** Merge a config patch and the progress pointer in ONE write. */
export async function saveConfig(
  ev: WizardEvent,
  patch: Record<string, unknown>,
  progress?: WizardProgress,
): Promise<WizardEvent | null> {
  const full = progress ? { ...patch, wizard: progress } : patch;
  const ok = await updateEventConfig(ev.id, full);
  return ok ? { ...ev, config: { ...ev.config, ...full } } : null;
}

/* ── Looks ─────────────────────────────────────────────────────────── */

export interface LooksData {
  library: (Experience & { library_category_id?: string | null })[];
  categoryNames: Map<string, string>;
  linkedIds: string[];
  eventRows: Experience[];
  failed: boolean;
}

export async function fetchLooksData(slug: string): Promise<LooksData> {
  const [lib, cats, rows] = await Promise.all([
    fetchLibraryForEventResult(slug),
    supabase.from('library_categories').select('id, name').order('sort_order'),
    fetchExperiences(slug),
  ]);
  const categoryNames = new Map<string, string>(
    ((cats.data as { id: string; name: string }[] | null) ?? []).map((c) => [c.id, c.name]),
  );
  return {
    library: lib.rows as LooksData['library'],
    categoryNames,
    linkedIds: lib.linkedIds,
    eventRows: rows,
    failed: lib.failed || cats.error !== null,
  };
}

export function currentPicks(ev: WizardEvent, data: LooksData): LookPicks {
  const kinds = new Map(data.library.map((r) => [r.id, r.kind as string]));
  return picksFromEvent(ev.config, data.linkedIds, data.eventRows, kinds);
}

export interface ApplyPicksResult {
  ev: WizardEvent;
  data: LooksData;
  /** How many individual writes failed (0 = all landed). */
  failures: number;
}

/**
 * Make the event offer exactly `after`. Links, classic/paint rows and the allow-list
 * config are written independently; the result reports what did not land so
 * the step can say so instead of a blanket "Saved".
 */
export async function applyPicks(
  ev: WizardEvent,
  data: LooksData,
  after: LookPicks,
  /** Draws a face paint row's thumbnail (the step passes the studio's painter). */
  paintThumb?: (spec: NonNullable<ReturnType<typeof paintSpec>>) => string | null,
): Promise<ApplyPicksResult> {
  const before = currentPicks(ev, data);
  const d = diffPicks(before, after);
  let failures = 0;
  const linked = new Set(data.linkedIds);
  for (const id of d.link) {
    if (await linkCatalogItem(ev.slug, id)) linked.add(id);
    else failures++;
  }
  for (const id of d.unlink) {
    if (await unlinkCatalogItem(ev.slug, id)) linked.delete(id);
    else failures++;
  }
  let rows = data.eventRows;
  for (const propId of d.addClassics) {
    const prop = BUNDLED_PROP_MAP[propId];
    const draft = prop ? classicRow(prop) : null;
    const row = draft ? await createExperience(ev.slug, draft) : null;
    if (row) rows = [...rows, row];
    else failures++;
  }
  for (const propId of d.removeClassics) {
    const victims = rows.filter((r) => wizardRefOf(r) === `classic:${propId}`);
    for (const v of victims) {
      if (await deleteExperience(ev.slug, v.id)) rows = rows.filter((r) => r.id !== v.id);
      else failures++;
    }
  }
  for (const designId of d.addPaints) {
    const spec = paintSpec(designId);
    const draft = spec ? paintRow(designId, paintThumb?.(spec) ?? null) : null;
    const row = draft ? await createExperience(ev.slug, draft) : null;
    if (row) rows = [...rows, row];
    else failures++;
  }
  for (const designId of d.removePaints) {
    const victims = rows.filter((r) => wizardRefOf(r) === `paint:${designId}`);
    for (const v of victims) {
      if (await deleteExperience(ev.slug, v.id)) rows = rows.filter((r) => r.id !== v.id);
      else failures++;
    }
  }
  let nextEv = ev;
  // Always written on the first save so an untouched "everything" allow-list
  // becomes the explicit list the host saw ticked.
  const patch = picksConfigPatch(ev.config, after);
  const saved = await saveConfig(ev, patch);
  if (saved) nextEv = saved;
  else failures++;
  return { ev: nextEv, data: { ...data, linkedIds: [...linked], eventRows: rows }, failures };
}

/* ── Quick create (/host/new): a name is all it takes ──────────────── */

export interface QuickCreateResult {
  ev: WizardEvent | null;
  error: CreateEventError | null;
}

/**
 * Create the event from a name alone (as a draft, like the wizard's step 1):
 * the link comes from the name, quietly stepping past a taken one; a name with
 * nothing usable for a link ("🎉🎉") gets `event-xxxx`.
 *
 * HANDLED FAILURES: every create-event error comes back as `error`; a taken
 * link is retried with a short random tail (twice) instead of a dead end.
 */
export async function quickCreateEvent(name: string, kit?: EventKit): Promise<QuickCreateResult> {
  const trimmed = name.trim();
  const tail = () => Math.random().toString(36).slice(2, 6);
  const base = slugify(trimmed);
  const stem = base !== '' && slugProblem(base) === null ? base : `event-${tail()}`;
  let slug = stem;
  for (let i = 2; i < 6 && (await isSlugVisiblyTaken(slug)); i++) slug = `${stem}-${i}`.slice(0, 63);
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await createEvent({ eventName: trimmed, slug, eventType: (kit && templateById(kit.occasion)?.eventType) || QUICK_OCCASION });
    if (res.event) {
      return {
        ev: {
          id: res.event.id,
          slug: res.event.slug,
          name: res.event.name,
          status: res.event.status,
          event_type: res.event.event_type,
          starts_at: null,
          config: (res.event.config ?? {}) as Record<string, unknown>,
        },
        error: null,
      };
    }
    if (res.error !== 'slug_taken' && res.error !== 'reserved_slug' && res.error !== 'invalid_slug') {
      return { ev: null, error: res.error };
    }
    slug = `${stem.slice(0, 57)}-${tail()}`;
  }
  return { ev: null, error: 'slug_taken' };
}

/** A quick-created event's occasion: the neutral one (theme + welcome scene). */
const QUICK_OCCASION = 'party' as const;

export interface DefaultBoothResult {
  ev: WizardEvent;
  /** The event went live (guests can use the link now). */
  live: boolean;
  /** Going live was refused because the account's one free event is used (migration 058). */
  freeEventUsed: boolean;
  /** Looks that did not land (0 = the whole default booth is there). */
  looksFailures: number;
}

/**
 * Dress a just-created event in its template's booth and take it live:
 *   1. the starting look: the occasion's config with the template on top
 *      (theme pack, tagline, card defaults; lib/wizard/eventKits)
 *   2. the template's Looks through applyPicks (General = the default booth,
 *      plus the Christmas Looks when it is December)
 *   3. the template's wall styling, when it has one
 *   4. live, so the link and QR work straight away
 * Each stage runs even if the one before partly failed: the event exists, and
 * a booth with fewer Looks is still a booth. Going live is the one stage the
 * caller must surface (the link does not work for guests until it lands).
 */
export async function setUpDefaultBooth(
  created: WizardEvent,
  kit: EventKit,
  paintThumb?: (spec: NonNullable<ReturnType<typeof paintSpec>>) => string | null,
): Promise<DefaultBoothResult> {
  const seed = kitConfigPatch(kit, initialEventConfig(kit.occasion, created.name, new Date().toISOString()));
  let ev = (await saveConfig(created, seed)) ?? (await saveConfig(created, seed)) ?? created;
  let looksFailures = 0;
  const now = new Date();
  try {
    const data = await fetchLooksData(ev.slug);
    const picks = kitPicks(kit, {
      now,
      christmasLibrary: kitNeedsChristmasShelf(kit, now) ? christmasLibraryIds(data.library, data.categoryNames) : [],
    });
    const res = await applyPicks(ev, data, picks, paintThumb);
    ev = res.ev;
    looksFailures = res.failures;
  } catch (e) {
    console.error('[wizard] setUpDefaultBooth looks', e);
    looksFailures = countPicks(kitPicks(kit, { now }));
  }
  if (kit.wall) {
    // Strict: a failed read must not save defaults over the wall. A brand-new
    // event has nothing there yet, so a failure here only loses the styling.
    try {
      await setWallSettings(ev.slug, { wallLook: { ...kit.wall } }, { strict: true });
    } catch (e) {
      console.error('[wizard] setUpDefaultBooth wall', e);
    }
  }
  const result = await goLiveResult(ev.id);
  const live = result === 'ok';
  return { ev: live ? { ...ev, status: 'live' } : ev, live, freeEventUsed: result === 'free_event_used', looksFailures };
}

/* ── Filters ───────────────────────────────────────────────────────── */

export async function addFilterRow(slug: string, draft: Parameters<typeof createExperience>[1]): Promise<Experience | null> {
  return createExperience(slug, draft);
}

export async function removeFilterRow(slug: string, id: string): Promise<boolean> {
  return deleteExperience(slug, id);
}

/** Upload helper with the same name rule as the rest of the host app. */
export { uploadAsset } from '../db';
