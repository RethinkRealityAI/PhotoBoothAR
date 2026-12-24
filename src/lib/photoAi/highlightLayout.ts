/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Where each highlight goes: the best shot leads, the rest follow in rows, and
 * every photo keeps its own proportions (nothing is cropped to a tile, nothing
 * is stretched). Rows are filled edge to edge by choosing how many photos share
 * a row, never by changing a photo's shape. Pure numbers in, boxes out.
 *
 * Wide: the lead stands on the left and two or three rows fill the space beside
 * it, ending on the same line. Narrow (a phone): the lead has the width to
 * itself. Below that, rows alternate between bigger and smaller photos, so a
 * booth's all-portrait album still has a rhythm.
 */

export interface Box { x: number; y: number; w: number; h: number }
export interface HighlightLayout { boxes: Box[]; height: number }

/** Below this the lead takes the full width. */
export const NARROW = 560;

/** width / height. An unreadable size counts as a booth photo (9:16); a panorama is trimmed, not a hairline. */
function shape(a: number): number {
  return Number.isFinite(a) && a > 0 ? Math.min(2.4, Math.max(0.42, a)) : 9 / 16;
}

const sum = (list: readonly number[]) => list.reduce((s, v) => s + v, 0);

/** One full-width row of photos at one height. */
function row(shapes: readonly number[], x: number, y: number, h: number, gap: number): Box[] {
  let at = x;
  return shapes.map((a) => {
    const box = { x: at, y, w: a * h, h };
    at += a * h + gap;
    return box;
  });
}

/**
 * Split photos into full rows whose heights stay close to `targets` (used in
 * turn, row by row). Tries every split, so there is never one lonely photo
 * blown up at the end because the rows before it were filled greedily. No photo
 * grows past `maxArea`; a row too short of photos to fill the width sits in the
 * middle at a sensible height.
 */
export function photoRows(
  aspects: readonly number[], width: number, gap: number, targets: readonly number[], maxArea = Infinity,
): HighlightLayout {
  const shapes = aspects.map(shape);
  const n = shapes.length;
  if (n === 0 || width <= 0) return { boxes: [], height: 0 };
  const T = targets.length;
  const full = (from: number, to: number) => (width - gap * (to - from - 1)) / sum(shapes.slice(from, to));
  const drawn = (from: number, to: number, t: number) =>
    Math.min(full(from, to), targets[t] * 1.7, Math.sqrt(maxArea / Math.max(...shapes.slice(from, to))));
  // best[i][t]: cheapest way to place photos i.. when the next row aims for targets[t].
  const best: { cost: number; to: number }[][] = Array.from({ length: n + 1 }, () => Array.from({ length: T }, () => ({ cost: 0, to: n })));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let t = 0; t < T; t += 1) {
      let pick = { cost: Infinity, to: n };
      for (let to = i + 1; to <= n; to += 1) {
        if (full(i, to) <= 0) break;
        const h = drawn(i, to, t);
        // Off the size aimed for, plus the width it would leave empty.
        const cost = Math.log(h / targets[t]) ** 2 + Math.log(full(i, to) / h) ** 2 + best[to][(t + 1) % T].cost;
        if (cost < pick.cost) pick = { cost, to };
      }
      best[i][t] = pick;
    }
  }
  const boxes: Box[] = [];
  let y = 0;
  for (let i = 0, t = 0; i < n; t = (t + 1) % T) {
    const to = best[i][t].to;
    const h = drawn(i, to, t);
    const used = h * sum(shapes.slice(i, to)) + gap * (to - i - 1);
    boxes.push(...row(shapes.slice(i, to), Math.max(0, (width - used) / 2), y, h, gap));
    y += h + gap;
    i = to;
  }
  return { boxes, height: y - gap };
}

/** How the photos beside the lead may be split into rows. */
const BESIDE: readonly (readonly number[])[] = [
  [1], [2], [3], [4],
  [1, 1], [1, 2], [2, 1], [2, 2], [2, 3], [3, 2], [3, 3], [3, 4], [4, 3], [4, 4],
  [2, 2, 2], [2, 3, 2], [3, 2, 3], [3, 3, 3],
];

