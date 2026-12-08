import { describe, it, expect } from 'vitest';
import { cropImageStyle, fitZoom, clampCrop, zoomAbout, cropNeedsBackdrop, MAX_ZOOM } from './framePreview';
import { DEFAULT_CROP } from '../booth/capture';

/** Parse a "12.5%" string back to a number. */
function pct(v: unknown): number {
  return parseFloat(String(v).replace('%', ''));
}

describe('cropImageStyle (WYSIWYG preview transform)', () => {
  it('a 9:16 image at defaults exactly fills the frame box', () => {
    const s = cropImageStyle(DEFAULT_CROP, 1080, 1920);
    expect(pct(s.left)).toBeCloseTo(0);
    expect(pct(s.top)).toBeCloseTo(0);
    expect(pct(s.width)).toBeCloseTo(100);
    expect(pct(s.height)).toBeCloseTo(100);
    expect(s.transform).toBeUndefined(); // no rotation → no transform
  });

  it('a landscape image overflows horizontally and stays centered', () => {
    const s = cropImageStyle(DEFAULT_CROP, 1920, 1080, );
    expect(pct(s.width)).toBeGreaterThan(100);
    expect(pct(s.height)).toBeCloseTo(100);
    // centered: left + width/2 = 50%
    expect(pct(s.left) + pct(s.width) / 2).toBeCloseTo(50);
    expect(pct(s.top)).toBeCloseTo(0);
  });

  it('zoom scales the drawn size about the centre', () => {
    const base = cropImageStyle({ ...DEFAULT_CROP, zoom: 1 }, 1080, 1920);
    const zoomed = cropImageStyle({ ...DEFAULT_CROP, zoom: 2 }, 1080, 1920);
    expect(pct(zoomed.width)).toBeCloseTo(pct(base.width) * 2);
    expect(pct(zoomed.height)).toBeCloseTo(pct(base.height) * 2);
    // still centred
    expect(pct(zoomed.left) + pct(zoomed.width) / 2).toBeCloseTo(50);
    expect(pct(zoomed.top) + pct(zoomed.height) / 2).toBeCloseTo(50);
  });

  it('pan shifts by the requested fraction of the frame', () => {
    const centered = cropImageStyle({ ...DEFAULT_CROP, zoom: 1.5 }, 1080, 1920);
    const panned = cropImageStyle({ ...DEFAULT_CROP, zoom: 1.5, offsetX: 0.1, offsetY: -0.2 }, 1080, 1920);
    expect(pct(panned.left) - pct(centered.left)).toBeCloseTo(10); // +0.1 frame width
    expect(pct(panned.top) - pct(centered.top)).toBeCloseTo(-20);  // -0.2 frame height
  });

  it('carries a CSS rotation for quarter turns', () => {
    const s = cropImageStyle({ ...DEFAULT_CROP, rotation: 90 }, 1920, 1080);
    expect(s.transform).toBe('rotate(90deg)');
    expect(s.transformOrigin).toBe('center center');
  });

  it('never lets a stylesheet cap squash the photo (natural proportions)', () => {
    // 3:4 portrait and 4:3 landscape phone shots overflow the 9:16 box.
    for (const [w, h] of [[3024, 4032], [4032, 3024], [1080, 1920]]) {
      const s = cropImageStyle(DEFAULT_CROP, w, h);
      expect(s.maxWidth).toBe('none');
      expect(s.maxHeight).toBe('none');
      // Box is 9:16, so drawn aspect = (width% * 9) / (height% * 16).
      const drawn = (pct(s.width) * 9) / (pct(s.height) * 16);
      expect(drawn).toBeCloseTo(w / h, 6);
    }
  });
});

describe('crop math', () => {
  it('fitZoom: whole photo is 1 for 9:16, below 1 otherwise, rotation-aware', () => {
    expect(fitZoom(1080, 1920)).toBeCloseTo(1);
    // 4:3 landscape: cover scale 1920/3024, contain 1080/4032.
    expect(fitZoom(4032, 3024)).toBeCloseTo((1080 / 4032) / (1920 / 3024));
    expect(fitZoom(4032, 3024, 90)).toBeCloseTo(fitZoom(3024, 4032));
  });

  it('clampCrop keeps zoom in [whole photo, MAX] and centres a zoomed-out photo', () => {
    const lo = fitZoom(4032, 3024);
    expect(clampCrop({ ...DEFAULT_CROP, zoom: 0.01 }, 4032, 3024).zoom).toBeCloseTo(lo);
    expect(clampCrop({ ...DEFAULT_CROP, zoom: 99 }, 4032, 3024).zoom).toBe(MAX_ZOOM);
    const out = clampCrop({ ...DEFAULT_CROP, zoom: lo, offsetX: 0.3, offsetY: 0.3 }, 4032, 3024);
    expect(out.offsetX).toBeCloseTo(0);
    expect(out.offsetY).toBeCloseTo(0);
    expect(cropNeedsBackdrop(out)).toBe(true);
    expect(cropNeedsBackdrop(DEFAULT_CROP)).toBe(false);
  });

  it('zoomAbout keeps the pinched point still', () => {
    // A 9:16 photo, zoom 1 → 2 about a point right of centre.
    const c = zoomAbout(DEFAULT_CROP, 2, 0.25, 0.1, 1080, 1920);
    expect(c.zoom).toBe(2);
    // The photo point under P before (P itself at zoom 1, centre 0) stays under P:
    // offset = P - P*2 = -P.
    expect(c.offsetX).toBeCloseTo(-0.25);
    expect(c.offsetY).toBeCloseTo(-0.1);
  });
});
