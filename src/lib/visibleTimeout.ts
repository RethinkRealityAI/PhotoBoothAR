/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * A setTimeout that only counts time the guest can see.
 *
 * Phones freeze or starve a page in the background: a guest who answers a
 * message while the booth loads comes back to find every loading deadline has
 * "passed", although nothing was allowed to load. Deadlines on loading work
 * use this instead: the clock stops when the page is hidden and carries on
 * when it returns, with at least MIN_AFTER_RETURN_MS left so work that was
 * frozen gets a moment to finish.
 *
 * Without a document (node tests) it is exactly setTimeout.
 */
export const MIN_AFTER_RETURN_MS = 3_000;

export function visibleTimeout(cb: () => void, ms: number): () => void {
  const doc = typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null;
  if (doc === null) {
    const id = setTimeout(cb, ms);
    return () => clearTimeout(id);
  }
  const clock = () => performance.now();
  let left = ms;
  let startedAt = 0;
  let id: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(id);
    id = undefined;
    doc.removeEventListener('visibilitychange', onChange);
  };
  const run = () => {
    startedAt = clock();
    id = setTimeout(() => {
      stop();
      cb();
    }, left);
  };
  const onChange = () => {
    if (doc.hidden) {
      if (id === undefined) return;
      clearTimeout(id);
      id = undefined;
      left = Math.max(0, Math.round(left - (clock() - startedAt)));
    } else if (id === undefined) {
      left = Math.max(left, Math.min(ms, MIN_AFTER_RETURN_MS));
      run();
    }
  };
  doc.addEventListener('visibilitychange', onChange);
  if (!doc.hidden) run();
  return stop;
}
