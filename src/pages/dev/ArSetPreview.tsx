/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * /ar-set-preview?set=<id>: an AR set without a phone (localhost and deploy
 * previews only). Drag to look round it, tap to play it again. Seen from where
 * a phone would be: chest height, about three metres back.
 *
 *   t=1.5         hold it at this second of its entrance (pictures)
 *   guest=0       without the stand-in guest
 *   bg=<world>    a place from public/worlds behind it, `none` = clear
 *   dist, h, fov  the phone: metres back, metres up, degrees
 *   event, name   the words {event} and {guest}
 *   accent        two hex colours without #, comma between
 */
import { useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useSearchParams } from 'react-router-dom';
import * as THREE from 'three';
import SceneLighting from '../../components/ar/SceneLighting';
import SetStand from '../../components/booth/SetStand';
import NotFound from '../NotFound';
import { previewAllowed } from '../../lib/wizard/createMagic';
import { normalizeArSetRef } from '../../lib/world/arSet';
import type { BuiltSet } from '../../lib/world/set/build';

function Backdrop({ id }: { id: string }) {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    let tex: THREE.Texture | null = null, alive = true;
    new THREE.TextureLoader().load(`/worlds/${id}.webp`, (t) => {
      if (!alive) { t.dispose(); return; }
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      tex = t;
      scene.background = t;
    });
    return () => { alive = false; scene.background = null; tex?.dispose(); };
  }, [scene, id]);
  return null;
}

/** Somebody 1.72 m tall, to judge sizes by: drawn where a real guest would show through. */
function StandIn({ x: at = 0 }: { x?: number }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7d8597', roughness: 0.8, transparent: true }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <group position-x={at}>
      <mesh material={mat} position={[0, 1.58, 0]} renderOrder={51}><sphereGeometry args={[0.125, 24, 18]} /></mesh>
      <mesh material={mat} position={[0, 1.12, 0]} scale={[1, 1, 0.62]} renderOrder={51}><capsuleGeometry args={[0.2, 0.36, 8, 24]} /></mesh>
      {[-0.1, 0.1].map((x) => <mesh key={x} material={mat} position={[x, 0.45, 0]} renderOrder={51}><capsuleGeometry args={[0.085, 0.72, 6, 18]} /></mesh>)}
      {[-1, 1].map((s) => <mesh key={s} material={mat} position={[s * 0.27, 1.08, 0]} rotation-z={s * 0.14} renderOrder={51}><capsuleGeometry args={[0.055, 0.56, 6, 16]} /></mesh>)}
    </group>
  );
}

export default function ArSetPreview() {
  const [q] = useSearchParams();
  const n = (k: string, d: number) => { const v = Number(q.get(k)); return q.has(k) && Number.isFinite(v) ? v : d; };
  const [set, setSet] = useState<BuiltSet | null>(null);
  const [failed, setFailed] = useState(false);
  const [plays, setPlays] = useState(0);
  const allowed = previewAllowed(window.location.hostname);
  const id = q.get('set') ?? '', event = q.get('event') ?? 'Our Event', name = q.get('name') ?? '', accent = q.get('accent') ?? 'F2C46D,FF2E9A';
  useEffect(() => {
    const ref = normalizeArSetRef(id);
    if (!allowed || ref === null) { setFailed(true); return; }
    let alive = true, built: BuiltSet | null = null;
    const [a, b] = accent.split(',').map((c) => `#${c}`);
    setFailed(false);
    import('../../lib/world/set/build')
      .then(({ buildArSet }) => buildArSet(ref, { event, guest: name, accents: [a, b ?? a], aniso: 8 }))
      .then((s) => { if (alive) { built = s; setSet(s); } else s.dispose(); })
      .catch((e) => { console.warn('[ArSetPreview]', e); if (alive) setFailed(true); });
    return () => { alive = false; setSet(null); built?.dispose(); };
  }, [allowed, id, event, name, accent]);

  if (!allowed) return <NotFound />;
  const bg = q.get('bg') ?? 'ballroom', dist = n('dist', 3.2), h = n('h', 1.4), look = n('look', 1.25);
  return (
    <div className="fixed inset-0" style={{ background: bg === 'none' ? 'transparent' : '#15151c' }} data-set={failed ? 'failed' : set ? 'ready' : 'loading'}>
      <Canvas
        dpr={[1, 2]}
        gl={{ alpha: true, preserveDrawingBuffer: true, antialias: true }}
        camera={{ fov: n('fov', 58), near: 0.05, far: 60, position: [n('x', 0), h, dist] }}
        onClick={() => setPlays((p) => p + 1)}
      >
        <SceneLighting preset="studio" />
        {bg !== 'none' && <Backdrop id={bg} />}
        {set && <SetStand set={set} placed standing={false} plays={plays} engine={null} onBuilt={() => { /* nothing to say here */ }} at={q.has('t') ? n('t', 0) : null} />}
        {(q.get('guest') === '2' ? [-0.3, 0.3] : q.get('guest') === '0' ? [] : [0]).map((x) => <StandIn key={x} x={x} />)}
        <OrbitControls target={[0, look, 0]} enablePan={false} minDistance={1} maxDistance={7} maxPolarAngle={Math.PI / 2} />
      </Canvas>
      {failed && <p className="absolute inset-x-0 top-1/2 text-center font-sans text-sm text-white">No AR set called “{id}”.</p>}
    </div>
  );
}
