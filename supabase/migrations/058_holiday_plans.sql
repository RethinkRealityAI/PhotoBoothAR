-- 058: Holiday 2026 plans — Free / Event Pass / Beamwall Plus.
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

-- ── One free event per account, ever ─────────────────────────────────────
-- The free tier is "your first party's on us": ONE event per org may go live
-- on the free plan. The slot is claimed the first time a free event goes
-- live and is never released — deleting or archiving that event does not
-- give the org another free event (the delete-and-recreate loophole).
-- A second event goes live after an Event Pass (plan_tier changes through
-- stripe-webhook) or while the org has an active Plus subscription / org plan.
--
-- org_free_event has RLS ON and NO policies: only this trigger (SECURITY
-- DEFINER) and the service role can write it, so a host cannot reset it.
-- Only browser writers ('anon'/'authenticated', the same rule as 040) are
-- checked; admin-api and other service-role paths, and platform admins, are exempt.
--
-- Error: 'free_event_used' (errcode P0001 -> PostgREST HTTP 400), matched by
-- src/lib/host.ts goLiveResult.
--
-- VERIFY (read-only):
--   select count(*) from public.org_free_event;   -- backfilled orgs
--   select tgname from pg_trigger where tgrelid = 'public.events'::regclass
--    and tgname = 'events_free_slot_trg';

create table if not exists public.org_free_event (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  -- No FK on purpose: the claim must outlive the event it was claimed by.
  event_id uuid not null,
  claimed_at timestamptz not null default now()
);
alter table public.org_free_event enable row level security;
revoke all on public.org_free_event from anon, authenticated;

-- Backfill: an org that already ran a free event has used its slot (oldest
-- non-draft free event wins).
insert into public.org_free_event (org_id, event_id, claimed_at)
select distinct on (e.org_id) e.org_id, e.id, coalesce(e.created_at, now())
  from public.events e
 where e.plan_tier = 'free' and e.status <> 'draft' and e.org_id is not null
 order by e.org_id, e.created_at
on conflict (org_id) do nothing;

create or replace function public.events_free_slot_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_claimed uuid;
begin
  if new.status is distinct from 'live' or old.status = 'live' then
    return new;
  end if;
  if coalesce(new.plan_tier, 'free') <> 'free' or new.org_id is null then
    return new;
  end if;

  v_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    nullif(current_setting('role', true), 'none')
  );
  if v_role is null or v_role not in ('anon', 'authenticated') then
    return new;
  end if;

  -- Platform admins (the Beamwall team building demos and done-for-you
  -- events) are never limited.
  if public.is_platform_admin(auth.uid()) then
    return new;
  end if;

  -- Plus subscribers and orgs on a paid org plan host unlimited events.
  if exists (
    select 1 from public.subscriptions s
     where s.org_id = new.org_id and s.status = 'active'
       and (s.current_period_end is null or s.current_period_end > now())
  ) or exists (
    select 1 from public.orgs o
     where o.id = new.org_id and coalesce(o.plan_tier, 'free') <> 'free'
       and (o.plan_expires_at is null or o.plan_expires_at > now())
  ) then
    return new;
  end if;

  insert into public.org_free_event (org_id, event_id)
  values (new.org_id, new.id)
  on conflict (org_id) do nothing;

  select event_id into v_claimed from public.org_free_event where org_id = new.org_id;
  if v_claimed is distinct from new.id then
    raise exception 'free_event_used'
      using errcode = 'P0001',
            hint = 'This account has used its free event. Get an Event Pass or Beamwall Plus to go live.';
  end if;
  return new;
end;
$$;

revoke all on function public.events_free_slot_guard() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.events'::regclass and tgname = 'events_free_slot_trg'
  ) then
    create trigger events_free_slot_trg
      before update of status on public.events
      for each row execute function public.events_free_slot_guard();
  end if;
end $$;
