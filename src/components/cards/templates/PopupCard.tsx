/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pop-up card template — a real-feeling greeting card on a table. It opens on
 * its crease, its scene pops up from the fold, and everyone's signature is
 * written inside in their own hand. Tap a signature for "their page": the
 * photo, video or voice note they left and their whole message.
 *
 * Progress model (see ./types.ts): a PURE function of `index`.
 *   0       = the card closed, its cover facing the reader
 *   1..N    = open on the spread holding contribution N-1, that signature lit
 *   N + 1   = open, with the closing panel ("signed by everyone")
 * Tapping a signature calls onNext/onPrev until the index reaches it, so the
 * viewer's index stays the one source of truth, then opens their page.
 *
 * Design: pop-up cards own their design (CardExperience does not draw a
 * design gateway around them). The stored design is resolved through
 * popupDesignFor, so a showpiece on a card that has not unlocked it opens in
 * its occasion's included design instead.
 *
 * The scene (popupScene.tsx) is React.lazy-loaded. No WebGL, or a context
 * that dies and does not come back, renders the Storybook pages instead, so
 * the keepsake always opens.
 */
import { Suspense, lazy, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Camera, Mic, Play } from 'lucide-react';
import { hasWebGL } from '../../carousel/PhotoCarousel';
import { clampIndex, pageCount, type CardTemplateProps } from './types';
import Storybook from './Storybook';
import SignerModal from './SignerModal';
import { ShimmerRim } from './cardChrome';
import { readCardPalette, type NotePalette } from './noteCanvas';
import { ClosingContent, OpenButton, PageMark, Pager } from './cardParts';
import { cardDesign, designCssVars } from '../../../lib/cardDesigns';
import { normalizeCardPresentation } from '../../../lib/cardPresentation';
import { attachmentKinds, popupDesignFor, spreadOf, type AttachmentKind } from '../../../lib/popupCard';

const PopupScene = lazy(() => import('./popupScene'));

