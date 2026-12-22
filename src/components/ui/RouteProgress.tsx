/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The slim beam across the top while the next page is on its way, on every
 * page of the platform (lib/routePending says why). It waits a moment before
 * it shows, so a page that is already on the device opens with no flash of it.
 * Also starts a link's code on touch-down (lib/routePrefetch).
 *
 * Mounted once, inside the router, platform builds only.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { pendingPath, useRoutePending } from '../../lib/routePending';
import { preloadPath } from '../../lib/routePrefetch';

/** A navigation that never lands (a dead chunk shows its own error) stops claiming to. */
const GIVE_UP_MS = 25_000;

function linkUnder(target: EventTarget | null): HTMLAnchorElement | null {
  const a = target instanceof Element ? target.closest('a[href]') : null;
  if (!(a instanceof HTMLAnchorElement) || a.origin !== window.location.origin) return null;
  return a.target === '' || a.target === '_self' ? a : null;
}

export default function RouteProgress() {
  const { pathname } = useLocation();
  const onScreen = useRef(pathname);
  const to = useRoutePending((s) => s.to);
  const setTo = useRoutePending((s) => s.set);

  // The new page is on screen: React only commits its location with it.
  useLayoutEffect(() => {
    onScreen.current = pathname;
    setTo(pendingPath(window.location.pathname, pathname));
  }, [pathname, setTo]);

  useEffect(() => {
    // After the page's own handlers, which is where the address bar moves.
    const check = () => { setTimeout(() => setTo(pendingPath(window.location.pathname, onScreen.current)), 0); };
    const press = (e: Event) => {
      const a = linkUnder(e.target);
      if (a !== null && a.pathname !== onScreen.current) preloadPath(a.pathname);
    };
    window.addEventListener('click', check);
    window.addEventListener('popstate', check);
    window.addEventListener('pointerdown', press, { passive: true });
    return () => {
      window.removeEventListener('click', check);
      window.removeEventListener('popstate', check);
      window.removeEventListener('pointerdown', press);
    };
  }, [setTo]);

  useEffect(() => {
    if (to === null) return;
    const t = setTimeout(() => setTo(null), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [to, setTo]);

  return to === null ? null : (
    <div className="route-beam" role="status" aria-label="Opening the page"><span aria-hidden /></div>
  );
}
