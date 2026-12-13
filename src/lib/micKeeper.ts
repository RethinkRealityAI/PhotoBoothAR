/**
 * One microphone for a whole booth visit.
 *
 * The booth used to open a NEW microphone after every camera open: at entry
 * (right after releasing the one the combined prompt had just granted), after
 * every front/back flip and after every self-healing re-open. Camera apps and
 * call apps do not: they open the microphone once and switch cameras under it.
 * Each extra open makes the phone reconfigure its capture session while the
 * new camera is still starting, which is when iOS mutes a fresh camera and
 * Android phones freeze one (Dec 2026 investigation).
 *
 * The keeper holds that one track: `ensure()` hands it back, opening one only
 * when none is live; `adopt()` takes over the track a combined camera +
 * microphone prompt already opened; `release()` stops it (the guest left, or
 * sound is no longer wanted). Pure bookkeeping, no browser calls of its own.
 */

/** The part of MediaStreamTrack the keeper touches. */
export interface KeptTrack {
  readyState: 'live' | 'ended';
  stop(): void;
}

export interface MicKeeper<T extends KeptTrack> {
  /** The live microphone, opening one only when none is held. null = refused, missing, or released meanwhile. */
  ensure(): Promise<T | null>;
  /** Keep a track somebody else opened (the entry prompt). An ended track is ignored. */
  adopt(track: T): void;
  /** The held track while it is live, else null. */
  current(): T | null;
  /** Stop and forget the microphone; an open still in flight is stopped when it lands. */
  release(): void;
}

export function createMicKeeper<T extends KeptTrack>(open: () => Promise<T | null>): MicKeeper<T> {
  let held: T | null = null;
  let pending: Promise<T | null> | null = null;
  /** Bumped by release(): an open that started before it must not be kept. */
  let generation = 0;

  const current = (): T | null => (held !== null && held.readyState === 'live' ? held : null);

  return {
    current,
    adopt(track) {
      if (track.readyState !== 'live' || track === held) return;
      const old = current();
      held = track;
      if (old !== null) old.stop(); // never two live microphones
    },
    ensure() {
      const live = current();
      if (live !== null) return Promise.resolve(live);
      if (pending !== null) return pending;
      const mine = generation;
      const attempt: Promise<T | null> = open()
        .catch(() => null)
        .then((track) => {
          if (pending === attempt) pending = null;
          if (track === null) return null;
          if (mine !== generation) { track.stop(); return null; } // released while it opened
          const already = current();
          if (already !== null) { track.stop(); return already; } // one was adopted meanwhile
          held = track;
          return track;
        });
      pending = attempt;
      return attempt;
    },
    release() {
      generation += 1;
      pending = null;
      if (held !== null && held.readyState === 'live') held.stop();
      held = null;
    },
  };
}
