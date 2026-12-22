import { describe, it, expect } from 'vitest';
import { buildDeck, type DeckSelection } from './boothDeck';
import {
  activeLookIds,
  buildLookStrip,
  categoryBreaks,
  clearTabAction,
  deckNoneTile,
  defaultLookTab,
  isPaintLook,
  isSwipeUp,
  lookTabs,
  tabIsClear,
  tabOfLook,
  tabsInUse,
  LOOK_NONE_LABEL,
  SWIPE_UP_MIN_PX,
  centeredScrollLeft,
  changedLook,
  lookChips,
  lookHintSeen,
  looksForChip,
  lookTapAction,
  markLookHintSeen,
  runLookAction,
  shouldShowLookHint,
  LOOK_HINT_KEY,
  LOOK_HINT_MIN_LOOKS,
} from './lookStrip';
import type { Experience, ExperienceKind } from '../types';

function exp(id: string, kind: ExperienceKind, name: string, shaderId?: string): Experience {
  return {
    id,
    created_at: '2026-07-25T00:00:00Z',
    updated_at: '2026-07-25T00:00:00Z',
    name,
    kind,
    asset_url: null,
    thumbnail_url: null,
    config: shaderId ? { shader: { shaderId } } : {},
    is_published: true,
    featured: false,
    sort_order: 0,
  };
}

const NONE: DeckSelection = { effectId: 'none', frameId: null, attachmentId: null };

const CATALOG: Experience[] = [
  exp('s1', 'shader', 'Prismatic Holo', 'prismatic-holo'),
  exp('s2', 'shader', 'Aurora Lumina', 'aurora-lumina'),
  exp('s3', 'shader', 'Holo Twin', 'prismatic-holo'),
  exp('f1', 'border', 'Gold Border'),
  exp('c1', 'composite', 'Neon Scene'),
  exp('p1', '3d_attachment', 'Queen Tiara'),
];
const STRIP = buildLookStrip(buildDeck(CATALOG));

describe('buildLookStrip', () => {
  it('orders frames, then 3D, then effects — the host-made looks lead', () => {
    expect(STRIP.map((i) => i.exp.id)).toEqual(['f1', 'c1', 'p1', 's1', 's2', 's3']);
    expect(STRIP.map((i) => i.category)).toEqual(['frame', 'frame', 'prop', 'effect', 'effect', 'effect']);
  });

  it('keeps the deck option fields (label, shaderId)', () => {
    const s1 = STRIP.find((i) => i.exp.id === 's1')!;
    expect(s1.label).toBe('Prismatic');
    expect(s1.shaderId).toBe('prismatic-holo');
  });

  it('is empty for an empty catalog', () => {
    expect(buildLookStrip(buildDeck([]))).toEqual([]);
  });
});

describe('activeLookIds', () => {
  it('lights nothing when nothing is applied', () => {
    expect(activeLookIds(STRIP, NONE).size).toBe(0);
  });

  it('lights one tile per category, so combined looks all show as on', () => {
    const ids = activeLookIds(STRIP, { effectId: 'aurora-lumina', frameId: 'f1', attachmentId: 'p1' });
    expect([...ids].sort()).toEqual(['f1', 'p1', 's2']);
  });

  it('lights only the FIRST tile that shares the active shader', () => {
    expect([...activeLookIds(STRIP, { ...NONE, effectId: 'prismatic-holo' })]).toEqual(['s1']);
  });

  it('ignores a selected id that is not in the strip', () => {
    expect(activeLookIds(STRIP, { ...NONE, frameId: 'gone' }).size).toBe(0);
  });
});

