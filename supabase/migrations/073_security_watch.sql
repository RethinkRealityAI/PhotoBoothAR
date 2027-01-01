-- 073_security_watch.sql
--
-- Three protections against scripted traffic (docs/SECURITY.md):
--
--  1. bump_guest_quota: the upload and AI counters, counted in ONE statement.
--     The edge functions used to read the count and then write it back, so a
--     burst of parallel requests all read the same number and all got through.
--  2. client_errors: a ceiling over all senders. The guard from 021 counts per
--     session id, which the sender picks.
--  3. The security watch: every five minutes, compare the last hour with what
--     is normal and record an alert when something is far outside it. The
--     `security-watch` edge function emails alerts that are due.
--
-- Nothing here is SECURITY DEFINER except the two functions the admin page
-- calls, and both check is_platform_admin() first. The rest run with the
-- caller's own rights, so a guest calling them reaches nothing.
-- Idempotent.

-- ── 1. Counters that hold up against a burst ───────────────────────────────
-- p_total_max (optional) is a ceiling for the same key over ALL events: one
-- event's daily AI limit means little to someone who can make many events.
create or replace function public.bump_guest_quota(
  p_event     text,
  p_key       text,
  p_window_ms bigint,
  p_max       integer,
  p_total_max integer default null
) returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_window interval := make_interval(secs => p_window_ms / 1000.0);
  v_ok boolean;
begin
  if p_total_max is not null and (
    select coalesce(sum(post_count), 0) from guest_quota
     where session_id = p_key and window_start > now() - v_window
  ) >= p_total_max then
    return false;
  end if;

  insert into guest_quota as q (event_id, session_id, window_start, post_count)
  values (p_event, p_key, now(), 1)
  on conflict (event_id, session_id) do update set
    window_start = case when q.window_start < now() - v_window then now() else q.window_start end,
    post_count   = case when q.window_start < now() - v_window then 1 else q.post_count + 1 end
  where q.window_start < now() - v_window or q.post_count < p_max
  returning true into v_ok;

  return coalesce(v_ok, false);
end $$;

create index if not exists guest_quota_key_idx on public.guest_quota (session_id);

-- ── 2. Error reports: a ceiling over all senders ───────────────────────────
create or replace function public.client_errors_rate_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Ignored quietly, like the per-session limit: an error report must never
  -- cause an error. The security watch says when this is happening.
  if (
    select count(*) from public.client_errors
    where created_at > now() - interval '1 hour'
  ) >= 2000 then
    return null;
  end if;
  if (
    select count(*) from public.client_errors
    where session_id is not distinct from new.session_id
      and created_at > now() - interval '1 hour'
  ) >= (case when coalesce(new.session_id, '') = '' then 200 else 40 end) then
    return null;
  end if;
  return new;
end $$;

-- ── 3. The security watch ──────────────────────────────────────────────────
create table if not exists public.security_alerts (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  kind           text not null check (char_length(kind) <= 40),
  reading        numeric not null,
  limit_value    numeric not null,
  email_attempts integer not null default 0,
  email_tried_at timestamptz,
  emailed_at     timestamptz,
  email_error    text check (char_length(email_error) <= 200)
);
create index if not exists security_alerts_time_idx on public.security_alerts (created_at desc);
-- No policies: read through security_status(), written by the watch.
alter table public.security_alerts enable row level security;

comment on table public.security_alerts is
  'One row each time a security reading crossed its limit (073). Words per kind: supabase/functions/security-watch/alerts.ts.';

-- { "on": true, "limits": { "signups": 30 } }: limits override the numbers below.
insert into public.platform_settings (key, value, note)
values ('security_watch', '{"on": true, "limits": {}}'::jsonb,
        'The security watch (073). on = record and email alerts; limits = {kind: number} replaces a built-in limit.')
on conflict (key) do nothing;

