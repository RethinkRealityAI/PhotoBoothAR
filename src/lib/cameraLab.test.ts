import { describe, expect, it } from 'vitest';
import { LAB_VARIANTS, labPlan, labSummary, labVerdict, type LabFlipResult } from './cameraLab';

const ok: LabFlipResult = {
  variant: 'base', facing: 'environment', opened: true, error: null, firstFrameMs: 900,
  froze: false, frozeAfterMs: null, back: null, backAfterMs: null,
  trackMuted: null, trackState: null, videoPaused: null, videoTimeMoved: null,
};
const frozen = (p: Partial<LabFlipResult>): LabFlipResult => ({
  ...ok, froze: true, frozeAfterMs: 2000, back: 'none', trackMuted: false, trackState: 'live', ...p,
});

describe('LAB_VARIANTS', () => {
  it('starts with the booth\'s own flip and changes one thing per recipe', () => {
    expect(LAB_VARIANTS[0]).toMatchObject({ id: 'base', waitMs: 500, size: 'fhd', overlap: false, twice: false, consumer: 'none' });
    expect(new Set(LAB_VARIANTS.map((v) => v.id)).size).toBe(LAB_VARIANTS.length);
  });
});

describe('labPlan', () => {
  it('two flips per recipe per round, back camera first, every recipe in every round', () => {
    const plan = labPlan(3);
    expect(plan).toHaveLength(LAB_VARIANTS.length * 2 * 3);
    expect(plan[0]).toMatchObject({ facing: 'environment', round: 1 });
    expect(plan[0].variant.id).toBe('base');
    expect(plan[1]).toMatchObject({ facing: 'user', round: 1 });
    expect(plan[1].variant.id).toBe('base');
    expect(plan[LAB_VARIANTS.length * 2].round).toBe(2);
  });
  it('`only` keeps the named recipes; unknown names and a bad round count are harmless', () => {
    expect(labPlan(1, ['overlap', 'nope']).map((s) => s.variant.id)).toEqual(['overlap', 'overlap']);
    expect(labPlan(0)).toHaveLength(LAB_VARIANTS.length * 2);
  });
});

describe('labSummary', () => {
  it('counts flips, freezes and how each frozen picture came back, per recipe', () => {
    const rows = labSummary([
      ok, frozen({ frozeAfterMs: 1000, back: 'reattach' }), frozen({ frozeAfterMs: 3000, back: 'self' }),
      frozen({ frozeAfterMs: 2000 }), { ...ok, variant: 'overlap', opened: false, error: 'NotReadableError' },
    ]);
    expect(rows).toEqual([
      { variant: 'base', flips: 4, opened: 4, froze: 3, medianFrozeAfterMs: 2000, backReattach: 1, backSelf: 1, backNone: 1 },
      { variant: 'overlap', flips: 1, opened: 0, froze: 0, medianFrozeAfterMs: null, backReattach: 0, backSelf: 0, backNone: 0 },
    ]);
  });
});

describe('labVerdict', () => {
  it('nothing opened', () => {
    expect(labVerdict(labSummary([{ ...ok, opened: false }]))).toMatch(/No camera opened/);
  });
  it('no freeze at all points at the booth, not the phone', () => {
    expect(labVerdict(labSummary([ok, ok]))).toMatch(/No freeze in 2 flips.*beside the camera/);
  });
  it('names the recipes that never froze', () => {
    const text = labVerdict(labSummary([
      ok, frozen({}), { ...ok, variant: 'overlap' }, { ...ok, variant: 'overlap' },
    ]));
    expect(text).toMatch(/1 of 4 flips froze \(the booth's own way: 1 of 2\)/);
    expect(text).toMatch(/never froze: overlap/);
  });
  it('every recipe froze', () => {
    expect(labVerdict(labSummary([frozen({}), frozen({ variant: 'wait0' })]))).toMatch(/Every recipe froze/);
  });
  it('the booth\'s own way clean while another recipe froze', () => {
    expect(labVerdict(labSummary([ok, ok, frozen({ variant: 'webgl' })]))).toMatch(/did not freeze on a bare page/);
  });
});