describe('lookTapAction', () => {
  const s2 = STRIP.find((i) => i.exp.id === 's2')!;
  const f1 = STRIP.find((i) => i.exp.id === 'f1')!;
  const p1 = STRIP.find((i) => i.exp.id === 'p1')!;

  it('applies an effect with its own experience (it may carry triggers)', () => {
    expect(lookTapAction(s2, false)).toEqual({ category: 'effect', shaderId: 'aurora-lumina', exp: s2.exp });
  });

  it('a second tap on an active effect clears it', () => {
    expect(lookTapAction(s2, true)).toEqual({ category: 'effect', shaderId: 'none', exp: null });
  });

  it('frames and 3D toggle their own category only', () => {
    expect(lookTapAction(f1, false)).toEqual({ category: 'frame', exp: f1.exp });
    expect(lookTapAction(f1, true)).toEqual({ category: 'frame', exp: null });
    expect(lookTapAction(p1, false)).toEqual({ category: 'prop', exp: p1.exp });
    expect(lookTapAction(p1, true)).toEqual({ category: 'prop', exp: null });
  });

  it('a Decor piece never toggles off: a second tap puts another in hand', () => {
    const d = { ...p1, tab: 'decor' as const };
    expect(lookTapAction(d, true)).toEqual({ category: 'prop', exp: p1.exp });
  });

  it('an effect row with no shader id applies "none" rather than undefined', () => {
    const odd = { ...s2, shaderId: null };
    expect(lookTapAction(odd, false)).toMatchObject({ shaderId: 'none' });
  });
});

describe('runLookAction', () => {
  function spy() {
    const calls: string[] = [];
    return {
      calls,
      h: {
        onSelectEffect: (sid: string, e: Experience | null) => calls.push(`effect:${sid}:${e?.id ?? 'null'}`),
        onSelectScene: (e: Experience | null) => calls.push(`scene:${e?.id ?? 'null'}`),
        onSelectFrame: (e: Experience | null) => calls.push(`frame:${e?.id ?? 'null'}`),
        onSelectAttachment: (e: Experience | null) => calls.push(`prop:${e?.id ?? 'null'}`),
        onSelectPaint: (e: Experience | null) => calls.push(`paint:${e?.id ?? 'null'}`),
      },
    };
  }

  it('routes each category to exactly one setter', () => {
    const { calls, h } = spy();
    for (const id of ['s2', 'f1', 'p1']) runLookAction(lookTapAction(STRIP.find((i) => i.exp.id === id)!, false), h);
    runLookAction(lookTapAction(STRIP.find((i) => i.exp.id === 'f1')!, true), h);
    expect(calls).toEqual(['effect:aurora-lumina:s2', 'frame:f1', 'prop:p1', 'frame:null']);
  });
});

describe('changedLook', () => {
  it('announces nothing on the first selection it sees', () => {
    expect(changedLook(STRIP, null, { ...NONE, frameId: 'f1' })).toBeNull();
  });

  it('announces nothing when the selection did not change', () => {
    expect(changedLook(STRIP, NONE, { ...NONE })).toBeNull();
  });

  it('names a look that turned on', () => {
    expect(changedLook(STRIP, NONE, { ...NONE, effectId: 'aurora-lumina' })).toEqual({ id: 's2', name: 'Aurora Lumina', on: true });
  });

  it('names a combined scene by its frame when several categories change at once', () => {
    const next = { effectId: 'aurora-lumina', frameId: 'c1', attachmentId: 'p1' };
    expect(changedLook(STRIP, NONE, next)).toEqual({ id: 'c1', name: 'Neon Scene', on: true });
  });

  it('prefers a look turning on over one turning off', () => {
    const prev = { ...NONE, frameId: 'f1' };
    const next = { ...NONE, effectId: 'aurora-lumina' };
    expect(changedLook(STRIP, prev, next)).toEqual({ id: 's2', name: 'Aurora Lumina', on: true });
  });

  it('names what was removed when a change only turned things off', () => {
    expect(changedLook(STRIP, { ...NONE, attachmentId: 'p1' }, NONE)).toEqual({ id: 'p1', name: 'Queen Tiara', on: false });
  });

  it('stays quiet for an id it cannot name', () => {
    expect(changedLook(STRIP, NONE, { ...NONE, frameId: 'not-in-strip' })).toBeNull();
  });
});

