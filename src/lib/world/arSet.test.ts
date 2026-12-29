import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Experience } from '../../types';
import { withDecorFrames } from '../decor/library';
import { ENTRANCES, entrancePose, fillText, normalizeArSet, normalizeArSetRef, setDuration, setWords } from './arSet';
import { layer } from './set/build';
import { PIECES } from './set/pieces';
import { arSetLookOf, isWorldLook, standingLookOf, withWorldLooks, worldLookArSet, worldLookCharacter } from './worldLooks';

const row = (config: Experience['config'], kind: Experience['kind'] = '3d_attachment'): Experience => ({
  id: 'r1', name: 'Now Showing', kind, asset_url: null, thumbnail_url: '/t.webp', config,
} as Experience);

describe('what is behind the guest', () => {
  it('stays under the people cut-out (order 50), whatever order a builder left on a group', () => {
    const root = new THREE.Group(), model = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    root.add(model); model.add(mesh);
    model.renderOrder = 4; mesh.renderOrder = 4;
    layer(root, false);
    expect([root.renderOrder, model.renderOrder, mesh.renderOrder]).toEqual([0, 0, 4]);
    layer(root, true);
    expect([model.renderOrder, mesh.renderOrder]).toEqual([0, 64]);
  });
});

describe('the row (config.arSet)', () => {
  it('takes an id, or an id with words', () => {
    expect(normalizeArSetRef('now-showing')).toEqual({ set: 'now-showing' });
    expect(normalizeArSetRef({ set: 'now-showing', text: { star: 'Ada', 'bad key': 'x', n: 4 } })).toEqual({ set: 'now-showing', text: { star: 'Ada' } });
  });
  it('refuses anything that could leave the ar-sets folder', () => {
    for (const bad of ['../x', '/x', 'https://a.b', 'A', '', null, 4, [], { set: 'a/b' }]) expect(normalizeArSetRef(bad)).toBeNull();
  });
  it('becomes an AR tile, never a worn prop', () => {
    const look = arSetLookOf(row({ arSet: 'now-showing' }))!;
    expect(look.id).toBe('world:r1');
    expect(look.asset_url).toBeNull();
    expect(isWorldLook(look)).toBe(true);
    expect(worldLookArSet(look)).toEqual({ set: 'now-showing' });
    expect(worldLookCharacter(look)).toBeNull();
    expect(arSetLookOf(row({ arSet: 'now-showing' }, 'border'))).toBeNull();
    expect(standingLookOf(row({}))).toBeNull();
    expect(withWorldLooks([row({ arSet: 'now-showing' })]).map((e) => e.id)).toEqual(['world:r1']);
  });
  it('stays in Props on a Decorate event', () => {
    const tiles = withDecorFrames(withWorldLooks([row({ arSet: 'now-showing' })]));
    expect(tiles.some((e) => worldLookArSet(e) !== null)).toBe(true);
  });
});

describe('a set file', () => {
  it('coerces every field and drops what is not a piece', () => {
    const set = normalizeArSet({ width: 99, pieces: [{ type: 'letters', at: [1, 'x', 0.5], in: 'explode', delay: -3 }, { at: [0, 0, 0] }, 7] })!;
    expect(set.width).toBe(6);
    expect(set.pieces).toHaveLength(1);
    expect(set.pieces[0]).toMatchObject({ at: [1, 0, 0.5], in: 'none', delay: 0, front: true, idle: 'still' });
    expect(normalizeArSet({ pieces: [] })).toBeNull();
    expect(normalizeArSet('x')).toBeNull();
  });
  it("puts the row's words over the set's, and the guest's name inside them", () => {
    const words = setWords({ text: { star: 'A', line: 'with {guest}' } }, { set: 's', text: { star: 'B' } }, 'Gala', '  ');
    expect(fillText('{star} {line} {event} {nope}', words)).toBe('B with you Gala');
  });
});

describe('movement', () => {
  it('every entrance is hidden before it starts and ends exactly in place', () => {
    for (const kind of ENTRANCES) {
      expect(entrancePose(kind, -0.01, 1, 2).visible).toBe(false);
      expect(entrancePose(kind, 1, 1, 2)).toEqual({ x: 0, y: 0, scale: 1, tip: 0, visible: true });
      const end = entrancePose(kind, 0.9999, 1, 2);
      expect(Math.abs(end.x) + Math.abs(end.y) + Math.abs(end.tip) + Math.abs(end.scale - 1)).toBeLessThan(0.01);
    }
  });
  it('a piece that rises starts wholly under the floor', () => {
    expect(entrancePose('rise', 0, 1, 2).y).toBeLessThanOrEqual(-2);
  });
});

/* Every set we ship: nothing in it is silently dropped or misspelt. */
const ROOT = join(process.cwd(), 'public/ar-sets');
const ids = existsSync(ROOT) ? readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
describe.each(ids)('the shipped set %s', (id) => {
  const raw = JSON.parse(readFileSync(join(ROOT, id, 'set.json'), 'utf8')) as { pieces: Record<string, unknown>[]; text?: Record<string, string> };
  const set = normalizeArSet(raw)!;
  it('keeps every piece as written', () => {
    expect(set.pieces).toHaveLength(raw.pieces.length);
    raw.pieces.forEach((p, i) => {
      expect(PIECES[set.pieces[i].type], `piece type ${String(p.type)}`).toBeTypeOf('function');
      for (const k of ['at', 'turn', 'tilt', 'size', 'in', 'delay', 'dur', 'idle', 'front'] as const) {
        if (p[k] !== undefined) expect(set.pieces[i][k], `${set.pieces[i].type} ${k}`).toEqual(p[k]);
      }
    });
  });
  it('stands within 6 seconds', () => { expect(setDuration(set)).toBeLessThanOrEqual(6); });
  it('only points at files that are there, and only at words it has', () => {
    const text = JSON.stringify(raw.pieces);
    for (const m of text.matchAll(/"(\/[^"]+\.(?:glb|webp|png|jpg))"/g)) expect(existsSync(join(process.cwd(), 'public', m[1])), m[1]).toBe(true);
    for (const m of text.matchAll(/\{([a-z][a-zA-Z0-9]*)\}/g)) expect(['event', 'guest', ...Object.keys(raw.text ?? {})]).toContain(m[1]);
  });
});
