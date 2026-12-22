/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Download 8th Wall's files BEFORE starting it, and judge the download by its
 * progress instead of by a clock (issue #176).
 *
 * Why: the engine had 12 s from the first byte to a tracked face. Its files
 * are about 6.5 MB on the wire, so any link under ~4.5 Mbps lost that race
 * however healthy it was. The booth then gave up on a download that was most
 * of the way there and started MediaPipe's (~6.7 MB) from zero, on the same
 * link, with 8th Wall's abandoned <script> still using half of it. Guests on
 * venue Wi-Fi got no AR at all, and one waited 263 s for the backup.
 *
 * Now: every file is fetched at once at low priority, the bytes are counted,
 * and as long as bytes keep arriving nobody gives up: the rest of this
 * download is always smaller than all of the other engine's. Only a link that
 * delivers NOTHING for STALL_MS (while the page is visible), or a file that
 * fails twice, falls back. 8th Wall then starts from files already on the
 * device (service worker + HTTP cache), so its own start-up timeouts measure
 * the phone and not the Wi-Fi.
 *
 * Files are shared page-wide by URL: a booth opened while the welcome page is
 * still warming the engine (warmup.ts) joins the downloads in flight.
 */
import { isRealAsset, markXr8FilesVerified, XR8_BASE_URL } from './xr8Session';

/** Every file the face pipeline loads, with its size as decoded (what a reader
 *  counts). Sizes only drive the percentage; xr8Download.test.ts compares them
 *  with the installed engine. */
export const XR8_FILE_BYTES: Readonly<Record<string, number>> = {
  'xr.js': 1_014_245,
  'xr-face.js': 7_674_253,
  'resources/face-model.tflite': 423_340,
  'resources/face-mesh-model.tflite': 2_495_920,
  'resources/face-ear-model.tflite': 1_173_520,
};

/** Decoded size of the whole engine: its weight in a Look's own percentage (lib/lookProgress.ts). */
export const XR8_TOTAL_BYTES = Object.values(XR8_FILE_BYTES).reduce((n, b) => n + b, 0);

/** No new byte for this long while the guest is looking = the link is dead. */
export const STALL_MS = 10_000;
/** A file that fails is asked for once more before the engine is given up. */
export const ATTEMPTS_PER_FILE = 2;
/** Progress is only published after this: on good Wi-Fi nobody needs a percentage. */
export const SLOW_AFTER_MS = 1_000;
const TICK_MS = 1_000;

export interface FileLoad {
  /** Decoded bytes read so far. */
  loaded: number;
  promise: Promise<void>;
  abort(): void;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const loads = new Map<string, FileLoad>();

/** Download one file to the end, or join its download. A failure is forgotten, so the next ask retries. */
export function loadEngineFile(url: string, fetchImpl: FetchLike = (u, i) => fetch(u, i)): FileLoad {
  const known = loads.get(url);
  if (known) return known;
  const ctl = new AbortController();
  const entry: FileLoad = { loaded: 0, promise: Promise.resolve(), abort: () => ctl.abort() };
  entry.promise = (async () => {
    // Low priority: the booth's own picture, Frames and buttons go first.
    const init: RequestInit & { priority?: 'low' } = { credentials: 'same-origin', signal: ctl.signal, priority: 'low' };
    const res = await fetchImpl(url, init);
    if (!isRealAsset(res.status, res.headers.get('content-type'), url.endsWith('.js') ? 'js' : 'binary')) {
      throw new Error(`${url} answered HTTP ${res.status} (${res.headers.get('content-type') ?? 'no content-type'})`);
    }
    const reader = res.body?.getReader();
    if (!reader) {
      entry.loaded = (await res.arrayBuffer()).byteLength;
      return;
    }
    // Read to the end so the HTTP cache and the service worker keep the whole file.
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      entry.loaded += value.byteLength;
    }
  })();
  loads.set(url, entry);
  entry.promise.catch(() => { if (loads.get(url) === entry) loads.delete(url); });
  return entry;
}

/** 0-100 of the engine's files, in steps of 5 so subscribers are not woken for nothing. 100 only when done. */
export function downloadPercent(loadedBytes: number, totalBytes: number): number {
  if (!(totalBytes > 0) || !(loadedBytes > 0)) return 0;
  return Math.min(95, Math.floor((loadedBytes / totalBytes) * 20) * 5);
}

export interface StallState { bytes: number; quietMs: number }

/** One tick of the stall clock. Hidden time never counts: a frozen page receives nothing. */
export function stallTick(s: StallState, bytes: number, tickMs: number, hidden: boolean): StallState {
  if (bytes !== s.bytes) return { bytes, quietMs: 0 };
  return hidden ? s : { bytes, quietMs: s.quietMs + tickMs };
}

export type DownloadResult = { ms: number; retried: number };

export interface DownloadDeps {
  load(url: string): FileLoad;
  now(): number;
  hidden(): boolean;
}

/**
 * All files, side by side. Resolves when every one is on the device; rejects
 * on a stall or on a file that failed ATTEMPTS_PER_FILE times. `onPercent`
 * runs only once the download has proved slow.
 */
export async function downloadXr8(
  deps: DownloadDeps,
  onPercent: (pct: number) => void = () => {},
  base: string = XR8_BASE_URL,
): Promise<DownloadResult> {
  const t0 = deps.now();
  const names = Object.keys(XR8_FILE_BYTES);
  const total = names.reduce((n, f) => n + XR8_FILE_BYTES[f], 0);
  const current = new Map<string, FileLoad>();
  let retried = 0;
  let over = false;

  const one = async (name: string): Promise<void> => {
    for (let attempt = 1; ; attempt++) {
      const load = deps.load(base + name);
      current.set(name, load);
      try {
        await load.promise;
        return;
      } catch (e) {
        if (over || attempt >= ATTEMPTS_PER_FILE) {
          throw new Error(`8th Wall file ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
        }
        retried++;
      }
    }
  };
  const bytes = () => [...current.values()].reduce((n, l) => n + l.loaded, 0);

  let ticker: ReturnType<typeof setInterval> | undefined;
  let state: StallState = { bytes: 0, quietMs: 0 };
  let lastPct = -1;
  const stalled = new Promise<never>((_, reject) => {
    ticker = setInterval(() => {
      const b = bytes();
      state = stallTick(state, b, TICK_MS, deps.hidden());
      if (state.quietMs >= STALL_MS) {
        reject(new Error(`8th Wall download stalled at ${downloadPercent(b, total)}% (nothing for ${STALL_MS / 1000}s)`));
        return;
      }
      if (deps.now() - t0 < SLOW_AFTER_MS) return;
      const pct = downloadPercent(b, total);
      if (pct !== lastPct) { lastPct = pct; onPercent(pct); }
    }, TICK_MS);
  });
  const all = Promise.all(names.map(one));
  all.catch(() => {}); // it may still reject after a stall has already settled the race
  try {
    await Promise.race([all, stalled]);
  } catch (e) {
    over = true;
    // Nothing of this engine is wanted any more: leave the whole link to the backup.
    for (const l of current.values()) l.abort();
    throw e;
  } finally {
    clearInterval(ticker);
  }
  // Each file came back whole and real: 8th Wall's own network HEAD check can be skipped.
  markXr8FilesVerified(base);
  return { ms: deps.now() - t0, retried };
}

/** null outside a browser (node tests): 8th Wall's own loader then decides, as before. */
export function browserDownloadDeps(): DownloadDeps | null {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof fetch !== 'function' || typeof AbortController === 'undefined') return null;
  return {
    load: (url) => loadEngineFile(url),
    now: () => performance.now(),
    hidden: () => document.hidden,
  };
}

/** Tests only. */
export function _resetEngineFiles(): void {
  loads.clear();
}
