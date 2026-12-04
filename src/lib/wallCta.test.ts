import { describe, expect, it } from 'vitest';
import { contrast, wallCtaBase, wallCtaColors } from './wallCta';
import { THEME_PACKS } from './themePacks';

const rgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function hueOf(h: string): number {
  const [r, g, b] = rgb(h).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
}

describe('wallCtaBase', () => {
  it('uses the pack pick for every theme pack', () => {
    for (const p of THEME_PACKS) {
      const base = wallCtaBase(p.colors.accent, [p.colors.accent], p.id);
      expect(base).toMatch(/^#[0-9A-F]{6}$/);
      expect(base).not.toBe(p.colors.accent.toUpperCase());
    }
    expect(wallCtaBase('#E2B04A', [], 'island-golden-hour')).toBe('#2FB3A0');
  });

  it("prefers the host's own distinct accent over a computed one", () => {
    expect(wallCtaBase('#D4AF37', ['#D4AF37', '#E8C766', '#2E8B57'])).toBe('#2E8B57');
  });

  it('ignores close or greyish extra accents and turns the hue instead', () => {
    const out = wallCtaBase('#D4AF37', ['#D4AF37', '#E8C766', '#888888']);
    const gap = Math.abs(hueOf(out) - hueOf('#D4AF37'));
    expect(Math.round(Math.min(gap, 360 - gap))).toBeGreaterThanOrEqual(178);
  });

  it('falls back safely on neutral or bad input', () => {
    expect(wallCtaBase('#FFFFFF')).toBe('#8B9CFF');
    expect(wallCtaBase('not a colour', [])).toBe('#8B9CFF');
    expect(wallCtaBase(undefined, [null, 7])).toBe('#8B9CFF');
  });

  it('reads rgb() from a computed style and falls back past unparseable values', () => {
    expect(wallCtaBase('rgb(212, 175, 55)')).toBe(wallCtaBase('#D4AF37'));
    expect(wallCtaBase('oklch(0.7 0.1 80)', ['#D4AF37'])).toBe(wallCtaBase('#D4AF37'));
  });
});

describe('wallCtaColors', () => {
  it('passes AA on both gradient ends across the whole colour wheel', () => {
    for (let h = 0; h < 360; h += 10) {
      // A saturated accent at this hue; the button is its complement.
      const c = (h2: number) => {
        const s = 0.8, l = 0.5;
        const k = (n: number) => (n + h2 / 30) % 12;
        const a = s * Math.min(l, 1 - l);
        const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
        return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      };
      const out = wallCtaColors(c(h));
      expect(contrast(rgb(out.text), rgb(out.from))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(out.text), rgb(out.to))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('passes AA for every theme pack', () => {
    for (const p of THEME_PACKS) {
      const out = wallCtaColors(p.colors.accent, [p.colors.accent], p.id);
      expect(contrast(rgb(out.text), rgb(out.from))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(out.text), rgb(out.to))).toBeGreaterThanOrEqual(4.5);
      expect(out.glowRgb).toMatch(/^\d+, \d+, \d+$/);
    }
  });
});
