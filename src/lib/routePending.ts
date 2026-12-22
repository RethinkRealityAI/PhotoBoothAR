/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Your tap worked": while the next page's code downloads, the router keeps
 * the OLD page on screen (a React transition) and says nothing. On venue Wi-Fi
 * that is seconds of a tab that looks dead, and guests tap it again and again.
 *
 * There is no router event for it, but there is a reliable sign: the address
 * bar moves the instant a link is taken, and React's own location moves only
 * when the new page is ready. While the two disagree, a page is on its way.
 */
import { create } from 'zustand';

/** Same page, however the two spell an accented or escaped slug. */
export function samePath(a: string, b: string): boolean {
  if (a === b) return true;
  const norm = (p: string) => {
    let s = p;
    try { s = decodeURI(p); } catch { /* a stray % : compare as written */ }
    return s.length > 1 ? s.replace(/\/+$/, '') : s;
  };
  return norm(a) === norm(b);
}

/** Where the guest is going, or null when the page on screen is the page asked for. */
export function pendingPath(addressBar: string, onScreen: string): string | null {
  return samePath(addressBar, onScreen) ? null : addressBar;
}

interface RoutePendingState {
  to: string | null;
  set: (to: string | null) => void;
}

export const useRoutePending = create<RoutePendingState>((set) => ({
  to: null,
  set: (to) => set((s) => (s.to === to ? s : { to })),
}));