describe('lookChips / looksForChip', () => {
  it('offers All first, then each non-empty category with its count', () => {
    expect(lookChips(STRIP)).toEqual([
      { key: 'all', label: 'All', count: 6 },
      { key: 'frames', label: 'Frames', count: 2 },
      { key: 'props', label: 'Props', count: 1 },
      { key: 'effects', label: 'Effects', count: 3 },
    ]);
  });

  it('drops "All" when there is only one category', () => {
    const fxOnly = buildLookStrip(buildDeck(CATALOG.filter((e) => e.kind === 'shader')));
    expect(lookChips(fxOnly).map((c) => c.key)).toEqual(['effects']);
  });

  it('All groups by category in strip order; a chip narrows to one group', () => {
    expect(looksForChip(STRIP, 'all').map((g) => [g.label, g.items.length])).toEqual([
      ['Frames', 2], ['Props', 1], ['Effects', 3],
    ]);
    expect(looksForChip(STRIP, 'props').map((g) => g.items.map((i) => i.exp.id))).toEqual([['p1']]);
  });

  it('a chip with nothing in it yields no groups', () => {
    const fxOnly = buildLookStrip(buildDeck(CATALOG.filter((e) => e.kind === 'shader')));
    expect(looksForChip(fxOnly, 'frames')).toEqual([]);
  });
});

describe('centeredScrollLeft', () => {
  it('centres a tile in the middle of a long strip', () => {
    expect(centeredScrollLeft(500, 60, 390, 2000)).toBe(500 + 30 - 195);
  });

  it('clamps at the start (never negative)', () => {
    expect(centeredScrollLeft(10, 60, 390, 2000)).toBe(0);
  });

  it('clamps at the end', () => {
    expect(centeredScrollLeft(1950, 60, 390, 2000)).toBe(1610);
  });

  it('a strip narrower than its viewport cannot scroll at all', () => {
    expect(centeredScrollLeft(200, 60, 390, 300)).toBe(0);
  });
});

describe('first-run hint storage', () => {
  function memStore(initial: Record<string, string> = {}) {
    const m = new Map(Object.entries(initial));
    return {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, v); },
    };
  }
  const throwing = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
  };

  it('a fresh device has not seen it; marking it makes it seen', () => {
    const s = memStore();
    expect(lookHintSeen(s)).toBe(false);
    markLookHintSeen(s);
    expect(lookHintSeen(s)).toBe(true);
    expect(s.getItem(LOOK_HINT_KEY)).toBe('1');
  });

  it('storage that throws reads as not seen and never throws to the caller', () => {
    expect(lookHintSeen(throwing)).toBe(false);
    expect(() => markLookHintSeen(throwing)).not.toThrow();
  });

  it('no storage at all reads as not seen', () => {
    expect(lookHintSeen(null)).toBe(false);
    expect(() => markLookHintSeen(null)).not.toThrow();
  });

  it('shows only to an unseen device with enough looks to swipe through', () => {
    expect(shouldShowLookHint(false, LOOK_HINT_MIN_LOOKS)).toBe(true);
    expect(shouldShowLookHint(false, LOOK_HINT_MIN_LOOKS - 1)).toBe(false);
    expect(shouldShowLookHint(true, 40)).toBe(false);
    expect(shouldShowLookHint(false, 0)).toBe(false);
  });
});

