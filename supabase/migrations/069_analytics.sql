-- 069_analytics — what /admin/analytics reads.
--
--   1. ai_calls: one row per AI call a feature makes, for features that have
--      no log of their own. Size, speed, cost and outcome only: never a
--      guest's words, name or picture.
--   2. schema `analytics` (not exposed over the API): one tidy view per
--      subject, so a metric is a filter and an aggregate and nothing else.
--   3. admin_analytics(queries, tz): runs a batch of WHITELISTED metrics by
--      whitelisted dimensions. Nothing a caller sends is ever put into the SQL
--      text; values travel as parameters.
--   4. analytics_pins: the charts admins keep on the shared board.
--
-- Access: the admin-analytics edge function asserts platform_admins, then
-- calls this with the service role. The function is SECURITY INVOKER and
-- checks the role itself, and anon/authenticated hold no USAGE on schema
-- analytics, so a direct /rest/v1/rpc/admin_analytics call is refused twice.

-- ── 1. AI calls ──────────────────────────────────────────────────────────
-- 068_photo_ai creates the same table for the photo check; whichever runs
-- first wins. Columns are agreed between the two.
create table if not exists public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  feature text not null,
  event_id text,
  org_id uuid,
  provider text not null default 'google',
  model text,
  ok boolean not null default true,
  error_code text,
  latency_ms integer,
  input_tokens integer,
  output_tokens integer,
  thought_tokens integer,
  cost_usd numeric(12,6),
  meta jsonb not null default '{}'::jsonb
);
alter table public.ai_calls enable row level security;
create index if not exists ai_calls_created_idx on public.ai_calls (created_at desc);

-- ── 4. The shared board ──────────────────────────────────────────────────
create table if not exists public.analytics_pins (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid,
  title text not null check (char_length(title) between 1 and 120),
  spec jsonb not null check (pg_column_size(spec) <= 4096)
);
-- No policies: only the edge function (service role) reads or writes it.
alter table public.analytics_pins enable row level security;

-- ── 2. Views ─────────────────────────────────────────────────────────────
create schema if not exists analytics;

-- Our own rehearsals. They outnumber real events, so every page hides them
-- unless asked. By name, because nothing else marks them.
create or replace function analytics.is_test_event(slug text)
returns boolean language sql immutable as $$
  select coalesce(
    slug ~ '(^|-)(test|tester|retest|probe|e2e|demo)(-|$)'
    or slug ~ '^(zz-|beta-|pricing-|test|dapstesting|library-workshop-|cap-test)', false)
$$;

-- US dollars per million tokens, or per picture. Checked 2026-12-24 at
-- https://aistudio.google.com/docs/pricing. gemini-2.5-flash was retired on
-- 2026-12-01 and answers as gemini-3.5-flash-lite, at the same price.
create table if not exists analytics.ai_prices (
  model text primary key,
  input_per_m numeric,
  cached_per_m numeric,
  output_per_m numeric,
  per_image numeric
);
insert into analytics.ai_prices (model, input_per_m, cached_per_m, output_per_m, per_image) values
  ('gemini-2.5-flash',        0.30, 0.03,  2.50, null),
  ('gemini-2.5-flash-lite',   0.10, 0.01,  0.40, null),
  ('gemini-3.5-flash-lite',   0.30, 0.03,  2.50, null),
  ('gemini-3.6-flash',        0.75, 0.075, 3.75, null),
  ('gemini-3.8-flash',        0.75, 0.075, 3.75, null),
  ('gemini-2.5-flash-image',  0.30, null,  2.50, 0.039),
  ('gemini-3-pro-image',      2.00, null,  12.0, 0.134),
  ('gemini-nano-banana-3',    1.50, null,  7.50, 0.0336)
on conflict (model) do update set
  input_per_m = excluded.input_per_m, cached_per_m = excluded.cached_per_m,
  output_per_m = excluded.output_per_m, per_image = excluded.per_image;

create or replace view analytics.posts as
select
  p.created_at as at,
  p.event_id as event,
  case when p.media_type = 'video' then 'clip' else 'photo' end as media,
  coalesce(x.name, 'No Look') as look,
  p.session_id as session,
  p.approved, p.hidden, p.duration_ms
from public.posts p
left join public.experiences x on x.id = p.experience_id;

