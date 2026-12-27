/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * An animated character standing in the room (lib/world/character.ts), for
 * guests to pose beside. WorldStage puts it on its spot; this plays it:
 *
 *   placing   it breathes on the reticle, so its size can be judged
 *   placed    crouch, leap with one full turn, squash on landing in a burst of
 *             stars and event-coloured confetti, then its hello
 *   tapped    the next move, with a smaller burst
 *   countdown it takes its pose and holds it, so it poses with the guests
 *   always    its head follows the phone; left alone it does a move by itself
 *
 * All of it is content the guest asked for, so it is not switched off by
 * prefers-reduced-motion (the same call as gesture bursts and Frame entrances).
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SkeletonUtils } from 'three-stdlib';
import { loadModel } from '../../lib/glbCache';
import { haptic } from '../../lib/haptics';
import {
  BURST_PIECES, headAim, JUMP_S, jumpPose, LAND_S, makeBurst, pieceAt, sortClips,
  type BurstPiece, type CharacterClips, type CharacterSpec,
} from '../../lib/world/character';
import type { Rgb } from '../../lib/world/lightEstimate';

export interface CharacterObject {
  group: THREE.Group;
  /** What it stands on (the GLB's "stand" node): stays on the floor while it leaps. */
  stand: THREE.Group | null;
  /** Footprint width, for the reticle and the shadow. */
  w: number;
  mixer: THREE.AnimationMixer;
  clips: CharacterClips;
  actions: Map<string, THREE.AnimationAction>;
  head: THREE.Object3D | null;
}

const FADE_S = 0.28;
const FACE_GLOW = 0.3;
/** Left alone this long, it does its next move by itself. */
const BORED_S = 13;

/** One bright room per renderer, for polished characters to mirror. */
const rooms = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
function brightRoom(gl: THREE.WebGLRenderer): THREE.Texture {
  let room = rooms.get(gl);
  if (room === undefined) {
    const pmrem = new THREE.PMREMGenerator(gl);
    const scene = new RoomEnvironment();
    room = pmrem.fromScene(scene, 0.04).texture;
    scene.dispose();
    pmrem.dispose();
    rooms.set(gl, room);
  }
  return room;
}

/** Load the model, scale it to its height and stand it on the floor. */
export async function buildCharacter(spec: CharacterSpec, gl: THREE.WebGLRenderer): Promise<CharacterObject> {
  const master = await loadModel(spec.model);
  const scene = SkeletonUtils.clone(master) as THREE.Group;
  const mixer = new THREE.AnimationMixer(scene);
  const clips = sortClips(master.animations.map((a) => a.name));
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of master.animations) {
    const a = mixer.clipAction(clip);
    if (clip.name !== clips.idle) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    actions.set(clip.name, a);
  }
  // Measured in its idle stance: a rig's rest pose can stand taller and wider.
  if (clips.idle) { actions.get(clips.idle)!.play(); mixer.update(0); }
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let head: THREE.Object3D | null = null;
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone && head === null && /^head$/i.test(o.name)) head = o;
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    m.frustumCulled = false; // its bounds are the rest pose's, and it leaps
    // Its own colours glow a little: a hat brim keeps the booth's lights off
    // the face, which is the part everyone looks at.
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.map && !mat.emissiveMap) {
      mat.emissiveMap = mat.map;
      mat.emissive = new THREE.Color('#ffffff');
      mat.emissiveIntensity = FACE_GLOW;
      mat.needsUpdate = true;
    }
    if (spec.polished) { mat.envMap = brightRoom(gl); mat.needsUpdate = true; }
    if (m.isSkinnedMesh) { m.computeBoundingBox(); box.union(m.boundingBox!.clone().applyMatrix4(m.matrixWorld)); } else box.expandByObject(m);
  });
  const size = box.getSize(new THREE.Vector3());
  const k = size.y > 0 ? spec.height / size.y : 1;
  const group = new THREE.Group();
  // With a plinth, the plinth is the middle: a raised hand must not shift the pair.
  const plinth = scene.getObjectByName('stand') ?? null;
  if (plinth) box.setFromObject(plinth);
  const place = (o: THREE.Object3D) => {
    o.scale.multiplyScalar(k);
    o.position.set(-((box.min.x + box.max.x) / 2) * k, -box.min.y * k, -((box.min.z + box.max.z) / 2) * k);
  };
  place(scene);
  group.add(scene);
  let stand: THREE.Group | null = null;
  if (plinth) {
    const holder = new THREE.Group();
    holder.add(plinth);
    place(holder);
    stand = new THREE.Group();
    stand.add(holder);
  }
  return { group, stand, w: size.x * k, mixer, clips, actions, head };
}