export default function PopupCard(props: CardTemplateProps) {
  const { card, contributions, index, onNext, onPrev, reducedMotion = false } = props;
  const total = pageCount(contributions);
  const page = clampIndex(index, contributions);
  const isCover = page === 0;
  const isEnd = page === total - 1;
  const focus = !isCover && !isEnd ? page - 1 : null;
  const active = focus === null ? null : contributions[focus];
  const interactive = onNext !== undefined || onPrev !== undefined;
  const showpiece = card.showpiece === true;

  const design = useMemo(
    () => cardDesign(popupDesignFor(normalizeCardPresentation(card.presentation).design, showpiece)),
    [card.presentation, showpiece],
  );
  const vars = useMemo(() => designCssVars(design) as React.CSSProperties, [design]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [palette, setPalette] = useState<NotePalette | null>(null);
  const [failed, setFailed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Read the tokens AFTER the design's variables are on the root.
  useLayoutEffect(() => {
    setPalette(readCardPalette(rootRef.current));
  }, [design]);

  const pageRef = useRef(page);
  pageRef.current = page;
  const goTo = useCallback(
    (i: number) => {
      const steps = i + 1 - pageRef.current;
      for (let k = 0; k < Math.abs(steps); k++) {
        if (steps > 0) onNext?.();
        else onPrev?.();
      }
    },
    [onNext, onPrev],
  );
  const onSelect = useCallback(
    (i: number) => {
      goTo(i);
      if (interactive) setSheetOpen(true);
    },
    [goTo, interactive],
  );
  const onFail = useCallback(() => setFailed(true), []);

  if (failed || !hasWebGL()) return <Storybook {...props} />;

  const spread = focus !== null ? spreadOf(focus) : 0;
  const kinds = active ? attachmentKinds(active) : [];

  return (
    <div ref={rootRef} className="relative flex min-h-0 flex-1 flex-col" style={vars} data-popup-card={design.id}>
      <div className="absolute -inset-x-3 -top-3 bottom-0 sm:-inset-x-6">
        <Suspense
          fallback={
            <div
              className="h-full w-full"
              style={{ background: `radial-gradient(45% 35% at 50% 55%, rgba(${design.palette.accentRgb},0.28), ${design.palette.bg} 75%)` }}
            />
          }
        >
          {palette !== null && (
            <PopupScene
              design={design}
              title={card.title}
              recipient={card.recipientName}
              contributions={contributions}
              open={!isCover}
              spread={spread}
              focus={focus}
              showpiece={showpiece}
              reducedMotion={reducedMotion}
              fontDisplay={palette.fontDisplay}
              fontText={palette.fontText}
              onSelect={onSelect}
              onFail={onFail}
            />
          )}
        </Suspense>
      </div>

      {/* Copy and controls over the scene; the scene stays tappable. */}
      <div className="pointer-events-none relative flex min-h-0 flex-1 flex-col items-center px-1 pb-1 text-center">
        <div className="flex min-h-[2.75rem] items-center">
          {focus !== null ? (
            <PageMark n={focus + 1} of={contributions.length} />
          ) : isCover ? (
            <p className="rounded-full bg-black/25 px-3 py-1 text-[12px] text-white/85 backdrop-blur-sm">
              {contributions.length > 0
                ? `Signed by ${contributions.length} ${contributions.length === 1 ? 'person' : 'people'}`
                : 'A card for you'}
            </p>
          ) : null}
        </div>

        <div className="flex w-full flex-1 items-start justify-center">
          {isEnd && (
            <div className="liquid-glass pointer-events-auto w-full max-w-md rounded-[1.8rem] px-6 py-6">
              <ShimmerRim radius="1.8rem" lapS={9} reducedMotion={reducedMotion} />
              <ClosingContent card={card} contributions={contributions} scratch={interactive} />
            </div>
          )}
        </div>

        <div className="flex w-full flex-col items-center gap-3">
          {isCover && (
            <div className="pointer-events-auto">
              <OpenButton onClick={onNext} label="Open the card" reducedMotion={reducedMotion} />
            </div>
          )}
          {active && (
            <button
              type="button"
              onClick={() => interactive && setSheetOpen(true)}
              disabled={!interactive}
              className="liquid-glass pointer-events-auto flex min-h-[52px] w-full max-w-md items-center gap-3 rounded-full px-5 py-2 text-left text-brand-fg"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-serif text-[16px] font-semibold">
                  {active.contributorName?.trim() || 'A friend'}
                </span>
                <span className="block text-[12px] text-brand-fg/70">
                  {kinds.length > 0 ? 'See what they left' : 'Read their message'}
                </span>
              </span>
              <AttachmentIcons kinds={kinds} />
            </button>
          )}
          {!isCover && !isEnd && (
            <p className="text-[11px] text-white/70 [text-shadow:0_1px_4px_rgba(0,0,0,0.6)]">Tap any signature to open it</p>
          )}
          <div className="pointer-events-auto">
            <Pager page={page} total={total} onPrev={onPrev} onNext={onNext} />
          </div>
        </div>
      </div>

      {sheetOpen && focus !== null && palette !== null && (
        <SignerModal
          contributions={contributions}
          index={focus}
          palette={palette}
          showpiece={showpiece}
          reducedMotion={reducedMotion}
          onGo={goTo}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  );
}

/** Camera / play / mic discs: what this person left besides their words. */
export function AttachmentIcons({ kinds }: { kinds: readonly AttachmentKind[] }) {
  if (kinds.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-1.5" aria-label={kinds.join(', ')}>
      {kinds.map((k) => (
        <span
          key={k}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full"
          style={{ background: 'rgba(var(--accent-rgb),0.22)', boxShadow: 'inset 0 0 0 1px rgba(var(--accent-rgb),0.5)' }}
        >
          {k === 'photo' ? (
            <Camera className="h-4 w-4" aria-hidden />
          ) : k === 'video' ? (
            <Play className="h-4 w-4" aria-hidden />
          ) : (
            <Mic className="h-4 w-4" aria-hidden />
          )}
        </span>
      ))}
    </span>
  );
}
