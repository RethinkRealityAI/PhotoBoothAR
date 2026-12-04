import { describe, it, expect } from 'vitest';
import {
  BACKUP_PREFETCH_AFTER_MS, runBackupPrefetch, shouldPrefetchBackup,
  type BackupDeps, type BackupFacts,
} from './backupPrefetch';
import { XR8_INIT_TIMEOUT_MS } from './index';

const BOOTH: BackupFacts = { browser: true, legacy: false, mode: 'xr8', saveData: false, effectiveType: '4g' };

describe('shouldPrefetchBackup', () => {
  it('arms on a platform booth asking for 8th Wall alone', () => {
    expect(shouldPrefetchBackup(BOOTH)).toBe(true);
    expect(shouldPrefetchBackup({ ...BOOTH, effectiveType: null })).toBe(true);
  });
  it('never on legacy, outside a browser, Save-Data or 2G', () => {
    expect(shouldPrefetchBackup({ ...BOOTH, legacy: true })).toBe(false);
    expect(shouldPrefetchBackup({ ...BOOTH, browser: false })).toBe(false);
    expect(shouldPrefetchBackup({ ...BOOTH, saveData: true })).toBe(false);
    expect(shouldPrefetchBackup({ ...BOOTH, effectiveType: '2g' })).toBe(false);
    expect(shouldPrefetchBackup({ ...BOOTH, effectiveType: 'slow-2g' })).toBe(false);
  });
  it('never when MediaPipe already loads (mediapipe, hybrid)', () => {
    expect(shouldPrefetchBackup({ ...BOOTH, mode: 'mediapipe' })).toBe(false);
    expect(shouldPrefetchBackup({ ...BOOTH, mode: 'hybrid' })).toBe(false);
  });
  it('starts well inside the 8th Wall timeout, so the head start is real', () => {
    expect(BACKUP_PREFETCH_AFTER_MS).toBeLessThan(XR8_INIT_TIMEOUT_MS / 2 + 1);
    expect(BACKUP_PREFETCH_AFTER_MS).toBeGreaterThan(0);
  });
});

function deps(over: Partial<BackupDeps> = {}) {
  const fetched: string[] = [];
  let t = 0;
  const d: BackupDeps = {
    filePaths: async () => ['/mediapipe/wasm/a.js', '/mediapipe/wasm/a.wasm', '/models/face_landmarker.task'],
    fetchFile: async (url) => { fetched.push(url); t += 100; },
    now: () => t,
    ...over,
  };
  return { d, fetched };
}

describe('runBackupPrefetch', () => {
  it('fetches every file in order, one at a time', async () => {
    const { d, fetched } = deps();
    const r = await runBackupPrefetch(d, new AbortController().signal);
    expect(r).toEqual({ ok: true, ms: 300, files: 3 });
    expect(fetched).toEqual(['/mediapipe/wasm/a.js', '/mediapipe/wasm/a.wasm', '/models/face_landmarker.task']);
  });
  it('never overlaps two downloads', async () => {
    let inFlight = 0;
    let peak = 0;
    const { d } = deps({
      fetchFile: async () => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        inFlight--;
      },
    });
    await runBackupPrefetch(d, new AbortController().signal);
    expect(peak).toBe(1);
  });
  it('stops at the first failed file and names it', async () => {
    const { d, fetched } = deps({
      fetchFile: async (url) => {
        fetched.push(url);
        if (url.endsWith('.wasm')) throw new Error('answered 503');
      },
    });
    const r = await runBackupPrefetch(d, new AbortController().signal);
    expect(r).toMatchObject({ ok: false, stage: 'file', file: '/mediapipe/wasm/a.wasm', error: 'answered 503' });
    expect(fetched).not.toContain('/models/face_landmarker.task');
  });
  it('reports a path failure without fetching anything', async () => {
    const { d, fetched } = deps({ filePaths: async () => { throw new Error('no fileset'); } });
    const r = await runBackupPrefetch(d, new AbortController().signal);
    expect(r).toMatchObject({ ok: false, stage: 'paths', error: 'no fileset' });
    expect(fetched).toEqual([]);
  });
  it('stops when 8th Wall comes up mid-download (abort), and says aborted not failed', async () => {
    const ctl = new AbortController();
    const { d, fetched } = deps({
      fetchFile: async (url, signal) => {
        fetched.push(url);
        ctl.abort();
        if (signal.aborted) throw new Error('The operation was aborted');
      },
    });
    const r = await runBackupPrefetch(d, ctl.signal);
    expect(r).toMatchObject({ ok: false, stage: 'aborted' });
    expect(fetched).toEqual(['/mediapipe/wasm/a.js']);
  });
  it('does nothing when already aborted', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const { d, fetched } = deps();
    expect(await runBackupPrefetch(d, ctl.signal)).toMatchObject({ ok: false, stage: 'aborted' });
    expect(fetched).toEqual([]);
  });
});
