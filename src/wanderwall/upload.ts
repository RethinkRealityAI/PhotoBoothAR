/**
 * Putting photos and clips from the phone on the map: the rules, no I/O with
 * the server here (./uploadClient sends). Pure and tested.
 */

/** Photos and clips in one go. */
export const UPLOAD_MAX_FILES = 30;

export interface UploadRules {
  /** The event the photos are posted to: the one "Snap a photo" leads to. */
  target: string;
  maxMb: number;
  video: boolean;
}

export interface Skipped {
  /** Clips, on a plan without them. */
  clips: number;
  big: number;
  /** Not a photo or a clip, or one this browser cannot open. */
  other: number;
  /** More than UPLOAD_MAX_FILES. */
  extra: number;
}

/** Which of the picked files can go up, and why the rest cannot. */
export function sortPicks<F extends { type: string; size: number }>(files: readonly F[], rules: Pick<UploadRules, 'maxMb' | 'video'>): { ok: F[]; skipped: Skipped } {
  const ok: F[] = [];
  const skipped: Skipped = { clips: 0, big: 0, other: 0, extra: 0 };
  for (const f of files) {
    const clip = f.type.startsWith('video/');
    if (!clip && !f.type.startsWith('image/')) skipped.other += 1;
    else if (clip && !rules.video) skipped.clips += 1;
    else if (f.size > rules.maxMb * 1024 * 1024) skipped.big += 1;
    else if (ok.length >= UPLOAD_MAX_FILES) skipped.extra += 1;
    else ok.push(f);
  }
  return { ok, skipped };
}

/** One plain line about what was left out, or null. */
export function skippedLine(s: Skipped, maxMb: number): string | null {
  const parts = [
    s.clips > 0 ? `${s.clips} ${s.clips === 1 ? 'clip' : 'clips'} (this event takes photos only)` : '',
    s.big > 0 ? `${s.big} over ${maxMb} MB` : '',
    s.other > 0 ? `${s.other} that would not open` : '',
    s.extra > 0 ? `${s.extra} more (${UPLOAD_MAX_FILES} at a time)` : '',
  ].filter(Boolean);
  return parts.length === 0 ? null : `Left out: ${parts.join(', ')}.`;
}

/** Generous on purpose: giving up on an upload that still lands would post it twice. */
export function uploadTimeout(bytes: number): number {
  return Math.min(60_000 + Math.ceil(bytes / 100_000) * 1000, 30 * 60_000);
}

/* ── A clip's own location ─────────────────────────────────────────────
   Phones write where a clip was filmed into the file. The map promises that a
   guest's exact position stays on their phone, so it is blanked before the
   upload. (Photos are drawn again on a canvas, which drops all of that.) */

const MOOV_MAX = 64 * 1024 * 1024;
/** "+10.7721+106.6983/" as Android (©xyz) and Apple (location.ISO6709) write it. */
const ISO6709 = /[+-]\d{2}\.\d{2,}[+-]\d{3}\.\d{2,}(?:[+-]\d+(?:\.\d+)?)?/g;

/** Blanks every place written in a `moov` box, in place. Same length, so no offset in the file moves. */
export function blankPlaces(moov: Uint8Array): number {
  // one byte = one character, so positions in the text are positions in the bytes
  let text = '';
  for (let i = 0; i < moov.length; i += 8192) text += String.fromCharCode(...moov.subarray(i, i + 8192));
  let found = 0;
  for (const m of text.matchAll(ISO6709)) {
    found += 1;
    for (let i = m.index; i < m.index + m[0].length; i += 1) if (moov[i] >= 48 && moov[i] <= 57) moov[i] = 48;
  }
  // the 3GPP location box: coordinates in binary
  for (let at = text.indexOf('loci'); at >= 4; at = text.indexOf('loci', at + 4)) {
    const size = new DataView(moov.buffer, moov.byteOffset + at - 4, 4).getUint32(0);
    if (size < 24 || size > 1024 || at - 4 + size > moov.length) continue;
    found += 1;
    moov.set([0x66, 0x72, 0x65, 0x65], at); // 'free': players skip it
    moov.fill(0, at + 4, at - 4 + size);
  }
  return found;
}

/** The clip without the place it was filmed in. Anything that is not an MP4 or MOV comes back as it is. */
export async function withoutPlace(file: Blob): Promise<Blob> {
  let at = 0;
  while (at + 8 <= file.size) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
    if (at === 0 && type !== 'ftyp') return file;
    const short = head.getUint32(0);
    const size = short === 0 ? file.size - at : short === 1 && head.byteLength >= 16 ? Number(head.getBigUint64(8)) : short;
    if (size < 8) return file;
    if (type === 'moov' && size <= MOOV_MAX) {
      const moov = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
      if (blankPlaces(moov) === 0) return file;
      return new Blob([file.slice(0, at), moov, file.slice(at + size)], { type: file.type });
    }
    at += size;
  }
  return file;
}
