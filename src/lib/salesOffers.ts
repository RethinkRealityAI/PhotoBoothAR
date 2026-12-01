/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Every package the partnerships hub can put on an `offer` slide.
 *
 * Two kinds of entry, and the split is load-bearing:
 *  - the three SELF-SERVE plans (`placeholder: false`) mirror the live pricing
 *    on the landing page (src/lib/plans.ts planCards(), written against
 *    ENTITLEMENTS). If those change, change these.
 *  - the SALES-LED offers (Beamwall Signature, Beamwall Partner) carry the
 *    prices Dapo approved as the starting point (`placeholder: false`). Any
 *    future unconfirmed offer goes in with `placeholder: true` and prospects
 *    see its `fallbackPrice` instead (publicOfferPrice()).
 *  - Partner is a licence to build and run Beamwall for clients — the product
 *    has NO partner branding / white-label / resale tier yet; never claim one.
 *    Prospect pages render prices through publicOfferPrice().
 *  - Nigeria has no self-serve checkout: NG clients are invoiced (PayPal /
 *    bank transfer), so there are no NG self-serve tiers.
 *
 * Pure data — no React, no supabase import (node-env tests import this).
 */
import type { Market, Offer } from './salesTypes';

export const OFFERS: Offer[] = [
  // ── Self-serve (live on the site) ────────────────────────────────────────
  // Holiday 2026 plans (owner decision 2026-12-01, migration 057). The landing
  // renders these from src/lib/plans.ts planCards(); keep these lines in step.
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    unit: 'your first party',
    blurb: 'Their first party is on us. Every feature included.',
    features: [
      '1 event per account',
      'Every Look, the live wall and AI frames',
      'Up to 500 photos & videos',
      'Photos kept for 30 days',
      'Small Beamwall badge on photos',
    ],
    placeholder: false,
    fallbackPrice: '$0',
    icp: ['planners', 'brands', 'creators'],
    market: 'na',
  },
  {
    id: 'premium',
    name: 'Event Pass',
    price: '$29',
    unit: 'per event ($19 until Jan 6)',
    blurb: 'One party, one payment, no subscription.',
    features: [
      'Unlimited photos & videos',
      '90-second video clips',
      'No badge',
      'Keepsake cards',
      'Photos kept for 1 year',
      '+50 AI credits',
    ],
    placeholder: false,
    fallbackPrice: '$29',
    icp: ['planners', 'brands', 'creators'],
    market: 'na',
  },
  {
    id: 'plus',
    name: 'Beamwall Plus',
    price: '$10',
    unit: 'a month, or $79 a year',
    blurb: 'For hosts with more than one party a year. Personal use.',
    features: [
      'Unlimited events',
      'Everything in the Event Pass',
      '15 GB of photos & videos',
      '+60 AI credits a month',
      'Cancel anytime',
    ],
    placeholder: false,
    fallbackPrice: '$10',
    icp: ['creators'],
    market: 'na',
  },

  // ── NA · Beamwall Signature — done-for-you, by guest tier ────────────────
  // Approved by Dapo (2026-11-17) as the starting price.
  {
    id: 'signature-150',
    name: 'Signature · up to 150 guests',
    price: '$495',
    unit: 'per event',
    blurb: 'We design and build it all remotely; you get the event links.',
    features: [
      'Custom AR frames and effects',
      'Live photo feed and wall link',
      'Keepsake cards after the event',
      'Event links + Signage Kit, ready to share',
      'Planners: five events for the price of four',
    ],
    placeholder: false,
    fallbackPrice: '$495',
    icp: ['planners', 'brands', 'creators'],
    market: 'na',
  },
  {
    id: 'signature-400',
    name: 'Signature · up to 400 guests',
    price: '$795',
    unit: 'per event',
    blurb: 'Done for you for bigger rooms, from first frame to the keepsakes.',
    features: [
      'Custom frames, 3D props and effects',
      'Challenges, live photo feed and wall link',
      'Keepsake cards and highlight film',
      'Event links, Signage Kit and setup guide',
      'Planners: five events for the price of four',
    ],
    placeholder: false,
    fallbackPrice: '$795',
    icp: ['planners', 'brands'],
    market: 'na',
  },
  {
    id: 'signature-custom',
    name: 'Signature · 400+ guests',
    price: 'From $1,495',
    unit: 'quoted per event',
    blurb: 'Conferences, festivals and big shows, scoped with you.',
    features: [
      'Scoped to your run of show',
      'Multiple wall links and booth experiences',
      'Built remotely by us, hosted by your team',
      'Planners: five events for the price of four',
    ],
    placeholder: false,
    fallbackPrice: 'From $1,495',
    icp: ['planners', 'brands'],
    market: 'na',
  },
  // ── NA · Beamwall Partner — studio licence WITH resale rights ────────────
  {
    id: 'partner',
    name: 'Beamwall Partner',
    price: '$499/month or $4,990/year',
    unit: 'studio licence',
    blurb: 'A licence to build and run Beamwall experiences for your clients and set your own price.',
    features: [
      'Studio licence for many events',
      'Build custom frames, props and effects',
      'Run Beamwall experiences for your clients',
      'You set your own client price',
      'Monthly or annual',
    ],
    placeholder: false,
    fallbackPrice: '$499/month or $4,990/year',
    icp: ['planners', 'brands'],
    market: 'na',
  },

  // ── NG · invoiced (PayPal / bank transfer), never self-serve checkout ────
  // Approved naira prices (volume play, priced below a physical 360-booth
  // rental). Invoiced; quotes valid 14 days.
  {
    id: 'ng-signature-300',
    name: 'Signature · up to 300 guests',
    price: '₦200,000',
    unit: 'per event',
    blurb: 'Every guest becomes the booth. We design and build it; you get the links.',
    features: [
      'Custom frames and effects in your colours',
      'Live photo feed and wall link',
      'Keepsake cards after the event',
      'Event links + Signage Kit, ready to share',
      'Planners: five events for the price of four',
    ],
    placeholder: false,
    fallbackPrice: '₦200,000',
    icp: ['planners', 'brands', 'creators'],
    market: 'ng',
  },
  {
    id: 'ng-signature-700',
    name: 'Signature · up to 700 guests',
    price: '₦350,000',
    unit: 'per event',
    blurb: 'For the big celebrations — the whole hall on the wall.',
    features: [
      'Custom frames, 3D AR assets and challenges',
      'Live photo feed and wall link',
      'Keepsake cards and highlight film',
      'Event links, Signage Kit and setup guide',
      'Planners: five events for the price of four',
    ],
    placeholder: false,
    fallbackPrice: '₦350,000',
    icp: ['planners', 'brands'],
    market: 'ng',
  },
  {
    id: 'ng-signature-custom',
    name: 'Signature · 700+ guests & activations',
    price: 'From ₦600,000',
    unit: 'quoted per event',
    blurb: 'Brand activations, concerts and multi-day shows, scoped with you.',
    features: [
      'Scoped to your run of show',
      'Multiple wall links and booth experiences',
      'Your brand on every shot',
      'Planners: five events for the price of four',
    ],
    placeholder: false,
    fallbackPrice: 'From ₦600,000',
    icp: ['planners', 'brands'],
    market: 'ng',
  },
  {
    id: 'ng-partner',
    name: 'Beamwall Partner',
    price: '₦670,000/month',
    unit: 'studio licence, monthly (annual on request)',
    blurb: 'A licence to build and run Beamwall experiences for your clients and set your own price.',
    features: [
      'Studio licence for many events',
      'Build custom frames, props and effects',
      'Run Beamwall experiences for your clients',
      'You set your own client price',
      'Monthly or annual, invoiced',
    ],
    placeholder: false,
    fallbackPrice: '₦670,000/month',
    icp: ['planners', 'brands'],
    market: 'ng',
  },
];

export function getOffer(id: string): Offer | undefined {
  return OFFERS.find((o) => o.id === id);
}

/** Offers sold in one market. */
export function offersFor(market: Market): Offer[] {
  return OFFERS.filter((o) => o.market === market);
}

/** The USD self-serve checkout tiers (NA only). NG decks must never show these. */
export const SELF_SERVE_OFFER_IDS: readonly string[] = ['free', 'premium', 'plus'];
