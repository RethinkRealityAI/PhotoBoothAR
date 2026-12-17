-- 063_map_pins.sql
-- Wanderwall: the live global photo map. A guest's post can be pinned to the
-- place it was taken (a landmark or a city), and the globe at /wanderwall
-- draws every pinned post of an event that has the map switched on
-- (`events.config.map.enabled = true`).
--
-- WHY A SEPARATE TABLE (not columns on posts): `submit-post` is the booth's
-- critical path and stays untouched, so this feature needs no edge deploy and
-- cannot break a live event. A pin is written AFTER the post exists, through
-- `pin_post_to_map` below.
--
-- WHAT IS STORED: the coordinates of the PLACE THE GUEST PICKED (a landmark or
-- a city centre), never the phone's raw GPS fix. The browser uses the fix only
-- to suggest the nearest places.
--
-- ACCESS: anyone who may read the post may read its pin (the policy rides
-- posts' own RLS, so an unapproved, hidden or private-event post has no
-- visible pin). No client write policy: the only writer is the SECURITY
-- DEFINER function, which demands the per-post secret from `post_secrets`
-- (035), the same proof "remove my photo" uses, so only the device that took
-- the photo can pin or re-pin it.
--
-- Idempotent and additive. `key` of `event_id` follows posts: the event SLUG.

create table if not exists public.map_pins (
  post_id    uuid primary key references public.posts(id) on delete cascade,
  event_id   text not null,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  place      text not null default '' check (char_length(place) <= 80),
  city       text not null default '' check (char_length(city) <= 80),
  country    text not null default '' check (char_length(country) <= 80),
  cc         text not null check (cc ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now()
);

create index if not exists map_pins_event_idx on public.map_pins (event_id, created_at desc);

alter table public.map_pins enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'map_pins' and policyname = 'map_pins_read'
  ) then
    create policy map_pins_read on public.map_pins
      for select using (exists (select 1 from public.posts p where p.id = map_pins.post_id));
  end if;
end $$;

comment on table public.map_pins is
  'Wanderwall: where a post was taken (the picked landmark or city, never raw GPS). Read rides posts RLS; the only writer is pin_post_to_map().';

-- ── The one writer ───────────────────────────────────────────────────────────
create or replace function public.pin_post_to_map(
  p_post_id uuid,
  p_token   uuid,
  p_lat     double precision,
  p_lng     double precision,
  p_place   text,
  p_city    text,
  p_country text,
  p_cc      text
) returns public.map_pins
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event text;
  v_pin   public.map_pins;
  v_clean constant text := '[[:cntrl:]]';
begin
  if p_post_id is null or p_token is null then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  -- ownership: the secret only the capturing device holds
  if not exists (select 1 from post_secrets s where s.post_id = p_post_id and s.token = p_token) then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  select p.event_id into v_event from posts p where p.id = p_post_id;
  if v_event is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from events e
    where e.slug = v_event and coalesce((e.config -> 'map' ->> 'enabled')::boolean, false)
  ) then
    raise exception 'map_off' using errcode = '42501';
  end if;
  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180
     or coalesce(upper(p_cc), '') !~ '^[A-Z]{2}$' then
    raise exception 'bad_place' using errcode = '22023';
  end if;

  insert into map_pins (post_id, event_id, lat, lng, place, city, country, cc)
  values (
    p_post_id, v_event,
    round(p_lat::numeric, 5), round(p_lng::numeric, 5),
    left(btrim(regexp_replace(coalesce(p_place, ''), v_clean, '', 'g')), 80),
    left(btrim(regexp_replace(coalesce(p_city, ''), v_clean, '', 'g')), 80),
    left(btrim(regexp_replace(coalesce(p_country, ''), v_clean, '', 'g')), 80),
    upper(p_cc)
  )
  on conflict (post_id) do update
    set lat = excluded.lat, lng = excluded.lng, place = excluded.place,
        city = excluded.city, country = excluded.country, cc = excluded.cc
  returning * into v_pin;
  return v_pin;
end $$;

-- A SECURITY DEFINER function is callable by PUBLIC at /rest/v1/rpc/ unless
-- revoked (the 022 lesson); guests are anon, hosts authenticated.
revoke all on function public.pin_post_to_map(uuid, uuid, double precision, double precision, text, text, text, text) from public;
grant execute on function public.pin_post_to_map(uuid, uuid, double precision, double precision, text, text, text, text) to anon, authenticated;

-- Live pins on every open globe. Pins hold nothing secret, and realtime only
-- emits rows the subscriber's RLS allows.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'map_pins'
  ) then
    alter publication supabase_realtime add table public.map_pins;
  end if;
end $$;
