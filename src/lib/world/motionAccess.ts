/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

type IOSPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Ask for motion access (iPhone). MUST be the first, synchronous thing in a tap. */
export function askMotionAccess(): void {
  const DOE = (typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : undefined) as unknown as IOSPermission | undefined;
  const DME = (typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : undefined) as unknown as IOSPermission | undefined;
  try { DOE?.requestPermission?.().catch(() => {}); } catch { /* not iOS */ }
  try { DME?.requestPermission?.().catch(() => {}); } catch { /* not iOS */ }
}
