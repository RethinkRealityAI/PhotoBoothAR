/**
 * Challenge selector — a prominent gold "Challenges" button that opens a sheet.
 *
 * Challenge mode is name-gated: the guest enters their name once (saved to this
 * device) so the leaderboard isn't anonymous, then picks a challenge. Challenges
 * they've already completed drop off the list (tracked locally + hydrated from
 * this session's submitted posts). Winners are the first three to finish them
 * all (see db.fetchLeaderboard).
 */
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, X, Check, ChevronUp, Pencil } from 'lucide-react';
import { useStore } from '../../store';
import { Challenge } from '../../types';
import {
  getGuestName, setGuestName,
  getCompletedChallenges, addCompletedChallenges,
} from '../../lib/session';
import { fetchMyPostsResult } from '../../lib/db';
import { track } from '../../lib/telemetry';
import { useDialog } from '../../lib/useDialog';
import { useEvent } from '../../events/EventContext';

interface Props {
  selectedChallenge: Challenge | null;
  onSelect: (c: Challenge | null) => void;
  /** A round button like the booth's others, for the column beside the picture. */
  round?: boolean;
}

export default function ChallengeSelector({ selectedChallenge, onSelect, round = false }: Props) {
  const { eventId } = useEvent();
  const { challenges, challengesLoaded, fetchChallenges } = useStore();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [completed, setCompleted] = useState<string[]>(() => getCompletedChallenges(eventId));
  const [nameInput, setNameInput] = useState<string>(() => getGuestName(eventId));
  const [needName, setNeedName] = useState(false);

  useEffect(() => {
    if (!challengesLoaded) fetchChallenges(true);
  }, [challengesLoaded, fetchChallenges]);

  // Hydrate completed-challenge set from this session's tagged posts + listen for changes.
  useEffect(() => {
    let alive = true;
    fetchMyPostsResult(eventId)
      .then(({ rows, failed }) => {
        // A failed read leaves the device's own record (still shown); the
        // breadcrumb says why "done" ticks can be missing on this phone.
        if (failed) track('challenge_fetch_failed', { reason: 'read' });
        const ids = rows.map((p) => p.challenge_id).filter(Boolean) as string[];
        if (ids.length) addCompletedChallenges(eventId, ids);
        if (alive) setCompleted(getCompletedChallenges(eventId));
      })
      .catch((e: unknown) => {
        track('challenge_fetch_failed', { reason: e instanceof Error ? e.name : 'unknown' });
      });
    const onChange = () => setCompleted(getCompletedChallenges(eventId));
    window.addEventListener('challenges:changed', onChange);
    return () => { alive = false; window.removeEventListener('challenges:changed', onChange); };
  }, [eventId]);

  const active = challenges.filter((c) => c.active);
  const completedSet = new Set(completed);
  const available = active.filter((c) => !completedSet.has(c.id));
  const allDone = active.length > 0 && available.length === 0;
  const doneCount = active.length - available.length;

  const openSheet = () => {
    setNameInput(getGuestName(eventId));
    setNeedName(!getGuestName(eventId));
    setSheetOpen(true);
  };
  const close = () => setSheetOpen(false);
  // Dialog behaviour for a bottom sheet: enabled only while it is on screen.
  const { panelRef, dialogProps } = useDialog<HTMLDivElement>(close, 'Challenges', sheetOpen);

  // Nothing to offer → render nothing. This check MUST stay below every hook:
  // it used to sit above useDialog, so the render where challenges finished
  // loading empty called fewer hooks than the one before it and React threw
  // ("Rendered fewer hooks than expected"), taking the whole booth down for
  // any event with zero active challenges — a fresh event's first QR scan.
  if (active.length === 0 && challengesLoaded) return null;

  const confirmName = () => {
    const n = nameInput.trim();
    if (n.length < 2) return;
    setGuestName(eventId, n);
    setNeedName(false);
  };

  return (
    <>
      {/* Trigger */}
      {selectedChallenge ? (
        <div className="flex items-center gap-2 pl-2.5 pr-2 py-1.5 rounded-full bg-gold-400/15 border border-gold-400/45 glow-soft">
          <Trophy className="w-3.5 h-3.5 text-gold-300 shrink-0" />
          <span className="font-label text-[9px] uppercase tracking-wide text-gold-200 max-w-[92px] truncate">
            {selectedChallenge.title}
          </span>
          {/* A bare 14px glyph was a 14px touch target. The `-inset-2.5`
              pseudo-element makes the real hit area 44px WITHOUT changing the
              chip's size — negative-margin padding would have grown the pill
              and pushed the top bar's layout around. */}
          <button
            onClick={() => onSelect(null)}
            className="pressable relative text-gold-300/60 hover:text-ivory transition-colors after:absolute after:-inset-2.5 after:rounded-full after:content-['']"
            aria-label="Remove challenge"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : round ? (
        <button
          type="button"
          onClick={openSheet}
          aria-label={available.length > 0 ? `Challenges, ${available.length} to do` : 'Challenges'}
          title="Challenges"
          className="pressable liquid-glass-raised relative flex h-11 w-11 items-center justify-center rounded-full text-gold-200"
        >
          <Trophy className="h-[18px] w-[18px] text-gold-300" aria-hidden />
          {available.length > 0 && (
            <span aria-hidden className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-foil px-1 font-label text-[10px] text-[color:var(--on-accent)]">
              {available.length}
            </span>
          )}
        </button>
      ) : (
        <button
          onClick={openSheet}
          // min-h-11: the trigger was 30px tall — under the 44px touch minimum,
          // and it is the entry point to the whole challenge system.
          className="pressable liquid-glass-raised flex min-h-11 items-center gap-1.5 pl-3 pr-2.5 py-1.5 rounded-full text-gold-200"
        >
          <Trophy className="w-4 h-4 text-gold-300" />
          <span className="font-label text-[9px] uppercase tracking-luxe">Challenges</span>
          {available.length > 0 ? (
            <span className="min-w-[16px] h-4 px-1 rounded-full bg-foil text-[color:var(--on-accent)] font-label text-[9px] flex items-center justify-center">
              {available.length}
            </span>
          ) : allDone ? (
            <Check className="w-3.5 h-3.5 text-gold-300" />
          ) : (
            <ChevronUp className="w-3 h-3 text-gold-300/50" />
          )}
        </button>
      )}

      {/* Sheet */}
      <AnimatePresence>
        {sheetOpen && (
          <motion.div
            className="fixed inset-0 z-[60] flex items-end justify-center bg-noir-900/80 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
          >
            {/* A bottom sheet, so it cannot reuse Modal's centred card — but it
                is still a dialog, and it had no Escape, no focus trap and no
                focus restore. useDialog is exactly Modal's behaviour without
                its layout. */}
            <motion.div
              ref={panelRef}
              {...dialogProps}
              className="w-full max-w-md glass-strong rounded-t-3xl px-6 pt-6 pb-safe-bottom [--safe-bottom:2rem] outline-none"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 rounded-full bg-champagne/20 mx-auto mb-5" />

              {needName ? (
                /* ── Name step (required before entering challenge mode) ── */
                <div className="text-center">
                  <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-foil glow-accent flex items-center justify-center">
                    <Trophy className="w-6 h-6 text-[color:var(--on-accent)]" />
                  </div>
                  <h3 className="font-serif text-2xl text-ivory mb-1">Enter the Challenges</h3>
                  <p className="font-sans text-[13px] text-champagne/60 leading-relaxed mb-5 max-w-xs mx-auto">
                    Add your name so we can crown the winners. The first three guests to finish every challenge take 1st, 2nd &amp; 3rd place!
                  </p>
                  <input
                    type="text"
                    autoFocus
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value.slice(0, 60))}
                    onKeyDown={(e) => e.key === 'Enter' && confirmName()}
                    placeholder="Your name"
                    className="w-full text-center bg-noir-800/70 border border-gold-400/25 rounded-xl px-4 py-3 font-sans text-base text-ivory placeholder-champagne/30 outline-none focus:border-gold-400/60 transition-colors mb-4"
                  />
                  <div className="flex gap-3">
                    <button onClick={close} className="flex-1 glass rounded-xl px-4 py-3 font-label uppercase tracking-luxe text-[11px] text-champagne/60 hover:text-ivory transition-colors">
                      Cancel
                    </button>
                    <button
                      onClick={confirmName}
                      disabled={nameInput.trim().length < 2}
                      className="flex-1 bg-foil glow-accent text-[color:var(--on-accent)] font-label uppercase tracking-luxe text-[11px] rounded-xl px-4 py-3 hover:brightness-110 transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
                    >
                      Continue
                    </button>
                  </div>
                </div>
              ) : (
                /* ── Challenge list ── */
                <>
                  <div className="flex items-start justify-between mb-1">
                    <div>
                      <h3 className="font-serif text-xl text-ivory">Challenges</h3>
                      <p className="font-sans text-xs text-champagne/50 mt-0.5">
                        {doneCount} of {active.length} complete · be one of the first 3 to finish them all
                      </p>
                    </div>
                    <button onClick={close} className="w-8 h-8 rounded-full glass flex items-center justify-center text-champagne/40 hover:text-ivory shrink-0">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Greeting + change name */}
                  <button
                    onClick={() => { setNameInput(getGuestName(eventId)); setNeedName(true); }}
                    className="flex items-center gap-1.5 mb-4 text-gold-300/80 hover:text-gold-200 transition-colors"
                  >
                    <span className="font-label text-[9px] uppercase tracking-luxe">Playing as {getGuestName(eventId) || 'Guest'}</span>
                    <Pencil className="w-3 h-3" />
                  </button>

                  {allDone ? (
                    <div className="py-8 text-center">
                      <div className="text-5xl mb-3">🏆</div>
                      <p className="font-serif italic text-xl text-foil-static mb-1">All challenges complete!</p>
                      <p className="font-sans text-xs text-champagne/50">Check the live wall leaderboard to see if you made the top three.</p>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto hide-scrollbar">
                      {available.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => { onSelect(c); close(); }}
                          className="w-full flex items-center gap-3 px-4 py-3.5 rounded-xl transition-all text-left glass hover:border-gold-400/30 border border-transparent active:scale-[0.99]"
                        >
                          <span className="text-2xl flex-shrink-0">{c.emoji}</span>
                          <div className="flex-1 min-w-0">
                            <p className="font-sans text-sm text-ivory font-medium">{c.title}</p>
                            {c.description && (
                              <p className="font-sans text-xs text-champagne/50 mt-0.5 line-clamp-2">{c.description}</p>
                            )}
                          </div>
                          <span className="font-label text-[10px] uppercase tracking-wide text-gold-400 flex-shrink-0">+{c.points}pts</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Skip */}
                  <button
                    onClick={() => { onSelect(null); close(); }}
                    className="w-full mt-3 text-center font-label text-[9px] uppercase tracking-luxe text-champagne/35 hover:text-champagne/60 transition-colors"
                  >
                    Skip — no challenge this time
                  </button>
                  <p className="mt-2 text-center font-label text-[10px] uppercase tracking-luxe text-champagne/35">
                    Tagged when you send to the wall
                  </p>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
