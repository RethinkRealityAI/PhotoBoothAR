import { describe, expect, it } from 'vitest';
import {
  AUTO_EV_MIN, PICTURE_ZOOM, SAMPLE_H, SAMPLE_W, brightnessLabel, cameraZoomUseful, clampZoom, lensAfterPinch, nextAutoEv, nextZoomStop, pinchZoom,
  readPicture, shareAbove, snapEv, toneFor, wideLensRange, wideStop, zoomLabel, zoomRange, zoomStops,
} from './boothPicture';

/** A picture whose top rows are `sky` and the rest `rest`, as shot at `ev`: scene light, clipped at 255. */
function shot(ev: number, scene: { sky: number; skyRows: number; rest: number }) {
  const px = new Uint8ClampedArray(SAMPLE_W * SAMPLE_H * 4);
  const gain = 2 ** (ev / 2.2);
  for (let i = 0; i < SAMPLE_W * SAMPLE_H; i++) {
    const v = (Math.floor(i / SAMPLE_W) < scene.skyRows ? scene.sky : scene.rest) * gain;
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
    px[i * 4 + 3] = 255;
  }
  return readPicture(px)!;
}
function settle(scene: { sky: number; skyRows: number; rest: number }, from = 0) {
  const seen: number[] = [];
  let ev = from;
  for (let i = 0; i < 40; i++) { ev = nextAutoEv(ev, shot(ev, scene)); seen.push(ev); }
  return seen;
}

describe('automatic exposure', () => {
  it('leaves a normal picture alone', () => {
    expect(settle({ sky: 200, skyRows: 8, rest: 120 }).every((e) => e === 0)).toBe(true);
  });
  it('takes exposure off a blown-out background until it holds, then stays put', () => {
    const seen = settle({ sky: 285, skyRows: 8, rest: 145 });
    const end = seen.at(-1)!;
    expect(end).toBeLessThan(0);
    expect(end).toBeGreaterThan(AUTO_EV_MIN);
    expect(shareAbove(shot(end, { sky: 285, skyRows: 8, rest: 145 }), 245)).toBe(0);
    expect(new Set(seen.slice(10)).size).toBe(1);
  });
  it('never pulses, whatever the scene', () => {
    for (let sky = 200; sky <= 600; sky += 7) {
      for (const rest of [40, 75, 82, 90, 110, 160, 230]) {
        for (const from of [0, -0.4, -1]) {
          expect(new Set(settle({ sky, skyRows: 6, rest }, from).slice(15)).size, `${sky}/${rest}/${from}`).toBe(1);
        }
      }
    }
  });
  it('stops at one stop, and before the guest gets dark', () => {
    expect(settle({ sky: 900, skyRows: 8, rest: 200 }).at(-1)).toBe(AUTO_EV_MIN);
    const end = settle({ sky: 900, skyRows: 8, rest: 90 }).at(-1)!;
    expect(shot(end, { sky: 900, skyRows: 8, rest: 90 }).subject).toBeGreaterThanOrEqual(79);
    expect(settle({ sky: 900, skyRows: 8, rest: 60 }).at(-1)).toBe(0);
  });
  it('gives the exposure back when the bright background is gone', () => {
    expect(settle({ sky: 150, skyRows: 8, rest: 120 }, -1).at(-1)).toBe(0);
  });
  it('ignores a sample of the wrong size', () => {
    expect(readPicture(new Uint8Array(16))).toBeNull();
  });
});

describe('brightness', () => {
  it('snaps to what the camera takes', () => {
    expect(snapEv(-0.6, { min: -2, max: 2, step: 1 / 3 })).toBe(-0.667);
    expect(snapEv(2, { min: -1, max: 1, step: 0.1 })).toBe(1);
  });
  it('darkens and lightens the picture evenly, and 0 is untouched', () => {
    expect(toneFor(0)).toBe(0);
    expect(toneFor(-2)).toBe(-0.9);
    expect(toneFor(2)).toBe(0.9);
    expect(toneFor(9)).toBe(1);
  });
  it('says Auto at 0', () => {
    expect(brightnessLabel(0)).toBe('Auto');
    expect(brightnessLabel(-0.6)).toBe('−0.6');
    expect(brightnessLabel(1)).toBe('+1.0');
  });
});

describe('zoom', () => {
  const wide = zoomRange({ min: 0.6, max: 8, oneX: 1 });
  it('uses the camera range in x, capped, and the picture where there is none', () => {
    expect(wide).toEqual({ min: 0.6, max: 5 });
    expect(zoomRange({ min: 100, max: 400, oneX: 100 })).toEqual({ min: 1, max: 4 });
    expect(zoomRange(null)).toBe(PICTURE_ZOOM);
    expect(cameraZoomUseful({ max: 1.5, oneX: 1 })).toBe(false);
    expect(cameraZoomUseful(null)).toBe(false);
  });
  it('steps through the stops and round again', () => {
    expect(zoomStops(wide)).toEqual([1, 2, 3]);
    expect(nextZoomStop(0.6, wide)).toBe(1);
    expect(nextZoomStop(1, wide)).toBe(2);
    expect(nextZoomStop(1.7, wide)).toBe(2);
    expect(nextZoomStop(3, wide)).toBe(1);
    expect(nextZoomStop(3, PICTURE_ZOOM)).toBe(1);
  });
  it('follows a pinch inside the range and settles on exactly 1x', () => {
    expect(pinchZoom(1, 100, 170, PICTURE_ZOOM)).toBe(1.7);
    expect(pinchZoom(2, 100, 900, PICTURE_ZOOM)).toBe(3);
    expect(pinchZoom(1, 100, 20, PICTURE_ZOOM)).toBe(1);
    expect(pinchZoom(2, 100, 51, PICTURE_ZOOM)).toBe(1);
    expect(pinchZoom(2, 0, 50, PICTURE_ZOOM)).toBe(2);
    expect(clampZoom(Number.NaN, PICTURE_ZOOM)).toBe(1);
  });
  it('offers wider than 1x only where a camera or a lens can do it', () => {
    expect(wideStop(wide, false)).toBe(0.6);
    expect(wideStop(zoomRange({ min: 0.5, max: 10, oneX: 1 }), true)).toBe(0.5);
    expect(wideStop(PICTURE_ZOOM, true)).toBe(0.5);
    expect(wideStop(PICTURE_ZOOM, false)).toBeNull();
    expect(wideLensRange(PICTURE_ZOOM)).toEqual({ min: 0.5, max: 1.5 });
  });
  it('changes lens at the end of a pinch, and not on a small one', () => {
    expect([0.4, 0.8, 0.9, 1, 2].map((z) => lensAfterPinch(z, false))).toEqual(['wide', 'wide', 'main', 'main', 'main']);
    expect([0.4, 0.9, 1, 1.4].map((z) => lensAfterPinch(z, true))).toEqual(['wide', 'wide', 'main', 'main']);
  });
  it('labels', () => {
    expect([zoomLabel(1), zoomLabel(1.72), zoomLabel(0.6)]).toEqual(['1×', '1.7×', '.6×']);
  });
});
