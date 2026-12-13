import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyTarget,
  applyTemplate,
  cardSize,
  contrastRatio,
  defaultDesign,
  exportFileName,
  formatCardDate,
  normalizeDesign,
  normalizeLink,
  QR_OCCASIONS,
  QR_SIZES,
  QR_TEMPLATES,
  targetUrl,
  TARGET_INFO,
  templateById,
  type QrCardDesign,
} from './model';
import { backdropAt, fitText, inkOver, MAX_SCRIM, MIN_QR_IN, MIN_TEXT, planCard, planImages, TARGET_CONTRAST, type CardOp, type Measure, type Rect } from './layout';
import { qrMatrix, qrRuns } from './qrMatrix';
import { buildPdf, pdfString } from './pdf';

/** A stand-in for canvas measureText: proportional, a little wider in capitals. */
const measure: Measure = (text, _font, size) => {
  let w = 0;
  for (const ch of text) w += ch === ' ' ? 0.28 : /[A-Z]/.test(ch) ? 0.68 : 0.52;
  return w * size;
};

const EVENT = { name: 'Adaeze & Tunde', date: '2026-07-12' };
const URL_ = 'https://beamwall.app/e/ada-tunde/welcome';

const inside = (r: Rect, W: number, H: number) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01;
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const textRect = (op: Extract<CardOp, { kind: 'text' }>): Rect => ({ x: op.x, y: op.y, w: op.w, h: op.lines.length * op.size * op.lineHeight });

describe('template library', () => {
  it('has unique ids and at least two looks for every major occasion', () => {
    const ids = QR_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const o of ['wedding', 'birthday', 'anniversary', 'retirement', 'corporate', 'launch', 'christmas', 'halloween', 'graduation'] as const) {
      expect(QR_TEMPLATES.filter((t) => t.occasion === o).length, o).toBeGreaterThanOrEqual(2);
    }
    for (const t of QR_TEMPLATES) expect(QR_OCCASIONS).toContain(t.occasion);
  });

  it('ships a full-page scene in both orientations for every template', () => {
    for (const t of QR_TEMPLATES) {
      for (const a of [t.art.portrait, t.art.landscape]) {
        expect(a, t.id).toBeDefined();
        for (const src of [a.src, a.thumb]) expect(existsSync(join(process.cwd(), 'public', src)), `${t.id} → ${src}`).toBe(true);
        // The spot sits wholly inside the picture.
        const half = a.spot.s / 2;
        expect(a.spot.x - half, t.id).toBeGreaterThan(0);
        expect(a.spot.x + half, t.id).toBeLessThan(1);
        expect(a.spot.y - half * a.aspect, t.id).toBeGreaterThan(0);
        expect(a.spot.y + half * a.aspect, t.id).toBeLessThan(1);
      }
      expect(t.art.portrait.aspect, t.id).toBeLessThan(1);
      expect(t.art.landscape.aspect, t.id).toBeGreaterThan(1);
    }
  });

  it('knows how light every part of every scene is (for placing and inking the words)', () => {
    for (const t of QR_TEMPLATES) {
      for (const [o, a] of [['portrait', t.art.portrait], ['landscape', t.art.landscape]] as const) {
        const g = a.backdrop;
        expect(g, `${t.id} ${o} has no backdrop grid: run scripts/qr-card-art/backdrop-grid.py`).toBeDefined();
        if (g === undefined) continue;
        expect(atob(g.cells).length, `${t.id} ${o}`).toBe(g.cols * g.rows);
      }
    }
  });

  it('prints every code dark-on-light with scanner-safe contrast against its painted spot', () => {
    for (const t of QR_TEMPLATES) {
      for (const a of [t.art.portrait, t.art.landscape]) {
        expect(contrastRatio(t.palette.qrInk, a.face), `${t.id} on ${a.face}`).toBeGreaterThanOrEqual(7);
      }
    }
  });
});