-- The last hour, next to what is allowed. The limits are 5 to 30 times the
-- busiest hour of the 45 days before Jan 1 2027, and above a 300-guest party.
create or replace function public.security_readings()
returns table (kind text, reading numeric, limit_value numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with since as (select now() - interval '1 hour' as t),
  r (kind, reading, usual) as (
    select 'signups', (select count(*) from auth.users, since where created_at > t)::numeric, 15
    union all
    select 'events', (select count(*) from events, since where created_at > t), 25
    union all
    select 'photos', (select count(*) from posts, since where created_at > t), 1200
    union all
    select 'upload_mb', (
      select round(coalesce(sum((metadata->>'size')::bigint), 0) / 1e6)
      from storage.objects, since where created_at > t), 10000
    union all
    -- Files sent to the photo store that never became a photo on a wall. Ten
    -- minutes of grace: a slow phone is still finishing.
    select 'stray_files', (
      select count(*) from storage.objects o, since
       where o.bucket_id = 'posts' and o.created_at > t and o.created_at < now() - interval '10 minutes'
         and not exists (
           select 1 from posts p
            where p.image_url = 'https://zrtftliozslrjomxbfrr.supabase.co/storage/v1/object/public/posts/' || o.name)), 80
    union all
    -- Senders (phones or addresses) that reached 30 uploads or AI calls this hour.
    select 'heavy_senders', (
      select count(*) from guest_quota, since
       where window_start > t and post_count >= 30 and session_id !~ '^(day|vday|capday|storyday|fpday|ip|vip|capip|fpiph)\M'), 20
    union all
    select 'new_phones', (
      select count(*) from guest_quota, since where window_start > t and session_id !~ ':|^fpday$'), 900
    union all
    select 'ai_calls', (
      (select count(*) from ai_calls, since where created_at > t)
      + (select count(*) from agent_turns, since where created_at > t)
      + (select count(*) from challenge_checks, since where created_at > t))::numeric, 700
    union all
    select 'errors', (select count(*) from client_errors, since where created_at > t), 400
    union all
    select 'support', (select count(*) from support_tickets, since where created_at > t), 20
    union all
    select 'guest_emails', (select count(*) from guest_contacts, since where created_at > t), 300
    union all
    select 'connections_pct', (
      select round(100.0 * count(*) / current_setting('max_connections')::numeric)
      from pg_stat_activity where backend_type = 'client backend'), 85
    union all
    select 'new_admins', (select count(*) from platform_admins, since where created_at > t), 1
  ),
  s as (select coalesce((select value->'limits' from platform_settings where key = 'security_watch'), '{}'::jsonb) as l)
  select r.kind, r.reading,
         case when jsonb_typeof(s.l->r.kind) = 'number' then (s.l->>r.kind)::numeric else r.usual end
  from r, s
$$;

-- One alert per kind per six hours, sooner only when it is four times worse
-- (or, for a new admin, when there is another one). So a flood cannot turn
-- into a flood of emails.
create or replace function public.security_watch_run()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new integer := 0;
  v_due boolean;
begin
  insert into platform_settings (key, value, note)
  values ('security_watch_last', to_jsonb(now()), 'When the security watch last looked (073).')
  on conflict (key) do update set value = excluded.value;

  if (select value->'on' from platform_settings where key = 'security_watch') is distinct from 'true'::jsonb then
    return 0;
  end if;

  insert into security_alerts (kind, reading, limit_value)
  select r.kind, r.reading, r.limit_value
    from security_readings() r
   where r.reading >= r.limit_value
     and not exists (
       select 1 from security_alerts a
        where a.kind = r.kind and a.created_at > now() - interval '6 hours'
          and r.reading < a.reading * 4
          and not (r.kind = 'new_admins' and r.reading > a.reading));
  get diagnostics v_new = row_count;

  select exists (
    select 1 from security_alerts
     where emailed_at is null and email_attempts < 5 and created_at > now() - interval '1 day'
       and (email_tried_at is null or email_tried_at < now() - interval '9 minutes')
  ) into v_due;
  if v_due then
    perform net.http_post(
      url     := 'https://zrtftliozslrjomxbfrr.supabase.co/functions/v1/security-watch',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body    := '{}'::jsonb,
      timeout_milliseconds := 30000
    );
  end if;
  return v_new;
end $$;

-- Hands the alerts that are due to the emailer, once: a second caller at the
-- same moment gets nothing. At most 12 emails a day, because they share the
-- mail account's daily allowance with everything else we send.
create or replace function public.claim_security_alerts()
returns table (id uuid, kind text, reading numeric, limit_value numeric, created_at timestamptz)
language sql
security invoker
set search_path = public
as $$
  update security_alerts a
     set email_attempts = a.email_attempts + 1, email_tried_at = now()
   where a.emailed_at is null and a.email_attempts < 5 and a.created_at > now() - interval '1 day'
     and (a.email_tried_at is null or a.email_tried_at < now() - interval '9 minutes')
     and (select count(distinct x.emailed_at) from security_alerts x where x.emailed_at > now() - interval '1 day') < 12
  returning a.id, a.kind, a.reading, a.limit_value, a.created_at
$$;

-- What /admin shows.
create or replace function public.security_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not coalesce(public.is_platform_admin(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'on', coalesce((select value->'on' from platform_settings where key = 'security_watch') = 'true'::jsonb, false),
    'lastRun', (select value from platform_settings where key = 'security_watch_last'),
    'readings', (select jsonb_agg(jsonb_build_object('kind', r.kind, 'reading', r.reading, 'limit', r.limit_value)) from security_readings() r),
    'alerts', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (
        select id, kind, reading, limit_value as "limit", created_at, emailed_at, email_error
          from security_alerts order by created_at desc limit 20) a), '[]'::jsonb)
  );
end $$;

-- "Send me a test alert": the whole path, from the table to the inbox.
create or replace function public.security_test_alert()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(public.is_platform_admin(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from security_alerts where kind = 'test' and created_at > now() - interval '5 minutes') then
    raise exception 'test_already_sent' using errcode = 'P0001';
  end if;
  insert into security_alerts (kind, reading, limit_value) values ('test', 1, 1);
end $$;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('security-watch', '*/5 * * * *', $$ select public.security_watch_run(); $$);

-- To undo: select cron.unschedule('security-watch');  (the counters stay)
