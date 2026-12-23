/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * An instant, local preview of the guest welcome page on a phone (what a
 * guest sees after scanning). Built from the SAME scene pieces the real page uses
 * (SceneBackdrop + PageBorder + resolveScene), so backdrop, photo fit, dim
 * and border are exact; the words, prints and buttons are the shared drawing
 * of the page (theme/FrontDoorSketch). The
 * Launch step shows the real page.
 */
import SceneBackdrop from '../../../components/theme/SceneBackdrop';
import PageBorder from '../../../components/theme/PageBorder';
import FrontDoorSketch from '../../../components/theme/FrontDoorSketch';
import { SAMPLE_PRINTS } from '../../../lib/printDeck';
import { BOOTH_SCREEN_FALLBACK } from '../../../lib/scenePage';
import { resolveScene, type EventScene } from '../../../lib/sceneThemes';

export const SAMPLE_SHOTS = [
  '/starters/confetti-party.webp',
  '/starters/game-day.webp',
  '/starters/hero-visor.webp',
  '/starters/equalizer-live.webp',
  '/starters/fiesta.webp',
  '/starters/soft-portrait.webp',
] as const;

/** What a new event's page shows until it has Frames or photos of its own. */
const PRINTS = [BOOTH_SCREEN_FALLBACK, ...SAMPLE_PRINTS].map((photo) => ({ photo }));

export interface WelcomeCopy {
  name: string;
  /** The line under the event name. */
  tagline: string | null;
}

function useTone(scene: EventScene | undefined) {
  const r = resolveScene(scene);
  const light = r.tone === 'light';
  return {
    r,
    ink: light ? '#1A1740' : '#FFFFFF',
    muted: light ? 'rgba(26,23,64,0.72)' : 'rgba(255,255,255,0.82)',
    glass: light ? 'rgba(26,23,64,0.08)' : 'rgba(255,255,255,0.14)',
  };
}

export function PhoneWelcome({ scene, copy, className = '' }: { scene: EventScene | undefined; copy: WelcomeCopy; className?: string }) {
  const t = useTone(scene);
  return (
    <div className={`wz-phone ${className}`}>
      <div className="wz-phone-screen">
        <SceneBackdrop scene={t.r} />
        {scene?.border && scene.border !== 'none' && <PageBorder border={scene.border} contained />}
        <FrontDoorSketch
          name={copy.name}
          tagline={copy.tagline}
          prints={PRINTS}
          ink={t.ink}
          muted={t.muted}
          accent={t.r.accent}
          glass={t.glass}
        />
      </div>
    </div>
  );
}

/**
 * The guest's phone only (owner, 2026-11-20): the live wall has its own step
 * and its own background, so this step no longer shows a big screen.
 */
export default function WelcomePreview({ scene, copy }: { scene: EventScene | undefined; copy: WelcomeCopy; url?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 w-full">
      {/* Desktop: as wide as the step's preview column, which is fitted to the height. */}
      <PhoneWelcome scene={scene} copy={copy} className="w-[min(100%,270px)] lg:w-full" />
      <p className="text-[12.5px] text-white/65">What guests see on their phone</p>
    </div>
  );
}
