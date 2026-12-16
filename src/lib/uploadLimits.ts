/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Per-file size cap on the guest upload page (/e/:slug/upload).
 *
 * Every event gets UPLOAD_DEFAULT_MB. An event can raise it with
 * events.config.uploadMaxMb (e.g. 1024 so guests can upload long phone videos;
 * big files go up resumably, lib/resumableUpload). submit-post holds its own copy of this rule for videos (Deno cannot
 * import src/), and the `posts` bucket's file_size_limit must be at least the
 * largest uploadMaxMb any event uses, or storage refuses the file first.
 */

export const UPLOAD_DEFAULT_MB = 50;
/** Highest value an event may set; anything above is clamped to it. */
export const UPLOAD_MAX_MB = 1024;

/** A valid events.config.uploadMaxMb, or undefined (= the default). Total: never throws. */
export function normalizeUploadMaxMb(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) return undefined;
  return Math.min(UPLOAD_MAX_MB, Math.floor(v));
}

/** The cap for an event, in MB. */
export function uploadMaxMbFor(configured: number | undefined): number {
  return configured ?? UPLOAD_DEFAULT_MB;
}
