import { useEffect, useState } from 'react';

/**
 * Pixels from the stage's bottom edge to just above the booth's Look deck
 * (its tab row, else its tile row: #look-row in BoothLookDeck), or null when
 * the deck is hidden or not there (callers fall back to a percentage). Polled
 * once a second as well, since the deck mounts, hides and changes tabs on
 * its own schedule. Shared by the AR stages (World mode, Decorate) so their
 * floating buttons always sit in the clear space above the tabs.
 */
export function useDeckGap(stageRef: React.RefObject<HTMLElement | null>): number | null {
  const [gap, setGap] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => {
      const stage = stageRef.current;
      const row = document.getElementById('look-row');
      if (!stage || !row) { setGap(null); return; }
      const rr = row.getBoundingClientRect();
      if (rr.height === 0) { setGap(null); return; }
      const deck = row.parentElement;
      const tabs = deck?.querySelector('[role="tablist"]')?.getBoundingClientRect();
      // The deck floats its look-name pill and first-run hints ("Swipe for
      // more looks", "Tap for a photo · hold for video") in a band above the
      // tabs. Keep that band clear whether or not a pill is showing, so the
      // buttons never sit under one and never jump when one appears.
      const pills = deck?.querySelector(':scope > [aria-live="polite"]')?.getBoundingClientRect();
      let top = tabs && tabs.height > 0 ? Math.min(tabs.top, rr.top) : rr.top;
      if (pills) top = Math.min(top, pills.top);
      const next = Math.max(0, Math.round(stage.getBoundingClientRect().bottom - top + 10));
      setGap((g) => (g === next ? g : next));
    };
    measure();
    const t = window.setInterval(measure, 1000);
    window.addEventListener('resize', measure);
    return () => { window.clearInterval(t); window.removeEventListener('resize', measure); };
  }, [stageRef]);
  return gap;
}
