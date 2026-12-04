/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Which look the setup wizard wears for an event: the event's own theme pack
 * (events.config.theme) and its accent colours. Pure, so the wizard's
 * ambience, the Launch celebration and the loading screen all agree.
 *
 * `config.kit` only stands in when the config has NO `theme` key at all: a
 * `theme` of null means the host chose the plain brand look, and the kit the
 * event started from must not bring its pack back.
 */
import { normalizeEventTheme, type EventTheme } from '../../../lib/themePacks';
import { eventKitById, isEventKitId } from '../../../lib/wizard/eventKits';

export interface WizardLook {
  theme: EventTheme | undefined;
  /** The event's accent colours (validated #rrggbb), for an event with no pack. */
  accents: string[];
}

const HEX = /^#[0-9a-f]{6}$/i;

export function wizardLook(config: Record<string, unknown> | null | undefined): WizardLook {
  const c = config ?? {};
  let theme = normalizeEventTheme(c.theme);
  if (theme === undefined && !('theme' in c) && isEventKitId(c.kit)) {
    const pack = eventKitById(c.kit).pack;
    theme = pack !== null ? normalizeEventTheme({ pack }) : undefined;
  }
  const accents = Array.isArray(c.accentHexes)
    ? c.accentHexes.filter((h): h is string => typeof h === 'string' && HEX.test(h))
    : [];
  return { theme, accents };
}

/**
 * The pack to paint while the event itself is still loading: one remembered
 * from this tab's last load of the same event, so a reload does not flash the
 * plain look first. Browser storage can be missing or throw; both mean none.
 */
const KEY = (eventId: string) => `bw.wizard.pack.${eventId}`;

/** This tab's sessionStorage, or null where reading it throws (blocked site data). */
export function sessionStore(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** A pack handed over in router state (`{ wizardPack }`), e.g. from quick create's "Customise my event". */
export function handedPack(state: unknown): string | null {
  const v = state !== null && typeof state === 'object' ? (state as { wizardPack?: unknown }).wizardPack : undefined;
  return typeof v === 'string' && v !== '' ? v : null;
}

export function rememberedPack(eventId: string | undefined, storage: Pick<Storage, 'getItem'> | null): string | null {
  if (eventId === undefined || storage === null) return null;
  try {
    const v = storage.getItem(KEY(eventId));
    return v !== null && v !== '' ? v : null;
  } catch {
    return null;
  }
}

export function rememberPack(eventId: string, pack: string | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | null): void {
  if (storage === null) return;
  try {
    if (pack === null) storage.removeItem(KEY(eventId));
    else storage.setItem(KEY(eventId), pack);
  } catch {
    // Private mode or blocked storage: the loading screen just stays plain.
  }
}
