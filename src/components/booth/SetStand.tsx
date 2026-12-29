/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * An AR set standing in the room (lib/world/arSet.ts): several animated pieces
 * around the guest, who stands in the middle. WorldStage puts it on its spot;
 * this plays it.
 *
 *   placing   it stands finished, so its size and turn can be judged
 *   placed    it builds itself, piece by piece
 *   replay    a tap, or the Replay button, builds it again (while filming too)
 *
 * Pieces behind the guest never cover them: people in the camera picture are
 * rubbed out of the scene (PeopleCut) before the front pieces are drawn.
 * Content the guest asked for, so prefers-reduced-motion does not switch it off.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { PeopleCut } from '../../lib/scenes/peopleCut';
import { haptic } from '../../lib/haptics';
import type { BuiltSet } from '../../lib/world/set/build';
import type { WorldSession } from '../../lib/world/xr8World';

/** The camera's own picture, in the shape PeopleCut reads. */
function liveFrame(v: HTMLVideoElement | null | undefined) {
  if (!v || v.readyState < 2 || v.videoWidth === 0) return null;
  return { source: v as unknown as HTMLCanvasElement, width: v.videoWidth, height: v.videoHeight, key: v.currentTime };
}

/** "Long finished": every entrance is over. */
const DONE = 1e4;
const FLOOR = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.001)];

export default function SetStand({ set, placed, standing, plays, engine, videoRef, onBuilt, at }: {
  set: BuiltSet;
  placed: boolean;
  /** It already stood there before this mount (back from the review screen). */
  standing: boolean;
  /** Goes up by one with every replay. */
  plays: number;
  engine: WorldSession | null;
  /** The live camera, for the cut-out when 8th Wall is not running. */
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  /** The whole scene is standing. */
  onBuilt: () => void;
  /** Hold it at this second of its entrance (the preview page). */
  at?: number | null;
}) {
  const gl = useThree((s) => s.gl);
  const run = useMemo(() => ({ t: DONE, told: true, clock: 0 }), [set]); // eslint-disable-line react-hooks/exhaustive-deps
  const cut = useRef<PeopleCut | null>(null);

  // What rises comes out of the ground: nothing below the floor is drawn.
  useEffect(() => {
    const before = gl.clippingPlanes;
    gl.clippingPlanes = FLOOR;
    return () => { gl.clippingPlanes = before; };
  }, [gl]);

  useEffect(() => {
    if (!videoRef) return; // the preview page has no camera
    const c = new PeopleCut('SetStand');
    c.load();
    cut.current = c;
    return () => { cut.current = null; c.dispose(); };
  }, [videoRef]);

  const play = () => { run.t = 0; run.told = false; };
  const wasPlaced = useRef(standing);
  useEffect(() => {
    if (placed && !wasPlaced.current) play();
    if (!placed) { run.t = DONE; run.told = true; }
    wasPlaced.current = placed;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);
  const seen = useRef(plays);
  useEffect(() => {
    if (plays === seen.current) return;
    seen.current = plays;
    if (!placed) return;
    haptic('tap');
    play();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plays]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.1); // a stalled page must not skip the entrance
    run.t += dt;
    run.clock += dt;
    if (!run.told && run.t >= set.duration) { run.told = true; haptic('success'); onBuilt(); }
    if (typeof at === 'number') set.tick(at, at, 0); else set.tick(run.t, run.clock, dt);

    const c = cut.current, e = set.eraser;
    e.visible = false;
    if (placed && c) {
      c.update(gl, engine ? engine.frame() : liveFrame(videoRef?.current), performance.now());
      if (c.on > 0) {
        e.visible = true;
        e.material.uniforms.uPeople.value = c.texture;
        gl.getDrawingBufferSize(e.material.uniforms.uRes.value as THREE.Vector2);
      }
    }
  });

  return <primitive object={set.group} />;
}
