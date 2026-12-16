import { describe, expect, it } from 'vitest';
import {
  ResumableUploadError, TUS_CHUNK_BYTES, resumableEndpoint, retryDelayMs, tusMetadata, uploadResumableSigned,
} from './resumableUpload';

/** A fake signed-TUS server holding one upload. */
function fakeServer(opts: { failPatchOnce?: boolean; landThenDrop?: boolean; createStatus?: number } = {}) {
  let offset = 0;
  let length = 0;
  const calls: string[] = [];
  let failed = false;
  const f = (async (url: string, init: RequestInit) => {
    const h = init.headers as Record<string, string>;
    calls.push(init.method!);
    if (init.method === 'POST') {
      if (opts.createStatus) return new Response(null, { status: opts.createStatus });
      length = Number(h['Upload-Length']);
      return new Response(null, { status: 201, headers: { Location: 'https://x/up/1' } });
    }
    if (init.method === 'HEAD') {
      return new Response(null, { status: 200, headers: { 'Upload-Offset': String(offset), 'Upload-Length': String(length) } });
    }
    const size = (init.body as Blob).size;
    if (Number(h['Upload-Offset']) !== offset) return new Response(null, { status: 409 });
    if (opts.failPatchOnce && !failed && offset > 0) { failed = true; throw new TypeError('network'); }
    if (opts.landThenDrop && !failed && offset > 0) { failed = true; offset += size; throw new TypeError('network'); }
    offset += size;
    return new Response(null, { status: 204, headers: { 'Upload-Offset': String(offset) } });
  }) as unknown as typeof fetch;
  return { f, calls, get offset() { return offset; } };
}

const base = (f: typeof fetch, size: number) => ({
  supabaseUrl: 'https://abc.supabase.co', anonKey: 'k', bucket: 'posts', path: 'ev/s/x.mp4', token: 't',
  blob: new Blob([new Uint8Array(size)]), contentType: 'video/mp4', fetchImpl: f, sleep: async () => {},
});

describe('resumableUpload', () => {
  it('uses the storage host for supabase.co projects', () => {
    expect(resumableEndpoint('https://abc.supabase.co/')).toBe('https://abc.storage.supabase.co/storage/v1/upload/resumable/sign');
    expect(resumableEndpoint('http://localhost:54321')).toBe('http://localhost:54321/storage/v1/upload/resumable/sign');
  });
  it('encodes TUS metadata', () => {
    expect(tusMetadata({ bucketName: 'posts', objectName: 'a/b.mp4' })).toBe('bucketName cG9zdHM=,objectName YS9iLm1wNA==');
  });
  it('backs off and caps the delay', () => {
    expect([1, 2, 3, 10].map(retryDelayMs)).toEqual([1000, 2000, 4000, 15000]);
  });
  it('sends the file in 6 MB chunks', async () => {
    const s = fakeServer();
    const size = TUS_CHUNK_BYTES * 2 + 123;
    const seen: number[] = [];
    await uploadResumableSigned({ ...base(s.f, size), onProgress: (n) => seen.push(n) });
    expect(s.offset).toBe(size);
    expect(s.calls).toEqual(['POST', 'PATCH', 'PATCH', 'PATCH']);
    expect(seen.at(-1)).toBe(size);
  });
  it('retries a dropped chunk from the server offset', async () => {
    const s = fakeServer({ failPatchOnce: true });
    const size = TUS_CHUNK_BYTES * 2;
    await uploadResumableSigned(base(s.f, size));
    expect(s.offset).toBe(size);
    expect(s.calls).toContain('HEAD');
  });
  it('does not resend a chunk that landed before the answer was lost', async () => {
    const s = fakeServer({ landThenDrop: true });
    const size = TUS_CHUNK_BYTES * 3;
    await uploadResumableSigned(base(s.f, size));
    expect(s.offset).toBe(size);
    expect(s.calls.filter((c) => c === 'PATCH')).toHaveLength(3);
  });
  it('stops at once on a refusal that retrying cannot fix', async () => {
    const s = fakeServer({ createStatus: 413 });
    await expect(uploadResumableSigned(base(s.f, 10))).rejects.toBeInstanceOf(ResumableUploadError);
    expect(s.calls).toEqual(['POST']);
  });
});
