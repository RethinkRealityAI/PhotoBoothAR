/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * LookThumb — one look's picture, shared by the platform strip and the
 * "More looks" sheet so the two can never show the same look differently.
 *
 * Frames and 3D pieces show their real thumbnail; effects show a STILL of a
 * sample portrait through the actual shader (effectStills), drawn once per
 * visit. They used to be live camera previews, which cost the booth frame rate
 * (Dapo, Nov 28 2026). A quiet brand-tinted icon shows until the still exists,
 * and stays if it can't be drawn.
 */
import { transformedUrl } from '../../lib/mediaUrl';
import { useEffect, useState, type ReactNode } from 'react';
import { Box, Mountain, Palette, SprayCan, Square, Wand2 } from 'lucide-react';
import { effectStill, requestEffectStill } from './effectStills';
import type { LookItem } from '../../lib/lookStrip';
import type { BoothTab } from '../../lib/lookTerms';
import { isWorldLook, worldLookArSet, worldLookCharacter } from '../../lib/world/worldLooks';
import { paintThumbUrl } from '../../lib/facePaint/spec';
import { isPortalLook } from '../../lib/scenes/sceneSpec';
import { skyEffect, skyIdOfShader, type SkyEffect } from '../../lib/world/skyFx';

/** Library pictures are 200-350 KB PNGs; a tile is at most ~85 px across, so it asks
 *  storage for one this wide (~10 KB) and keeps the original for a resize that fails. */
const TILE_PX = 256;

/** One icon per tab (lib/lookTerms) — chips, sheet headings, fallbacks. */
export const TAB_ICON: Record<BoothTab, typeof Square> = {
  frames: Square,
  scenes: Mountain,
  props: Box,
  paint: Palette,
  effects: Wand2,
  decor: SprayCan,
};

/** Fills its (relative, overflow-hidden) parent. */
export default function LookThumb({ item }: { item: LookItem }) {
  const { exp, category } = item;
  if (category === 'effect') {
    const sky = skyEffect(skyIdOfShader(item.shaderId));
    if (sky) return <SkyThumb sky={sky} />;
    if (exp.thumbnail_url) {
      return <img src={exp.thumbnail_url} alt="" draggable={false} className="h-full w-full object-cover" />;
    }
    return <EffectStill shaderId={item.shaderId ?? 'none'} />;
  }
  if (worldLookCharacter(exp) !== null) return <CharacterThumb src={exp.thumbnail_url} />;
  if (worldLookArSet(exp) !== null) return <CharacterThumb src={exp.thumbnail_url} full />;
  // A standing Frame (Props' 3D tile, or a Frame in Decorate): its art on a floor grid.
  if (isWorldLook(exp) || typeof exp.config?.decor?.frameUrl === 'string') return <WorldThumb exp={item.exp} />;
  if (isPortalLook(exp)) return <DoorwayThumb src={exp.thumbnail_url} />;
  const src = exp.thumbnail_url ?? (category === 'frame' ? exp.asset_url : null);
  if (src) {
    return (
      <img
        src={transformedUrl(src, { width: TILE_PX, quality: 80, resize: 'contain' }) ?? src}
        onError={(e) => { if (e.currentTarget.src !== src) e.currentTarget.src = src; }}
        alt=""
        draggable={false}
        className={exp.thumbnail_url ? 'h-full w-full object-cover' : 'h-full w-full object-contain p-1'}
      />
    );
  }
  const paint = category === 'paint'
    ? paintThumbUrl((exp.config?.layers?.find((l) => l.facePaint !== undefined)?.facePaint as { design?: unknown } | undefined)?.design)
    : null;
  if (paint !== null) return <PaintThumb src={paint} fallback={<IconThumb item={item} />} />;
  return <IconThumb item={item} />;
}

