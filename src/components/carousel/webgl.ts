/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * WebGL support, probed once — a projector without it must fall back. Its own
 * file so asking the question does not load the 3D library it is about.
 */
let webglOk: boolean | null = null;
export function hasWebGL(): boolean {
  if (webglOk !== null) return webglOk;
  try {
    const c = document.createElement('canvas');
    webglOk = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webglOk = false;
  }
  return webglOk;
}
