/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Face Paint on the BACKUP tracker — pure.
 *
 * Living Face Paint rides 8th Wall's live face mesh. When 8th Wall cannot start
 * on a phone (a null WebGL context, a slow venue network: every such booth falls
 * back to MediaPipe for the session) there was no mesh at all, so the paint
 * silently vanished while Props kept working on MediaPipe's pose.
 *
 * MediaPipe's FaceLandmarker already reports the same 478 points (0-467 share
 * the indices of 8th Wall's mesh and the canonical face model; 468-477 are the
 * irises). This turns one MediaPipe result into the mesh 8th Wall would have
 * handed over: 478×3 floats in the contract HEAD frame (canonical centimetres),
 * so FacePaintLayer draws it with the standard topology unchanged.
 *
 * How: the facial transformation matrix M places the canonical face in camera
 * space (cm, camera at the origin looking down −Z, 63° vertical fov over the
 * FULL frame). For each point, M·canonical gives its depth on the rigid head;
 * the landmark's image position then moves it across that depth plane, which is
 * what carries the expression (an open mouth, a smile). M⁻¹ takes the result
 * back into the head frame. Iris points have no canonical vertex: they take the
 * depth of their eye's corners.
 */

/** Points in a MediaPipe face result (with irises) and in 8th Wall's mesh. */
export const MP_MESH_POINTS = 478;
/** Points of the canonical face model (no irises). */
export const CANONICAL_POINTS = 468;
/** Vertical field of view of MediaPipe's metric face-transform projection (faceRig uses the same). */
export const MP_VERTICAL_FOV_DEG = 63;
/** Eye corners whose average depth each iris borrows (canonical / MediaPipe indices). */
const IRIS_DEPTH_FROM: Record<number, readonly [number, number]> = {
  468: [33, 133], // first iris block (468-472)
  473: [362, 263], // second iris block (473-477)
};

export interface LandmarkLike {
  x: number;
  y: number;
}

/** Inverse of a column-major affine 4×4 (rotation·scale + translation) into `out`. false if singular. */
export function invertAffine(m: ArrayLike<number>, out: Float64Array): boolean {
  const a = m[0], b = m[1], c = m[2];
  const d = m[4], e = m[5], f = m[6];
  const g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return false;
  const k = 1 / det;
  // Inverse of the 3×3 (column-major in, column-major out).
  out[0] = A * k; out[1] = -(b * i - c * h) * k; out[2] = (b * f - c * e) * k; out[3] = 0;
  out[4] = B * k; out[5] = (a * i - c * g) * k; out[6] = -(a * f - c * d) * k; out[7] = 0;
  out[8] = C * k; out[9] = -(a * h - b * g) * k; out[10] = (a * e - b * d) * k; out[11] = 0;
  const tx = m[12], ty = m[13], tz = m[14];
  out[12] = -(out[0] * tx + out[4] * ty + out[8] * tz);
  out[13] = -(out[1] * tx + out[5] * ty + out[9] * tz);
  out[14] = -(out[2] * tx + out[6] * ty + out[10] * tz);
  out[15] = 1;
  return true;
}

const _inv = new Float64Array(16);

/**
 * Fill `out` (≥ 478·3 floats) with the head-frame mesh for one MediaPipe result.
 * `aspect` = frame width / height (the normalized landmarks are relative to the
 * full frame). Returns false — `out` untouched — on any input it cannot trust
 * (too few landmarks, a singular matrix, a point at or behind the camera).
 */
export function headMeshFromLandmarks(
  out: Float32Array,
  landmarks: ArrayLike<LandmarkLike>,
  matrix: ArrayLike<number>,
  canonical: ArrayLike<number>,
  aspect: number,
  fovDeg: number = MP_VERTICAL_FOV_DEG,
): boolean {
  if (landmarks.length < MP_MESH_POINTS || matrix.length < 16 || canonical.length < CANONICAL_POINTS * 3) return false;
  if (out.length < MP_MESH_POINTS * 3 || !(aspect > 0)) return false;
  if (!invertAffine(matrix, _inv)) return false;
  const m = matrix;
  const ty = Math.tan((fovDeg * Math.PI) / 360);
  const tx = ty * aspect;
  /** Camera-space depth of canonical vertex j on the rigid head. */
  const depthOf = (j: number) => m[2] * canonical[j * 3] + m[6] * canonical[j * 3 + 1] + m[10] * canonical[j * 3 + 2] + m[14];
  // Validate every depth first, so a bad frame never half-writes `out`.
  for (let j = 0; j < CANONICAL_POINTS; j++) if (!(depthOf(j) < -1e-3)) return false;
  for (let i = 0; i < MP_MESH_POINTS; i++) {
    const lm = landmarks[i];
    if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return false;
  }
  for (let i = 0; i < MP_MESH_POINTS; i++) {
    let z: number;
    if (i < CANONICAL_POINTS) z = depthOf(i);
    else {
      const pair = IRIS_DEPTH_FROM[i < 473 ? 468 : 473];
      z = (depthOf(pair[0]) + depthOf(pair[1])) / 2;
    }
    const lm = landmarks[i];
    const x = (2 * lm.x - 1) * tx * -z;
    const y = (1 - 2 * lm.y) * ty * -z;
    const o = i * 3;
    out[o] = _inv[0] * x + _inv[4] * y + _inv[8] * z + _inv[12];
    out[o + 1] = _inv[1] * x + _inv[5] * y + _inv[9] * z + _inv[13];
    out[o + 2] = _inv[2] * x + _inv[6] * y + _inv[10] * z + _inv[14];
  }
  return true;
}
