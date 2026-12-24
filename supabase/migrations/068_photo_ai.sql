-- 068_photo_ai.sql
-- Photo AI: a quick look at every new photo (safety, tags, quality, caption
-- ideas), highlights, and a trip story per day of a Wanderwall map.
--
-- WHO DECIDES: public.photo_ai_for(slug) is the ONE authority, read by the
-- edge functions and by the browser. Order: the frozen legacy events never
-- have it -> the platform switch (platform_settings.photo_ai, below) -> the
-- host's own switch per feature (events.config.photoAi.<feature>, absent = on).
--
--   platform_settings.photo_ai = {
--     "mode":   "off" | "selected" | "all",
--     "events": ["slug", ...],              used by "selected"
--     "safety": true, "search": true, ...   platform-wide off per feature
--     "dailyMax": 5000                      AI calls a day, all events together
--   }
--
-- HOW A PHOTO MOVES: submit-post inserts it with approved=false and a
-- post_checks row 'checking' (safety on), the photo-ai function looks at it and
-- calls finish_post_check, which writes the tags and lets the photo out unless
-- it was flagged. FAIL OPEN: photo_ai_sweep (every minute) lets out any photo
-- whose check did not finish, so an outage at Google never empties a wall.
--
-- WHAT IS PUBLIC: posts.ai_tags (things, places, activities) and trip_stories.
-- Verdicts, scores and caption ideas stay in post_checks: event members and
-- platform admins only. Guests can read none of it.
--
-- KEYS: event_id is the event SLUG, as on posts. Idempotent and additive.

-- ── posts.ai_tags ───────────────────────────────────────────────────────────
alter table public.posts add column if not exists ai_tags text[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'posts_ai_tags_size') then
    alter table public.posts add constraint posts_ai_tags_size check (cardinality(ai_tags) <= 12);
  end if;
end $$;
comment on column public.posts.ai_tags is
  'Photo AI: what is in the picture (things, places, activities), for search. Never people or their looks. Guests'' own hashtags are posts.tags.';

-- ── post_checks ─────────────────────────────────────────────────────────────
create table if not exists public.post_checks (
  post_id      uuid primary key references public.posts(id) on delete cascade,
  event_id     text not null,
  status       text not null default 'checking' check (status in ('checking', 'ok', 'flagged', 'skipped')),
  -- flagged: why. skipped: what stopped the check (timeout, too_large, ...).
  reason       text check (reason is null or char_length(reason) <= 40),
  held         boolean not null default false,
  -- false when the host approves every photo by hand: the check never publishes
  release      boolean not null default true,
  score        smallint check (score is null or score between 0 and 100),
  blurry       boolean,
  captions     text[] not null default '{}' check (cardinality(captions) <= 3),
  place        text not null default '' check (char_length(place) <= 120),
  claimed_at   timestamptz,
  checked_at   timestamptz,
  decision     text check (decision is null or decision in ('approved', 'removed')),
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists post_checks_event_idx on public.post_checks (event_id, created_at desc);
create index if not exists post_checks_checking_idx on public.post_checks (created_at) where status = 'checking';
create index if not exists post_checks_flagged_idx on public.post_checks (created_at desc) where status = 'flagged';

alter table public.post_checks enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'post_checks' and policyname = 'post_checks_member_read') then
    create policy post_checks_member_read on public.post_checks
      for select to authenticated
      using (public.is_event_member(event_id) or public.is_platform_admin());
  end if;
end $$;
revoke all on table public.post_checks from anon, authenticated;
grant select on table public.post_checks to authenticated;
comment on table public.post_checks is
  'Photo AI verdict per post. Written only by submit-post / photo-ai (service role) and the functions below; read by event members and platform admins.';

