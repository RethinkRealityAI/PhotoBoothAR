/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The album email offer, ONE component for every place a guest can ask for
 * the album: the Sent screen, the guest welcome page, My photos and the
 * "scan to get this photo" hand-off. The card itself is props-only
 * (magic/moments/guestKeep `AlbumOptInCard`); this owns who sees it, the
 * save, and the funnel events.
 *
 * Shown only on platform events (`source === 'db'`: the frozen coded events
 * keep their pages exactly), never in the private demo (it keeps nothing, so
 * there is no album), and not once this device has left an address for this
 * event. After a save it stays on screen as "You're on the list", so the
 * guest sees it worked.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useEvent } from '../../events/EventContext';
import { useStore } from '../../store';
import {
  saveKeepsakeOptIn, keepsakeOptInMessage, hasKeepsakeOptIn, normalizeKeepsakeEmail,
  type KeepsakeOptInResult,
} from '../../lib/keepsakeContacts';
import { isPrivateTry } from '../../lib/privateTry';
import { track } from '../../lib/telemetry';
import { albumOptinShown, albumOptinSubmitted, type OptInSurface } from '../../lib/funnelEvents';
import { haptic } from '../../lib/haptics';
import { AlbumOptInCard, type OptInLook, type OptInPhase } from '../magic/moments/guestKeep';

/** A save that has not answered by now is reported as failed (bad venue
 *  wifi used to leave the button spinning, and the guest pressing it again). */
const SAVE_TIMEOUT_MS = 12_000;

const TIMED_OUT: KeepsakeOptInResult = { ok: false, alreadySaved: false, error: 'failed' };

/** Whether this device would be offered the album here (the same gate the
 *  card applies to itself). `recheck` re-reads it, e.g. after a sheet that
 *  held the card closes, so a guest who signed up stops seeing the offer. */
export function useAlbumOptInEligible(): { eligible: boolean; recheck: () => void } {
  const { eventId, source } = useEvent();
  const [alreadyIn, setAlreadyIn] = useState(() => hasKeepsakeOptIn(eventId));
  return {
    eligible: source === 'db' && !alreadyIn && !isPrivateTry(eventId),
    recheck: () => setAlreadyIn(hasKeepsakeOptIn(eventId)),
  };
}

export default function AlbumOptIn({ surface, look, className = '', inline = false }: {
  surface: OptInSurface;
  look: OptInLook;
  className?: string;
  /** One row: the card's `inline` layout. */
  inline?: boolean;
}) {
  const { eventId, source } = useEvent();
  const eventName = useStore((s) => s.copy.eventName);
  const [email, setEmail] = useState('');
  const [phase, setPhase] = useState<OptInPhase>('idle');
  const [note, setNote] = useState('');
  /** Read once, on mount: this device already left an address for this event. */
  const [alreadyIn] = useState(() => hasKeepsakeOptIn(eventId));
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const eligible = source === 'db' && !alreadyIn && !isPrivateTry(eventId);

  useEffect(() => {
    if (eligible) track(...albumOptinShown(surface));
    // Once per mount of an eligible card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible]);

  if (!eligible) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy.current) return; // the spinner is already showing
    haptic('tap');
    // Caught here, before the network: instant, and nothing is sent.
    if (normalizeKeepsakeEmail(email) === null) {
      setPhase('error');
      setNote(keepsakeOptInMessage('invalid_email'));
      track(...albumOptinSubmitted(surface, false, 'invalid_email'));
      inputRef.current?.focus();
      return;
    }
    busy.current = true;
    setPhase('saving');
    setNote('');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const res = await Promise.race([
      saveKeepsakeOptIn(eventId, email),
      new Promise<KeepsakeOptInResult>((resolve) => { timer = setTimeout(() => resolve(TIMED_OUT), SAVE_TIMEOUT_MS); }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    busy.current = false;
    track(...albumOptinSubmitted(surface, res.ok, res.error));
    if (res.ok) {
      haptic('success');
      setPhase('done');
      return;
    }
    haptic('error');
    setPhase('error');
    setNote(keepsakeOptInMessage(res.error));
  }

  return (
    <AlbumOptInCard
      ref={inputRef}
      look={look}
      phase={phase}
      email={email}
      note={note}
      eventName={eventName || undefined}
      onEmail={(v) => {
        setEmail(v);
        if (phase === 'error') { setPhase('idle'); setNote(''); }
      }}
      onSubmit={(e) => { void submit(e); }}
      className={className}
      inline={inline}
    />
  );
}
