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

/* ── Per-browser backup plan ─────────────────────────────────────────────────
 * Production booths, 30 days (PostHog, Dec 2026): 8th Wall fell back to
 * MediaPipe in 16 of 23 Chrome Android sessions, against 8/58 iOS Safari,
 * 3/48 Samsung Internet and 1/7 Chrome iOS. Where 8th Wall usually fails, a
 * backup that starts only after it failed (or bytes-only at 6 s) still leaves
 * the guest without AR for 12 s + MediaPipe's own boot. There the backup is a
 * WARM STANDBY: MediaPipe's landmarker (CPU delegate) is built from t≈0 beside
 * 8th Wall but never polled, so 8th Wall keeps the pose when it comes up and a
 * fallback is instant. Elsewhere the bytes-only hedge at 6 s stays.
 */

/** Browser classes, from telemetryCore.deviceFacts (the same buckets PostHog reports). */
export type UaClass = 'chrome-android' | 'samsung' | 'android-other' | 'ios-safari' | 'ios-other' | 'desktop';

/** Coarse class of a booth's browser. Android webviews / in-app browsers report Chrome and stay in 'chrome-android'. */
export function uaClassOf(d: { os: string; browser: string }): UaClass {
  if (d.os === 'iOS') return d.browser === 'Safari' ? 'ios-safari' : 'ios-other';
  if (d.os === 'Android') {
    if (d.browser === 'Samsung') return 'samsung';
    return d.browser === 'Chrome' ? 'chrome-android' : 'android-other';
  }
  return 'desktop';
}

export interface BackupStart {
  /** 'standby' = build the MediaPipe landmarker (not polled); 'bytes' = download its files only. */
  kind: 'standby' | 'bytes';
  /** After 8th Wall starts loading. */
  afterMs: number;
}

/** When each browser class starts the backup. Change ONE row to move a class. */
export const BACKUP_START_BY_UA: Readonly<Record<UaClass, BackupStart>> = {
  'chrome-android': { kind: 'standby', afterMs: 0 },
  samsung: { kind: 'bytes', afterMs: BACKUP_PREFETCH_AFTER_MS },
  'android-other': { kind: 'bytes', afterMs: BACKUP_PREFETCH_AFTER_MS },
  'ios-safari': { kind: 'bytes', afterMs: BACKUP_PREFETCH_AFTER_MS },
  'ios-other': { kind: 'bytes', afterMs: BACKUP_PREFETCH_AFTER_MS },
  desktop: { kind: 'bytes', afterMs: BACKUP_PREFETCH_AFTER_MS },
};

/** The backup this booth arms, or null (same Save-Data / 2G / legacy / mode rules as shouldPrefetchBackup). */
export function backupPlanFor(f: BackupFacts & { uaClass: UaClass }): BackupStart | null {
  return shouldPrefetchBackup(f) ? BACKUP_START_BY_UA[f.uaClass] : null;
}

/**
 * MediaPipe's init deadline counts from when its loading BEGAN (issue #176):
 * a bytes-only backup that started at 6 s has already spent part of the
 * budget by the time 8th Wall fails at 12 s, so the boot gets what is left,
 * never a fresh full budget (that serial 12 s + 15 s is the ~27 s with no AR).
 * `minMs` keeps a last chance for the boot itself, which reads cached bytes.
 */
export function mpInitBudgetMs(totalMs: number, now: number, loadStartedAt: number | null, minMs: number): number {
  if (loadStartedAt === null || !Number.isFinite(loadStartedAt) || !Number.isFinite(now)) return totalMs;
  const left = totalMs - Math.max(0, now - loadStartedAt);
  return Math.min(totalMs, Math.max(minMs, left));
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
