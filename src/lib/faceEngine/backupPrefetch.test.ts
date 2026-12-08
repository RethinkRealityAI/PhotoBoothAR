import { describe, it, expect } from 'vitest';
import {
  BACKUP_PREFETCH_AFTER_MS, BACKUP_START_BY_UA, backupPlanFor, mpInitBudgetMs, runBackupPrefetch, shouldPrefetchBackup, uaClassOf,
  type BackupDeps, type BackupFacts, type UaClass,
} from './backupPrefetch';
import { XR8_INIT_TIMEOUT_MS } from './index';
import { deviceFacts } from '../telemetryCore';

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

/* Real user agents from the production client_errors / PostHog rows behind the plan. */
const UA = {
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
  s24Chrome: 'Mozilla/5.0 (Linux; Android 16; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36',
  fbAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/494.0.0.0;]',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/31.0 Chrome/148.0.0.0 Mobile Safari/537.36',
  edgeAndroid: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 EdgA/130.0.0.0',
  iosSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iosChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36',
};

describe('uaClassOf (the PostHog browser buckets)', () => {
  it.each([
    ['chromeAndroid', 'chrome-android'],
    ['s24Chrome', 'chrome-android'],
    ['fbAndroid', 'chrome-android'],
    ['samsung', 'samsung'],
    ['edgeAndroid', 'android-other'],
    ['iosSafari', 'ios-safari'],
    ['iosChrome', 'ios-other'],
    ['windowsChrome', 'desktop'],
  ] as const)('%s -> %s', (k, cls) => {
    expect(uaClassOf(deviceFacts(UA[k]))).toBe(cls);
  });
});

describe('backupPlanFor', () => {
  const at = (uaClass: UaClass, over: Partial<BackupFacts> = {}) => backupPlanFor({ ...BOOTH, ...over, uaClass });
  it('Chrome Android builds a warm MediaPipe standby from the start', () => {
    expect(at('chrome-android')).toEqual({ kind: 'standby', afterMs: 0 });
  });
  it('every other class keeps the bytes-only hedge at 6 s', () => {
    for (const c of ['samsung', 'android-other', 'ios-safari', 'ios-other', 'desktop'] as const) {
      expect(at(c)).toEqual({ kind: 'bytes', afterMs: BACKUP_PREFETCH_AFTER_MS });
    }
  });
  it('the shared rules win for every class: Save-Data, 2G, legacy, a MediaPipe mode -> no backup at all', () => {
    for (const c of Object.keys(BACKUP_START_BY_UA) as UaClass[]) {
      expect(at(c, { saveData: true })).toBeNull();
      expect(at(c, { effectiveType: '2g' })).toBeNull();
      expect(at(c, { effectiveType: 'slow-2g' })).toBeNull();
      expect(at(c, { legacy: true })).toBeNull();
      expect(at(c, { browser: false })).toBeNull();
      expect(at(c, { mode: 'mediapipe' })).toBeNull();
      expect(at(c, { mode: 'hybrid' })).toBeNull();
    }
  });
  it('every start lands well inside the 8th Wall timeout', () => {
    for (const s of Object.values(BACKUP_START_BY_UA)) expect(s.afterMs).toBeLessThan(XR8_INIT_TIMEOUT_MS / 2 + 1);
  });
});

describe('mpInitBudgetMs (#176: the deadline counts from when loading began)', () => {
  it('a boot with no head start gets the whole budget', () => {
    expect(mpInitBudgetMs(15_000, 12_000, null, 3_000)).toBe(15_000);
  });
  it('bytes started at 6 s, 8th Wall failed at 12 s: 9 s left, not a fresh 15', () => {
    expect(mpInitBudgetMs(15_000, 12_000, 6_000, 3_000)).toBe(9_000);
  });
  it('never below the floor, never above the total (clock skew)', () => {
    expect(mpInitBudgetMs(15_000, 40_000, 6_000, 3_000)).toBe(3_000);
    expect(mpInitBudgetMs(15_000, 5_000, 6_000, 3_000)).toBe(15_000);
    expect(mpInitBudgetMs(15_000, Number.NaN, 6_000, 3_000)).toBe(15_000);
  });
});
