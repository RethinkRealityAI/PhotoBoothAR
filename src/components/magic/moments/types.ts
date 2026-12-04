/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * One entry in the magic preview gallery (pages/dev/MagicGallery, reachable
 * at /magic-preview on deploy previews and localhost only). A sample renders
 * the SAME presentational component the real page uses, with sample props,
 * so a reviewer can see a signed-in or hard-to-reach moment with no account.
 */
import type { ReactNode } from 'react';
import type { KitMagic } from '../Magic';

export interface SampleContext {
  /** The magic for the kit picked in the gallery. */
  magic: KitMagic;
  /** The picked kit's id ('general' | 'birthday' | 'wedding' | 'christmas' | 'holiday-party'). */
  kitId: string;
  /** The picked kit's theme pack id, or null for the Beamwall look. */
  pack: string | null;
  /** Bumps when the reviewer taps Replay: pass it as `fire`/`key` to one-shot moments. */
  replay: number;
}

export interface MagicSample {
  /** Stable, url-safe (used by `?only=`). */
  id: string;
  /** What the moment is, in plain words ("Wall tab, no photos yet"). */
  title: string;
  /** Where it lives in the product ("/host/:slug/wall"). */
  where: string;
  /** Who sees it. */
  audience: 'host' | 'guest' | 'everyone';
  /** True for a full-screen moment: the gallery gives it a tall stage. */
  full?: boolean;
  render: (ctx: SampleContext) => ReactNode;
}