-- Every AI call we have a record of, from the four places records live.
-- cost is an ESTIMATE from list prices and stays null when the price or the
-- model is unknown: a zero would read as "free".
create or replace view analytics.ai as
select
  t.created_at as at, e.slug as event,
  case t.mode when 'create' then 'event_designer' when 'copilot' then 'copilot'
    when 'scene' then 'scene_director' when 'copy' then 'event_copy' else t.mode end as feature,
  'google'::text as provider, t.model,
  t.error_code is null as ok, t.error_code as error, t.latency_ms,
  coalesce(t.prompt_tokens, 0) + coalesce(t.output_tokens, 0) + coalesce(t.thoughts_tokens, 0) as tokens,
  case when t.prompt_tokens is null then null else
    ((t.prompt_tokens - coalesce(t.cached_tokens, 0)) * p.input_per_m
      + coalesce(t.cached_tokens, 0) * coalesce(p.cached_per_m, p.input_per_m)
      + (coalesce(t.output_tokens, 0) + coalesce(t.thoughts_tokens, 0)) * p.output_per_m) / 1e6 end as cost
from public.agent_turns t
left join public.events e on e.id = t.event_id
left join analytics.ai_prices p on p.model = t.model
union all
select
  j.created_at, e.slug,
  case j.kind when 'model3d' then 'model_3d' else j.kind end,
  case j.provider when 'gemini' then 'google' else j.provider end,
  -- the job row does not say which picture model answered; without a creative
  -- layout it is always the production one
  case when j.provider = 'gemini' and not (j.input ? 'layout') then 'gemini-2.5-flash-image'
    when j.provider = 'gemini' then 'gemini image (model not recorded)'
    else j.provider end,
  -- queued and running count as neither
  case when j.status = 'succeeded' then true when j.status = 'failed' then false end,
  case when j.status = 'failed' then coalesce(j.error, 'failed') end,
  -- the time is only known once the job has settled; 3D jobs are settled by
  -- the page or an hourly sweep, so theirs is waiting time, not speed
  case when j.kind = 'image' and j.status in ('succeeded', 'failed')
    then (extract(epoch from j.updated_at - j.created_at) * 1000)::int end,
  0,
  case when j.status = 'failed' then 0
    when j.provider = 'gemini' and not (j.input ? 'layout') then p.per_image end
from public.ai_jobs j
left join public.events e on e.id = j.event_id
left join analytics.ai_prices p on p.model = 'gemini-2.5-flash-image'
union all
select c.created_at, c.event_id, 'challenge_check', 'google', c.model, true, null, c.latency_ms, 0, null
from public.challenge_checks c
union all
select m.art_at, null, 'place_art', 'google', 'gemini-nano-banana-3',
  case m.art_state when 'ready' then true when 'failed' then false end,
  case when m.art_state = 'failed' then 'failed' end, null, 0,
  case when m.art_state = 'ready' then p.per_image end
from public.map_places m
left join analytics.ai_prices p on p.model = 'gemini-nano-banana-3'
where m.art_at is not null
union all
select m.model_at, null, 'place_3d', 'meshy', 'meshy',
  case m.model_state when 'ready' then true when 'failed' then false end,
  case when m.model_state = 'failed' then 'failed' end, null, 0, null
from public.map_places m
where m.model_at is not null
union all
select
  a.created_at, a.event_id, a.feature, a.provider, a.model, a.ok, a.error_code, a.latency_ms,
  coalesce(a.input_tokens, 0) + coalesce(a.output_tokens, 0) + coalesce(a.thought_tokens, 0),
  coalesce(a.cost_usd, (a.input_tokens * p.input_per_m
    + (coalesce(a.output_tokens, 0) + coalesce(a.thought_tokens, 0)) * p.output_per_m) / 1e6)
from public.ai_calls a
left join analytics.ai_prices p on p.model = a.model;

