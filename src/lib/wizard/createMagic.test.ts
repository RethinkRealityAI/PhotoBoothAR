import { describe, expect, it } from 'vitest';
import { beamyLine, creationSteps, magicField, previewAllowed, wallSamples } from './createMagic';

const xmas = { id: 'christmas', label: 'Christmas', themed: true };
const plain = { id: 'general', label: 'Any event', themed: false };

describe('creationSteps', () => {
  it('never ticks a step before the call behind it returns', () => {
    expect(creationSteps(xmas, 'Office Party', 18, 'creating').map((s) => s.state)).toEqual(['active', 'todo', 'todo']);
    expect(creationSteps(xmas, 'Office Party', 18, 'setup').map((s) => s.state)).toEqual(['done', 'active', 'active']);
    expect(creationSteps(xmas, 'Office Party', 18, 'done').map((s) => s.state)).toEqual(['done', 'done', 'done']);
  });

  it('names the event, the theme and the Looks count', () => {
    const [a, b] = creationSteps(xmas, '  Office Party ', 18, 'setup');
    expect(a.label).toBe('Creating “Office Party”');
    expect(b.label).toBe('Dressing it for Christmas with 18 Looks');
    expect(creationSteps(plain, '', 12, 'setup')[1].label).toBe('Adding 12 Looks to your booth');
    expect(creationSteps(plain, '', 12, 'creating')[0].label).toBe('Creating “your event”');
  });
});

describe('beamyLine', () => {
  it('fits a two-line phone bubble for every kit and phase', () => {
    for (const k of ['general', 'birthday', 'wedding', 'christmas', 'holiday-party', 'unknown']) {
      for (const p of ['creating', 'setup', 'done'] as const) {
        expect(beamyLine(k, p).length).toBeLessThanOrEqual(60);
      }
    }
    expect(beamyLine('christmas', 'creating')).toMatch(/snow/);
  });
});

describe('magicField', () => {
  it('is deterministic, clamped and in bounds', () => {
    expect(magicField(24)).toEqual(magicField(24));
    expect(magicField(0)).toHaveLength(1);
    expect(magicField(500)).toHaveLength(60);
    for (const [x, s, t, d] of magicField(60)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(s).toBeGreaterThan(0);
      expect(t).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(0);
    }
  });
});

describe('previewAllowed', () => {
  it('runs on deploy previews and locally, never on production', () => {
    expect(previewAllowed('deploy-preview-170--beamwall.netlify.app')).toBe(true);
    expect(previewAllowed('localhost')).toBe(true);
    expect(previewAllowed('beamwall.app')).toBe(false);
    expect(previewAllowed('www.beamwall.app')).toBe(false);
    expect(previewAllowed('beamwall.netlify.app')).toBe(false);
    expect(previewAllowed('deploy-preview-1--evil.netlify.app')).toBe(false);
    expect(previewAllowed('main--beamwall.netlify.app')).toBe(false);
  });

  it('runs on the branded preview address too', () => {
    expect(previewAllowed('deploy-preview-214.preview.beamwall.app')).toBe(true);
    expect(previewAllowed('preview.beamwall.app')).toBe(false);
    expect(previewAllowed('deploy-preview-214.preview.beamwall.app.evil.com')).toBe(false);
    expect(previewAllowed('deploy-preview-x.preview.beamwall.app')).toBe(false);
    expect(previewAllowed('')).toBe(false);
  });
});

describe('wallSamples', () => {
  it('gives six shots for every kit and falls back for unknown ids', () => {
    for (const k of ['general', 'birthday', 'wedding', 'christmas', 'holiday-party', 'nope']) {
      const s = wallSamples(k);
      expect(s).toHaveLength(6);
      for (const p of s) expect(p).toMatch(/^\/starters\/[a-z-]+\.webp$/);
      expect(s.join()).not.toMatch(/santa|elf|father-christmas/);
    }
  });
});
