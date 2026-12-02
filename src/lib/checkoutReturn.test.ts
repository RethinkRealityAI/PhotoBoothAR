import { describe, it, expect } from 'vitest';
import { checkoutAnnouncement, checkoutCopy, readCheckoutReturn, type CheckoutOutcome, type CheckoutScope } from './checkoutReturn';

const OUTCOMES: CheckoutOutcome[] = ['success', 'cancelled'];
const SCOPES: CheckoutScope[] = ['billing', 'events', 'event'];

describe('readCheckoutReturn', () => {
  it('reads both outcomes Stripe sends', () => {
    expect(readCheckoutReturn(new URLSearchParams('checkout=success'))?.outcome).toBe('success');
    expect(readCheckoutReturn(new URLSearchParams('checkout=cancelled'))?.outcome).toBe('cancelled');
  });

  it('ignores a missing, empty or unknown value', () => {
    expect(readCheckoutReturn(new URLSearchParams(''))).toBeNull();
    expect(readCheckoutReturn(new URLSearchParams('checkout='))).toBeNull();
    expect(readCheckoutReturn(new URLSearchParams('checkout=SUCCESS'))).toBeNull();
    expect(readCheckoutReturn(new URLSearchParams('checkout=canceled'))).toBeNull();
    expect(readCheckoutReturn(new URLSearchParams('tab=billing'))).toBeNull();
  });

  it('strips only the checkout param and keeps every other one in order', () => {
    const r = readCheckoutReturn(new URLSearchParams('a=1&checkout=success&b=2&a=3'));
    expect(r?.rest.toString()).toBe('a=1&b=2&a=3');
  });

  it('never mutates the params it was given', () => {
    const params = new URLSearchParams('checkout=cancelled&t=x');
    readCheckoutReturn(params);
    expect(params.toString()).toBe('checkout=cancelled&t=x');
  });
});

describe('checkoutAnnouncement', () => {
  it('keeps the three pages’ old toast text word for word', () => {
    expect(checkoutAnnouncement('success', 'billing')).toBe('Payment received — your plan and credits update within a minute of Stripe confirming. Refresh if you don’t see them yet.');
    expect(checkoutAnnouncement('success', 'events')).toBe('Payment received — your plan and credits update within a minute of Stripe confirming.');
    expect(checkoutAnnouncement('success', 'event')).toBe('Payment received — your plan updates within a minute of Stripe confirming.');
    for (const s of SCOPES) expect(checkoutAnnouncement('cancelled', s)).toBe('Checkout cancelled — nothing was charged.');
  });
});

describe('checkoutCopy', () => {
  it('keeps Beamy’s line short and the new copy free of dashes and arrows', () => {
    for (const o of OUTCOMES) {
      for (const s of SCOPES) {
        const c = checkoutCopy(o, s);
        expect(c.line.length).toBeLessThanOrEqual(60);
        for (const text of [c.line, c.title, c.body]) {
          expect(text).not.toMatch(/[—–→]/);
          expect(text.trim()).not.toBe('');
        }
      }
    }
  });

  it('never claims the plan is already active after a payment', () => {
    for (const s of SCOPES) {
      const body = checkoutCopy('success', s).body.toLowerCase();
      expect(body).toContain('once stripe confirms');
      expect(body).not.toMatch(/\b(is|are) (now )?active\b|\bunlocked\b|\bready now\b/);
    }
  });

  it('says nothing was charged on a cancel', () => {
    for (const s of SCOPES) expect(checkoutCopy('cancelled', s).body).toMatch(/^Nothing was charged\./);
  });

  it('only promises credits where the purchase could have been credits', () => {
    expect(checkoutCopy('success', 'event').body).not.toMatch(/credits/);
    expect(checkoutCopy('success', 'billing').body).toMatch(/credits/);
    expect(checkoutCopy('success', 'events').body).toMatch(/credits/);
  });
});