-- Errors real people met: the live site only, no crawlers or test browsers.
-- `message` is the fault in one word where we know it (catalog.ts FAULTS has
-- the wording), so three reports of one fault count as one line, not three.
-- `recovered`: the booth noticed, repaired itself and carried on. When a
-- repair does not work the booth reports camera_stuck or tracker_failed too.
create or replace view analytics.errors as
select
  c.created_at as at,
  c.context->>'event_slug' as event,
  c.session_id as session,
  coalesce(nullif(c.context->>'browser', ''), 'Unknown') as browser,
  coalesce(nullif(c.context->>'os', ''), 'Unknown') as os,
  coalesce(nullif(c.context->>'surface', ''), 'other') as surface,
  case
    when c.message ~ 'camera_reacquire_denied' then 'camera_denied'
    when c.message ~ 'camera_re(acquire|attach)' then 'camera_restarted'
    when c.message ~ 'face engine fallback' then 'tracking_switched'
    when c.message ~ 'BoothIncident: ' then substring(c.message from 'BoothIncident: (\w+)')
    when c.message ~ 'face tracker (not ready|init failed)' then 'tracker_failed'
    when c.message ~* 'dynamically imported module|importing a module script|JavaScript MIME type' then 'old_page'
    when c.message ~* 'failed to fetch|load failed|networkerror' then 'connection'
    when c.message ~* 'webgl' then 'graphics'
    -- anything new, with ids and numbers folded so it still groups
    else left(regexp_replace(regexp_replace(split_part(coalesce(c.message, ''), E'\n', 1),
      'https?://\S+', '<link>', 'g'), '[0-9a-f]{8,}|\d{3,}', '#', 'gi'), 120)
  end as message,
  coalesce(c.message ~ 'camera_re(acquire|attach)|face engine fallback' and c.message !~ 'camera_reacquire_denied', false) as recovered
from public.client_errors c
where c.url ~ '^https?://(www\.)?beamwall\.app(/|$|\?|#)'
  and coalesce(c.user_agent, '') !~* 'headlesschrome|googlebot|bingbot|lighthouse';

create or replace view analytics.events as
select created_at as at, slug as event, coalesce(nullif(event_type, ''), 'other') as kind, status from public.events;
create or replace view analytics.hosts as
select created_at as at, null::text as event, coalesce(plan_tier, 'free') as plan from public.orgs;
create or replace view analytics.contacts as
select created_at as at, event_id as event from public.guest_contacts;
create or replace view analytics.pins as
select created_at as at, event_id as event, country, city from public.map_pins;
create or replace view analytics.cards as
select created_at as at, event_id as event, template from public.cards;

