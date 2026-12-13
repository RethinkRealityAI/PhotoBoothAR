/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Getting a photo off a shared booth phone and onto the guest's own.
 *
 * At ForeverWeDO 160 of 178 posts came from ONE staffed phone, so almost
 * every guest walked away without their photo: Download saved it to the
 * staff phone, and the album email box takes one address per device. The Sent
 * screen now shows a QR that opens `/e/<slug>/me?post=<id>` on the guest's
 * phone: My photos fetches that one public post, keeps it on their phone and
 * offers the album email there, under their own device's session.
 *
 * Pure: the page and the Sent screen read these rules; nothing here touches
 * the network.
 */
import { POST_PARAM } from './wallFindYours';

/** The hand-off page for one post (absolute, for a QR code). */
export function handoffUrl(origin: string, basePath: string, postId: string): string {
  return `${origin}${basePath}/me?${POST_PARAM}=${encodeURIComponent(postId)}`;
}

/**
 * Posts sent from this phone, for this event, before it counts as a shared
 * booth phone (a staffed booth, or friends passing one phone round). One
 * guest rarely sends this many; a booth phone passes it within the hour.
 */
export const SHARED_DEVICE_POSTS = 6;

export function isSharedBoothDevice(postsFromThisDevice: number): boolean {
  return Number.isFinite(postsFromThisDevice) && postsFromThisDevice >= SHARED_DEVICE_POSTS;
}

export type SentBlock = 'keep' | 'optin' | 'handoff' | 'wall' | 'more';

/**
 * The order of the Sent screen's blocks (platform).
 *
 *   own phone:    keep, album email, wall, take another. No hand-off QR:
 *                 the photo is already on this guest's phone, and Share
 *                 reaches a friend faster than a QR (Dapo, 2026-12-12:
 *                 fewer buttons and options on this screen).
 *   shared phone: hand-off QR first (the guest standing there needs it now;
 *                 Download would land on the booth phone, not theirs), then
 *                 keep, wall and take another. No album email box: it holds
 *                 ONE address per device, so the next guest's address would be
 *                 refused as "already saved". The QR page offers it instead,
 *                 on the guest's own phone. Keep stays, because one keen guest
 *                 on their own phone can pass the threshold too.
 */
export function sentScreenBlocks(opts: { shared: boolean; canOptIn: boolean; hasPost: boolean }): SentBlock[] {
  const handoff = opts.hasPost;
  if (opts.shared) {
    return [...(handoff ? ['handoff' as const] : []), 'keep', 'wall', 'more'];
  }
  return [
    'keep',
    ...(opts.canOptIn ? ['optin' as const] : []),
    'wall',
    'more',
  ];
}
