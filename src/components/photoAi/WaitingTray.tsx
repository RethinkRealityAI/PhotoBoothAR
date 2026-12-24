/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Moderation's "Waiting for you": photos the safety check held back, then
 * photos waiting for the host's yes. Says when some are still being checked,
 * and when everything has been decided.
 */
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BeamyNote, MagicScope, type KitMagic } from '../magic/Magic';
import { waitingLine } from '../../lib/photoAi/moderation';
import WaitingCard, { WAITING_GRID, type WaitingPhoto } from './WaitingCard';

/** Enough to fill a laptop; a host who approves everything by hand can open the rest. */
const FIRST = 8;

export default function WaitingTray({ photos, checking, onDecide, magic }: {
  photos: WaitingPhoto[];
  /** How many are being looked at right now. */
  checking: number;
  onDecide: (id: string, show: boolean) => Promise<boolean>;
  magic?: KitMagic;
}) {
  const [all, setAll] = useState(false);
  /** The host emptied it themselves: worth a thank you, unlike an empty start. */
  const [cleared, setCleared] = useState(false);
  const deciding = useRef(false);
  useEffect(() => {
    if (photos.length > 0) setCleared(false);
    else if (deciding.current) setCleared(true);
    deciding.current = false;
  }, [photos.length]);

  const decide = (id: string, show: boolean) => { deciding.current = true; return onDecide(id, show); };
  const shown = all ? photos : photos.slice(0, FIRST);
  if (photos.length === 0 && checking === 0 && !cleared) return null;

  return (
    <section aria-label="Waiting for you" className="flex flex-col gap-3">
      {photos.length > 0 && (
        <>
          <h2 className="font-serif text-xl text-ivory">
            Waiting for you <span className="ml-1 inline-grid h-7 min-w-7 place-items-center rounded-full bg-amber-300 px-2 align-middle font-sans text-[13px] font-bold tabular-nums text-[#3A2500]" aria-label={waitingLine(photos.length)}>{photos.length}</span>
          </h2>
          <ul className={WAITING_GRID}>
            {shown.map((p) => <WaitingCard key={p.id} photo={p} onDecide={decide} />)}
          </ul>
          {photos.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className="pressable min-h-11 self-start rounded-full glass px-5 font-sans text-[13px] font-semibold text-ivory">
              Show {photos.length - shown.length} more
            </button>
          )}
        </>
      )}
      {photos.length === 0 && cleared && (
        <MagicScope magic={magic} style={{ background: 'rgba(20, 18, 60, 0.84)' }} className="liquid-glass w-full max-w-md overflow-hidden rounded-3xl px-5 py-4 text-white animate-rise-in">
          <BeamyNote layout="row" size="sm" className="relative" line="Thank you!" title="All decided" body="Nothing is waiting for you now." />
        </MagicScope>
      )}
      {checking > 0 && (
        <p role="status" className="flex items-center gap-2 font-sans text-[13px] text-champagne/85">
          <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden />
          {checking === 1 ? '1 new photo is being checked. It takes a few seconds.' : `${checking} new photos are being checked. It takes a few seconds.`}
        </p>
      )}
    </section>
  );
}
