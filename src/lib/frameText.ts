/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The host's own line on a shared library Frame ("ACME Corp · Holiday Party").
 *
 * Library Frames are LINKED to an event, never copied, so the line a frame
 * prints cannot live on the frame's row: every event showing it would print
 * the same words. A frame opts in with `config.lettering.token: 'eventText'`,
 * and each event stores what its copy says in
 * `events.config.arContent.frameText[<experience id>]` (set in the host's
 * Looks step). With nothing typed the frame prints the event's own name, so a
 * host who never opens the field still gets their event on the photo, never a
 * stranger's sample text.
 *
 * Pure (no React, no supabase): the booth, the Looks step and the tests read
 * the same functions.
 */
import { normalizeGuestLettering } from './letteringFit';

/** Longest line a host can type — the same cap the lettering normalizer applies. */
export const FRAME_TEXT_MAX = 60;
/** Most per-frame lines one event keeps (a bound on the stored object). */
const FRAME_TEXT_MAX_ENTRIES = 50;
const MAX_ID = 64;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Clean one typed line: trimmed, inner runs of whitespace collapsed, capped. */
export function cleanFrameText(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, FRAME_TEXT_MAX).trim();
}

/** Validate the stored map (untrusted jsonb) into id → non-empty line. */
export function normalizeFrameText(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(v)) return out;
  let n = 0;
  for (const [id, raw] of Object.entries(v)) {
    if (n >= FRAME_TEXT_MAX_ENTRIES) break;
    if (!id || id.length > MAX_ID) continue;
    const text = cleanFrameText(raw);
    if (!text) continue;
    out[id] = text;
    n++;
  }
  return out;
}

/** True when a frame's config asks the host for its line. */
export function wantsEventText(config: unknown): boolean {
  if (!isRecord(config)) return false;
  return normalizeGuestLettering(config.lettering)?.token === 'eventText';
}

/**
 * What an 'eventText' frame prints for this event: the host's line, else the
 * event's name, else the frame's sample. '' means draw nothing.
 */
export function resolveFrameText(
  stored: unknown,
  experienceId: string | null | undefined,
  eventName: string | null | undefined,
  sample?: string | null,
): string {
  const map = normalizeFrameText(stored);
  const own = experienceId ? map[experienceId] : undefined;
  if (own) return own;
  const name = cleanFrameText(eventName);
  if (name) return name;
  return cleanFrameText(sample);
}

/**
 * The events.config patch that sets (or, with an empty line, clears) one
 * frame's text. Like coversConfigPatch it carries the WHOLE arContent object,
 * because the config write merges top-level keys only.
 */
export function frameTextConfigPatch(
  currentConfig: Record<string, unknown> | null | undefined,
  experienceId: string,
  text: string,
): Record<string, unknown> {
  const raw = currentConfig?.arContent;
  const cur = isRecord(raw) ? { ...raw } : {};
  const map = normalizeFrameText(cur.frameText);
  const line = cleanFrameText(text);
  if (line) map[experienceId] = line;
  else delete map[experienceId];
  if (Object.keys(map).length > 0) cur.frameText = map;
  else delete cur.frameText;
  return { arContent: cur };
}
