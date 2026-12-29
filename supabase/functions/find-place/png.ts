/**
 * find-place: turning the picture model's PNG into a clean sticker. The model
 * leaves faint haze and stray specks round a cut-out and an uneven margin; a
 * bad answer (no cut-out at all, or half a picture) must never reach the map.
 * No Deno, no network, no image library: the zip streams are the platform's
 * own. Tested from src/lib/mapStickers.test.ts.
 */

export interface Picture { width: number; height: number; /** RGBA, 8 bits each */ data: Uint8Array }

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** Below this alpha a pixel is haze, not sticker. */
const HAZE = 40;
/** Largest side the function will unpack (the model is asked for 1024). */
const MAX_SIDE = 2048;

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(through as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readPng(png: Uint8Array): Promise<Picture> {
  if (SIGNATURE.some((b, i) => png[i] !== b)) throw new Error('png_signature');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let width = 0;
  let height = 0;
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 12 <= png.length;) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(png[at + 4], png[at + 5], png[at + 6], png[at + 7]);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      // 8 bits, RGBA, not interlaced: without an alpha channel there is no cut-out
      if (png[at + 16] !== 8 || png[at + 17] !== 6 || png[at + 20] !== 0) throw new Error('png_kind');
      if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) throw new Error('png_size');
    } else if (type === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + size));
    else if (type === 'IEND') break;
    at += 12 + size;
  }
  if (width === 0 || parts.length === 0) throw new Error('png_empty');
  const packed = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) { packed.set(p, to); to += p.length; }
  const raw = await pipe(packed, new DecompressionStream('deflate'));
  const row = width * 4;
  if (raw.length < (row + 1) * height) throw new Error('png_short');
  const data = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1);
    const filter = raw[from];
    const o = y * row;
    for (let x = 0; x < row; x++) {
      const left = x >= 4 ? data[o + x - 4] : 0;
      const up = y > 0 ? data[o + x - row] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const corner = x >= 4 && y > 0 ? data[o + x - row - 4] : 0;
        const p = left + up - corner;
        const pl = Math.abs(p - left);
        const pu = Math.abs(p - up);
        const pc = Math.abs(p - corner);
        add = pl <= pu && pl <= pc ? left : pu <= pc ? up : corner;
      }
      data[o + x] = raw[from + 1 + x] + add;
    }
  }
  return { width, height, data };
}

let crcTable: Uint32Array | null = null;
function crc(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export async function writePng({ width, height, data }: Picture): Promise<Uint8Array> {
  const row = width * 4;
  const raw = new Uint8Array((row + 1) * height);
  for (let y = 0; y < height; y++) {
    const to = y * (row + 1);
    raw[to] = y > 0 ? 2 : 0; // "up": cheap, and good on painted art
    for (let x = 0; x < row; x++) raw[to + 1 + x] = data[y * row + x] - (y > 0 ? data[(y - 1) * row + x] : 0);
  }
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc(out.subarray(4, 8 + body.length)));
    return out;
  };
  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  head.set([8, 6, 0, 0, 0], 8);
  const chunks = [Uint8Array.from(SIGNATURE), chunk('IHDR', head), chunk('IDAT', await pipe(raw, new CompressionStream('deflate'))), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let to = 0;
  for (const c of chunks) { png.set(c, to); to += c.length; }
  return png;
}

/**
 * The sticker alone: haze and stray specks gone, trimmed to its outline, at
 * most `side` pixels. Throws when the picture is not one cut-out, so the
 * caller counts a failed try instead of putting it on the map.
 */
export function cleanSticker(pic: Picture, side: number): Picture {
  const { width, height, data } = pic;
  // the biggest connected shape, looked for on a quarter-size grid
  const gw = Math.ceil(width / 4);
  const gh = Math.ceil(height / 4);
  const solid = new Uint8Array(gw * gh);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] >= HAZE) solid[(y >> 2) * gw + (x >> 2)] = 1;
  const label = new Int32Array(gw * gh);
  let best = 0;
  let bestSize = 0;
  let next = 0;
  for (let start = 0; start < solid.length; start++) {
    if (solid[start] === 0 || label[start] !== 0) continue;
    next += 1;
    let size = 0;
    const todo = [start];
    label[start] = next;
    while (todo.length > 0) {
      const at = todo.pop()!;
      size += 1;
      const gx = at % gw;
      for (const to of [gx > 0 ? at - 1 : -1, gx < gw - 1 ? at + 1 : -1, at - gw, at + gw]) {
        if (to >= 0 && to < solid.length && solid[to] === 1 && label[to] === 0) { label[to] = next; todo.push(to); }
      }
    }
    if (size > bestSize) { bestSize = size; best = next; }
  }
  const share = bestSize / solid.length;
  if (share < 0.15) throw new Error('sticker_too_small');
  if (share > 0.93) throw new Error('sticker_no_cutout');

  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  const keep = (x: number, y: number) => label[(y >> 2) * gw + (x >> 2)] === best && data[(y * width + x) * 4 + 3] >= HAZE;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (keep(x, y)) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const scale = Math.min(1, side / Math.max(w, h));
  const ow = Math.max(1, Math.round(w * scale));
  const oh = Math.max(1, Math.round(h * scale));
  const out = new Uint8Array(ow * oh * 4);
  // the average of the pixels each new one covers, weighted by their alpha
  for (let oy = 0; oy < oh; oy++) for (let ox = 0; ox < ow; ox++) {
    const ax = x0 + Math.floor((ox * w) / ow);
    const bx = Math.max(ax + 1, x0 + Math.floor(((ox + 1) * w) / ow));
    const ay = y0 + Math.floor((oy * h) / oh);
    const by = Math.max(ay + 1, y0 + Math.floor(((oy + 1) * h) / oh));
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 0;
    for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) {
      if (!keep(x, y)) continue;
      const i = (y * width + x) * 4;
      const al = data[i + 3];
      r += data[i] * al;
      g += data[i + 1] * al;
      b += data[i + 2] * al;
      a += al;
    }
    if (a === 0) continue;
    const o = (oy * ow + ox) * 4;
    out[o] = Math.round(r / a);
    out[o + 1] = Math.round(g / a);
    out[o + 2] = Math.round(b / a);
    out[o + 3] = Math.round(a / ((bx - ax) * (by - ay)));
  }
  return { width: ow, height: oh, data: out };
}
