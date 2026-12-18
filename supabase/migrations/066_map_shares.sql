-- 066_map_shares.sql
-- Wanderwall: hosts choose which map an event feeds, and a map can be shared
-- ACROSS organisations once the map's owner says yes.
--
-- 065 let an event post to another event's map inside ONE organisation, set
-- by hand in `events.config.map.wall`. This adds the host-facing half:
--
--   request_map_link(source, map)  a member of the SOURCE event's org asks.
--                                  Same organisation = linked at once.
--                                  Another organisation = a pending request.
--   decide_map_link(source, map, approve)
--                                  a member of the MAP's org answers; yes
--                                  writes the link into the source's config.
--   unlink_map(source)             the source goes back to its own map.
--   list_map_links(slug)           what a member sees for one of their events.
--
-- `events.config.map.wall` stays what the app reads; these functions are the
-- only writers the app uses, and `map_for_event` (the authority when a pin is
-- saved) accepts a link only inside one organisation or with an APPROVED row
-- here, so a hand-written `wall` to a stranger's map still falls back to the
-- event's own map.
--
-- `map_links` has RLS on and NO policies: every read and write goes through
-- the SECURITY DEFINER functions below, each of which checks membership
-- first. Idempotent and additive.

create table if not exists public.map_links (
  source_slug  text not null references public.events (slug) on update cascade on delete cascade,
  map_slug     text not null references public.events (slug) on update cascade on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  requested_by uuid,
  requested_at timestamptz not null default now(),
  decided_by   uuid,
  decided_at   timestamptz,
  primary key (source_slug, map_slug),
  check (source_slug <> map_slug)
);
create index if not exists map_links_map_idx on public.map_links (map_slug, status);
alter table public.map_links enable row level security;
revoke all on table public.map_links from anon, authenticated;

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
        and coalesce((t.config -> 'map' ->> 'enabled')::boolean, false)
        and (
          t.org_id = e.org_id
          or exists (
            select 1 from map_links l
            where l.source_slug = e.slug and l.map_slug = t.slug and l.status = 'approved'
          )
        )
    ),
    p_slug
  );
$$;

