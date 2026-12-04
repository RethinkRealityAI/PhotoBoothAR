-- 059: Pricing gates audit (holiday 2026 plans, 058) — two fixes and a
--      tester allowlist.
--
-- 1. ONE FREE EVENT could be bypassed by INSERTING an event that is already
--    live. events_free_slot_trg (058) fires on UPDATE OF status only, and the
--    events_member_insert policy accepts any status, so a browser POST to
--    /rest/v1/events with status 'live' skipped the free-event claim entirely.
--    The same guard function now also runs BEFORE INSERT (a second trigger, so
--    nothing is dropped). On a browser INSERT the tier is always treated as
--    free: events_plan_guard forces plan_tier to 'free' there anyway, and it
--    runs AFTER this trigger (alphabetical order), so new.plan_tier cannot be
--    trusted at this point.
--
-- 2. /admin/usage "Hosts by plan" read orgs.plan_tier only, which neither
--    purchase writes (Event Pass -> events.plan_tier, Plus -> subscriptions),
--    so every paying host showed as Free. admin_capacity_snapshot is replaced
--    with byPlan = plus | <admin-set org plan> | event_pass | free. Nothing
--    else in the function changes (copied from 057).
--
-- 3. billing_testers: orgs allowed to check out while STRIPE_SECRET_KEY is a
--    TEST key (stripe-checkout refuses everyone else with billing_test_mode).
--    Lets the team run the real Stripe sandbox + webhook on the live site
--    without opening free test-card plans to the public. RLS on, NO policies:
--    service role only (add rows with SQL). Has no effect on a live key.
--
-- Idempotent. NO DROP, NO REVOKE beyond re-stating 057/058's grants.
--
-- ROLLBACK: re-run the guard function from 058 and the snapshot function from
--   057; `alter table public.events disable trigger events_free_slot_ins_trg;`
--
-- VERIFY (read-only):
--   select tgname from pg_trigger where tgrelid = 'public.events'::regclass
--    and tgname in ('events_free_slot_trg', 'events_free_slot_ins_trg');
--   select public.admin_capacity_snapshot(30) -> 'hosts' -> 'byPlan';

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
  if tg_op = 'INSERT' then
    if new.status is distinct from 'live' then
      return new;
    end if;
  elsif new.status is distinct from 'live' or old.status = 'live' then
    return new;
  end if;
  if new.org_id is null then
    return new;
  end if;
  -- A browser INSERT always lands on free (events_plan_guard), whatever the
  -- row says now; on UPDATE the tier is locked, so it can be trusted.
  if tg_op = 'UPDATE' and coalesce(new.plan_tier, 'free') <> 'free' then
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
     where tgrelid = 'public.events'::regclass and tgname = 'events_free_slot_ins_trg'
  ) then
    create trigger events_free_slot_ins_trg
      before insert on public.events
      for each row execute function public.events_free_slot_guard();
  end if;
end $$;