describe('design model', () => {
  it('starts from the event and the welcome link', () => {
    const d = defaultDesign(EVENT);
    expect(d.copy.names).toBe('Adaeze & Tunde');
    expect(d.copy.date).toMatch(/12 July 2026/);
    expect(d.target).toBe('welcome');
    expect(d.copy.message).toBe(TARGET_INFO.welcome.message);
  });

  it('formats dates without shifting a day across time zones', () => {
    expect(formatCardDate('2026-07-12')).toMatch(/Sunday.*12 July 2026/);
    expect(formatCardDate('2026-07-12T23:30:00-05:00')).toMatch(/12 July 2026/);
    expect(formatCardDate('')).toBe('');
    expect(formatCardDate(null)).toBe('');
    expect(formatCardDate('soon')).toBe('');
  });

  it('normalizes anything stored back into a valid design', () => {
    expect(normalizeDesign(null, EVENT)).toEqual(defaultDesign(EVENT));
    expect(normalizeDesign('junk', EVENT)).toEqual(defaultDesign(EVENT));
    const d = normalizeDesign({ templateId: 'nope', orientation: 'sideways', size: '9x9', accent: 'red', target: 'moon', copy: { headline: 42, names: 'x'.repeat(500) } }, EVENT);
    expect(d.templateId).toBe(QR_TEMPLATES[0].id);
    expect(d.orientation).toBe('portrait');
    expect(d.size).toBe('5x7');
    expect(d.accent).toBeNull();
    expect(d.target).toBe('welcome');
    expect(d.copy.headline).toBe(QR_TEMPLATES[0].headline);
    expect(d.copy.names.length).toBe(60);
    const round = normalizeDesign(JSON.parse(JSON.stringify({ ...defaultDesign(EVENT, 'pumpkin-moon'), accent: '#ABCDEF', orientation: 'landscape' })), EVENT);
    expect(round.templateId).toBe('pumpkin-moon');
    expect(round.accent).toBe('#ABCDEF');
    expect(round.orientation).toBe('landscape');
  });

  it('keeps words the host wrote when the template changes', () => {
    const d = defaultDesign(EVENT, 'garden-vows');
    const swapped = applyTemplate(d, 'pumpkin-moon');
    expect(swapped.copy.headline).toBe(templateById('pumpkin-moon').headline);
    const own = applyTemplate({ ...d, copy: { ...d.copy, headline: 'Our day' } }, 'pumpkin-moon');
    expect(own.copy.headline).toBe('Our day');
    expect(own.copy.names).toBe(d.copy.names);
    expect(own.copy.message).toBe(d.copy.message);
  });

  it('swaps the message with the link only while it is still the default', () => {
    const d = defaultDesign(EVENT);
    expect(applyTarget(d, 'upload').copy.message).toBe(TARGET_INFO.upload.message);
    const own: QrCardDesign = { ...d, copy: { ...d.copy, message: 'Mine' } };
    expect(applyTarget(own, 'upload').copy.message).toBe('Mine');
  });

  it('only encodes real web links', () => {
    expect(normalizeLink('beamwall.app/e/x')).toBe('https://beamwall.app/e/x');
    expect(normalizeLink(' https://a.co ')).toBe('https://a.co/');
    expect(normalizeLink('javascript:alert(1)')).toBeNull();
    expect(normalizeLink('localhost')).toBeNull();
    expect(normalizeLink('')).toBeNull();
    expect(targetUrl('booth', 'https://beamwall.app/e/x/', '')).toBe('https://beamwall.app/e/x/booth');
    expect(targetUrl('custom', 'https://beamwall.app/e/x', 'rsvp.example.com')).toBe('https://rsvp.example.com/');
    expect(targetUrl('welcome', null, '')).toBeNull();
  });

  it('names downloads after the couple, size and orientation', () => {
    expect(exportFileName(defaultDesign(EVENT), 'pdf')).toBe('adaeze-tunde-qr-card-5x7-portrait.pdf');
    expect(exportFileName({ ...defaultDesign(null), copy: { ...defaultDesign(null).copy, names: '', headline: '' } }, 'png')).toBe('beamwall-qr-card-5x7-portrait.png');
  });
});

describe('inkOver', () => {
  const LIGHT = '#FFF6EC';
  const DARK = '#1B1640';
  it('picks light ink on dark art and dark ink on pale art, with no shade', () => {
    expect(inkOver(LIGHT, DARK, { lo: 0.01, hi: 0.03, busy: 0.05 }, 4.5, 'dark')).toMatchObject({ tone: 'light', scrim: 0 });
    expect(inkOver(LIGHT, DARK, { lo: 0.7, hi: 0.8, busy: 0.05 }, 4.5, 'light')).toMatchObject({ tone: 'dark', scrim: 0 });
  });
  it('shades words over art that spans dark to bright (the edge of a moon), and the shade reaches the target', () => {
    const k = inkOver(LIGHT, DARK, { lo: 0.02, hi: 0.75, busy: 0.6 }, 4.5, 'light');
    expect(k.tone).toBe('light');
    expect(k.scrim).toBeGreaterThan(0.3);
    expect(k.contrast).toBeGreaterThanOrEqual(4.49);
  });
  it('gives busy art a little shade even when the contrast already passes', () => {
    expect(inkOver(LIGHT, DARK, { lo: 0.0, hi: 0.05, busy: 0.5 }, 4.5, 'light').scrim).toBeGreaterThan(0);
  });
  it('keeps the old fixed ink when a scene has no grid', () => {
    expect(inkOver(LIGHT, DARK, null, 4.5, 'dark')).toEqual({ tone: 'dark', scrim: 0, contrast: 0 });
  });
});