-- Ask for (or, inside one organisation, make) a link. Returns
-- 'approved' | 'pending' | 'not_found' | 'bad_map' | 'busy'.
create or replace function public.request_map_link(p_source text, p_map text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_map    text := lower(btrim(coalesce(p_map, '')));
  v_src    events%rowtype;
  v_target events%rowtype;
  v_status text;
begin
  select * into v_src from events where slug = p_source;
  if v_src.id is null or auth.uid() is null or not is_org_member(v_src.org_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_map = '' or v_map = p_source then
    return 'bad_map';
  end if;
  select * into v_target from events where slug = v_map;
  if v_target.id is null or not coalesce((v_target.config -> 'map' ->> 'enabled')::boolean, false) then
    return 'not_found';
  end if;
  -- a map that itself posts elsewhere cannot be posted to (no chains)
  if coalesce(v_target.config -> 'map' ->> 'wall', '') <> '' then
    return 'bad_map';
  end if;

  if v_target.org_id = v_src.org_id then
    v_status := 'approved';
  else
    select status into v_status from map_links where source_slug = p_source and map_slug = v_map;
    if v_status is distinct from 'approved' then
      if (select count(*) from map_links where map_slug = v_map and status = 'pending') >= 20 then
        return 'busy';
      end if;
      insert into map_links (source_slug, map_slug, status, requested_by)
      values (p_source, v_map, 'pending', auth.uid())
      on conflict (source_slug, map_slug) do update
        set status = 'pending', requested_by = excluded.requested_by, requested_at = now(),
            decided_by = null, decided_at = null;
      return 'pending';
    end if;
  end if;

  update events
    set config = jsonb_set(coalesce(config, '{}'::jsonb), '{map}',
                           coalesce(config -> 'map', '{}'::jsonb) || jsonb_build_object('wall', v_map))
    where slug = p_source;
  return 'approved';
end $$;

-- The map's owner answers a request (or ends a link they approved earlier).
-- Returns 'approved' | 'declined' | 'not_found'.
create or replace function public.decide_map_link(p_source text, p_map text, p_approve boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := event_org(p_map);
begin
  if v_org is null or auth.uid() is null or not is_org_member(v_org) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update map_links
    set status = case when p_approve then 'approved' else 'declined' end,
        decided_by = auth.uid(), decided_at = now()
    -- only a live request or link: a withdrawn or declined one cannot be
    -- revived by the map's side, or it could pull an event onto its map
    where source_slug = p_source and map_slug = p_map and status in ('pending', 'approved');
  if not found then
    return 'not_found';
  end if;
  if p_approve then
    update events
      set config = jsonb_set(coalesce(config, '{}'::jsonb), '{map}',
                             coalesce(config -> 'map', '{}'::jsonb) || jsonb_build_object('wall', p_map))
      where slug = p_source;
    return 'approved';
  end if;
  update events set config = config #- '{map,wall}'
    where slug = p_source and config -> 'map' ->> 'wall' = p_map;
  return 'declined';
end $$;

-- The source event goes back to its own map; its requests are withdrawn.
create or replace function public.unlink_map(p_source text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := event_org(p_source);
begin
  if v_org is null or auth.uid() is null or not is_org_member(v_org) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update events set config = config #- '{map,wall}' where slug = p_source;
  -- kept as 'withdrawn' rather than removed: the row is the record that a
  -- link was once asked for, and asking again simply re-opens it
  update map_links set status = 'withdrawn', decided_at = now() where source_slug = p_source;
end $$;

-- Everything a member needs to show for one of their events:
--   direction 'out' = the map(s) this event asked to post to
--   direction 'in'  = events posting (or asking to post) to this event's map
create or replace function public.list_map_links(p_slug text)
returns table (direction text, source_slug text, source_name text, map_slug text, map_name text, status text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_org uuid := event_org(p_slug);
begin
  if v_org is null or auth.uid() is null or not is_org_member(v_org) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select 'out'::text, l.source_slug, s.name, l.map_slug, m.name, l.status
    from map_links l
    join events s on s.slug = l.source_slug
    join events m on m.slug = l.map_slug
    where l.source_slug = p_slug and l.status <> 'withdrawn'
    union all
    select 'in'::text, l.source_slug, s.name, l.map_slug, m.name, l.status
    from map_links l
    join events s on s.slug = l.source_slug
    join events m on m.slug = l.map_slug
    where l.map_slug = p_slug and l.status in ('pending', 'approved')
    union all
    -- same-organisation links have no row: the config is the link
    select 'in'::text, s.slug, s.name, m.slug, m.name, 'approved'::text
    from events s
    join events m on m.slug = p_slug
    where s.config -> 'map' ->> 'wall' = p_slug and s.org_id = m.org_id;
end $$;

revoke all on function public.map_for_event(text) from public;
revoke all on function public.map_for_event(text) from anon, authenticated;
grant execute on function public.map_for_event(text) to service_role;

revoke all on function public.request_map_link(text, text) from public;
revoke all on function public.request_map_link(text, text) from anon;
grant execute on function public.request_map_link(text, text) to authenticated;

revoke all on function public.decide_map_link(text, text, boolean) from public;
revoke all on function public.decide_map_link(text, text, boolean) from anon;
grant execute on function public.decide_map_link(text, text, boolean) to authenticated;

revoke all on function public.unlink_map(text) from public;
revoke all on function public.unlink_map(text) from anon;
grant execute on function public.unlink_map(text) to authenticated;

revoke all on function public.list_map_links(text) from public;
revoke all on function public.list_map_links(text) from anon;
grant execute on function public.list_map_links(text) to authenticated;
