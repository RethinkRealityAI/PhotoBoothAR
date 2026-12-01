-- 057: Holiday 2026 plans — Free / Event Pass / Beamwall Plus.
--
-- Owner decision 2026-12-01 (decision card "Free 500 + Event Pass + Plus";
-- write-up: "Beamwall pricing for the holiday launch"). Every host gets every
-- feature; plans differ on how much media, how long it is kept, and the badge.
--
--   Free         1 event per account, up to 500 photos & videos, 30 s clips,
--                kept 30 days, Beamwall badge (watermark), 3 AI frames.
--   Event Pass   the existing 'premium' event package, re-priced $99 -> $29,
--                $19 holiday price until 2027-01-06 (end of day US Eastern),
--                unlimited (fair use 2,000/day), 90 s clips, kept 1 year,
--                50 credits.
--   Plus         the existing Pro subscription, re-priced $79 -> $10 a month,
--                60 credits a month; NEW yearly price $79 with 720 credits.
--   Essentials and Deluxe packages are retired from sale (active = false).
--                Their tiers stay in the resolver so any event already on them
--                keeps exactly what it has.
--
-- Nothing had been sold at the old prices: Stripe live keys were never set.
--
-- Mirrors src/lib/plans.ts ENTITLEMENTS (free + premium rows) and the PRICES /
-- PACKAGE_CREDITS constants in stripe-checkout / stripe-webhook (fallbacks).
--
-- SALE PRICE: two new nullable columns on billing_catalog. While now() is
-- before sale_ends_at, stripe-checkout charges sale_amount_cents (inline
-- price_data) instead of amount_cents, and the pricing UI shows both.
--
-- Amount edits clear stripe_price_id so a provisioned (immutable) Stripe Price
-- can never keep charging the old number — the same rule as admin-api.
--
-- Idempotent. NO DROP, NO REVOKE, NO RLS CHANGE.
--
-- ROLLBACK:
--   update public.billing_catalog set active = true where id in ('event_package.essentials','event_package.deluxe');
--   update public.billing_catalog set name = 'Premium event package', amount_cents = 9900, credits_granted = 100,
--     sale_amount_cents = null, sale_ends_at = null, stripe_price_id = null where id = 'event_package.premium';
--   update public.billing_catalog set name = 'Beamwall Pro', amount_cents = 7900, credits_granted = 300,
--     stripe_price_id = null where id = 'pro_subscription.monthly';
--   update public.billing_catalog set active = false where id = 'pro_subscription.yearly';
--   update public.plan_feature_defaults set value = '25'::jsonb    where tier = 'free' and flag_key = 'maxPosts';
--   update public.plan_feature_defaults set value = 'false'::jsonb where tier = 'free' and flag_key = 'aiStudio';
--   update public.plan_feature_defaults set value = '7'::jsonb     where tier = 'free' and flag_key = 'retentionDays';
--   update public.plan_feature_defaults set value = '60'::jsonb    where tier = 'premium' and flag_key = 'videoMaxSec';
--
-- VERIFY:
--   select tier, flag_key, value from public.plan_feature_defaults
--    where (tier = 'free' and flag_key in ('maxPosts','aiStudio','retentionDays'))
--       or (tier = 'premium' and flag_key = 'videoMaxSec') order by 1, 2;
--   -- expect free aiStudio true / maxPosts 500 / retentionDays 30, premium videoMaxSec 90
--   select id, name, amount_cents, sale_amount_cents, sale_ends_at, recurring_interval, credits_granted, active
--     from public.billing_catalog order by sort;

alter table public.billing_catalog add column if not exists sale_amount_cents int
  check (sale_amount_cents is null or sale_amount_cents >= 0);
alter table public.billing_catalog add column if not exists sale_ends_at timestamptz;

comment on column public.billing_catalog.sale_amount_cents is
  'Promotional price in cents, charged while now() < sale_ends_at (both must be set).';
comment on column public.billing_catalog.sale_ends_at is
  'When the promotional price ends. null = no sale.';

-- ── Plan defaults (the resolver's authority, 028) ────────────────────────
update public.plan_feature_defaults set value = '500'::jsonb
 where tier = 'free' and flag_key = 'maxPosts' and value = '25'::jsonb;
update public.plan_feature_defaults set value = 'true'::jsonb
 where tier = 'free' and flag_key = 'aiStudio' and value = 'false'::jsonb;
update public.plan_feature_defaults set value = '30'::jsonb
 where tier = 'free' and flag_key = 'retentionDays' and value = '7'::jsonb;
update public.plan_feature_defaults set value = '90'::jsonb
 where tier = 'premium' and flag_key = 'videoMaxSec' and value = '60'::jsonb;

-- ── Catalogue ────────────────────────────────────────────────────────────
update public.billing_catalog
   set name = 'Event Pass',
       description = 'One event: unlimited photos & videos, 90-second clips, no badge, kept 1 year, 50 AI credits.',
       amount_cents = 2900,
       credits_granted = 50,
       sale_amount_cents = 1900,
       sale_ends_at = '2027-01-07 05:00:00+00',
       stripe_price_id = case when amount_cents = 2900 then stripe_price_id else null end
 where id = 'event_package.premium';

update public.billing_catalog set active = false
 where id in ('event_package.essentials', 'event_package.deluxe');

update public.billing_catalog
   set name = 'Beamwall Plus',
       description = 'Unlimited events, 15 GB of photos & videos, no badge, 60 AI credits a month. Personal use.',
       amount_cents = 1000,
       credits_granted = 60,
       stripe_price_id = case when amount_cents = 1000 then stripe_price_id else null end
 where id = 'pro_subscription.monthly';

insert into public.billing_catalog
  (id, kind, tier, name, description, amount_cents, recurring_interval, credits_granted, sort)
values
  ('pro_subscription.yearly', 'pro_subscription', 'yearly', 'Beamwall Plus (yearly)',
   'Unlimited events, 15 GB of photos & videos, no badge, 720 AI credits a year. Personal use.',
   7900, 'year', 720, 71)
on conflict (id) do nothing;