/** A paint on our stand-in guest; the tab's icon when a design has no picture. */
function PaintThumb({ src, fallback }: { src: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return <img src={src} onError={() => setFailed(true)} alt="" draggable={false} className="h-full w-full object-cover" />;
}

function IconThumb({ item }: { item: LookItem }) {
  const Icon = TAB_ICON[item.tab];
  return (
    <span
      className="flex h-full w-full items-center justify-center"
      style={{ background: 'rgba(var(--accent-rgb), 0.12)' }}
    >
      <Icon className="h-5 w-5 text-brand-fg/70" strokeWidth={1.6} />
    </span>
  );
}

/**
 * A "3D" Props tile that stands a Frame up in the room: "AR" on top, the
 * Frame's own art standing on a floor grid underneath, in the event's accent.
 */
function WorldThumb({ exp }: { exp: LookItem['exp'] }) {
  const art = exp.thumbnail_url ?? exp.config.world?.frameUrl ?? exp.config.decor?.frameUrl ?? null;
  return (
    <span className="relative flex h-full w-full flex-col items-center justify-end overflow-hidden" style={{ background: 'rgba(9,11,20,0.7)' }}>
      <svg viewBox="0 0 60 60" className="absolute inset-0 h-full w-full" aria-hidden preserveAspectRatio="none">
        <g stroke="var(--color-accent)" strokeWidth="0.8" opacity="0.55" fill="none">
          <path d="M4 58 L22 40 M16 58 L26 40 M30 58 L30 40 M44 58 L34 40 M56 58 L38 40" />
          <path d="M12 50 H48 M8 54 H52 M17 45 H43 M21 41.5 H39" />
        </g>
      </svg>
      {art && (
        <img
          src={art}
          alt=""
          draggable={false}
          className="relative mb-[13%] h-[50%] w-auto rounded-[2px] object-cover"
          style={{ aspectRatio: '9 / 16', boxShadow: '0 0 0 1px rgba(255,255,255,0.55), 0 3px 6px rgba(0,0,0,0.6)' }}
        />
      )}
      <span
        className="absolute left-1/2 top-[9%] -translate-x-1/2 rounded-full px-1.5 py-[1px] font-sans text-[10px] font-bold leading-[1.3] tracking-wide"
        style={{ background: 'var(--color-accent)', color: 'var(--on-accent)' }}
      >
        AR
      </span>
    </span>
  );
}

/**
 * A sky effect's tile: a little picture of its sky with its mark, and the same
 * "AR" badge as the standing Frames (it opens the back camera too).
 */
function SkyThumb({ sky }: { sky: SkyEffect }) {
  return (
    <span
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
      style={{ background: `linear-gradient(180deg, ${sky.swatch[0]} 0%, ${sky.swatch[1]} 100%)` }}
    >
      <span className="mt-[18%] font-sans text-[19px] leading-none text-white" style={{ textShadow: '0 0 8px rgba(255,255,255,0.75)' }} aria-hidden>
        {sky.mark}
      </span>
      <span
        className="absolute left-1/2 top-[9%] -translate-x-1/2 rounded-full px-1.5 py-[1px] font-sans text-[10px] font-bold leading-[1.3] tracking-wide"
        style={{ background: 'var(--color-accent)', color: 'var(--on-accent)' }}
      >
        AR
      </span>
    </span>
  );
}

/** A character's tile: it stands in the event's light, with the "AR" badge. `full` = an AR set's picture, edge to edge. */
function CharacterThumb({ src, full = false }: { src: string | null; full?: boolean }) {
  return (
    <span className="relative flex h-full w-full items-end justify-center overflow-hidden" style={{ background: 'radial-gradient(circle at 50% 78%, rgba(var(--accent-rgb),0.6), rgba(9,11,20,0.92) 72%)' }}>
      {src && <img src={src} alt="" draggable={false} className={full ? 'h-full w-full object-cover' : 'mb-[4%] h-[74%] w-full object-contain'} style={full ? undefined : { filter: 'drop-shadow(0 3px 4px rgba(0,0,0,0.5))' }} />}
      <span
        className="absolute left-1/2 top-[6%] -translate-x-1/2 rounded-full px-1.5 py-[1px] font-sans text-[10px] font-bold leading-[1.3] tracking-wide"
        style={{ background: 'var(--color-accent)', color: 'var(--on-accent)' }}
      >
        AR
      </span>
    </span>
  );
}

/** The doorway's tile: a lit arch with the place glowing through it, and the "AR" badge. */
function DoorwayThumb({ src }: { src: string | null }) {
  return (
    <span className="relative flex h-full w-full items-end justify-center overflow-hidden" style={{ background: 'radial-gradient(circle at 50% 75%, rgba(var(--accent-rgb),0.55), rgba(9,11,20,0.92) 70%)' }}>
      <span
        className="mb-[14%] h-[52%] w-[34%] overflow-hidden rounded-t-full"
        style={{ boxShadow: '0 0 0 1.5px #fff, 0 0 10px 2px var(--color-accent)' }}
      >
        {src && <img src={src} alt="" draggable={false} className="h-full w-full object-cover" />}
      </span>
      <span
        className="absolute left-1/2 top-[9%] -translate-x-1/2 rounded-full px-1.5 py-[1px] font-sans text-[10px] font-bold leading-[1.3] tracking-wide"
        style={{ background: 'var(--color-accent)', color: 'var(--on-accent)' }}
      >
        AR
      </span>
    </span>
  );
}

/** An effect's still (effectStills) over its icon fallback. */
function EffectStill({ shaderId }: { shaderId: string }) {
  const [src, setSrc] = useState<string | null>(() => effectStill(shaderId));
  useEffect(() => {
    setSrc(effectStill(shaderId));
    return requestEffectStill(shaderId, setSrc);
  }, [shaderId]);
  return (
    <>
      <span
        className="flex h-full w-full items-center justify-center"
        style={{ background: 'rgba(var(--accent-rgb), 0.16)' }}
      >
        <Wand2 className="h-5 w-5 text-brand-fg/70" />
      </span>
      {src !== null && (
        <img src={src} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
      )}
    </>
  );
}