/**
 * The lead and the rows beside it. The lead is `a` wide per unit of height H and
 * the rows beside it share what is left, so "both sides end on the same line"
 * is one linear equation in H.
 */
function leadAndSide(shapes: readonly number[], width: number, gap: number): HighlightLayout & { used: number } | null {
  const a = shapes[0];
  const target = Math.min(620, width * 0.72);
  let pick: { cost: number; H: number; split: readonly number[] } | null = null;
  for (const split of BESIDE) {
    const count = sum(split);
    if (count > shapes.length - 1) continue;
    let from = 1;
    let fixed = gap * (split.length - 1);
    let perH = 1;
    const sides: number[][] = [];
    for (const n of split) {
      const s = shapes.slice(from, from + n);
      fixed += (width - gap - gap * (n - 1)) / sum(s);
      perH += a / sum(s);
      sides.push(s);
      from += n;
    }
    const H = fixed / perH;
    const heights = sides.map((s) => (width - gap - a * H - gap * (s.length - 1)) / sum(s));
    if (heights.some((h) => h <= 0)) continue;
    // The lead must look like the lead: clearly bigger than anything beside it.
    const biggest = Math.max(...sides.map((s, i) => Math.max(...s) * heights[i] ** 2));
    const leads = (a * H * H) / biggest;
    if (leads <= 1.05) continue;
    const left = shapes.length - 1 - count;
    const cost = Math.log(H / target) ** 2
      + (leads < 2 ? 2 - leads : 0)
      + (left > 0 && left < 4 ? 0.25 : 0)
      + (split.length > 1 && split[0] === split[1] ? 0.03 : 0);
    if (pick === null || cost < pick.cost) pick = { cost, H, split };
  }
  if (pick === null) return null;
  const { H, split } = pick;
  const boxes: Box[] = [{ x: 0, y: 0, w: a * H, h: H }];
  const x = a * H + gap;
  let y = 0;
  let from = 1;
  for (const n of split) {
    const s = shapes.slice(from, from + n);
    const h = (width - x - gap * (n - 1)) / sum(s);
    boxes.push(...row(s, x, y, h, gap));
    y += h + gap;
    from += n;
  }
  return { boxes, height: H, used: from };
}

/**
 * Every highlight's place in a space `width` wide. `maxLead` (give it the
 * screen's height, a little less) keeps the lead on one screen.
 */
export function highlightLayout(aspects: readonly number[], width: number, opts: { gap: number; maxLead: number }): HighlightLayout {
  const { gap, maxLead } = opts;
  const shapes = aspects.map(shape);
  if (shapes.length === 0 || width <= 0) return { boxes: [], height: 0 };
  let top: HighlightLayout & { used: number } | null = width >= NARROW ? leadAndSide(shapes, width, gap) : null;
  if (top !== null && top.height > maxLead) {
    // Too few photos to fill the width without towering: a narrower group, centred.
    const w = width * (maxLead / top.height);
    const small = leadAndSide(shapes, w, gap);
    top = small && { ...small, boxes: small.boxes.map((b) => ({ ...b, x: b.x + (width - w) / 2 })) };
  }
  if (top === null) {
    const h = Math.min(width / shapes[0], maxLead);
    const w = h * shapes[0];
    top = { boxes: [{ x: (width - w) / 2, y: 0, w, h }], height: h, used: 1 };
  }
  const targets = width >= NARROW
    ? [Math.min(340, width * 0.44), Math.min(270, width * 0.34)]
    : [width * 0.84, width * 0.57];
  const lead = top.boxes[0];
  const rest = photoRows(shapes.slice(top.used), width, gap, targets, lead.w * lead.h * 0.9);
  const from = top.height + gap;
  return {
    boxes: [...top.boxes, ...rest.boxes.map((b) => ({ ...b, y: b.y + from }))],
    height: rest.boxes.length > 0 ? from + rest.height : top.height,
  };
}
