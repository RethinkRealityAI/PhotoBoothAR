import { describe, expect, it } from 'vitest';
import { createMicKeeper, type KeptTrack } from './micKeeper';

interface Fake extends KeptTrack { id: number }
let n = 0;
const track = (): Fake => {
  const t: Fake = { id: ++n, readyState: 'live', stop() { t.readyState = 'ended'; } };
  return t;
};
/** An opener whose opens are counted and can be held back. */
function opener() {
  const opened: Fake[] = [];
  const waiting: Array<(t: Fake | null) => void> = [];
  let calls = 0;
  return {
    opened,
    get calls() { return calls; },
    now: async () => { calls += 1; const t = track(); opened.push(t); return t; },
    later: () => { calls += 1; return new Promise<Fake | null>((r) => waiting.push(r)); },
    land: (t: Fake | null) => waiting.shift()!(t),
  };
}

describe('createMicKeeper', () => {
  it('opens the microphone once and hands the same track back on every later ask', async () => {
    const o = opener();
    const k = createMicKeeper(o.now);
    const a = await k.ensure();
    const b = await k.ensure();
    const c = await k.ensure();
    expect(o.calls).toBe(1);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(k.current()).toBe(a);
  });

  it('two asks while the microphone is opening share one open', async () => {
    const o = opener();
    const k = createMicKeeper(o.later);
    const p1 = k.ensure();
    const p2 = k.ensure();
    const t = track();
    o.land(t);
    expect(await p1).toBe(t);
    expect(await p2).toBe(t);
    expect(o.calls).toBe(1);
  });

  it('keeps the track the entry prompt opened: no second open', async () => {
    const o = opener();
    const k = createMicKeeper(o.now);
    const primed = track();
    k.adopt(primed);
    expect(await k.ensure()).toBe(primed);
    expect(o.calls).toBe(0);
    expect(primed.readyState).toBe('live');
  });

  it('opens a new one only after the held track ended', async () => {
    const o = opener();
    const k = createMicKeeper(o.now);
    const first = await k.ensure();
    first!.stop(); // the phone took it away
    expect(k.current()).toBeNull();
    const second = await k.ensure();
    expect(second).not.toBe(first);
    expect(second!.readyState).toBe('live');
    expect(o.calls).toBe(2);
  });

  it('release stops the microphone, and a later ask opens a fresh one', async () => {
    const o = opener();
    const k = createMicKeeper(o.now);
    const first = await k.ensure();
    k.release();
    expect(first!.readyState).toBe('ended');
    expect(k.current()).toBeNull();
    const second = await k.ensure();
    expect(second).not.toBe(first);
    expect(o.calls).toBe(2);
  });

  it('a microphone that lands after release is stopped, never kept', async () => {
    const o = opener();
    const k = createMicKeeper(o.later);
    const p = k.ensure();
    k.release();
    const late = track();
    o.land(late);
    expect(await p).toBeNull();
    expect(late.readyState).toBe('ended');
    expect(k.current()).toBeNull();
  });

  it('never holds two live microphones: adopting a new one stops the old', async () => {
    const o = opener();
    const k = createMicKeeper(o.now);
    const first = await k.ensure();
    const other = track();
    k.adopt(other);
    expect(first!.readyState).toBe('ended');
    expect(k.current()).toBe(other);
  });

  it('an open that lands after a track was adopted gives way to the adopted one', async () => {
    const o = opener();
    const k = createMicKeeper(o.later);
    const p = k.ensure();
    const adopted = track();
    k.adopt(adopted);
    const late = track();
    o.land(late);
    expect(await p).toBe(adopted);
    expect(late.readyState).toBe('ended');
  });

  it('a refused or throwing open is null, and the next ask tries again', async () => {
    let calls = 0;
    const k = createMicKeeper<Fake>(async () => { calls += 1; if (calls === 1) throw new Error('NotAllowedError'); return track(); });
    expect(await k.ensure()).toBeNull();
    expect(await k.ensure()).not.toBeNull();
    expect(calls).toBe(2);
  });

  it('ignores an ended track handed to adopt', () => {
    const k = createMicKeeper<Fake>(async () => null);
    const dead = track();
    dead.stop();
    k.adopt(dead);
    expect(k.current()).toBeNull();
  });
});
