/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Paints a theme pack's backdrop (lib/themePacks `pack.backdrop`) by id.
 * One lookup for every surface that shows it — the welcome page, the booth
 * splash, the live wall (via EventBackground) and the host's thumbnail — so
 * a preview cannot drift from the page. A new pack adds one entry here.
 */
import { useCallback, useEffect, useState, type ComponentType, type ReactElement } from 'react';
import { RotateCcw } from 'lucide-react';
import { themePackById, type EventTheme } from '../../lib/themePacks';
import IslandGoldenHour, { type BackdropProps } from './packs/IslandGoldenHour';
import PaintedBackdrop, { type PaintedScene } from './packs/PaintedBackdrop';

/** Painted packs (the event kits): art in public/theme-packs/<dir>/. */
export const PAINTED_SCENES: Record<string, PaintedScene> = {
  'christmas-village': { dir: 'christmas-village', particles: 'snow', colors: ['#FFFFFF', '#F4F1E6', '#E3EEF0'] },
  'riviera-christmas': { dir: 'riviera-christmas', particles: 'petals', colors: ['#F6A889', '#F4B8C4', '#FFF1DC', '#F6D98B'] },
  'voyage-horizon': { dir: 'voyage-horizon', particles: 'sparkle', colors: ['#F6B45C', '#F08A5D', '#FFF3C9', '#E9C77B'] },
  'southern-cross': { dir: 'southern-cross', particles: 'sparkle', colors: ['#FFF3C9', '#E9C77B', '#FFFFFF', '#9FE8DF'] },
  'garden-romance': { dir: 'garden-romance', particles: 'petals', colors: ['#FBEFE8', '#F2C9C4', '#FFFFFF', '#E9D7A6'] },
  'balloon-party': { dir: 'balloon-party', particles: 'confetti', colors: ['#FFD166', '#FF6FAE', '#FF8F6B', '#C9A8FF', '#FFFFFF'] },
  'midnight-sparkle': { dir: 'midnight-sparkle', particles: 'sparkle', colors: ['#F6DC9A', '#FFFFFF', '#E2C27A', '#DCE3F2'] },
  'pink-noir': { dir: 'pink-noir', particles: 'sparkle', colors: ['#F5C451', '#FFD98A', '#FF1493', '#FF5DB1', '#FFFFFF'] },
  'alpine-lavender': { dir: 'alpine-lavender', particles: 'sparkle', colors: ['#F1CF77', '#FFF3C4', '#D8CFF3', '#B9A6F0'] },
};

const painted = (id: string): ComponentType<BackdropProps> => {
  const scene = PAINTED_SCENES[id];
  const Painted = (props: BackdropProps) => <PaintedBackdrop id={id} scene={scene} {...props} />;
  Painted.displayName = `PaintedBackdrop(${id})`;
  return Painted;
};

const BACKDROPS: Record<string, ComponentType<BackdropProps>> = {
  'island-golden-hour': IslandGoldenHour,
  ...Object.fromEntries(Object.keys(PAINTED_SCENES).map((id) => [id, painted(id)])),
};

/** True when the theme's pack has a backdrop to paint. */
export function hasThemeBackdrop(theme: EventTheme | undefined): boolean {
  const pack = theme ? themePackById(theme.pack) : undefined;
  return pack !== undefined && BACKDROPS[pack.backdrop] !== undefined;
}

export default function ThemePackBackdrop({ theme, compact = false, intro = false, fullMotion = false }: { theme: EventTheme } & BackdropProps) {
  const pack = themePackById(theme.pack);
  const Backdrop = pack ? BACKDROPS[pack.backdrop] : undefined;
  return Backdrop ? <Backdrop compact={compact} intro={intro} fullMotion={fullMotion} /> : null;
}

/** How long the entrance runs before the Replay chip offers to run it again. */
export const BACKDROP_INTRO_MS = 3400;

/**
 * The welcome page and booth splash: plays the entrance, and hands back a
 * Replay chip that runs it again. A replay remounts the scene (so every
 * transition starts from the top) and moves it in full even under
 * prefers-reduced-motion, because the guest asked for it.
 */
export function useBackdropReplay(): { key: number; fullMotion: boolean; chip: (className?: string) => ReactElement } {
  const [key, setKey] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
    const t = window.setTimeout(() => setReady(true), BACKDROP_INTRO_MS);
    return () => window.clearTimeout(t);
  }, [key]);
  const replay = useCallback(() => setKey((k) => k + 1), []);
  const chip = (className = '') => (
    <button
      type="button"
      onClick={replay}
      aria-label="Replay the scene"
      title="Replay the scene"
      data-ready={ready ? '' : undefined}
      className={`tp-replay pressable ${className}`}
    >
      <RotateCcw className="h-[18px] w-[18px]" aria-hidden />
    </button>
  );
  return { key, fullMotion: key > 0, chip };
}