describe('per-tab None', () => {
  it('names each tab in words a guest reads', () => {
    expect(LOOK_NONE_LABEL).toEqual({ frames: 'No frame', scenes: 'No scene', props: 'No prop', paint: 'No paint', effects: 'No effect', decor: 'No decor' });
  });

  it('clears only its own tab', () => {
    const calls: string[] = [];
    const h = {
      onSelectEffect: (s: string, e: Experience | null) => calls.push(`effect:${s}:${e === null ? 'null' : e.id}`),
      onSelectScene: (e: Experience | null) => calls.push(`scene:${e === null ? 'null' : e.id}`),
      onSelectFrame: (e: Experience | null) => calls.push(`frame:${e === null ? 'null' : e.id}`),
      onSelectAttachment: (e: Experience | null) => calls.push(`prop:${e === null ? 'null' : e.id}`),
      onSelectPaint: (e: Experience | null) => calls.push(`paint:${e === null ? 'null' : e.id}`),
    };
    const sel: DeckSelection = { effectId: 'aurora-lumina', frameId: 'f1', attachmentId: 'p1' };
    for (const t of ['frames', 'props', 'effects'] as const) {
      const action = clearTabAction(t, STRIP, sel);
      expect(action, t).not.toBeNull();
      runLookAction(action!, h);
    }
    expect(calls).toEqual(['frame:null', 'prop:null', 'effect:none:null']);
  });

  it('lights when that tab has nothing on, whatever the others hold', () => {
    const sel: DeckSelection = { effectId: 'prismatic-holo', frameId: null, attachmentId: 'p1' };
    expect(tabIsClear('frames', STRIP, sel)).toBe(true);
    expect(tabIsClear('props', STRIP, sel)).toBe(false);
    expect(tabIsClear('effects', STRIP, sel)).toBe(false);
    expect(tabIsClear('effects', STRIP, NONE)).toBe(true);
  });
});

describe('deck strip None (one tab only)', () => {
  const sel: DeckSelection = { effectId: 'aurora-lumina', frameId: 'f1', attachmentId: 'p1' };

  it('None on Effects keeps the frame and the prop on', () => {
    const t = deckNoneTile('effects', STRIP, sel, false);
    expect(t.action).toEqual({ category: 'effect', shaderId: 'none', exp: null });
    expect(t.sparklesOff).toBe(false);
    expect(t.lit).toBe(false);
  });

  it('None on Frames takes only the frame off', () => {
    expect(deckNoneTile('frames', STRIP, sel, true)).toEqual({ lit: false, action: { category: 'frame', exp: null }, sparklesOff: false });
  });

  it('None on Effects also switches Sparkle off, and lights only when both are off', () => {
    const onlySparkle: DeckSelection = { effectId: 'none', frameId: 'f1', attachmentId: null };
    expect(deckNoneTile('effects', STRIP, onlySparkle, true)).toEqual({ lit: false, action: null, sparklesOff: true });
    expect(deckNoneTile('effects', STRIP, onlySparkle, false)).toEqual({ lit: true, action: null, sparklesOff: false });
  });

  it('a tab with nothing on is lit and does nothing, even with other tabs on', () => {
    expect(deckNoneTile('frames', STRIP, { ...sel, frameId: null }, true)).toEqual({ lit: true, action: null, sparklesOff: false });
  });
});

describe('categoryBreaks', () => {
  it('marks the first tile of each later category', () => {
    expect([...categoryBreaks(STRIP)]).toEqual(['p1', 's1']);
  });

  it('is empty for one category or none', () => {
    expect(categoryBreaks(STRIP.filter((i) => i.category === 'effect')).size).toBe(0);
    expect(categoryBreaks([]).size).toBe(0);
  });
});

describe('isSwipeUp', () => {
  it('fires on a clear upward swipe', () => {
    expect(isSwipeUp(0, -SWIPE_UP_MIN_PX)).toBe(true);
    expect(isSwipeUp(10, -60)).toBe(true);
  });

  it('ignores short, downward and mostly-sideways moves', () => {
    expect(isSwipeUp(0, -(SWIPE_UP_MIN_PX - 1))).toBe(false);
    expect(isSwipeUp(0, 60)).toBe(false);
    expect(isSwipeUp(80, -60)).toBe(false);
  });
});

/* ── Tabs: Frames · Props · Paint · Effects ──────────────────────────── */

function paintExp(id: string, name: string, extraProp = false): Experience {
  const layers = [
    { kind: '3d_attachment', facePaint: { design: 'tiger' } },
    ...(extraProp ? [{ kind: '3d_attachment', assetUrl: '/models/hat.glb' }] : []),
  ];
  return { ...exp(id, '3d_attachment', name), config: { layers } } as unknown as Experience;
}

