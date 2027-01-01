/**
 * "Keep in my account" on an event's My photos page, and the quiet half that
 * sends later photos after it. Platform events only (`source === 'db'`),
 * never the private demo. Rules: lib/keepPhotos.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEvent } from '../../events/EventContext';
import { useSession } from '../../lib/auth';
import { getSavedPhotos } from '../../lib/session';
import { isPrivateTry } from '../../lib/privateTry';
import { safeLocalStorage } from '../../lib/guestFlow';
import { followNewPhotos, keepEvent } from '../../lib/keepPhotosClient';
import { keepable, readFollow, readHandled, setKeepIntent, unanswered, type KeepPhoto } from '../../lib/keepPhotos';
import { haptic } from '../../lib/haptics';
import { track } from '../../lib/telemetry';
import { keepOffered, keepSaved, keepStarted } from '../../lib/funnelEvents';
import { KeepCard, type KeepCardState } from '../magic/moments/keepPhotos';
import type { KitMagic } from '../magic/Magic';

export default function KeepPhotos({ magic, className = '' }: { magic: KitMagic; className?: string }) {
  const { eventId, source } = useEvent();
  const { session, loading } = useSession();
  const on = source === 'db' && !isPrivateTry(eventId);
  const [all, setAll] = useState<KeepPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!on) return;
    const read = () => setAll(keepable(eventId, getSavedPhotos(eventId)));
    read();
    window.addEventListener('gallery:changed', read);
    return () => window.removeEventListener('gallery:changed', read);
  }, [on, eventId]);

  const userId = session?.user.id ?? null;
  const waiting = useMemo(
    () => (userId === null ? all : unanswered(all, readHandled(safeLocalStorage(), userId))),
    // `busy` ends after a save, which is when the handled list has changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, userId, busy],
  );
  const offering = on && !loading && waiting.length > 0;
  useEffect(() => { if (offering) track(...keepOffered(userId !== null)); }, [offering, userId]);

  const keep = useCallback(async () => {
    if (userId === null) return;
    haptic('tap');
    setBusy(true);
    setFailed(false);
    const res = await keepEvent(userId, eventId);
    setBusy(false);
    setFailed(!res.ok);
    haptic(res.ok ? 'success' : 'error');
    track(...keepSaved('event', res.ok, res.saved.length, res.taken.length));
  }, [userId, eventId]);

  if (!on || loading || all.length === 0) return null;
  // Nothing waiting, but nothing kept here either ("Not mine"): say nothing.
  if (waiting.length === 0 && readFollow(safeLocalStorage(), eventId, Date.now()) !== userId) return null;
  const state: KeepCardState = userId === null ? 'signed-out'
    : busy ? 'saving' : failed ? 'failed' : waiting.length === 0 ? 'kept' : 'ready';
  return (
    <KeepCard
      magic={magic}
      state={state}
      slug={eventId}
      shots={waiting}
      total={all.length}
      email={session?.user.email ?? null}
      onKeep={() => void keep()}
      onGo={() => { setKeepIntent(safeLocalStorage(), eventId, Date.now()); track(...keepStarted()); }}
      className={className}
    />
  );
}

/** Beside every page of an event: a photo taken after "Keep in my account"
 *  goes there too, while that person is still signed in. */
export function KeepFollower() {
  const { eventId, source } = useEvent();
  const on = source === 'db' && !isPrivateTry(eventId);
  useEffect(() => {
    if (!on) return;
    const go = () => {
      if (readFollow(safeLocalStorage(), eventId, Date.now()) !== null) void followNewPhotos(eventId);
    };
    go(); // one that could not be sent last time
    window.addEventListener('gallery:changed', go);
    return () => window.removeEventListener('gallery:changed', go);
  }, [on, eventId]);
  return null;
}
