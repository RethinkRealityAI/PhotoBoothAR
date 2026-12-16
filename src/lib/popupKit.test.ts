/**
 * Pop-up kits: the rules that keep a kit from ever breaking a card, and a
 * check that every kit shipped under public/popup-kits/ is valid, points at
 * files that exist, and draws each piece at its own proportions.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  eventPopupKit,
  KIT_MAX_JSON_BYTES,
  KIT_MAX_LAYERS,
  KIT_MAX_TEXT_CHARS,
  kitFontHref,
  kitImages,
  kitImageUrl,
  kitJsonUrl,
  kitPalette,
  kitRgb,
  kitTabs,
  kitTextFill,
  normalizePopupKit,
  popupKitRef,
} from './popupKit';

const ROOT = resolve(__dirname, '../..');
const PUBLIC = resolve(ROOT, 'public');

const minimal = () => ({
  v: 1,
  id: 'test-kit',
  cover: { src: '/popup-kits/test-kit/cover.webp' },
  layers: [
    { src: '/popup-kits/test-kit/front.webp', d: 0.5, w: 1, h: 0.6, tabs: true },
    { src: '/popup-kits/test-kit/back.webp', d: 0.1, w: 1, h: 1.2 },
  ],
});

describe('kitImageUrl', () => {
  it('accepts art that ships with the site and public storage objects', () => {
    expect(kitImageUrl('/popup-kits/a/sky.webp')).toBe('/popup-kits/a/sky.webp');
    expect(kitImageUrl('/events/ash35/models/finisher-medal.webp')).not.toBeNull();
    expect(kitImageUrl('https://abc.supabase.co/storage/v1/object/public/assets/ev/mcp/sky.png')).toBe(
      'https://abc.supabase.co/storage/v1/object/public/assets/ev/mcp/sky.png',
    );
  });
  it('refuses anything we do not host, and anything that is not a picture', () => {
    for (const bad of [
      '',
      'sky.webp',
      '//evil.example/sky.webp',
      '/popup-kits/../secrets.webp',
      '/popup-kits/a/sky.webp?x=1',
      '/popup-kits/a/sky.webp#x',
      '/popup-kits/a\\sky.webp',
      '/popup-kits/a/kit.json',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'http://abc.supabase.co/storage/v1/object/public/assets/sky.png',
      'https://evil.example/storage/v1/object/public/assets/sky.png',
      'https://abc.supabase.co/storage/v1/object/sign/posts/sky.png',
      'https://abc.supabase.co.evil.example/storage/v1/object/public/assets/sky.png',
      42,
      null,
    ]) {
      expect(kitImageUrl(bad)).toBeNull();
    }
  });
});

describe('kitFontHref', () => {
  it('only a stylesheet under /fonts/', () => {
    expect(kitFontHref('/fonts/theme-packs.css')).toBe('/fonts/theme-packs.css');
    expect(kitFontHref('https://fonts.googleapis.com/css2?family=X')).toBeNull();
    expect(kitFontHref('/fonts/../x.css')).toBeNull();
    expect(kitFontHref('/assets/x.css')).toBeNull();
  });
});

describe('normalizePopupKit', () => {
  it('is total: junk is no kit', () => {
    for (const bad of [null, undefined, 3, 'x', [], {}, { v: 2 }, { ...minimal(), id: 'Bad Id' }, { ...minimal(), cover: {} }]) {
      expect(normalizePopupKit(bad)).toBeNull();
    }
    expect(normalizePopupKit({ ...minimal(), layers: [minimal().layers[0]] })).toBeNull();
    expect(normalizePopupKit({ ...minimal(), cover: { src: 'https://evil.example/c.webp' } })).toBeNull();
  });
  it('fills defaults and orders the layers back to front', () => {
    const kit = normalizePopupKit(minimal())!;
    expect(kit.layers.map((l) => l.d)).toEqual([0.1, 0.5]);
    expect(kit.palette.accent).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(kit.sparks.length).toBeGreaterThan(0);
    expect(kit.box).toBeNull();
    expect(kit.ornamentLayer).toBe(1);
    expect(kit.fonts).toEqual({ display: null, script: null, href: null });
  });
  it('clamps every number, drops bad pieces and caps the counts', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ src: `/popup-kits/a/l${i}.webp`, d: i * 10, w: 99, h: -4, sway: 9 }));
    const kit = normalizePopupKit({
      ...minimal(),
      layers: [...many, { src: 'https://evil.example/x.webp' }, 7],
      box: { d0: 5, d1: 0, w: 50, h: 50, label: 'A VERY LONG LABEL INDEED' },
      ornamentLayer: 99,
      ornaments: Array.from({ length: 20 }, () => ({ src: 'javascript:1', x: 9, len: 9, size: 9 })),
      palette: { bg: 'red', accent: '#12345', glow: '#ABCDEF' },
      fonts: { display: "'Bodoni Moda'", script: 'x; } body { display:none', href: '//evil/x.css' },
    })!;
    expect(kit.layers).toHaveLength(KIT_MAX_LAYERS);
    for (const l of kit.layers) {
      expect(l.d).toBeLessThanOrEqual(1.3);
      expect(l.w).toBeLessThanOrEqual(1.2);
      expect(l.h).toBeGreaterThan(0);
      expect(l.sway).toBeLessThanOrEqual(0.12);
    }
    expect(kit.box!.d1).toBeGreaterThan(kit.box!.d0);
    expect(kit.box!.label.length).toBeLessThanOrEqual(12);
    expect(kit.ornamentLayer).toBe(KIT_MAX_LAYERS - 1);
    expect(kit.ornaments).toHaveLength(8);
    expect(kit.ornaments.every((o) => o.src === null)).toBe(true);
    expect(kit.palette.bg).toBe('#15102A');
    expect(kit.palette.glow).toBe('#ABCDEF');
    expect(kit.fonts).toEqual({ display: "'Bodoni Moda'", script: null, href: null });
  });
  it('lettering: trimmed, capped, control characters out, blanks dropped', () => {
    const kit = normalizePopupKit({
      ...minimal(),
      cover: {
        src: '/popup-kits/a/c.webp',
        texts: [{ t: `  ASH\n${'x'.repeat(200)}`, size: 5, x: -1, font: 'comic', rotate: 400 }, { t: '   ' }, { nope: 1 }],
      },
    })!;
    expect(kit.cover.texts).toHaveLength(1);
    const t = kit.cover.texts[0];
    expect(t.t.length).toBeLessThanOrEqual(KIT_MAX_TEXT_CHARS);
    expect(t.t.startsWith('ASH ')).toBe(true);
    expect(t.size).toBe(0.6);
    expect(t.x).toBe(0);
    expect(t.font).toBe('display');
    expect(t.rotate).toBe(30);
  });
});

describe('where an event keeps its kit', () => {
  it('an id points at the kit that ships with the site', () => {
    expect(kitJsonUrl('ash-35')).toBe('/popup-kits/ash-35/kit.json');
    expect(popupKitRef('ash-35')).toEqual({ kind: 'id', id: 'ash-35', url: '/popup-kits/ash-35/kit.json' });
    expect(popupKitRef('../etc')).toBeNull();
    expect(popupKitRef('https://evil.example/kit')).toBeNull();
  });
  it('an object is the kit itself', () => {
    const ref = popupKitRef(minimal());
    expect(ref?.kind).toBe('inline');
    expect(popupKitRef({ v: 1 })).toBeNull();
    expect(popupKitRef(null)).toBeNull();
  });
  it('eventPopupKit keeps a valid id or kit and nothing else', () => {
    expect(eventPopupKit('ash-35')).toBe('ash-35');
    expect(eventPopupKit('Not An Id')).toBeNull();
    expect(eventPopupKit(undefined)).toBeNull();
    expect(typeof eventPopupKit(minimal())).toBe('object');
  });
});

describe('kit helpers', () => {
  it('tabs hold each tabbed layer to the piece behind it', () => {
    const kit = normalizePopupKit(minimal())!;
    const tabs = kitTabs(kit.layers);
    expect(tabs).toHaveLength(2);
    expect(tabs[0].layer).toBe(1);
    expect(tabs[0].backD).toBe(0.1);
    expect(tabs[0].x).toBeCloseTo(-0.46);
    expect(tabs[1].x).toBeCloseTo(0.46);
    expect(tabs[0].height).toBeLessThan(kit.layers[1].h);
  });
  it('lettering takes the card’s own words', () => {
    expect(kitTextFill('{title}', { title: ' Happy 35th, Ash! ', name: null })).toBe('Happy 35th, Ash!');
    expect(kitTextFill('For {name}', { title: '', name: 'Ash' })).toBe('For Ash');
    expect(kitTextFill('For {name}', { title: '', name: null })).toBe('For');
    expect(kitTextFill('{other}', { title: 'x', name: 'y' })).toBe('{other}');
  });
  it('palette in the shape a card design carries', () => {
    expect(kitRgb('#F1CF77')).toBe('241, 207, 119');
    const kit = normalizePopupKit({ ...minimal(), palette: { bg: '#15102A', accent: '#F1CF77', glow: '#FFE9B0' } })!;
    expect(kitPalette(kit)).toEqual({ bg: '#15102A', fg: '#FFFFFF', accent: '#F1CF77', accentRgb: '241, 207, 119', glow: '#FFE9B0' });
  });
  it('lists every image once', () => {
    const kit = normalizePopupKit({ ...minimal(), wall: '/popup-kits/test-kit/back.webp', paper: '/popup-kits/test-kit/paper.webp' })!;
    const urls = kitImages(kit);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain('/popup-kits/test-kit/paper.webp');
    expect(urls).toHaveLength(4);
  });
});

/** Pixel size of a .webp (VP8, VP8L or VP8X). */
function webpSize(file: string): { w: number; h: number } {
  const b = readFileSync(file);
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') {
    const n = b.readUInt32LE(21);
    return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) };
  }
  throw new Error(`${file}: not a webp`);
}

