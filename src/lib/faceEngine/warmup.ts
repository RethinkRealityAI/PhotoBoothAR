/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Warm the 8th Wall face engine while a guest reads the event's welcome page,
 * so the booth finds it already on the device.
 *
 * Why: at a live event (ForeverWeDO, Dec 2026) venue Wi-Fi made the booth's
 * own download of the engine lose its race against the clock: Android
 * "xr.js load timed out after 10000 ms" then the MediaPipe backup also timed
 * out (no AR at all), and iPhones failed the engine's JS chunk ("Importing a
 * module script failed") and fell back. The welcome page is where guests
 * land from the QR code and spend a few seconds before tapping into the
 * booth: downloading there moves the wait off the clock.
 *
 * The files go through the service worker's vendor cache (cache-first for
 * /xr8/, see src/lib/pwa/cachePolicy.ts) and the HTTP cache, so the booth's
 * own <script> / fetches are answered from the device. The engine chunk is
 * warmed with the same dynamic import the booth uses (faceEngine/index.ts),
 * so it is the same module record. MediaPipe (the fallback) is NOT warmed: it
 * would double the download for the few guests who need it.
 *
 * Pure policy + an injectable runner: vitest pins both without a browser.
 */
import { XR8_BASE_URL, XR8_REQUIRED_FILES, markXr8FilesVerified } from './xr8Session';

/** What the face pipeline loads, in the order it needs them. The ear model is
 *  included because the engine runs with ears on (xr8Engine XR8_ENABLE_EARS,
 *  pinned by warmup.test.ts). */
export const XR8_WARM_FILES: readonly string[] = [...XR8_REQUIRED_FILES, 'resources/face-ear-model.tflite'];

/** Let the welcome page's own art and photos load first. */
export const WARM_START_DELAY_MS = 1500;

export interface WarmFacts {
  /** A coded single-event build or a coded event: they never use 8th Wall. */
  legacy: boolean;
  /** navigator.connection.saveData — the guest asked for less data. */
  saveData: boolean;
  /** navigator.connection.effectiveType, when the browser reports it. */
  effectiveType: string | null;
  /** The tester's `?faceEngine=` override, if any (engineSelect). */
  override: string | null;
}

/** Should this welcome page download the engine ahead of the booth? */
export function shouldWarmFaceEngine(f: WarmFacts): boolean {
  if (f.legacy) return false;
  if (f.saveData) return false;
  if (f.effectiveType === 'slow-2g' || f.effectiveType === '2g') return false;
  if (f.override === 'mediapipe') return false; // this tab will never load 8th Wall
  return true;
}

export type WarmResult =
  | { ok: true; ms: number }
  | { ok: false; ms: number; stage: 'file' | 'chunk'; file?: string; error: string };

export interface WarmDeps {
  fetchFile(url: string): Promise<void>;
  importEngine(): Promise<unknown>;
  now(): number;
}

/**
 * Download the files one at a time (never competing with each other on a
 * thin link), then load the engine chunk. Stops at the first failure: a
 * network that just failed is not worth more of the guest's data, and the
 * booth keeps its own fallback either way. Never throws.
 */
export async function runFaceEngineWarmup(deps: WarmDeps, base: string = XR8_BASE_URL): Promise<WarmResult> {
  const t0 = deps.now();
  for (const file of XR8_WARM_FILES) {
    try {
      await deps.fetchFile(base + file);
    } catch (e) {
      return { ok: false, ms: deps.now() - t0, stage: 'file', file, error: describe(e) };
    }
  }
  // Every file came back whole and real (fetchWholeFile rejects a non-2xx or
  // an HTML fallback), so the booth may skip its network HEAD probe.
  markXr8FilesVerified(base);
  try {
    await deps.importEngine();
  } catch (e) {
    return { ok: false, ms: deps.now() - t0, stage: 'chunk', error: describe(e) };
  }
  return { ok: true, ms: deps.now() - t0 };
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** A whole response, read to the end so the HTTP cache keeps it too. A
 *  non-2xx or an HTML answer (Netlify serves index.html at 200 for a missing
 *  file) is a failure, never "warmed". */
export async function fetchWholeFile(url: string, signal?: AbortSignal): Promise<void> {
  const res = await fetch(url, { credentials: 'same-origin', signal });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  if ((res.headers.get('content-type') ?? '').includes('text/html')) throw new Error(`${url} answered HTML`);
  await res.arrayBuffer();
}

let started: Promise<WarmResult> | null = null;

/** Once per page load, however often the welcome page mounts. */
export function warmFaceEngineOnce(deps: WarmDeps): Promise<WarmResult> {
  if (started === null) started = runFaceEngineWarmup(deps);
  return started;
}

/** Tests only. */
export function _resetFaceEngineWarmup(): void {
  started = null;
}
