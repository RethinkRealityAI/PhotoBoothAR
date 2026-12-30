import { describe, expect, it } from 'vitest';
import { blankPlaces, skippedLine, sortPicks, UPLOAD_MAX_FILES, uploadTimeout, withoutPlace } from './upload';

const f = (type: string, mb = 1) => ({ type, size: mb * 1024 * 1024 });
const box = (type: string, body: number[] | Uint8Array): number[] => {
  const n = body.length + 8;
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...[...type].map((c) => c.charCodeAt(0)), ...body];
};
const chars = (s: string) => [...s].map((c) => c.charCodeAt(0));
const text = (b: Uint8Array) => String.fromCharCode(...b);

describe('sortPicks', () => {
  it('keeps photos and clips, and counts why the rest stay behind', () => {
    const { ok, skipped } = sortPicks([f('image/jpeg'), f('video/mp4', 20), f('video/mp4', 80), f('application/pdf'), f('')], { maxMb: 50, video: true });
    expect(ok.map((x) => x.type)).toEqual(['image/jpeg', 'video/mp4']);
    expect(skipped).toEqual({ clips: 0, big: 1, other: 2, extra: 0 });
    expect(skippedLine(skipped, 50)).toBe('Left out: 1 over 50 MB, 2 that would not open.');
  });
  it('leaves clips out where the event takes photos only', () => {
    const { ok, skipped } = sortPicks([f('video/mp4'), f('image/png')], { maxMb: 50, video: false });
    expect(ok).toHaveLength(1);
    expect(skippedLine(skipped, 50)).toBe('Left out: 1 clip (this event takes photos only).');
  });
  it('takes only so many at once, and says nothing when all fit', () => {
    const { ok, skipped } = sortPicks(Array.from({ length: UPLOAD_MAX_FILES + 4 }, () => f('image/jpeg')), { maxMb: 50, video: true });
    expect(ok).toHaveLength(UPLOAD_MAX_FILES);
    expect(skipped.extra).toBe(4);
    expect(skippedLine({ clips: 0, big: 0, other: 0, extra: 0 }, 50)).toBeNull();
  });
});

describe('uploadTimeout', () => {
  it('grows with the file and stops at half an hour', () => {
    expect(uploadTimeout(0)).toBe(60_000);
    expect(uploadTimeout(50 * 1024 * 1024)).toBeGreaterThan(500_000);
    expect(uploadTimeout(1024 ** 3)).toBe(1_800_000);
  });
});

describe('withoutPlace', () => {
  const ftyp = box('ftyp', chars('isom0000'));
  const mdat = box('mdat', chars('picture +10.7721+106.6983/ data'));
  const read = async (b: Blob) => text(new Uint8Array(await b.arrayBuffer()));

  it('blanks the place an Android phone wrote, and nothing else', async () => {
    const xyz = box('\u00a9xyz', [0, 18, 0x15, 0xc7, ...chars('+10.7721+106.6983/')]);
    const clip = new Blob([new Uint8Array([...ftyp, ...mdat, ...box('moov', [...box('mvhd', [1, 2, 3]), ...box('udta', xyz)])])], { type: 'video/mp4' });
    const out = await withoutPlace(clip);
    expect(out.size).toBe(clip.size);
    expect(out.type).toBe('video/mp4');
    const [before, after] = [await read(clip), await read(out)];
    expect(after.slice(after.indexOf('moov'))).toContain('+00.0000+000.0000/');
    // the picture data is left alone, whatever it looks like
    expect(after.slice(0, after.indexOf('moov'))).toBe(before.slice(0, before.indexOf('moov')));
  });
  it('blanks the place an iPhone wrote, with its height', async () => {
    const clip = new Blob([new Uint8Array([...ftyp, ...box('moov', chars('com.apple.quicktime.location.ISO6709....+37.3318-122.0312+010.512/')), ...mdat])]);
    const after = await read(await withoutPlace(clip));
    expect(after).toContain('+00.0000-000.0000+000.000/');
    expect(after).not.toContain('37.3318');
  });
  it('empties a 3GPP location box', () => {
    const moov = new Uint8Array(box('moov', box('loci', [0, 0, 0, 0, 9, 9, 9, 9, 7, 7, 7, 7, 5, 5, 5, 5])));
    expect(blankPlaces(moov)).toBe(1);
    expect(text(moov)).toContain('free');
    expect([...moov.slice(16)].every((b) => b === 0)).toBe(true);
  });
  it('hands back the very same file when there is nothing to blank', async () => {
    const plain = new Blob([new Uint8Array([...ftyp, ...box('moov', box('mvhd', [1, 2, 3])), ...mdat])]);
    expect(await withoutPlace(plain)).toBe(plain);
    const webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 1, 2, 3, 4])]);
    expect(await withoutPlace(webm)).toBe(webm);
    const broken = new Blob([new Uint8Array([...ftyp, 0, 0, 0, 2, ...chars('junk')])]);
    expect(await withoutPlace(broken)).toBe(broken);
  });
});
