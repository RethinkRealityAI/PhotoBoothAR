/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Beamy beside quick create. The cut-out still (17 KB) paints at once; on a
 * desktop with WebGL (and no Save-Data) the 3D rig (components/beamy/
 * BeamyActor, the same one that greets on sign-in) fades in over it once the
 * page is idle and plays `clip` each time `beat` changes. Phones keep the
 * still: the 3.5 MB model is not worth a host's mobile data here.
 *
 * Decorative: aria-hidden. A missing WebGL context or a failed chunk only
 * leaves the still in place.
 */
import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { canUseWebgl } from '../../wall/wallHooks';
import type { GreeterClip } from '../../../lib/authBeamy';
import LivelyBeamy from '../../magic/LivelyBeamy';

/** The cut-out still (public/mascot, 17 KB). */
const beamyStill = '/mascot/beamy-greet.webp';
const BeamyActor = lazy(() => import('../../beamy/BeamyActor'));

class Quiet extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** True once the page is idle on a desktop that can run the rig. */
function useActorAllowed(enabled: boolean): boolean {
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData === true || !canUseWebgl()) return;
    if (typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 1024px)').matches) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => setGo(true), { timeout: 1200 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(() => setGo(true), 400);
    return () => window.clearTimeout(t);
  }, [enabled]);
  return go;
}

export default function BeamyBuddy({ clip = 'Wave', beat = 0, live3d = true, waddle = false, className = '' }: {
  clip?: GreeterClip;
  beat?: number;
  /** Allow the 3D rig (desktop only either way). */
  live3d?: boolean;
  /** Rock as if walking: for a caller that paces him (an `mg-pace` ancestor). */
  waddle?: boolean;
  className?: string;
}) {
  const allowed = useActorAllowed(live3d);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const onError = useCallback(() => { setFailed(true); setReady(false); }, []);
  return (
    <div className={`relative aspect-[360/330] ${className}`} aria-hidden>
      {/* His themed idle antics wrap the still and the rig alike. */}
      <LivelyBeamy fill waddle={waddle} glow={<div className="qc-beamy-glow" />}>
      <img
        src={beamyStill}
        alt=""
        width={360}
        height={330}
        decoding="async"
        className="qc-beamy absolute inset-0 h-full w-full object-contain drop-shadow-[0_18px_26px_rgba(10,8,40,0.5)] transition-opacity duration-500"
        style={{ opacity: ready ? 0 : 1 }}
      />
      {allowed && !failed && (
        <Quiet onError={onError}>
          <Suspense fallback={null}>
            <div className="absolute -inset-[18%] transition-opacity duration-700" style={{ opacity: ready ? 1 : 0 }}>
              <BeamyActor clip={clip} beat={beat} onReady={() => setReady(true)} onError={onError} />
            </div>
          </Suspense>
        </Quiet>
      )}
      </LivelyBeamy>
    </div>
  );
}