create or replace function public.admin_capacity_snapshot(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d integer := greatest(1, least(coalesce(p_days, 30), 120));
  since timestamptz := date_trunc('day', now()) - make_interval(days => d - 1);
  snapshot jsonb;
begin
  select jsonb_build_object(
    'generatedAt', now(),
    'days', d,
    'db', jsonb_build_object(
      'bytes', pg_database_size(current_database()),
      'connectionsNow', (select count(*) from pg_stat_activity where backend_type = 'client backend'),
      'maxConnections', current_setting('max_connections')::int
    ),
    'realtimeNow', jsonb_build_object(
      'subscriptions', (select count(*) from realtime.subscription),
      'channels', (select count(distinct subscription_id) from realtime.subscription)
    ),
    'buckets', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'objects', n, 'bytes', b) order by b desc)
      from (
        select bucket_id, count(*) as n, coalesce(sum((metadata->>'size')::bigint), 0) as b
        from storage.objects group by bucket_id
      ) s
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', to_char(g.day, 'YYYY-MM-DD'),
        'events', coalesce(e.n, 0),
        'photos', coalesce(p.photos, 0),
        'videos', coalesce(p.videos, 0),
        'uploadBytes', coalesce(o.b, 0),
        'peakConnections', s.conns,
        'peakRealtime', s.rt
      ) order by g.day)
      from generate_series(since, date_trunc('day', now()), interval '1 day') as g(day)
      left join (
        select date_trunc('day', created_at) as day, count(*) as n
        from public.events where created_at >= since group by 1
      ) e on e.day = g.day
      left join (
        select date_trunc('day', created_at) as day,
               count(*) filter (where coalesce(media_type, 'image') <> 'video') as photos,
               count(*) filter (where media_type = 'video') as videos
        from public.posts where created_at >= since group by 1
      ) p on p.day = g.day
      left join (
        select date_trunc('day', created_at) as day, sum((metadata->>'size')::bigint) as b
        from storage.objects where created_at >= since and bucket_id in ('posts', 'cards')
        group by 1
      ) o on o.day = g.day
      left join (
        select date_trunc('day', sampled_at) as day,
               max(db_connections) as conns, max(realtime_channels) as rt
        from public.capacity_samples where sampled_at >= since group by 1
      ) s on s.day = g.day
    ), '[]'::jsonb),
    'peaks', jsonb_build_object(
      'firstSampleAt', (select min(sampled_at) from public.capacity_samples),
      'lastSampleAt', (select max(sampled_at) from public.capacity_samples),
      'connections', (
        select jsonb_build_object('value', db_connections, 'at', sampled_at)
        from public.capacity_samples where sampled_at >= since
        order by db_connections desc, sampled_at desc limit 1),
      'realtime', (
        select jsonb_build_object('value', realtime_channels, 'subscriptions', realtime_subscriptions, 'at', sampled_at)
        from public.capacity_samples where sampled_at >= since
        order by realtime_channels desc, sampled_at desc limit 1),
      'liveEvents', (
        select jsonb_build_object('value', live_events, 'at', sampled_at)
        from public.capacity_samples where sampled_at >= since
        order by live_events desc, sampled_at desc limit 1)
    ),
    'hosts', jsonb_build_object(
      'orgs', (select count(*) from public.orgs),
      'newOrgs', (select count(*) from public.orgs where created_at >= since),
      -- 059: what each HOST is on, by what they actually bought. 057 read only
      -- orgs.plan_tier, which neither purchase writes (an Event Pass sets
      -- events.plan_tier, Plus writes subscriptions), so every paying host
      -- showed as free. Order: Plus > an admin-set org plan > an event bought
      -- on its own > free. An expired org plan counts as free (028's rule).
      'byPlan', coalesce((
        select jsonb_object_agg(tier, n) from (
          select case
                   when exists (
                     select 1 from public.subscriptions s
                      where s.org_id = o.id and s.status in ('active', 'trialing')
                        and (s.current_period_end is null or s.current_period_end > now())
                   ) then 'plus'
                   when coalesce(o.plan_tier, 'free') <> 'free'
                        and (o.plan_expires_at is null or o.plan_expires_at >= now())
                     then o.plan_tier
                   when exists (
                     select 1 from public.events e
                      where e.org_id = o.id and coalesce(e.plan_tier, 'free') <> 'free'
                   ) then 'event_pass'
                   else 'free' end as tier,
                 count(*) as n
          from public.orgs o group by 1
        ) t
      ), '{}'::jsonb),
      'withEvent', (select count(distinct org_id) from public.events),
      'paidOrgs', (select count(distinct org_id) from public.orders where status = 'paid'),
      'paidOrgsInPeriod', (select count(distinct org_id) from public.orders where status = 'paid' and created_at >= since),
      'eventsByPlan', coalesce((
        select jsonb_object_agg(tier, n) from (
          select coalesce(plan_tier, 'free') as tier, count(*) as n from public.events group by 1
        ) t
      ), '{}'::jsonb),
      'eventPlansPurchased', (select count(*) from public.event_plans),
      'activeSubscriptions', (select count(*) from public.subscriptions where status in ('active', 'trialing'))
    ),
    'orders', jsonb_build_object(
      'paidCount', (select count(*) from public.orders where status = 'paid'),
      'paidCountInPeriod', (select count(*) from public.orders where status = 'paid' and created_at >= since),
      'byCurrency', coalesce((
        select jsonb_object_agg(currency, cents) from (
          select lower(currency) as currency, sum(amount_total) as cents
          from public.orders where status = 'paid' group by 1
        ) t
      ), '{}'::jsonb),
      'byCurrencyInPeriod', coalesce((
        select jsonb_object_agg(currency, cents) from (
          select lower(currency) as currency, sum(amount_total) as cents
          from public.orders where status = 'paid' and created_at >= since group by 1
        ) t
      ), '{}'::jsonb),
      'byKind', coalesce((
        select jsonb_object_agg(kind, n) from (
          select kind, count(*) as n from public.orders where status = 'paid' group by 1
        ) t
      ), '{}'::jsonb)
    ),
    'totals', jsonb_build_object(
      'events', (select count(*) from public.events),
      'liveEvents', (select count(*) from public.events where status = 'live'),
      'posts', (select count(*) from public.posts),
      'videos', (select count(*) from public.posts where media_type = 'video')
    )
  ) into snapshot;
  return snapshot;
end;
$$;

revoke all on function public.admin_capacity_snapshot(integer) from public;
revoke all on function public.admin_capacity_snapshot(integer) from anon, authenticated;
grant execute on function public.admin_capacity_snapshot(integer) to service_role;

create table if not exists public.billing_testers (
  org_id uuid primary key references public.orgs(id) on delete cascade,
  note text,
  added_at timestamptz not null default now()
);
alter table public.billing_testers enable row level security;
revoke all on public.billing_testers from anon, authenticated;
