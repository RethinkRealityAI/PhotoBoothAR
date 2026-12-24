/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Photos the safety check is holding or looking at, kept fresh while the
 * screen is open: every 20 s when the tab is visible, at once when it comes
 * back, and whenever a caller says something changed (`refreshSoon`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { decideHeldPhoto, fetchCheckingIds, fetchHeldPhotos, type HeldPhoto } from '../../lib/photoAi/client';

const EVERY_MS = 20_000;

export interface HeldPhotos {
  /** Null until the first answer: nothing is known yet, which is not "none". */
  held: HeldPhoto[] | null;
  /** The last read failed. `held` keeps what was known before. */
  failed: boolean;
  /** Ids being looked at right now (one event only; empty for the platform list). */
  checking: ReadonlySet<string>;
  /** Counts the reads, failed ones too, for a caller that reads more alongside. 0 = none yet. */
  reads: number;
  refresh: () => Promise<void>;
  /** A photo just changed: read again in a moment, once, however many changed. */
  refreshSoon: (ms?: number) => void;
  decide: (id: string, approve: boolean) => Promise<boolean>;
}

/** One event's photos, or every event's (null, platform admins). `on` false asks nothing. */
export function useHeldPhotos(slug: string | null, on = true): HeldPhotos {
  const [held, setHeld] = useState<HeldPhoto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState<ReadonlySet<string>>(new Set());
  const [reads, setReads] = useState(0);
  // A read that left before a decision landed must not bring the photo back.
  const decided = useRef(new Set<string>());
  const turn = useRef(0);
  const soon = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    if (!on) return;
    const mine = ++turn.current;
    const [rows, ids] = await Promise.all([fetchHeldPhotos(slug), slug === null ? null : fetchCheckingIds(slug)]);
    if (mine !== turn.current) return;
    setFailed(rows === null);
    if (rows !== null) setHeld(rows.filter((r) => !decided.current.has(r.post_id)));
    if (ids !== null) setChecking(new Set(ids));
    setReads((n) => n + 1);
  }, [slug, on]);

  const refreshSoon = useCallback((ms = 400) => {
    window.clearTimeout(soon.current);
    soon.current = window.setTimeout(() => void refresh(), ms);
  }, [refresh]);

  useEffect(() => {
    if (!on) return;
    decided.current = new Set();
    setHeld(null);
    setChecking(new Set());
    void refresh();
    const tick = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, EVERY_MS);
    const back = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', back);
    return () => {
      turn.current += 1;
      window.clearInterval(tick);
      window.clearTimeout(soon.current);
      document.removeEventListener('visibilitychange', back);
    };
  }, [on, refresh]);

  const decide = useCallback(async (id: string, approve: boolean) => {
    const ok = await decideHeldPhoto(id, approve);
    if (ok) {
      decided.current.add(id);
      setHeld((prev) => prev?.filter((r) => r.post_id !== id) ?? null);
    }
    return ok;
  }, []);

  return { held, failed, checking, reads, refresh, refreshSoon, decide };
}
