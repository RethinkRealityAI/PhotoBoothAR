import { describe, expect, it } from 'vitest';
import { createShotKeeper, KEEP_MS, type HoldLock, type KeptShot, type ShotStore, type UnsentShot } from './unsentShots';

const blob = new Blob(['x']);
const shot = (over: Partial<UnsentShot> = {}): UnsentShot => ({
  key: 'a', eventId: 'boat', createdAt: 1000, isVideo: true, filename: 'a.mp4', media: 'video', input: {}, place: null, placeKey: '', path: null, post: null, ...over,
});

/** One phone: a database and locks that several pages share. */
function phone() {
  const rows = new Map<string, KeptShot>();
  const store: ShotStore = {
    put: async (s, b) => { rows.set(s.key, { shot: s, blob: b }); },
    update: async (s) => { rows.set(s.key, { shot: s, blob: rows.get(s.key)!.blob }); },
    get: async (k) => rows.get(k) ?? null,
    list: async () => [...rows.values()].map((r) => r.shot),
    remove: async (k) => { rows.delete(k); },
  };
  const locks = new Map<string, number>();
  let clock = 2000;
  const page = (n: number) => {
    const hold: HoldLock = async (name) => {
      if (locks.has(name)) return null;
      locks.set(name, n);
      return () => { locks.delete(name); };
    };
    return createShotKeeper(store, hold, () => clock);
  };
  /** The page dies: the browser frees its locks, the rows stay. */
  const kill = (n: number) => { for (const [k, v] of [...locks]) if (v === n) locks.delete(k); };
  return { rows, store, locks, page, kill, later: (ms: number) => { clock += ms; } };
}

describe('unsentShots', () => {
  it('gives a shot of a dead page to the next one, with what is known about it', async () => {
    const p = phone();
    const first = p.page(1);
    await first.keep(shot(), blob);
    await first.note(shot({ path: 'boat/s/1.mp4' }));
    p.kill(1);
    const second = p.page(2);
    expect(await second.claim('other-event')).toEqual([]);
    expect(await second.claim('boat')).toEqual([{ shot: shot({ path: 'boat/s/1.mp4' }), blob }]);
    expect(await second.claim('boat')).toEqual([]); // already its own
  });

  it('never gives a shot to a second tab while the first is alive', async () => {
    const p = phone();
    const first = p.page(1);
    await first.keep(shot(), blob);
    expect(await first.claim('boat')).toEqual([]);
    expect(await p.page(2).claim('boat')).toEqual([]);
    p.kill(1);
    const [a, b] = await Promise.all([p.page(3).claim('boat'), p.page(4).claim('boat')]);
    expect(a.length + b.length).toBe(1);
  });

  it('forgets a shot that arrived, even when it arrived before it was stored', async () => {
    const p = phone();
    const k = p.page(1);
    void k.keep(shot(), blob);
    await k.drop('a');
    expect(p.rows.size).toBe(0);
    expect(p.locks.size).toBe(0);
    await k.note(shot({ path: 'late' })); // a late note does not bring it back
    expect(p.rows.size).toBe(0);
  });

  it('does not hand out a shot another tab finished in between', async () => {
    const p = phone();
    const list = p.store.list;
    await p.page(1).keep(shot(), blob);
    p.store.list = async () => { const all = await list(); p.rows.clear(); p.kill(1); return all; };
    expect(await p.page(2).claim('boat')).toEqual([]);
    expect(p.locks.size).toBe(0);
  });

  it('lets a shot go after a week, whatever event it was for', async () => {
    const p = phone();
    await p.page(1).keep(shot({ eventId: 'old-event' }), blob);
    p.kill(1);
    p.later(KEEP_MS);
    expect(await p.page(2).claim('boat')).toEqual([]);
    expect(p.rows.size).toBe(0);
  });

  it('is only a safety net: a full or missing store never throws', async () => {
    const p = phone();
    p.store.put = async () => { throw new Error('QuotaExceededError'); };
    const k = p.page(1);
    await k.keep(shot(), blob);
    await k.drop('a');
    expect(p.locks.size).toBe(0);
    const none = createShotKeeper(null, null);
    await none.keep(shot(), blob);
    expect(await none.claim('boat')).toEqual([]);
  });
});
