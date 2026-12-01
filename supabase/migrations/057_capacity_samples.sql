-- 057_capacity_samples — what the /admin/usage dashboard reads.
--
-- Two things:
--   1. capacity_samples: one row a minute (pg_cron) with the numbers that
--      run out first on a busy night: database connections and live
--      realtime subscriptions. A snapshot taken when an admin opens the page
--      would miss the New Year's Eve peak at 23:58, so the PEAK has to be
--      recorded while nobody is looking. ~1,440 tiny rows a day, kept 120 days.
--   2. admin_capacity_snapshot(days): every database-side number the page
--      shows, in one round trip (storage per bucket, media per day, hosts
--      by plan, paid conversion, orders, and the sampled peaks).
--
-- Both are service-role only. The admin-usage edge function asserts
-- platform_admins BEFORE it calls the snapshot; a SECURITY DEFINER function
-- is exposed at /rest/v1/rpc/ unless execute is revoked (the 022 lesson),
-- so the revokes below are load-bearing.

create table if not exists public.capacity_samples (
  sampled_at timestamptz primary key default date_trunc('minute', now()),
  db_connections integer not null,
  db_max_connections integer not null,
  -- rows in realtime.subscription = postgres_changes bindings (walls,
  -- welcome pages, moderation). Broadcast-only sockets are not counted here.
  realtime_subscriptions integer not null,
  -- distinct subscription ids ≈ open postgres_changes channels
  realtime_channels integer not null,
  live_events integer not null
);

alter table public.capacity_samples enable row level security;
-- No policies: service role only.
revoke all on public.capacity_samples from anon, authenticated;

create or replace function public.capacity_sample()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.capacity_samples
    (sampled_at, db_connections, db_max_connections, realtime_subscriptions, realtime_channels, live_events)
  select
    date_trunc('minute', now()),
    (select count(*)::int from pg_stat_activity where backend_type = 'client backend'),
    current_setting('max_connections')::int,
    (select count(*)::int from realtime.subscription),
    (select count(distinct subscription_id)::int from realtime.subscription),
    (select count(*)::int from public.events where status = 'live')
  on conflict (sampled_at) do nothing;

  -- Retention, cheap on the primary key. Only once an hour.
  if extract(minute from now()) = 7 then
    delete from public.capacity_samples where sampled_at < now() - interval '120 days';
  end if;
end;
$$;

revoke all on function public.capacity_sample() from public;
revoke all on function public.capacity_sample() from anon, authenticated;
grant execute on function public.capacity_sample() to service_role;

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
      -- An expired org plan counts as free (same rule as the 028 resolver).
      'byPlan', coalesce((
        select jsonb_object_agg(tier, n) from (
          select case
                   when plan_tier is null then 'free'
                   when plan_expires_at is not null and plan_expires_at < now() then 'free'
                   else plan_tier end as tier,
                 count(*) as n
          from public.orgs group by 1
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

create extension if not exists pg_cron;

-- Re-scheduling the same name replaces it, so re-running this is safe.
select cron.unschedule('capacity-sample')
where exists (select 1 from cron.job where jobname = 'capacity-sample');

select cron.schedule(
  'capacity-sample',
  '* * * * *',
  $$select public.capacity_sample();$$
);
