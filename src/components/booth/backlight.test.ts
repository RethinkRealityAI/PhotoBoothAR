import { afterEach, describe, expect, it, vi } from 'vitest';
import { BacklightLift, drawLiftOnce } from './backlight';

vi.mock('../../lib/telemetry', () => ({ track: vi.fn() }));

/** A drawing context that counts its full-size passes and takes `ms` for each. */
function stage(ms: number) {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const made: unknown[] = [];
  const context = () => ({ canvas: {}, save() {}, restore() {}, fillRect() {}, drawImage() {} });
  vi.stubGlobal('document', { createElement: () => { const c = context(); made.push(c); return { getContext: () => c }; } });
  const ctx = { ...context(), passes: 0, drawImage() { this.passes++; now += ms; } };
  return { ctx: ctx as unknown as CanvasRenderingContext2D & { passes: number }, made };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('backlight lift', () => {
  it('costs nothing, not even a canvas, until there is light to give back', () => {
    const { ctx, made } = stage(0);
    const l = new BacklightLift();
    l.ease(0);
    l.draw(ctx, 720, 1280);
    drawLiftOnce(ctx, 1080, 1920, 0);
    expect([ctx.passes, made.length]).toEqual([0, 0]);
  });
  it('is one full-size pass a frame, and keeps going on a fast phone', () => {
    const { ctx, made } = stage(0.2);
    const l = new BacklightLift();
    for (let i = 0; i < 200; i++) { l.ease(1); l.draw(ctx, 720, 1280); }
    expect([l.now, ctx.passes, made.length]).toEqual([1, 200, 1]);
  });
  it('stops in the preview where it is slow, and still does the photo', () => {
    const { ctx } = stage(12);
    const l = new BacklightLift();
    for (let i = 0; i < 200; i++) { l.ease(1); l.draw(ctx, 720, 1280); }
    expect(ctx.passes).toBeLessThan(50);
    const before = ctx.passes;
    drawLiftOnce(ctx, 1080, 1920, l.now);
    expect(ctx.passes).toBe(before + 1);
  });
});
