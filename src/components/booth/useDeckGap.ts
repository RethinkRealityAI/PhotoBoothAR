import { useEffect, useState } from 'react';

/**
 * Pixels from the stage's bottom edge to just above the booth's Look deck
 * (its tab row, else its tile row: #look-row in BoothLookDeck), or null when
 * the deck is hidden or not there (callers fall back to a percentage). Polled
 * once a second as well, since the deck mounts, hides and changes tabs on
 * its own schedule. Shared by the AR stages (World mode, Decorate) so their
 * floating buttons always sit in the clear space above the tabs. The deck now
 * stands below the stage, so this is usually the 8 px minimum, or the height
 * of a name pill floating over the picture's bottom edge.
 */
export function useDeckGap(
  stageRef: React.RefObject<HTMLElement | null>,
  /**
   * Right-aligned buttons (World mode's Move): sit just above the tabs, rise
   * over the deck's name/hint pill only while one is showing under them, and
   * stay above the booth's right-hand rail ([data-booth-rail]) on a short phone.
   */
  rightAligned = false,
): number | null {
  const [gap, setGap] = useState<number | null>(null);
  useEffect(() => {
    // A pill appearing or leaving must move a right-aligned button at once,
    // not on the next poll. The deck remounts (placement mode, hide controls),
    // so the observer follows whichever band is current.
    let observed: Element | null = null;
    const mo = rightAligned && typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => window.requestAnimationFrame(measure))
      : null;
    const measure = () => {
      const stage = stageRef.current;
      const row = document.getElementById('look-row');
      if (!stage || !row) { setGap(null); return; }
      const rr = row.getBoundingClientRect();
      // Hidden controls keep their place in the layout (visibility: hidden).
      if (rr.height === 0 || getComputedStyle(row).visibility === 'hidden') { setGap(null); return; }
      const deck = row.parentElement;
      const tabs = deck?.querySelector('[role="tablist"]')?.getBoundingClientRect();
      // The deck floats its look-name pill and first-run hints ("Swipe for
      // more looks", "Tap for a photo · hold for video") in a band above the
      // tabs. Centred rows (Decorate) keep that band clear whether or not a
      // pill is showing, so they never sit under one and never jump.
      const pillBand = deck?.querySelector(':scope > [aria-live="polite"]') ?? null;
      if (mo && pillBand !== observed) {
        mo.disconnect();
        observed = pillBand;
        if (pillBand) mo.observe(pillBand, { childList: true, subtree: true });
      }
      const pills = pillBand?.getBoundingClientRect();
      let top = tabs && tabs.height > 0 ? Math.min(tabs.top, rr.top) : rr.top;
      const sr = stage.getBoundingClientRect();
      const stageBottom = sr.bottom;
      if (pills) {
        if (!rightAligned) top = Math.min(top, pills.top);
        else {
          // Only when a pill is showing and reaches the right-hand slot
          // (a ~110px wide button, 12px in from the visible right edge).
          const pill = pillBand?.firstElementChild?.getBoundingClientRect();
          const slotLeft = Math.min(sr.right, window.innerWidth) - 12 - 110;
          if (pill && pill.width > 0 && pill.right > slotLeft) top = Math.min(top, pill.top - 2);
        }
      }
      let next = Math.max(8, Math.round(stageBottom - top + (rightAligned ? 8 : 10)));
      if (rightAligned) {
        // A right-aligned button 44px tall at this gap would span
        // [stageBottom - next - 44, stageBottom - next]; on a short phone the
        // rail (centred on the stage) can reach into that, so sit above it.
        const rail = document.querySelector('[data-booth-rail]')?.getBoundingClientRect();
        if (rail && rail.height > 0 && rail.bottom > stageBottom - next - 44) {
          next = Math.max(next, Math.round(stageBottom - rail.top + 8));
        }
      }
      setGap((g) => (g === next ? g : next));
    };
    measure();
    const t = window.setInterval(measure, 1000);
    window.addEventListener('resize', measure);
    return () => { window.clearInterval(t); window.removeEventListener('resize', measure); mo?.disconnect(); };
  }, [stageRef, rightAligned]);
  return gap;
}
