/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The AR doorway's sums (components/booth/PortalScene). PURE, unit-tested.
 */

/** The opening, in metres: an arch standing on the floor. */
export const DOOR_HALF_W = 0.58;
export const DOOR_H = 2.2;

/** Closer to the doorway than this (m) the guest is already going through. */
export const PORTAL_NEAR = 0.1;
/** Further than this they have left it, on whichever side they are. */
export const PORTAL_FAR = 0.17;

export interface PortalPass {
  /** The guest is in the place behind the doorway: it surrounds them. */
  inside: boolean;
  /** In the doorway itself right now, and what was true when they stepped in. */
  through: { side: 1 | -1; inside: boolean } | null;
}

export const PORTAL_START: PortalPass = { inside: false, through: null };

const sideOf = (z: number): 1 | -1 => (z >= 0 ? 1 : -1);

/** Is (x, y) in the opening? A little wider than the eye sees: a phone is held beside the body. */
export function inOpening(x: number, y: number): boolean {
  return Math.abs(x) < DOOR_HALF_W + 0.06 && y < DOOR_H && y > -0.5;
}

/**
 * One step of walking through. (x, y, z) is the phone in the doorway's own
 * space (the opening is the plane z = 0). The change happens just BEFORE the
 * plane, so the opening never slices the picture, and is taken back when the
 * guest only looked in and stepped away. Walking around the arch changes
 * nothing.
 */
export function portalStep(s: PortalPass, x: number, y: number, z: number, prevZ: number): PortalPass {
  if (s.through !== null) {
    if (Math.abs(z) <= PORTAL_FAR) return s;
    const crossed = sideOf(z) !== s.through.side;
    return { inside: crossed ? !s.through.inside : s.through.inside, through: null };
  }
  if (!inOpening(x, y)) return s;
  // One big step can jump over the whole doorway between two pictures.
  if (Math.abs(z) > PORTAL_NEAR) return sideOf(z) !== sideOf(prevZ) && Math.abs(z - prevZ) < 1 ? { inside: !s.inside, through: null } : s;
  return { inside: !s.inside, through: { side: sideOf(prevZ === 0 ? z : prevZ), inside: s.inside } };
}

/**
 * The part of the horizon a picture covers when it is not a full turn: it is
 * repeated, mirrored, so the span is nudged to fit a whole number of pairs and
 * the picture meets itself with no seam behind the guest.
 */
export function wrapSpan(span: number): number {
  if (span >= 359) return 360;
  return 360 / (2 * Math.max(1, Math.round(360 / (2 * span))));
}