describe('the moon card (moonlit-arch, portrait)', () => {
  it('never prints the message on the moon or its glow', () => {
    const t = templateById('moonlit-arch');
    for (const size of QR_SIZES.map((s) => s.id)) {
      const d = { ...defaultDesign(EVENT, t.id), orientation: 'portrait' as const, size };
      const plan = planCard(d, t, measure);
      const scene = plan.ops.find((o): o is Extract<CardOp, { kind: 'scene' }> => o.kind === 'scene');
      const msg = plan.ops.find((o): o is Extract<CardOp, { kind: 'text' }> => o.kind === 'text' && o.role === 'message');
      expect(scene).toBeDefined();
      expect(msg).toBeDefined();
      if (scene === undefined || msg === undefined) continue;
      const bg = backdropAt(t.art.portrait, scene.rect, textRect(msg));
      // Under the message: night sky, nothing near moonlight.
      expect(bg?.hi ?? 1, size).toBeLessThan(0.3);
      expect(msg.scrim, size).toBe(0);
    }
  });
});

describe('fitText', () => {
  const font = { family: 'X', weight: 400, style: 'normal' as const };
  it('shrinks until the text fits its lines', () => {
    const f = fitText('A rather long headline for a small card', font, 40, 20, 2, 300, measure);
    expect(f.lines.length).toBeLessThanOrEqual(2);
    expect(f.size).toBeLessThanOrEqual(40);
    for (const l of f.lines) expect(measure(l, font, f.size)).toBeLessThanOrEqual(300.01);
  });
  it('cuts with an ellipsis instead of overflowing at the floor size', () => {
    const f = fitText('word '.repeat(80), font, 20, 18, 2, 200, measure);
    expect(f.lines.length).toBe(2);
    expect(f.lines[1].endsWith('…')).toBe(true);
    for (const l of f.lines) expect(measure(l, font, f.size)).toBeLessThanOrEqual(200.01);
  });
  it('returns nothing for empty text', () => {
    expect(fitText('   ', font, 20, 10, 2, 100, measure).lines).toEqual([]);
  });
});

describe('planCard (every template × orientation × size)', () => {
  const longCopy = {
    headline: 'Share every photo from our wonderful celebration',
    names: 'Oluwadamilola & Christopher-Alexander',
    date: 'Saturday 12 September 2026',
    message: 'Scan the code with your phone camera to open the photo booth and send your shots to the big screen.',
  };
  for (const t of QR_TEMPLATES) {
    for (const orientation of ['portrait', 'landscape'] as const) {
      for (const size of QR_SIZES.map((s) => s.id)) {
        for (const copy of ['default', 'long'] as const) {
          it(`${t.id} ${orientation} ${size} ${copy}`, () => {
            const base = { ...defaultDesign(EVENT, t.id), orientation, size };
            const d = copy === 'long' ? { ...base, copy: longCopy } : base;
            const plan = planCard(d, t, measure);
            const a = orientation === 'portrait' ? t.art.portrait : t.art.landscape;
            const { w: W, h: H } = cardSize(size, orientation);
            expect(plan.w).toBe(W);
            expect(plan.h).toBe(H);
            // The code: square, big enough, on the card, painted once.
            expect(plan.qr.w).toBeCloseTo(plan.qr.h, 5);
            expect(plan.qr.w).toBeGreaterThanOrEqual(MIN_QR_IN * 100 - 0.01);
            expect(inside(plan.qr, W, H)).toBe(true);
            expect(plan.ops.filter((o) => o.kind === 'qr')).toHaveLength(1);
            // ...printed on the painting's own spot: its centre lies on the spot.
            const qx = plan.qr.x + plan.qr.w / 2;
            const qy = plan.qr.y + plan.qr.h / 2;
            expect(qx).toBeGreaterThan(plan.spot.x);
            expect(qx).toBeLessThan(plan.spot.x + plan.spot.w);
            expect(qy).toBeGreaterThan(plan.spot.y);
            expect(qy).toBeLessThan(plan.spot.y + plan.spot.h);
            // The scene covers the whole card.
            const scene = plan.ops.find((o): o is Extract<CardOp, { kind: 'scene' }> => o.kind === 'scene');
            expect(scene?.src).toBe(a.src);
            expect(scene !== undefined && scene.rect.x <= 0.01 && scene.rect.y <= 0.01 && scene.rect.x + scene.rect.w >= W - 0.01 && scene.rect.y + scene.rect.h >= H - 0.01).toBe(true);
            for (const op of plan.ops) {
              if (op.kind === 'text') {
                const r = textRect(op);
                expect(inside(r, W, H), `${op.role} leaves the card`).toBe(true);
                expect(overlap(r, plan.qr), `${op.role} covers the code`).toBe(false);
                expect(overlap(r, plan.spot), `${op.role} covers the code's spot`).toBe(false);
                expect(['headline', 'names', 'date', 'message']).toContain(op.role);
                for (const l of op.lines) expect(measure(l.toUpperCase() === l ? l : l, op.font, op.size)).toBeLessThanOrEqual(op.w * 1.5);
                // Readable on the art under it, at a size that prints legibly.
                expect(op.contrast, `${op.role} contrast on the art`).toBeGreaterThanOrEqual(TARGET_CONTRAST[op.role] - 0.01);
                expect(op.scrim).toBeGreaterThanOrEqual(0);
                expect(op.scrim).toBeLessThanOrEqual(MAX_SCRIM);
                expect(op.size, `${op.role} too small to print`).toBeGreaterThanOrEqual(MIN_TEXT[op.role] - 0.01);
              }
            }
            // Text blocks never overlap each other.
            const texts = plan.ops.filter((o): o is Extract<CardOp, { kind: 'text' }> => o.kind === 'text').map(textRect);
            for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
              expect(overlap(texts[i], texts[j]), `text ${i} overlaps text ${j}`).toBe(false);
            }
            expect(planImages(plan)).toEqual([a.src]);
            expect(planImages(planCard(d, t, measure, { thumb: true }))).toEqual([a.thumb]);
          });
        }
      }
    }
  }
});