-- ── ai_calls: one row per AI call, for every feature ────────────────────────
create table if not exists public.ai_calls (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  feature        text not null check (char_length(feature) <= 40),
  event_id       text,
  org_id         uuid,
  provider       text not null default 'google' check (char_length(provider) <= 40),
  model          text not null check (char_length(model) <= 80),
  ok             boolean not null,
  error_code     text check (error_code is null or char_length(error_code) <= 60),
  latency_ms     int,
  input_tokens   int,
  output_tokens  int,
  thought_tokens int,
  cost_usd       numeric(12, 6),
  meta           jsonb check (meta is null or pg_column_size(meta) <= 2048)
);
create index if not exists ai_calls_created_idx on public.ai_calls (created_at desc);
create index if not exists ai_calls_feature_idx on public.ai_calls (feature, created_at desc);
alter table public.ai_calls enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_calls' and policyname = 'ai_calls_admin_read') then
    create policy ai_calls_admin_read on public.ai_calls
      for select to authenticated using (public.is_platform_admin());
  end if;
end $$;
revoke all on table public.ai_calls from anon, authenticated;
grant select on table public.ai_calls to authenticated;
comment on table public.ai_calls is
  'One row per AI call: size, time, cost, outcome. NEVER guest words, names or images. cost_usd is null when the model has no known price.';

