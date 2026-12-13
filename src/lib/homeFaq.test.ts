import { describe, expect, it } from 'vitest';
import { FAQ_TOPICS, faqCopy, faqItems, faqJsonLd, keptFor } from './homeFaq';
import { ENTITLEMENTS, PLAN_LABEL } from './plans';
import { KEEPSAKE_PROMISE } from './brandLanding';

describe('homepage FAQ', () => {
  const items = faqItems();

  it('answers the questions the owner named: downloads and what happens after the event', () => {
    const qs = items.map((f) => f.q.toLowerCase());
    expect(qs.some((q) => q.includes('download'))).toBe(true);
    expect(qs.some((q) => q.includes('event is over'))).toBe(true);
  });

  it('gives every question a unique id, a known topic, an answer and a Beamy line', () => {
    expect(new Set(items.map((f) => f.id)).size).toBe(items.length);
    const topics = new Set(FAQ_TOPICS.map((t) => t.id));
    for (const f of items) {
      expect(topics.has(f.topic), f.id).toBe(true);
      expect(f.a.length, f.id).toBeGreaterThan(0);
      expect(f.q.endsWith('?'), f.q).toBe(true);
      // Beamy's bubble is a short line, never the whole answer.
      expect(f.beamy.length, f.id).toBeLessThanOrEqual(80);
    }
    // Every topic chip filters to something.
    for (const t of FAQ_TOPICS) expect(items.some((f) => f.topic === t.id), t.id).toBe(true);
  });

  it('takes its numbers from the plan table, so a plan change re-words it', () => {
    const text = faqCopy().join('\n');
    expect(text).toContain(`${ENTITLEMENTS.free.videoMaxSec} seconds on Free`);
    expect(text).toContain(`${ENTITLEMENTS.premium.videoMaxSec} seconds with the ${PLAN_LABEL.premium}`);
    expect(text).toContain(`for ${keptFor(ENTITLEMENTS.free.retentionDays)}`);
    expect(text).toContain(`keeps them for ${keptFor(ENTITLEMENTS.premium.retentionDays)}`);
    if (ENTITLEMENTS.free.maxPosts !== null) expect(text).toContain(`up to ${ENTITLEMENTS.free.maxPosts} photos and videos`);
  });

  it('keeps the keepsake promise in its one place', () => {
    const k = items.find((f) => f.id === 'keepsake');
    expect(k?.beamy).toBe(KEEPSAKE_PROMISE.step);
    // The film is paid-only wherever it is named.
    for (const s of k?.a ?? []) if (/\bfilm of the night\b/i.test(s)) expect(s).toMatch(/paid/i);
  });

  it('promises nothing that is not switched on', () => {
    for (const s of faqCopy()) {
      expect(s, s).not.toMatch(/\bAI\b|refund|guarantee|remind|we('ll| will) email you/i);
    }
  });

  it('words retention plainly', () => {
    expect(keptFor(30)).toBe('30 days');
    expect(keptFor(365)).toBe('a year');
    expect(keptFor(730)).toBe('2 years');
    expect(keptFor(null)).toBe('forever');
  });

  it('emits FAQPage structured data with the same questions, safe inside a script tag', () => {
    const ld = JSON.parse(faqJsonLd()) as { '@type': string; mainEntity: { name: string }[] };
    expect(ld['@type']).toBe('FAQPage');
    expect(ld.mainEntity.map((m) => m.name)).toEqual(items.map((f) => f.q));
    expect(faqJsonLd()).not.toContain('<');
  });
});
