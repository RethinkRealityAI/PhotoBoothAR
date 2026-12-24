/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * One Look in the More looks sheet: tap to put it on, tap its heart to keep it
 * first. Two buttons side by side in the tree (a button cannot hold another).
 */
import { Check } from 'lucide-react';
import { FavouriteHeart } from './FavouriteHeart';
import { LookTileLoading } from './LookLoading';
import LookThumb from './LookThumb';
import type { LookItem } from '../../lib/lookStrip';

export default function SheetLookTile({ item, on, pending, favourite, onTap, onFavourite }: {
  item: LookItem;
  on: boolean;
  /** On, and still loading. */
  pending: boolean;
  favourite: boolean;
  onTap: () => void;
  onFavourite: () => void;
}) {
  return (
    <div className="relative select-none [-webkit-touch-callout:none]">
      <button
        type="button"
        aria-pressed={on}
        aria-busy={pending || undefined}
        onClick={onTap}
        className="group flex w-full min-w-0 flex-col items-center gap-1.5 text-center"
      >
        <span
          className={`pressable relative block aspect-square w-full overflow-hidden rounded-2xl ${on ? 'is-selected' : ''}`}
          style={{
            background: 'rgba(9, 11, 20, 0.5)',
            boxShadow: on
              ? '0 0 0 2px var(--color-accent), 0 0 20px -4px rgba(var(--accent-rgb),0.85)'
              : 'inset 0 0 0 1px rgba(255,255,255,0.14)',
          }}
        >
          <LookThumb item={item} />
          {on && !pending && (
            <span
              aria-hidden
              className="pointer-events-none absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full"
              style={{ background: 'var(--color-accent)', boxShadow: '0 1px 4px rgba(0,0,0,0.5)' }}
            >
              <Check className="h-3 w-3 text-[color:var(--on-accent)]" strokeWidth={3} />
            </span>
          )}
          {pending && <LookTileLoading exp={item.exp} size={56} />}
        </span>
        <span
          className="line-clamp-2 w-full font-sans text-[12px] leading-tight"
          style={{ color: on ? 'var(--color-brand-fg)' : 'rgba(205,210,235,0.85)', fontWeight: on ? 600 : 400 }}
        >
          {item.title}
        </span>
      </button>
      {/* The heart sits in the corner; its press area reaches out past the tile
          so it is easy to hit without eating into the tile's own. */}
      <button
        type="button"
        data-heart
        aria-pressed={favourite}
        aria-label={favourite ? `Remove ${item.title} from favourites` : `Add ${item.title} to favourites`}
        onClick={onFavourite}
        className="absolute -right-1.5 -top-1.5 flex h-10 w-10 items-center justify-center text-white"
      >
        <span
          className="flex h-6 w-6 items-center justify-center rounded-full"
          style={{ background: 'rgba(5,6,11,0.62)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22)' }}
        >
          <FavouriteHeart on={favourite} className="h-3.5 w-3.5" />
        </span>
      </button>
    </div>
  );
}