-- ── 3. The query function ────────────────────────────────────────────────
create or replace function public.admin_analytics(p_queries jsonb, p_tz text default 'UTC')
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  q jsonb;
  result jsonb := '{}'::jsonb;
  src text; agg text; cond text; dims jsonb; dim_sql text; split_sql text; filter_sql text;
  metric text; dim text; split text; fdim text;
  rows jsonb;
  lim integer;
  tz text := p_tz;
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_timezone_names where name = tz) then tz := 'UTC'; end if;
  if jsonb_typeof(p_queries) <> 'array' or jsonb_array_length(p_queries) > 40 then
    raise exception 'invalid_queries' using errcode = '22023';
  end if;

  for q in select * from jsonb_array_elements(p_queries) loop
    metric := q->>'metric'; dim := coalesce(q->>'dim', 'total'); split := q->>'split'; fdim := q#>>'{filter,dim}';
    cond := 'true';
    case metric
      when 'posts' then src := 'posts'; agg := 'count(*)';
      when 'photos' then src := 'posts'; agg := 'count(*)'; cond := $c$t.media = 'photo'$c$;
      when 'clips' then src := 'posts'; agg := 'count(*)'; cond := $c$t.media = 'clip'$c$;
      when 'posters' then src := 'posts'; agg := 'count(distinct t.session)';
      when 'active_events' then src := 'posts'; agg := 'count(distinct t.event)';
      when 'hidden_posts' then src := 'posts'; agg := 'count(*)'; cond := 't.hidden';
      when 'waiting_posts' then src := 'posts'; agg := 'count(*)'; cond := 'not t.approved and not t.hidden';
      when 'clip_seconds' then src := 'posts'; agg := 'round(avg(t.duration_ms) / 1000.0, 1)'; cond := $c$t.media = 'clip' and t.duration_ms > 0$c$;
      when 'ai_calls' then src := 'ai'; agg := 'count(*)';
      when 'ai_cost' then src := 'ai'; agg := 'round(sum(t.cost), 6)';
      when 'ai_unpriced' then src := 'ai'; agg := 'count(*)'; cond := 't.cost is null and t.ok';
      when 'ai_errors' then src := 'ai'; agg := 'count(*)'; cond := 'not t.ok';
      when 'ai_error_rate' then src := 'ai'; agg := 'round(100.0 * count(*) filter (where not t.ok) / nullif(count(*) filter (where t.ok is not null), 0), 1)';
      when 'ai_p50' then src := 'ai'; agg := 'round(percentile_cont(0.5) within group (order by t.latency_ms))'; cond := 't.latency_ms is not null';
      when 'ai_p95' then src := 'ai'; agg := 'round(percentile_cont(0.95) within group (order by t.latency_ms))'; cond := 't.latency_ms is not null';
      when 'ai_tokens' then src := 'ai'; agg := 'sum(t.tokens)';
      when 'app_errors' then src := 'errors'; agg := 'count(*)'; cond := 'not t.recovered';
      when 'error_sessions' then src := 'errors'; agg := 'count(distinct t.session)'; cond := 'not t.recovered';
      when 'recoveries' then src := 'errors'; agg := 'count(distinct t.session)'; cond := 't.recovered';
      when 'events_created' then src := 'events'; agg := 'count(*)';
      when 'hosts_joined' then src := 'hosts'; agg := 'count(*)';
      when 'album_emails' then src := 'contacts'; agg := 'count(*)';
      when 'map_pins' then src := 'pins'; agg := 'count(*)';
      when 'cards' then src := 'cards'; agg := 'count(*)';
      else raise exception 'unknown_metric %', metric using errcode = '22023';
    end case;

    dims := jsonb_build_object(
      'total', $c$'all'$c$,
      'day', 'to_char(t.at at time zone $1, ''YYYY-MM-DD'')',
      'hour', 'to_char(t.at at time zone $1, ''HH24'')',
      'weekhour', 'to_char(t.at at time zone $1, ''ID-HH24'')',
      'event', 't.event') || case src
      when 'posts' then '{"media":"t.media","look":"t.look"}'::jsonb
      when 'ai' then '{"feature":"t.feature","model":"t.model","provider":"t.provider","code":"t.error"}'::jsonb
      when 'errors' then '{"browser":"t.browser","os":"t.os","surface":"t.surface","code":"t.message"}'::jsonb
      when 'events' then '{"kind":"t.kind","status":"t.status"}'::jsonb
      when 'hosts' then '{"plan":"t.plan"}'::jsonb
      when 'pins' then '{"country":"t.country","city":"t.city"}'::jsonb
      when 'cards' then '{"template":"t.template"}'::jsonb
      else '{}'::jsonb end;

    dim_sql := dims->>dim;
    split_sql := case when split is null then 'null::text' else dims->>split end;
    filter_sql := case when fdim is null then 'true' else (dims->>fdim) || ' = $6' end;
    if dim_sql is null or split_sql is null or filter_sql is null then
      raise exception 'unknown_dimension % by %/%', metric, dim, split using errcode = '22023';
    end if;
    lim := greatest(1, least(coalesce((q->>'limit')::int, 400), 2000));

    execute format($f$
      select coalesce(jsonb_agg(jsonb_build_object('k', k, 's', s, 'v', v)), '[]'::jsonb) from (
        select %s as k, %s as s, %s as v
        from analytics.%I t
        where t.at >= $2 and t.at < $3
          and ($4::text is null or t.event = $4)
          and ($5 or $4 is not null or not analytics.is_test_event(t.event))
          and %s and %s
        group by 1, 2
        order by 3 desc nulls last
        limit %s) r
      where k is not null
    $f$, dim_sql, split_sql, agg, src, cond, filter_sql, lim)
    into rows
    using tz, (q->>'from')::timestamptz, (q->>'to')::timestamptz, q->>'event',
      coalesce((q->>'tests')::boolean, false), q#>>'{filter,value}';

    result := result || jsonb_build_object(q->>'id', rows);
  end loop;
  return result;
end;
$$;

grant usage on schema analytics to service_role;
grant select on all tables in schema analytics to service_role;
grant execute on all functions in schema analytics to service_role;
grant execute on function public.admin_analytics(jsonb, text) to service_role;
