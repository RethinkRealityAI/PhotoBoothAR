/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Resumable (TUS) upload to a Supabase Storage SIGNED upload slot.
 *
 * submit-post's init hands back { path, token } for one object. Small files go
 * up in one PUT (uploadToSignedUrl). A big phone video (hundreds of MB, up to
 * an event's uploadMaxMb) in one request fails on the first Wi-Fi hiccup, so
 * past RESUMABLE_MIN_BYTES the file goes up in 6 MB chunks through Storage's
 * signed TUS endpoint (`/storage/v1/upload/resumable/sign`, the same token in
 * an `x-signature` header). A dropped chunk asks the server where it got to
 * (HEAD) and carries on from there. Checked against the live project
 * 2026-12-16: create 201, PATCH 204 with Upload-Offset, object served whole.
 */

/** Supabase TUS requires every chunk but the last to be exactly 6 MB. */
export const TUS_CHUNK_BYTES = 6 * 1024 * 1024;
/** Files at or above this size use the resumable path. */
export const RESUMABLE_MIN_BYTES = 20 * 1024 * 1024;
const MAX_TRIES_PER_CHUNK = 5;

/** `https://<ref>.supabase.co` → `https://<ref>.storage.supabase.co` (Supabase's
 *  recommended host for large uploads); any other URL is used as it is. */
export function resumableEndpoint(supabaseUrl: string): string {
  const base = supabaseUrl.replace(/\/+$/, '');
  const m = /^https:\/\/([a-z0-9]+)\.supabase\.co$/i.exec(base);
  const host = m ? `https://${m[1]}.storage.supabase.co` : base;
  return `${host}/storage/v1/upload/resumable/sign`;
}

function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** TUS Upload-Metadata header: `key base64(value)` pairs joined by commas. */
export function tusMetadata(fields: Record<string, string>): string {
  return Object.entries(fields).map(([k, v]) => `${k} ${b64(v)}`).join(',');
}

/** Delay before retry `attempt` (1-based): 1 s, 2 s, 4 s, 8 s… capped at 15 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(15_000, 1000 * 2 ** Math.max(0, attempt - 1));
}

export interface ResumableUploadInput {
  supabaseUrl: string;
  anonKey: string;
  bucket: string;
  path: string;
  token: string;
  blob: Blob;
  contentType: string;
  onProgress?: (sentBytes: number, totalBytes: number) => void;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** An answer that retrying cannot change (bad token, too large, gone). */
export class ResumableUploadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumableUploadError';
  }
}

const fatal = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429;

export async function uploadResumableSigned(input: ResumableUploadInput): Promise<void> {
  const f = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const total = input.blob.size;
  const headers = {
    apikey: input.anonKey,
    'x-signature': input.token,
    'Tus-Resumable': '1.0.0',
  };

  // 1. Create the upload; the server answers with its own URL for it.
  let location: string | null = null;
  for (let attempt = 1; location === null; attempt++) {
    let status = 0;
    try {
      const res = await f(resumableEndpoint(input.supabaseUrl), {
        method: 'POST',
        headers: {
          ...headers,
          'Upload-Length': String(total),
          'Upload-Metadata': tusMetadata({
            bucketName: input.bucket,
            objectName: input.path,
            contentType: input.contentType,
            cacheControl: '3600',
          }),
        },
      });
      status = res.status;
      if (res.status === 201) location = res.headers.get('Location');
      if (res.status === 201 && !location) throw new ResumableUploadError('upload created without a location', 201);
    } catch (e) {
      if (e instanceof ResumableUploadError) throw e;
    }
    if (location === null) {
      if (status !== 0 && fatal(status)) throw new ResumableUploadError(`upload refused (${status})`, status);
      if (attempt >= MAX_TRIES_PER_CHUNK) throw new ResumableUploadError(`could not start upload (${status || 'network'})`, status);
      await sleep(retryDelayMs(attempt));
    }
  }

  // 2. Send 6 MB chunks; after a failure ask the server for its offset.
  let offset = 0;
  input.onProgress?.(0, total);
  while (offset < total) {
    let advanced = false;
    for (let attempt = 1; !advanced; attempt++) {
      let status = 0;
      try {
        const chunk = input.blob.slice(offset, Math.min(total, offset + TUS_CHUNK_BYTES));
        const res = await f(location, {
          method: 'PATCH',
          headers: {
            ...headers,
            'Upload-Offset': String(offset),
            'Content-Type': 'application/offset+octet-stream',
          },
          body: chunk,
        });
        status = res.status;
        if (res.status === 204) {
          const next = Number(res.headers.get('Upload-Offset'));
          offset = Number.isFinite(next) && next > offset ? next : offset + chunk.size;
          advanced = true;
        }
      } catch {
        // network drop: fall through to the offset check below
      }
      if (advanced) break;
      if (status !== 0 && status !== 409 && fatal(status)) {
        throw new ResumableUploadError(`chunk refused (${status})`, status);
      }
      if (attempt >= MAX_TRIES_PER_CHUNK) {
        throw new ResumableUploadError(`upload stalled at ${offset} of ${total} bytes`, status);
      }
      await sleep(retryDelayMs(attempt));
      // Where did the server get to? (A chunk can land even if its answer was lost.)
      try {
        const head = await f(location, { method: 'HEAD', headers });
        const at = Number(head.headers.get('Upload-Offset'));
        if (head.ok && Number.isFinite(at) && at >= 0) {
          if (at !== offset) advanced = at > offset;
          offset = at;
        }
      } catch {
        // keep the offset we have and try the chunk again
      }
    }
    input.onProgress?.(offset, total);
  }
}