const WITH_PAINT: Experience[] = [
  ...CATALOG,
  paintExp('fp1', 'Tiger Paint'),
  paintExp('mix1', 'Tiger + Hat', true),
];
const PSTRIP = buildLookStrip(buildDeck(WITH_PAINT));

describe('isPaintLook', () => {
  it('is face paint only when every visible layer is paint', () => {
    expect(isPaintLook(paintExp('a', 'A'))).toBe(true);
    expect(isPaintLook(paintExp('b', 'B', true))).toBe(false);
    expect(isPaintLook(exp('c', '3d_attachment', 'Crown'))).toBe(false);
  });

  it('ignores hidden layers', () => {
    const e = { ...exp('d', '3d_attachment', 'D'), config: { layers: [
      { kind: '3d_attachment', facePaint: { design: 'tiger' } },
      { kind: '3d_attachment', hidden: true, assetUrl: '/x.glb' },
    ] } } as unknown as Experience;
    expect(isPaintLook(e)).toBe(true);
  });
});

describe('tabs', () => {
  it('puts face paint under Paint (its own slot) and mixed scenes under Props', () => {
    expect(PSTRIP.map((i) => [i.exp.id, i.tab])).toEqual([
      ['f1', 'frames'], ['c1', 'frames'],
      ['p1', 'props'], ['mix1', 'props'],
      ['fp1', 'paint'],
      ['s1', 'effects'], ['s2', 'effects'], ['s3', 'effects'],
    ]);
    expect(PSTRIP.find((i) => i.exp.id === 'fp1')?.category).toBe('paint');
    expect(PSTRIP.find((i) => i.exp.id === 'mix1')?.category).toBe('prop');
  });

  it('lists only tabs with looks, in order — Effects always (it holds Sparkle)', () => {
    expect(lookTabs(PSTRIP).map((t) => [t.id, t.label, t.count])).toEqual([
      ['frames', 'Frames', 2], ['props', 'Props', 2], ['paint', 'Paint', 1], ['effects', 'Effects', 3],
    ]);
    expect(lookTabs(STRIP).map((t) => t.id)).toEqual(['frames', 'props', 'effects']);
    expect(lookTabs([]).map((t) => t.id)).toEqual(['effects']);
  });

  it('opens on the tab holding the applied look, else the first tab', () => {
    expect(defaultLookTab(PSTRIP, NONE)).toBe('frames');
    expect(defaultLookTab(PSTRIP, { ...NONE, paintId: 'fp1' })).toBe('paint');
    expect(defaultLookTab(PSTRIP, { ...NONE, effectId: 'aurora-lumina' })).toBe('effects');
    // A combined look opens on its frame, like the name pill.
    expect(defaultLookTab(PSTRIP, { effectId: 'aurora-lumina', frameId: 'c1', attachmentId: 'p1' })).toBe('frames');
    expect(defaultLookTab(buildLookStrip(buildDeck(CATALOG.filter((e) => e.kind === 'shader'))), NONE)).toBe('effects');
  });

  it('marks every tab with something on, Sparkle counting for Effects', () => {
    expect([...tabsInUse(PSTRIP, { ...NONE, frameId: 'f1', paintId: 'fp1' }, false)]).toEqual(['frames', 'paint']);
    expect([...tabsInUse(PSTRIP, { ...NONE, attachmentId: 'p1', paintId: 'fp1' }, false)]).toEqual(['props', 'paint']);
    expect([...tabsInUse(PSTRIP, NONE, true)]).toEqual(['effects']);
    expect(tabsInUse(PSTRIP, NONE, false).size).toBe(0);
  });

  it('finds a look\'s tab by id', () => {
    expect(tabOfLook(PSTRIP, 'fp1')).toBe('paint');
    expect(tabOfLook(PSTRIP, 'gone')).toBeNull();
  });

  it('"No paint" never takes a prop off, and "No prop" never takes the paint off', () => {
    const propOn: DeckSelection = { ...NONE, attachmentId: 'p1' };
    expect(tabIsClear('paint', PSTRIP, propOn)).toBe(true);
    expect(clearTabAction('paint', PSTRIP, propOn)).toBeNull();
    expect(clearTabAction('props', PSTRIP, propOn)).toEqual({ category: 'prop', exp: null });
    const paintOn: DeckSelection = { ...NONE, paintId: 'fp1' };
    expect(clearTabAction('props', PSTRIP, paintOn)).toBeNull();
    expect(clearTabAction('paint', PSTRIP, paintOn)).toEqual({ category: 'paint', exp: null });
    const both: DeckSelection = { ...NONE, attachmentId: 'p1', paintId: 'fp1' };
    expect(clearTabAction('props', PSTRIP, both)).toEqual({ category: 'prop', exp: null });
    expect(clearTabAction('paint', PSTRIP, both)).toEqual({ category: 'paint', exp: null });
  });
});

