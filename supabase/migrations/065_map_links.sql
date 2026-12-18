-- 065_map_links.sql
-- Wanderwall: an event can post to ANOTHER event's map.
--
-- Until now a pin belonged to the map of the event its photo was taken at
-- (`map_pins.event_id`). `events.config.map.wall = '<slug>'` now names the map
-- an event's photos land on, so several events (a cruise, a city break, a
-- wedding) can feed one Wanderwall. `map_pins.map_id` records that map; the
-- globe reads by `map_id`.
--
-- WHO MAY LINK: only an event of the SAME ORGANISATION as the map, and only
-- while the target has its own map switched on. Anything else quietly falls
-- back to the event's own map, so a host can never put photos on a stranger's
-- Wanderwall by typing its slug into their config.
--
-- `events.config.map.mode` ('both' | 'map') is read by the app only: where a
-- guest is taken after sending. It needs nothing here.
--
-- Idempotent and additive. Old clients keep working: they neither send nor
-- read `map_id`, and for an unlinked event `map_id = event_id`.

alter table public.map_pins add column if not exists map_id text;
update public.map_pins set map_id = event_id where map_id is null;
alter table public.map_pins alter column map_id set not null;

create index if not exists map_pins_map_idx on public.map_pins (map_id, created_at desc);

comment on column public.map_pins.map_id is
  'Slug of the event whose Wanderwall shows this pin: the photo''s own event, or the same-org map named by its events.config.map.wall.';

-- The map an event posts to (its own unless a valid link says otherwise).
create or replace function public.map_for_event(p_slug text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select t.slug
      from events e
      join events t on t.slug = e.config -> 'map' ->> 'wall'
      where e.slug = p_slug
        and t.org_id = e.org_id
        and coalesce((t.config -> 'map' ->> 'enabled')::boolean, false)
    ),
    p_slug
  );
$$;

revoke all on function public.map_for_event(text) from public;
-- Supabase's default privileges grant new functions to these two by name.
revoke all on function public.map_for_event(text) from anon, authenticated;
grant execute on function public.map_for_event(text) to service_role;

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

  insert into map_pins (post_id, event_id, map_id, lat, lng, place, city, country, cc)
  values (
    p_post_id, v_event, map_for_event(v_event),
    round(p_lat::numeric, 5), round(p_lng::numeric, 5),
    left(btrim(regexp_replace(coalesce(p_place, ''), v_clean, '', 'g')), 80),
    left(btrim(regexp_replace(coalesce(p_city, ''), v_clean, '', 'g')), 80),
    left(btrim(regexp_replace(coalesce(p_country, ''), v_clean, '', 'g')), 80),
    upper(p_cc)
  )
  on conflict (post_id) do update
    set lat = excluded.lat, lng = excluded.lng, place = excluded.place,
        city = excluded.city, country = excluded.country, cc = excluded.cc,
        map_id = excluded.map_id
  returning * into v_pin;
  return v_pin;
end $$;

revoke all on function public.pin_post_to_map(uuid, uuid, double precision, double precision, text, text, text, text) from public;
grant execute on function public.pin_post_to_map(uuid, uuid, double precision, double precision, text, text, text, text) to anon, authenticated;
