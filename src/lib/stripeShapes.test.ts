import { describe, expect, it } from 'vitest';
import {
  checkoutShouldGrant,
  disputeClosedOrderStatus,
  eventMatchesKeyMode,
  invoiceSubscriptionId,
} from './stripeShapes';

describe('invoiceSubscriptionId', () => {
  it('reads the pre-2025 top-level field', () => {
    expect(invoiceSubscriptionId({ subscription: 'sub_old' })).toBe('sub_old');
  });
  it('reads the 2025-03-31+ parent.subscription_details field', () => {
    expect(
      invoiceSubscriptionId({ parent: { subscription_details: { subscription: 'sub_new' } } }),
    ).toBe('sub_new');
  });
  it('accepts expanded objects in either place', () => {
    expect(invoiceSubscriptionId({ subscription: { id: 'sub_x' } })).toBe('sub_x');
    expect(
      invoiceSubscriptionId({ parent: { subscription_details: { subscription: { id: 'sub_y' } } } }),
    ).toBe('sub_y');
  });
  it('is null for a one-off invoice', () => {
    expect(invoiceSubscriptionId({})).toBeNull();
    expect(invoiceSubscriptionId({ subscription: null, parent: null })).toBeNull();
    expect(invoiceSubscriptionId({ subscription: '' })).toBeNull();
  });
});

describe('checkoutShouldGrant', () => {
  it('waits on unpaid (delayed payment methods)', () => {
    expect(checkoutShouldGrant({ payment_status: 'unpaid' })).toBe(false);
  });
  it('grants paid, no_payment_required and missing', () => {
    expect(checkoutShouldGrant({ payment_status: 'paid' })).toBe(true);
    expect(checkoutShouldGrant({ payment_status: 'no_payment_required' })).toBe(true);
    expect(checkoutShouldGrant({})).toBe(true);
  });
});

describe('disputeClosedOrderStatus', () => {
  it('maps won and lost', () => {
    expect(disputeClosedOrderStatus({ status: 'won' })).toBe('paid');
    expect(disputeClosedOrderStatus({ status: 'lost' })).toBe('refunded');
  });
  it('leaves other outcomes alone', () => {
    expect(disputeClosedOrderStatus({ status: 'warning_closed' })).toBeNull();
    expect(disputeClosedOrderStatus({})).toBeNull();
  });
});

describe('eventMatchesKeyMode', () => {
  it('drops a mismatched mode', () => {
    expect(eventMatchesKeyMode({ livemode: false }, 'sk_live_abc')).toBe(false);
    expect(eventMatchesKeyMode({ livemode: true }, 'sk_test_abc')).toBe(false);
  });
  it('keeps matching modes, including restricted keys', () => {
    expect(eventMatchesKeyMode({ livemode: true }, 'sk_live_abc')).toBe(true);
    expect(eventMatchesKeyMode({ livemode: true }, 'rk_live_abc')).toBe(true);
    expect(eventMatchesKeyMode({ livemode: false }, 'sk_test_abc')).toBe(true);
  });
  it('never drops on missing information', () => {
    expect(eventMatchesKeyMode({}, 'sk_live_abc')).toBe(true);
    expect(eventMatchesKeyMode({ livemode: true }, undefined)).toBe(true);
    expect(eventMatchesKeyMode({ livemode: true }, 'weird')).toBe(true);
  });
});
