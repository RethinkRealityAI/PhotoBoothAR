/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The theme colours the first-look card needs (lib/eventBoot.ts), taken from
 * the theme packs when the site is BUILT and written into index.html, so a
 * guest's phone can dress the card before any of the app has arrived.
 *
 * Build-time only (vite.config.ts): importing it from the app would pull the
 * whole pack list into the first download, which is what this avoids.
 */
import { THEME_PACKS } from './themePacks';
import type { FirstLookPack } from './eventBoot';

/** `hasPainting(id)`: does public/theme-packs/<id>/ hold a portrait painting? */
export function firstLookPacks(hasPainting: (backdrop: string) => boolean): Record<string, FirstLookPack> {
  const out: Record<string, FirstLookPack> = {};
  for (const p of THEME_PACKS) {
    out[p.id] = [p.colors.brandBg, p.colors.brandFg, p.colors.accent, hasPainting(p.backdrop) ? p.backdrop : ''];
  }
  return out;
}