describe('the paint slot', () => {
  const fp1 = PSTRIP.find((i) => i.exp.id === 'fp1')!;
  const p1 = PSTRIP.find((i) => i.exp.id === 'p1')!;

  it('lights a prop and a paint together', () => {
    const ids = activeLookIds(PSTRIP, { effectId: 'aurora-lumina', frameId: 'f1', attachmentId: 'p1', paintId: 'fp1' });
    expect([...ids].sort()).toEqual(['f1', 'fp1', 'p1', 's2'].sort());
  });

  it('a paint id in the prop slot lights nothing (it is not a prop)', () => {
    expect(activeLookIds(PSTRIP, { ...NONE, attachmentId: 'fp1' }).size).toBe(0);
  });

  it('taps route to the paint setter and leave the prop alone', () => {
    const calls: string[] = [];
    const h = {
      onSelectEffect: () => calls.push('effect'),
      onSelectScene: () => calls.push('scene'),
      onSelectFrame: () => calls.push('frame'),
      onSelectAttachment: (e: Experience | null) => calls.push(`prop:${e?.id ?? 'null'}`),
      onSelectPaint: (e: Experience | null) => calls.push(`paint:${e?.id ?? 'null'}`),
    };
    runLookAction(lookTapAction(p1, false), h);
    runLookAction(lookTapAction(fp1, false), h);
    runLookAction(lookTapAction(fp1, true), h);
    expect(calls).toEqual(['prop:p1', 'paint:fp1', 'paint:null']);
  });

  it('announces a paint going on and coming off', () => {
    const prop: DeckSelection = { ...NONE, attachmentId: 'p1' };
    const both: DeckSelection = { ...prop, paintId: 'fp1' };
    expect(changedLook(PSTRIP, prop, both)).toEqual({ id: 'fp1', name: 'Tiger Paint', on: true });
    expect(changedLook(PSTRIP, both, prop)).toEqual({ id: 'fp1', name: 'Tiger Paint', on: false });
  });

  it('draws a divider between props and paint', () => {
    expect(categoryBreaks(PSTRIP).has('fp1')).toBe(true);
  });
});

describe('guest titles (platform strip)', () => {
  const UNNAMED = [
    exp('f1', 'border', 'Gold Border'),
    exp('f2', 'border', 'Untitled Experience'),
    exp('p1', '3d_attachment', 'Untitled 3D Experience'),
  ];
  const strip = buildLookStrip(buildDeck(UNNAMED));

  it('labels a look the host never named by its kind, leaving exp.name alone', () => {
    expect(strip.map((i) => i.title)).toEqual(['Gold Border', 'Frame', 'Prop']);
    expect(strip.find((i) => i.exp.id === 'f2')!.exp.name).toBe('Untitled Experience');
  });

  it('the name pill announces the guest title, never "Untitled Experience"', () => {
    const next: DeckSelection = { ...NONE, frameId: 'f2' };
    expect(changedLook(strip, NONE, next)).toEqual({ id: 'f2', name: 'Frame', on: true });
  });
});