describe('qrMatrix', () => {
  it('encodes with finder patterns in three corners', () => {
    const m = qrMatrix(URL_);
    expect(m.size).toBeGreaterThanOrEqual(21);
    const finder = (r0: number, c0: number) => {
      for (let i = 0; i < 7; i++) {
        expect(m.dark(r0, c0 + i)).toBe(true);
        expect(m.dark(r0 + 6, c0 + i)).toBe(true);
        expect(m.dark(r0 + i, c0)).toBe(true);
        expect(m.dark(r0 + i, c0 + 6)).toBe(true);
      }
      expect(m.dark(r0 + 1, c0 + 1)).toBe(false);
      expect(m.dark(r0 + 3, c0 + 3)).toBe(true);
    };
    finder(0, 0);
    finder(0, m.size - 7);
    finder(m.size - 7, 0);
  });
  it('runs cover exactly the dark modules', () => {
    const m = qrMatrix('https://beamwall.app');
    let dark = 0;
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.dark(r, c)) dark++;
    expect(qrRuns(m).reduce((s, x) => s + x.len, 0)).toBe(dark);
  });
});

describe('buildPdf', () => {
  it('writes a well-formed single page with a correct xref', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const bytes = buildPdf({ wIn: 5, hIn: 7, unitsPerIn: 100, jpeg, jpegW: 1500, jpegH: 2100, qr: { ink: '#14121C', rects: [{ x: 100, y: 100, w: 10, h: 10 }] }, title: 'Ada & Tunde (QR) — card' });
    const latin = new TextDecoder('latin1').decode(bytes);
    expect(latin.startsWith('%PDF-1.4')).toBe(true);
    expect(latin.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(latin).toContain('/MediaBox [0 0 360 504]');
    expect(latin).toContain('/Width 1500 /Height 2100');
    // Vector module: x 100u = 72pt, y flipped: 504 - (110 * 0.72) = 424.8
    expect(latin).toContain('72 424.8 7.2 7.2 re');
    const startxref = Number(/startxref\n(\d+)/.exec(latin)?.[1]);
    expect(latin.slice(startxref, startxref + 4)).toBe('xref');
    const entries = [...latin.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(entries).toHaveLength(6);
    entries.forEach((off, i) => expect(latin.slice(off, off + 7)).toBe(`${i + 1} 0 obj`));
  });
  it('escapes and strips the title', () => {
    expect(pdfString('A (b) \\ c — é')).toBe('(A \\(b\\) \\\\ c  e)');
  });
});

describe('withPngDpi', () => {
  it('inserts a valid pHYs chunk after IHDR', async () => {
    const { withPngDpi, crc32 } = await import('./png');
    const sharp = (await import('sharp')).default;
    const png = new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#ffffff' } }).png().toBuffer());
    const out = withPngDpi(png, 300);
    const meta = await sharp(Buffer.from(out)).metadata();
    expect(meta.density).toBe(300);
    expect(meta.width).toBe(4);
    // Idempotent: stamping twice leaves exactly one pHYs.
    const twice = withPngDpi(out, 300);
    expect(twice.length).toBe(out.length);
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
    expect(withPngDpi(new Uint8Array([1, 2, 3]), 300)).toEqual(new Uint8Array([1, 2, 3]));
  });
});
