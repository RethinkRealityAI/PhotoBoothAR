/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Unified filter catalog for the booth: built-in shaders + borders/overlays
 * (from code, always available) merged with custom studio experiences (DB).
 * Everything is normalized to the `Experience` shape so the booth renders
 * uniformly by `kind`.
 */
import { Experience, PresetOverrides } from '../types';
import type { EventARContent } from '../events/types';
import { FILTER_SHADERS, defaultParams } from './shaders';
import { BUILTIN_BORDERS, frameDataUrl } from './borders';
import { HEAD_PIECES } from './headPieces';

const NOW = '2026-01-01T00:00:00Z';

/**
 * Filter a list of {id} items by an allow-list. Empty/undefined list = include
 * all — EXCEPT opt-in seasonal items (`seasonal` set, e.g. the Christmas
 * looks): those only ever appear when an allow-list names them, so adding a
 * seasonal look can never change a live event that never picked it.
 */
export function pick<T extends { id: string; seasonal?: string }>(all: T[], ids?: string[]): T[] {
  if (!ids || ids.length === 0) return all.some((x) => x.seasonal !== undefined) ? all.filter((x) => x.seasonal === undefined) : all;
  const set = new Set(ids);
  return all.filter((x) => set.has(x.id));
}

function base(id: string, name: string, sort: number): Pick<Experience, 'id' | 'name' | 'created_at' | 'updated_at' | 'is_published' | 'featured' | 'sort_order' | 'thumbnail_url'> {
  return { id, name, created_at: NOW, updated_at: NOW, is_published: true, featured: true, sort_order: sort, thumbnail_url: null };
}

/** Featured cool effects shown as combinable filters (excludes 'none' + special). */
export function builtinShaderExperiences(arContent: EventARContent): Experience[] {
  return pick(FILTER_SHADERS, arContent.shaderIds).map((s, i) => ({
    ...base(`builtin:shader:${s.id}`, s.name, 100 + i),
    kind: 'shader',
    asset_url: null,
    config: { shader: { shaderId: s.id, params: defaultParams(s.id) } },
  }));
}

export function builtinBorderExperiences(arContent: EventARContent): Experience[] {
  return pick(BUILTIN_BORDERS, arContent.borderIds).map((b, i) => ({
    ...base(`builtin:border:${b.id}`, b.name, 200 + i),
    kind: b.kind,
    // No framePalette (every legacy event) → exactly toDataUrl(b.svg).
    asset_url: frameDataUrl(b, arContent.framePalette),
    config: { transform: { scale: 1, x: 0, y: 0, rotation: 0 }, opacity: 1 },
  }));
}

/**
 * Built-in procedural 3D head pieces (crown, tiara, cheek gems) as experiences.
 *
 * `platform` (a db event) applies each piece's `platformOffset`; without it the
 * anchor is exactly the one the legacy event sites have always rendered.
 *
 * Platform events never get a RETIRED piece (owner, 2026-11-30: the old
 * procedural crown/tiara/halo/shades "are meant to be deleted from the
 * platform, so they wouldn't accidentally show up anywhere"), not even from an
 * empty "everything" allow-list. Only the three frozen legacy sites, which
 * still name them, render them.
 */
export function builtinHeadPieceExperiences(arContent: EventARContent, platform = false): Experience[] {
  const pieces = platform ? HEAD_PIECES.filter((p) => p.retired !== true) : HEAD_PIECES;
  return pick(pieces, arContent.headPieceIds).map((p, i) => {
    const o = platform ? p.platformOffset : undefined;
    const anchor = o === undefined ? p.config : { ...p.config, offset: { x: o[0], y: o[1], z: o[2] } };
    return {
      ...base(`builtin:3d:${p.id}`, p.name, 50 + i),
      kind: '3d_attachment' as const,
      asset_url: null,
      // `occlusion` is only written for pieces that wrap the head, so the others
      // keep the exact config they always had.
      config: { procedural: p.id, anchor, ...(p.occlude === true ? { occlusion: true } : {}) },
    };
  });
}

export function builtinExperiences(arContent: EventARContent, platform = false): Experience[] {
  return [
    ...builtinHeadPieceExperiences(arContent, platform),
    ...builtinShaderExperiences(arContent),
    ...builtinBorderExperiences(arContent),
  ];
}

export function isBuiltin(id: string): boolean {
  return id.startsWith('builtin:');
}

/**
 * Merge built-ins with DB experiences. Admin `overrides` can hide and reorder
 * the built-in presets. Custom (DB) experiences come first (sorted by their
 * own sort_order), then linked global catalog items, then the built-ins in
 * the admin's chosen order.
 */
export function buildCatalog(
  arContent: EventARContent,
  dbExperiences: Experience[],
  overrides?: PresetOverrides,
  linkedGlobals: Experience[] = [],
  platform = false,
): Experience[] {
  const custom = dbExperiences
    .filter((e) => e.is_published)
    .sort((a, b) => a.sort_order - b.sort_order);

  // Linked Beamwall-catalog items: published only, sorted, deduped vs custom.
  const customIds = new Set(custom.map((e) => e.id));
  const globals = linkedGlobals
    .filter((e) => e.is_published && !customIds.has(e.id))
    .sort((a, b) => a.sort_order - b.sort_order);

  let builtins = builtinExperiences(arContent, platform);

  const hidden = new Set(overrides?.hidden ?? []);
  if (hidden.size) builtins = builtins.filter((b) => !hidden.has(b.id));

  const order = overrides?.order ?? [];
  if (order.length) {
    const rank = new Map(order.map((id, i) => [id, i]));
    builtins = [...builtins].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : 1e6 + a.sort_order;
      const rb = rank.has(b.id) ? rank.get(b.id)! : 1e6 + b.sort_order;
      return ra - rb;
    });
  }

  return [...custom, ...globals, ...builtins];
}
