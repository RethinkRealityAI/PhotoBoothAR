/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shots the guest sent that have not arrived yet, kept ON THIS PHONE so they
 * survive a closed, reloaded or killed page (#292: 15 clips were lost on one
 * day with a weak connection). The booth carries on with them the next time it
 * is opened. A shot leaves the phone's store the moment it has arrived, when
 * the guest lets it go, or after a week.
 *
 * Two tabs of one booth must never both send the same shot, so the tab working
 * on a shot holds a Web Lock on it; the browser frees that lock when the page
 * dies. Without locks or a database nothing is kept, as before.
 *
 * Keeping is a safety net: every failure here is swallowed, sending goes on.
 */
import type { PickedPlace } from '../wanderwall/geo';
import type { SubmitPostInput } from './db';
import type { FunnelMedia } from './funnelEvents';

export interface UnsentShot {
  key: string;
  eventId: string;
  createdAt: number;
  isVideo: boolean;
  filename: string;
  media: FunnelMedia;
  input: Omit<SubmitPostInput, 'blob'>;
  /** Where to pin it. Null = it goes to the live wall. */
  place: PickedPlace | null;
  placeKey: string;
  /** The file is up at this path; only the post may be missing. */
  path: string | null;
  /** The post is in; only the pin is missing. */
  post: { id: string; token: string; pendingApproval: boolean } | null;
}

export interface KeptShot { shot: UnsentShot; blob: Blob }

export interface ShotStore {
  put: (shot: UnsentShot, blob: Blob) => Promise<void>;
  /** Rewrites the details only, never the (large) file. */
  update: (shot: UnsentShot) => Promise<void>;
  get: (key: string) => Promise<KeptShot | null>;
  list: () => Promise<UnsentShot[]>;
  remove: (key: string) => Promise<void>;
}

/** Try to hold `name` until the returned function is called. Null = someone else holds it. */
export type HoldLock = (name: string) => Promise<(() => void) | null>;

/** Nobody expects last week's photo to turn up on a wall. */
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export interface ShotKeeper {
  keep: (shot: UnsentShot, blob: Blob) => Promise<void>;
  note: (shot: UnsentShot) => Promise<void>;
  drop: (key: string) => Promise<void>;
  /** This event's shots that no open page is working on. They are this page's from now on. */
  claim: (eventId: string) => Promise<KeptShot[]>;
}

export function createShotKeeper(store: ShotStore | null, hold: HoldLock | null, now: () => number = Date.now): ShotKeeper {
  if (!store || !hold) {
    const nothing = async () => {};
    return { keep: nothing, note: nothing, drop: nothing, claim: async () => [] };
  }
  const held = new Map<string, () => void>();
  // One thing at a time per shot: a fast send must not be dropped before it was put.
  const tails = new Map<string, Promise<unknown>>();
  const inOrder = <T>(key: string, run: () => Promise<T>, otherwise: T): Promise<T> => {
    const next = (tails.get(key) ?? Promise.resolve()).then(run).catch((e) => {
      console.warn('[unsentShots]', e);
      return otherwise;
    });
    tails.set(key, next);
    void next.then(() => { if (tails.get(key) === next) tails.delete(key); });
    return next;
  };
  const lock = async (key: string): Promise<boolean> => {
    if (held.has(key)) return false;
    const free = await hold(`bw-shot-${key}`);
    if (free) held.set(key, free);
    return free !== null;
  };
  const unlock = (key: string) => { held.get(key)?.(); held.delete(key); };

  return {
    keep: (shot, blob) => inOrder(shot.key, async () => {
      if (!(await lock(shot.key))) return;
      try { await store.put({ ...shot }, blob); } catch (e) { unlock(shot.key); throw e; }
    }, undefined),
    note: (shot) => inOrder(shot.key, async () => { if (held.has(shot.key)) await store.update({ ...shot }); }, undefined),
    drop: (key) => inOrder(key, async () => {
      if (!held.has(key)) return;
      try { await store.remove(key); } finally { unlock(key); } // gone first, free after
    }, undefined),
    claim: async (eventId) => {
      const all = await store.list().catch(() => [] as UnsentShot[]);
      const out: KeptShot[] = [];
      for (const s of all.sort((a, b) => a.createdAt - b.createdAt)) {
        const old = now() - s.createdAt > KEEP_MS;
        if (s.eventId !== eventId && !old) continue;
        const kept = await inOrder(s.key, async () => {
          if (!(await lock(s.key))) return null;
          try {
            // Read again under the lock: another tab may just have finished it.
            const fresh = old ? null : await store.get(s.key);
            if (fresh) return fresh;
            await store.remove(s.key);
          } catch (e) { unlock(s.key); throw e; }
          unlock(s.key);
          return null;
        }, null);
        if (kept) out.push(kept);
      }
      return out;
    },
  };
}

/* ── The browser's own database and locks ───────────────────────────── */

const DB = 'beamwall-unsent';
const DETAILS = 'shots';
const FILES = 'files';

function browserStore(): ShotStore | null {
  if (typeof indexedDB === 'undefined') return null;
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(DETAILS, { keyPath: 'key' }); r.result.createObjectStore(FILES); };
      r.onsuccess = () => {
        r.result.onclose = () => { opened = null; };
        resolve(r.result);
      };
      r.onerror = () => { opened = null; reject(r.error); };
    });
    return opened;
  };
  const tx = async <T>(mode: IDBTransactionMode, run: (t: IDBTransaction) => () => T): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction([DETAILS, FILES], mode);
      const result = run(t);
      t.oncomplete = () => resolve(result());
      t.onerror = t.onabort = () => reject(t.error ?? new Error('storage aborted'));
    });
  };
  return {
    put: (shot, blob) => tx('readwrite', (t) => { t.objectStore(DETAILS).put(shot); t.objectStore(FILES).put(blob, shot.key); return () => undefined; }),
    update: (shot) => tx('readwrite', (t) => { t.objectStore(DETAILS).put(shot); return () => undefined; }),
    get: (key) => tx('readonly', (t) => {
      const shot = t.objectStore(DETAILS).get(key) as IDBRequest<UnsentShot | undefined>;
      const blob = t.objectStore(FILES).get(key) as IDBRequest<Blob | undefined>;
      return () => (shot.result && blob.result ? { shot: shot.result, blob: blob.result } : null);
    }),
    list: () => tx('readonly', (t) => { const r = t.objectStore(DETAILS).getAll() as IDBRequest<UnsentShot[]>; return () => r.result; }),
    remove: (key) => tx('readwrite', (t) => { t.objectStore(DETAILS).delete(key); t.objectStore(FILES).delete(key); return () => undefined; }),
  };
}

const browserLock: HoldLock | null = typeof navigator === 'undefined' || !navigator.locks
  ? null
  : (name) => new Promise((resolve, reject) => {
      navigator.locks.request(name, { ifAvailable: true }, (got) => {
        if (!got) { resolve(null); return undefined; }
        return new Promise<void>((free) => resolve(() => free()));
      }).catch(reject);
    });

export const shotKeeper = createShotKeeper(browserStore(), browserLock);
