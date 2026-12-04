/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Download the BACKUP face engine (MediaPipe) in the booth while 8th Wall is
 * still loading slowly, so a fallback does not start from zero.
 *
 * Why (issue #176, ForeverWeDO, Dec 2026): the engines loaded one after the
 * other. MediaPipe was only requested once 8th Wall had failed (12 s), and on
 * venue Wi-Fi its own download then timed out too (15 s): no AR at all after
 * ~27 s. The welcome-page warm-up (warmup.ts) could not help: 21 of 22 guests
 * opened /booth directly.
 *
 * Only the BYTES are fetched (into the service worker's vendor cache and the
 * HTTP cache), never the wasm compile or the landmarker: no CPU or memory
 * cost beside 8th Wall. It starts only when 8th Wall is still not ready after
 * BACKUP_PREFETCH_AFTER_MS, so a phone on good Wi-Fi never downloads it, and
 * it is aborted the moment 8th Wall comes up. If 8th Wall fails instead, the
 * MediaPipe boot waits for this download rather than racing it (index.ts
 * startMp), so the same file is never fetched twice at once.
 *
 * Pure policy + an injectable runner: vitest pins both without a browser.
 */
import type { FaceTrackingMode } from './types';
import { modeNeedsMediapipe, modeNeedsXr8 } from './engineSelect';
import { LOCAL_MODEL_URL, visionFileset } from '../faceTracking';
import { fetchWholeFile } from './warmup';

/** 8th Wall usually starts in 1-3 s on a phone (it has 12 s, XR8_INIT_TIMEOUT_MS):
 *  still loading at 6 s means a slow link worth hedging. */
export const BACKUP_PREFETCH_AFTER_MS = 6_000;

export interface BackupFacts {
  /** A real browser page (never in node tests or prerender). */
  browser: boolean;
  /** A frozen build or a coded event: MediaPipe only, nothing to hedge. */
  legacy: boolean;
  /** The surface's requested mode. */
  mode: FaceTrackingMode;
  /** navigator.connection.saveData — the guest asked for less data. */
  saveData: boolean;
  /** navigator.connection.effectiveType, when the browser reports it. */
  effectiveType: string | null;
}

/** Should this booth arm the backup download? */
export function shouldPrefetchBackup(f: BackupFacts): boolean {
  if (!f.browser || f.legacy) return false;
  // 'hybrid' starts MediaPipe anyway; 'mediapipe' never loads 8th Wall.
  if (!modeNeedsXr8(f.mode) || modeNeedsMediapipe(f.mode)) return false;
  if (f.saveData) return false;
  if (f.effectiveType === 'slow-2g' || f.effectiveType === '2g') return false;
  return true;
}

export type BackupPrefetchResult =
  | { ok: true; ms: number; files: number }
  | { ok: false; ms: number; stage: 'paths' | 'file' | 'aborted'; file?: string; error: string };

export interface BackupDeps {
  /** The files MediaPipe's boot will ask for, in the order it asks. */
  filePaths(): Promise<readonly string[]>;
  fetchFile(url: string, signal: AbortSignal): Promise<void>;
  now(): number;
}

/**
 * One file at a time (never competing with each other on a thin link). Stops
 * at the first failure or abort. Never throws.
 */
export async function runBackupPrefetch(deps: BackupDeps, signal: AbortSignal): Promise<BackupPrefetchResult> {
  const t0 = deps.now();
  const aborted = (): BackupPrefetchResult => ({ ok: false, ms: deps.now() - t0, stage: 'aborted', error: 'aborted' });
  if (signal.aborted) return aborted();
  let files: readonly string[];
  try {
    files = await deps.filePaths();
  } catch (e) {
    return { ok: false, ms: deps.now() - t0, stage: 'paths', error: describe(e) };
  }
  for (const file of files) {
    if (signal.aborted) return aborted();
    try {
      await deps.fetchFile(file, signal);
    } catch (e) {
      if (signal.aborted) return aborted();
      return { ok: false, ms: deps.now() - t0, stage: 'file', file, error: describe(e) };
    }
  }
  return { ok: true, ms: deps.now() - t0, files: files.length };
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * The real files: the wasm pair FilesetResolver picks for THIS browser (it
 * only works out paths, it downloads nothing) and the vendored model. The
 * remote model fallback is not prefetched: a build without the vendored copy
 * fails fetchWholeFile's HTML check and the result says so.
 */
export function browserBackupDeps(): BackupDeps {
  return {
    filePaths: async () => {
      const fs = await visionFileset();
      return [fs.wasmLoaderPath, fs.wasmBinaryPath, LOCAL_MODEL_URL];
    },
    fetchFile: (url, signal) => fetchWholeFile(url, signal),
    now: () => performance.now(),
  };
}