/** A five-pointed star, one unit across. */
function starGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.62 : 0.26;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 });
  g.center();
  return g;
}

const GOLD = new THREE.Color('#ffc933');
const WHITE = new THREE.Color('#ffffff');

export default function CharacterStand({ character, shadowTex, placed, standing, posing, taps, colors, onLand }: {
  character: CharacterObject;
  shadowTex: THREE.Texture;
  /** It has been put on its spot. */
  placed: boolean;
  /** It was already on its spot before this mount (back from the review screen): no second entrance. */
  standing: boolean;
  /** The booth is counting down: hold the pose. */
  posing: boolean;
  /** Goes up by one with every tap. */
  taps: number;
  colors: readonly Rgb[];
  onLand: () => void;
}) {
  const { group, stand, w, mixer, clips, actions, head } = character;
  const camera = useThree((s) => s.camera);
  const jumper = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Group>(null);
  const starsRef = useRef<THREE.InstancedMesh>(null);
  const paperRef = useRef<THREE.InstancedMesh>(null);
  const st = useMemo(() => ({
    now: null as string | null,
    /** Seconds since it was placed; null = not jumping. */
    jump: null as number | null,
    landed: true,
    next: 0,
    quiet: 0,
    burst: null as { pieces: BurstPiece[]; t: number } | null,
    yaw: 0,
    pitch: 0,
    /** The head's own turn from the clip, before the eye contact below. */
    clipHead: null as THREE.Quaternion | null,
  }), [character]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = useMemo(() => ({
    eye: new THREE.Vector3(), at: new THREE.Vector3(), parent: new THREE.Quaternion(), body: new THREE.Quaternion(),
    turn: new THREE.Quaternion(), e: new THREE.Euler(), m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(),
  }), []);

  const starGeo = useMemo(starGeometry, []);
  const paperGeo = useMemo(() => new THREE.PlaneGeometry(0.8, 1.25), []);
  useEffect(() => () => { starGeo.dispose(); paperGeo.dispose(); }, [starGeo, paperGeo]);
  const tints = useMemo(() => [GOLD, ...colors.map((c) => new THREE.Color(c[0], c[1], c[2])), WHITE], [colors]);
  useEffect(() => {
    for (let i = 0; i < BURST_PIECES; i++) {
      starsRef.current?.setColorAt(i, GOLD);
      paperRef.current?.setColorAt(i, tints[i % tints.length]);
    }
    for (const r of [starsRef.current, paperRef.current]) if (r?.instanceColor) r.instanceColor.needsUpdate = true;
  }, [tints]);

  /** Cross-fade to a clip; null or a missing one = idle. */
  const play = (name: string | null) => {
    const to = name !== null && actions.has(name) ? name : clips.idle;
    if (to === null) return;
    st.quiet = 0;
    const a = actions.get(to)!;
    if (st.now === to && to === clips.idle) return;
    const from = st.now !== null && st.now !== to ? actions.get(st.now) : undefined;
    a.reset().setEffectiveWeight(1).play();
    if (from) a.crossFadeFrom(from, FADE_S, false);
    st.now = to;
  };
  const nextMove = () => {
    if (clips.moves.length === 0) return;
    play(clips.moves[st.next % clips.moves.length]);
    st.next++;
  };
  const burst = (power: number) => { st.burst = { pieces: makeBurst(Math.random, power), t: 0 }; };

  useEffect(() => {
    st.now = clips.idle;
    const done = (e: { action: THREE.AnimationAction }) => {
      const name = e.action.getClip().name;
      // The pose is held until the shot is taken; any other clip hands back to idle.
      if (name === st.now && name !== clips.pose) play(null);
    };
    mixer.addEventListener('finished', done);
    return () => { mixer.removeEventListener('finished', done); mixer.stopAllAction(); mixer.uncacheRoot(mixer.getRoot()); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [character]);

  const wasPlaced = useRef(standing);
  useEffect(() => {
    if (placed && !wasPlaced.current) { st.jump = 0; st.landed = false; play(null); }
    if (!placed) { st.jump = null; st.landed = true; }
    wasPlaced.current = placed;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  const seenTaps = useRef(taps);
  useEffect(() => {
    if (taps === seenTaps.current) return;
    seenTaps.current = taps;
    if (!placed || st.jump !== null) return;
    haptic('tap');
    nextMove();
    burst(0.45);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taps]);

  const wasPosing = useRef(false);
  useEffect(() => {
    if (posing && clips.pose !== null) play(clips.pose);
    else if (wasPosing.current && st.now === clips.pose) play(null);
    wasPosing.current = posing;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posing]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1); // a stalled page must not skip the leap
    const j = jumper.current, sh = shadow.current;
    if (!j || !sh) return;

    if (st.jump !== null) {
      st.jump += dt;
      if (!st.landed && st.jump >= LAND_S) {
        st.landed = true;
        burst(1);
        haptic('success');
        play(posing ? clips.pose : clips.hello);
        onLand();
      }
      if (st.jump >= JUMP_S) st.jump = null;
    }
    const jp = jumpPose(st.jump ?? 0);
    j.position.y = jp.y;
    j.scale.set(jp.wide, jp.tall, jp.wide);
    j.rotation.y = jp.spin;
    const lift = 1 - Math.min(0.6, jp.y * 0.7);
    sh.scale.set(lift, lift, 1);
    for (const c of sh.children) ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = lift;

    if (placed && st.jump === null && st.now === clips.idle && !posing) {
      st.quiet += dt;
      if (st.quiet > BORED_S) nextMove();
    }
    // The mixer writes a bone only when its value CHANGES, so on a held pose
    // the eye contact below would be added again every frame and spin the head.
    if (head && st.clipHead) head.quaternion.copy(st.clipHead);
    mixer.update(dt);
    if (head) st.clipHead = (st.clipHead ?? new THREE.Quaternion()).copy(head.quaternion);

    // Eye contact: turn the animated head toward the phone, in the character's
    // own frame, on top of whatever the clip is doing (less during a move).
    if (head && head.parent) {
      j.updateWorldMatrix(true, false);
      head.updateWorldMatrix(true, false);
      const to = j.worldToLocal(v.eye.copy(camera.position)).sub(j.worldToLocal(v.at.setFromMatrixPosition(head.matrixWorld)));
      const aim = st.jump === null ? headAim(to.x, to.y, to.z) : { yaw: 0, pitch: 0 };
      const much = st.now === clips.idle || st.now === clips.pose ? 1 : 0.45;
      const ease = 1 - Math.exp(-6 * dt);
      st.yaw += (aim.yaw * much - st.yaw) * ease;
      st.pitch += (aim.pitch * much - st.pitch) * ease;
      // R (in body space) applied outside the head's own turn: local' = P^-1 R P local.
      head.parent.getWorldQuaternion(v.parent);
      j.getWorldQuaternion(v.body);
      v.parent.premultiply(v.body.invert());
      v.turn.setFromEuler(v.e.set(st.pitch, st.yaw, 0, 'YXZ'));
      head.quaternion.premultiply(v.turn.multiply(v.parent)).premultiply(v.parent.invert());
    }

    const b = st.burst;
    const stars = starsRef.current, paper = paperRef.current;
    if (stars && paper) {
      stars.visible = paper.visible = b !== null;
      if (b) {
        b.t += dt;
        let alive = false;
        b.pieces.forEach((piece, i) => {
          const at = pieceAt(piece, b.t);
          if (at) alive = true;
          const size = at?.scale ?? 0;
          v.p.set(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0);
          v.q.setFromEuler(v.e.set(b.t * piece.spin[0] * 6.28, b.t * piece.spin[1] * 6.28, 0, 'XYZ'));
          const star = piece.star ? size * 1.7 : 0;
          stars.setMatrixAt(i, v.m.compose(v.p, v.q, v.s.setScalar(star)));
          paper.setMatrixAt(i, v.m.compose(v.p, v.q, v.s.setScalar(piece.star ? 0 : size)));
        });
        stars.instanceMatrix.needsUpdate = paper.instanceMatrix.needsUpdate = true;
        if (!alive) st.burst = null;
      }
    }
  });

  return (
    <group>
      {/* Two contact shadows, the hat's wide soft one and a dark one under the feet: what keeps it on the floor. */}
      <group ref={shadow} rotation-x={-Math.PI / 2} position={[0, 0.002, 0.02]}>
        {[[1.25, 1], [0.72, 0.5]].map(([sx, sy], i) => (
          <mesh key={i} position-z={i * 0.001} renderOrder={1}>
            <planeGeometry args={[w * sx, w * sy]} />
            <meshBasicMaterial map={shadowTex} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
      </group>
      {stand && <primitive object={stand} />}
      <group ref={jumper}><primitive object={group} /></group>
      <instancedMesh ref={starsRef} args={[starGeo, undefined, BURST_PIECES]} frustumCulled={false} visible={false}>
        <meshStandardMaterial roughness={0.3} metalness={0.35} emissive="#8a5a00" emissiveIntensity={0.55} />
      </instancedMesh>
      <instancedMesh ref={paperRef} args={[paperGeo, undefined, BURST_PIECES]} frustumCulled={false} visible={false}>
        <meshStandardMaterial roughness={0.55} side={THREE.DoubleSide} />
      </instancedMesh>
    </group>
  );
}