describe('kits shipped with the site', () => {
  const dir = resolve(PUBLIC, 'popup-kits');
  const ids = existsSync(dir) ? readdirSync(dir).filter((d) => existsSync(resolve(dir, d, 'kit.json'))) : [];

  it('there is at least one', () => {
    expect(ids).toContain('ash-35');
  });

  for (const id of ids) {
    describe(id, () => {
      const body = readFileSync(resolve(dir, id, 'kit.json'), 'utf8');
      const raw = JSON.parse(body) as { layers: unknown[]; cover: { texts?: unknown[] } };
      const kit = normalizePopupKit(raw);

      it('is a valid kit under the size cap, named for its folder', () => {
        expect(body.length).toBeLessThanOrEqual(KIT_MAX_JSON_BYTES);
        expect(kit).not.toBeNull();
        expect(kit!.id).toBe(id);
        expect(popupKitRef(id)?.kind).toBe('id');
      });
      it('loses nothing to validation', () => {
        expect(kit!.layers).toHaveLength(raw.layers.length);
        expect(kit!.cover.texts).toHaveLength(raw.cover.texts?.length ?? 0);
      });
      it('every image exists on disk', () => {
        for (const url of kitImages(kit!)) expect(existsSync(resolve(PUBLIC, `.${url}`)), url).toBe(true);
      });
      it('every piece is drawn at its own proportions (within 2%)', () => {
        for (const l of kit!.layers) {
          const { w, h } = webpSize(resolve(PUBLIC, `.${l.src}`));
          expect(Math.abs(l.w / l.h / (w / h) - 1), l.src).toBeLessThan(0.02);
        }
      });
      it('its font stylesheet ships too', () => {
        if (kit!.fonts.href) expect(existsSync(resolve(PUBLIC, `.${kit!.fonts.href}`))).toBe(true);
      });
    });
  }
});

describe('mirrors outside src/', () => {
  it('card-view passes an inline kit up to the same size the card accepts', () => {
    const src = readFileSync(resolve(ROOT, 'supabase/functions/card-view/index.ts'), 'utf8');
    const m = src.match(/const POPUP_KIT_MAX_JSON = ([0-9_]+);/);
    expect(m).not.toBeNull();
    expect(Number(m![1].replace(/_/g, ''))).toBe(KIT_MAX_JSON_BYTES);
    expect(src).toContain(".select('name, config')");
  });
  it('the Claude connector may write events.config.popupKit', () => {
    const src = readFileSync(resolve(ROOT, 'supabase/functions/beamwall-mcp/core.ts'), 'utf8');
    expect(src).toMatch(/EVENT_CONFIG_KEYS = new Set\(\[[^\]]*'popupKit'/);
  });
});