-- ── trip_stories ────────────────────────────────────────────────────────────
create table if not exists public.trip_stories (
  map_id       text not null references public.events (slug) on update cascade on delete cascade,
  day          date not null,
  status       text not null default 'ready' check (status in ('ready', 'hidden')),
  title        text not null check (char_length(title) <= 120),
  -- { intro, stops: [{ place, text, postIds: [] }], closing }
  body         jsonb not null check (pg_column_size(body) <= 16384),
  photo_count  int not null default 0,
  model        text,
  edited       boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (map_id, day)
);
alter table public.trip_stories enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'trip_stories' and policyname = 'trip_stories_read') then
    create policy trip_stories_read on public.trip_stories
      for select using ((status = 'ready' and public.event_is_public(map_id)) or public.is_event_member(map_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'trip_stories' and policyname = 'trip_stories_admin_read') then
    create policy trip_stories_admin_read on public.trip_stories
      for select to authenticated using (public.is_platform_admin());
  end if;
end $$;
revoke all on table public.trip_stories from anon, authenticated;
grant select on table public.trip_stories to anon, authenticated;
comment on table public.trip_stories is
  'Photo AI: one short travel diary per map and local day. Written by photo-ai; hosts hide or edit it through edit_trip_story().';

-- ── The authority ───────────────────────────────────────────────────────────
create or replace function public.photo_ai_for(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cfg  jsonb;
  v_set  jsonb;
  v_on   boolean;
  v_out  jsonb := '{"safety":false,"search":false,"highlights":false,"captions":false,"story":false}'::jsonb;
  v_key  text;
begin
  select config into v_cfg from events where slug = p_slug;
  if not found or p_slug in ('hope-gala', 'jenna-jake', 'detola-wuyi') then
    return v_out;
  end if;
  select value into v_set from platform_settings where key = 'photo_ai';
  v_on := case coalesce(v_set ->> 'mode', 'off')
    when 'all' then true
    when 'selected' then coalesce(v_set -> 'events', '[]'::jsonb) ? p_slug
    else false
  end;
  if not v_on then
    return v_out;
  end if;
  foreach v_key in array array['safety', 'search', 'highlights', 'captions', 'story'] loop
    if coalesce(v_set -> v_key, 'true'::jsonb) <> 'false'::jsonb
       and coalesce(v_cfg -> 'photoAi' -> v_key, 'true'::jsonb) <> 'false'::jsonb
       and (v_key <> 'story' or coalesce(v_cfg -> 'map' -> 'enabled', 'false'::jsonb) = 'true'::jsonb) then
      v_out := jsonb_set(v_out, array[v_key], 'true'::jsonb);
    end if;
  end loop;
  return v_out;
end $$;

-- What a host's settings screen needs: is it offered here at all?
create or replace function public.photo_ai_offered(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from events where slug = p_slug)
    and p_slug not in ('hope-gala', 'jenna-jake', 'detola-wuyi')
    and exists (
      select 1 from platform_settings s
      where s.key = 'photo_ai'
        and (s.value ->> 'mode' = 'all'
             or (s.value ->> 'mode' = 'selected' and coalesce(s.value -> 'events', '[]'::jsonb) ? p_slug))
    );
$$;

-- ── Writing a verdict ───────────────────────────────────────────────────────
-- Acts once per photo (only while 'checking'). Returns the status that stands.
create or replace function public.finish_post_check(
  p_post     uuid,
  p_status   text,
  p_reason   text default null,
  p_score    int default null,
  p_blurry   boolean default null,
  p_tags     text[] default '{}',
  p_captions text[] default '{}'
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row post_checks;
begin
  update post_checks
    set status = p_status, reason = left(p_reason, 40), score = p_score, blurry = p_blurry,
        captions = coalesce(p_captions, '{}'), checked_at = now()
    where post_id = p_post and status = 'checking'
    returning * into v_row;
  if v_row.post_id is null then
    select * into v_row from post_checks where post_id = p_post;
    return v_row.status;
  end if;
  -- one statement, so the wall hears about the photo once
  update posts
    set ai_tags = coalesce(p_tags, '{}'),
        approved = case when v_row.held and v_row.release and p_status <> 'flagged' then true else approved end
    where id = p_post;
  return p_status;
end $$;

-- A photo whose check never finished goes up anyway.
create or replace function public.photo_ai_sweep()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_n  int := 0;
begin
  for v_id in
    select post_id from post_checks
    where status = 'checking' and created_at < now() - interval '45 seconds'
    order by created_at
    limit 200
  loop
    perform finish_post_check(v_id, 'skipped', 'timeout');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ── When a photo becomes visible, or a person decides ───────────────────────
-- (1) a pin made while its photo was still being checked: touch it, so open
--     maps hear about it the moment the photo can be seen;
-- (2) a flagged photo a person approves or hides, from ANY screen, records the
--     decision (this is what the false alarm rate is made of).
create or replace function public.posts_photo_ai_after_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.approved and not old.approved then
    update map_pins set map_id = map_id where post_id = new.id;
    update post_checks set decision = 'approved', decided_at = now()
      where post_id = new.id and status = 'flagged' and decision is distinct from 'approved';
  elsif new.hidden and not old.hidden then
    update post_checks set decision = 'removed', decided_at = now()
      where post_id = new.id and status = 'flagged' and decision is distinct from 'removed';
  end if;
  return null;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'posts_photo_ai_after_update') then
    create trigger posts_photo_ai_after_update
      after update of approved, hidden on public.posts
      for each row
      when (old.approved is distinct from new.approved or old.hidden is distinct from new.hidden)
      execute function public.posts_photo_ai_after_update();
  end if;
end $$;

-- Photos the check held back and nobody has decided on. One event for its
-- members; every event (p_slug null) for platform admins.
create or replace function public.photo_ai_held(p_slug text default null, p_limit int default 100)
returns table (
  post_id uuid, event_id text, event_name text, image_url text, media_type text,
  guest_name text, message text, reason text, created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not coalesce(is_platform_admin(), false)
     and not (p_slug is not null and coalesce(is_event_member(p_slug), false)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select p.id, p.event_id, e.name, p.image_url, p.media_type, p.guest_name, p.message, c.reason, p.created_at
    from post_checks c
    join posts p on p.id = c.post_id
    left join events e on e.slug = p.event_id
    where c.status = 'flagged' and c.decision is null and not p.approved and not p.hidden
      and (p_slug is null or c.event_id = p_slug)
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 200);
end $$;

-- Approve = the photo goes up. Remove = it stays off every screen (hidden, not
-- deleted, so it can be brought back from Moderation).
create or replace function public.photo_ai_decide(p_post uuid, p_approve boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event text;
begin
  select event_id into v_event from posts where id = p_post;
  if v_event is null
     or not (coalesce(is_platform_admin(), false) or coalesce(is_event_member(v_event), false)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_approve then
    update posts set approved = true, hidden = false where id = p_post;
  else
    update posts set hidden = true where id = p_post;
  end if;
  return true;
end $$;

-- ── Highlights ──────────────────────────────────────────────────────────────
-- The best photos of an event, best first: no blurry or weak ones, and only one
-- of a burst (same phone, within 90 seconds, much the same content). The host's
-- own picks come first and their removals never show; both live in app_settings
-- (event, 'highlights') = { "pinned": [post ids], "removed": [post ids] }.
-- Returns ids only: scores stay private.
create or replace function public.event_highlights(p_slug text, p_limit int default 24)
returns table (post_id uuid, pinned boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit   int := least(greatest(coalesce(p_limit, 24), 1), 100);
  v_set     jsonb;
  v_pinned  text[];
  v_removed text[];
  v_ids     uuid[] := '{}';
  v_seen_session text[] := '{}';
  v_seen_at timestamptz[] := '{}';
  v_seen_tags jsonb := '[]'::jsonb;
  v_n       int := 0;
  v_dup     boolean;
  v_common  int;
  r         record;
  i         int;
begin
  if not (event_is_public(p_slug) or coalesce(is_event_member(p_slug), false) or coalesce(is_platform_admin(), false)) then
    return;
  end if;
  if (photo_ai_for(p_slug) ->> 'highlights') <> 'true' then
    return;
  end if;
  select value into v_set from app_settings where event_id = p_slug and key = 'highlights';
  v_pinned := coalesce((select array_agg(x) from jsonb_array_elements_text(
    case when jsonb_typeof(v_set -> 'pinned') = 'array' then v_set -> 'pinned' else '[]'::jsonb end) x), '{}');
  v_removed := coalesce((select array_agg(x) from jsonb_array_elements_text(
    case when jsonb_typeof(v_set -> 'removed') = 'array' then v_set -> 'removed' else '[]'::jsonb end) x), '{}');

  for r in
    select p.id, p.session_id, p.created_at, p.ai_tags,
           array_position(v_pinned, p.id::text) as pin_at
    from posts p
    left join post_checks c on c.post_id = p.id
    where p.event_id = p_slug and p.approved and not p.hidden
      and not (p.id::text = any (v_removed))
      and (
        p.id::text = any (v_pinned)
        or (c.status = 'ok' and coalesce(c.score, 0) >= 55 and not coalesce(c.blurry, false))
      )
    order by array_position(v_pinned, p.id::text) nulls last, c.score desc nulls last, p.created_at desc
    limit 500
  loop
    exit when v_n >= v_limit;
    v_dup := false;
    if r.pin_at is null then
      for i in 1 .. v_n loop
        if r.session_id is not null and v_seen_session[i] = r.session_id
           and abs(extract(epoch from (v_seen_at[i] - r.created_at))) <= 90 then
          select count(*) into v_common
            from jsonb_array_elements_text(v_seen_tags -> (i - 1)) t where t = any (r.ai_tags);
          if v_common * 2 >= least(cardinality(r.ai_tags), jsonb_array_length(v_seen_tags -> (i - 1))) then
            v_dup := true;
            exit;
          end if;
        end if;
      end loop;
    end if;
    if not v_dup then
      v_n := v_n + 1;
      v_ids := v_ids || r.id;
      v_seen_session := v_seen_session || coalesce(r.session_id, '');
      v_seen_at := v_seen_at || r.created_at;
      v_seen_tags := v_seen_tags || jsonb_build_array(to_jsonb(r.ai_tags));
      post_id := r.id;
      pinned := r.pin_at is not null;
      return next;
    end if;
  end loop;
end $$;

-- ── Trip stories: the host's hand on them ───────────────────────────────────
create or replace function public.edit_trip_story(
  p_map text, p_day date, p_hidden boolean default null, p_title text default null, p_body jsonb default null
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (coalesce(is_event_member(p_map), false) or coalesce(is_platform_admin(), false)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update trip_stories
    set status = case when p_hidden is null then status when p_hidden then 'hidden' else 'ready' end,
        title = coalesce(nullif(left(btrim(p_title), 120), ''), title),
        body = coalesce(p_body, body),
        edited = edited or p_title is not null or p_body is not null,
        updated_at = now()
    where map_id = p_map and day = p_day;
  return found;
end $$;

-- ── The admin page's three numbers ──────────────────────────────────────────
create or replace function public.photo_ai_summary(p_days int default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
begin
  if not coalesce(is_platform_admin(), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'checked',  count(*) filter (where status in ('ok', 'flagged')),
      'skipped',  count(*) filter (where status = 'skipped'),
      'flagged',  count(*) filter (where status = 'flagged'),
      'decided',  count(*) filter (where status = 'flagged' and decision is not null),
      'falseAlarms', count(*) filter (where status = 'flagged' and decision = 'approved'),
      'waiting',  count(*) filter (where status = 'flagged' and decision is null),
      'costUsd',  (select coalesce(sum(cost_usd), 0) from ai_calls
                   where created_at >= v_since and feature in ('photo_check', 'caption', 'trip_story'))
    )
    from post_checks where created_at >= v_since
  );
end $$;

-- ── Grants (022 lesson: revoke the default execute, then grant) ─────────────
revoke all on function public.photo_ai_for(text) from public;
grant execute on function public.photo_ai_for(text) to anon, authenticated, service_role;
revoke all on function public.photo_ai_offered(text) from public;
grant execute on function public.photo_ai_offered(text) to anon, authenticated, service_role;
revoke all on function public.finish_post_check(uuid, text, text, int, boolean, text[], text[]) from public, anon, authenticated;
grant execute on function public.finish_post_check(uuid, text, text, int, boolean, text[], text[]) to service_role;
revoke all on function public.photo_ai_sweep() from public, anon, authenticated;
grant execute on function public.photo_ai_sweep() to service_role;
revoke all on function public.posts_photo_ai_after_update() from public, anon, authenticated;
revoke all on function public.photo_ai_held(text, int) from public, anon;
grant execute on function public.photo_ai_held(text, int) to authenticated, service_role;
revoke all on function public.photo_ai_decide(uuid, boolean) from public, anon;
grant execute on function public.photo_ai_decide(uuid, boolean) to authenticated, service_role;
revoke all on function public.event_highlights(text, int) from public;
grant execute on function public.event_highlights(text, int) to anon, authenticated, service_role;
revoke all on function public.edit_trip_story(text, date, boolean, text, jsonb) from public, anon;
grant execute on function public.edit_trip_story(text, date, boolean, text, jsonb) to authenticated, service_role;
revoke all on function public.photo_ai_summary(int) from public, anon;
grant execute on function public.photo_ai_summary(int) to authenticated, service_role;

-- ── Platform switch: starts switched off for every event ────────────────────
insert into public.platform_settings (key, value, note)
values ('photo_ai',
        '{"mode":"off","events":[],"safety":true,"search":true,"highlights":true,"captions":true,"story":true,"dailyMax":5000}'::jsonb,
        'Photo AI rollout: mode off | selected (events list) | all, plus a platform-wide off switch per feature. Hosts switch features per event in Settings.')
on conflict (key) do nothing;

-- ── The sweep, every minute (re-scheduling a name replaces it) ──────────────
select cron.schedule('photo-ai-sweep', '* * * * *', $$ select public.photo_ai_sweep(); $$);
