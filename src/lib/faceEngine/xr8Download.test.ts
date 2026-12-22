import { statSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetEngineFiles, downloadPercent, downloadXr8, loadEngineFile, SLOW_AFTER_MS, STALL_MS, stallTick, XR8_FILE_BYTES,
  type DownloadDeps, type FileLoad,
} from './xr8Download';
import { XR8_REQUIRED_FILES } from './xr8Session';
import { XR8_WARM_FILES } from './warmup';

interface FakeLoad extends FileLoad { url: string; resolve(): void; reject(e: unknown): void; aborted: boolean }

function fakes() {
  const made: FakeLoad[] = [];
  let hidden = false;
  const deps: DownloadDeps = {
    load: (url) => {
      const l = { url, loaded: 0, aborted: false } as FakeLoad;
      l.promise = new Promise<void>((resolve, reject) => { l.resolve = resolve; l.reject = reject; });
      l.promise.catch(() => {});
      l.abort = () => { l.aborted = true; };
      made.push(l);
      return l;
    },
    now: () => Date.now(),
    hidden: () => hidden,
  };
  return { made, deps, hide: (h: boolean) => { hidden = h; } };
}

describe('8th Wall download', () => {
  beforeEach(() => { vi.useFakeTimers(); _resetEngineFiles(); });
  afterEach(() => vi.useRealTimers());

  it('covers every file the engine needs and the welcome page warms, at its real size', () => {
    expect(Object.keys(XR8_FILE_BYTES).sort()).toEqual([...XR8_WARM_FILES].sort());
    for (const f of XR8_REQUIRED_FILES) expect(XR8_FILE_BYTES).toHaveProperty(f);
    for (const [f, bytes] of Object.entries(XR8_FILE_BYTES)) {
      const real = statSync(`node_modules/@8thwall/engine/dist/${f}`).size;
      expect(Math.abs(real - bytes) / real, f).toBeLessThan(0.1);
    }
  });

  it('asks for every file at once and resolves when the last one is here', async () => {
    const f = fakes();
    const done = vi.fn();
    const run = downloadXr8(f.deps).then(done);
    expect(f.made).toHaveLength(5);
    f.made.slice(1).forEach((l) => l.resolve());
    await vi.advanceTimersByTimeAsync(100);
    expect(done).not.toHaveBeenCalled();
    f.made[0].resolve();
    await run;
    expect(done).toHaveBeenCalledWith(expect.objectContaining({ retried: 0 }));
  });

  it('a slow link that keeps delivering is never given up, and says how far it is', async () => {
    const f = fakes();
    const pct: number[] = [];
    const run = downloadXr8(f.deps, (p) => pct.push(p));
    for (let s = 0; s < 120; s++) {
      f.made[1].loaded += 60_000;
      await vi.advanceTimersByTimeAsync(1_000);
      if ((s + 1) * 1_000 < SLOW_AFTER_MS) expect(pct).toEqual([]);
    }
    f.made.forEach((l) => l.resolve());
    await run;
    expect(pct.at(-1)).toBeGreaterThan(50);
    expect([...pct].sort((a, b) => a - b)).toEqual(pct);
    expect(new Set(pct).size).toBe(pct.length); // each step published once
  });

  it('a dead link is given up after STALL_MS and frees the network', async () => {
    const f = fakes();
    const run = downloadXr8(f.deps);
    const failed = expect(run).rejects.toThrow(/stalled/);
    f.made[0].loaded = 500_000;
    await vi.advanceTimersByTimeAsync(1_000 + STALL_MS);
    await failed;
    expect(f.made.every((l) => l.aborted)).toBe(true);
  });

  it('time in the background is not a stall', () => {
    let s = { bytes: 10, quietMs: 4_000 };
    for (let i = 0; i < 60; i++) s = stallTick(s, 10, 1_000, true);
    expect(s.quietMs).toBe(4_000);
    expect(stallTick(s, 10, 1_000, false).quietMs).toBe(5_000);
    expect(stallTick(s, 11, 1_000, false)).toEqual({ bytes: 11, quietMs: 0 });
  });

  it('a file that breaks off is asked for once more, then the engine is given up', async () => {
    const f = fakes();
    const run = downloadXr8(f.deps);
    const failed = expect(run).rejects.toThrow('8th Wall file xr-face.js failed: Load failed');
    f.made[1].reject(new Error('Load failed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(f.made).toHaveLength(6);
    expect(f.made[5].url).toBe('/xr8/xr-face.js');
    f.made[5].reject(new Error('Load failed'));
    await failed;
  });

  it('the percentage moves in steps of 5 and never claims 100 early', () => {
    expect([0, 1, 49, 50, 99, 100, 130].map((n) => downloadPercent(n, 100))).toEqual([0, 0, 45, 50, 95, 95, 95]);
    expect(downloadPercent(5, 0)).toBe(0);
  });
});

describe('loadEngineFile', () => {
  beforeEach(() => _resetEngineFiles());
  const res = (body: string, type: string, status = 200) => new Response(body, { status, headers: { 'content-type': type } });

  it('one download per file however many ask, and counts its bytes', async () => {
    const f = vi.fn(async () => res('12345', 'application/javascript'));
    const a = loadEngineFile('/xr8/xr.js', f);
    expect(loadEngineFile('/xr8/xr.js', f)).toBe(a);
    await a.promise;
    expect(a.loaded).toBe(5);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('index.html served for a missing file is a failure, and the next ask tries again', async () => {
    const f = vi.fn(async () => res('<!doctype html>', 'text/html; charset=utf-8'));
    await expect(loadEngineFile('/xr8/xr.js', f).promise).rejects.toThrow('/xr8/xr.js answered HTTP 200 (text/html');
    await expect(loadEngineFile('/xr8/xr.js', f).promise).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(2);
  });
});
