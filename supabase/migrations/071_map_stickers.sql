-- 071_map_stickers.sql
-- Wanderwall: one painted sticker per city, made without anybody asking.
--
-- `find-place` (op 'stickers') compares the cities on every map with this
-- table, adds the missing ones and paints whatever is queued. The cron job
-- below calls it, and so does a phone that has just pinned a photo.
--
-- PAINT A CITY AHEAD, or paint one again: insert or update a row with
-- art_state = 'queued', attempts = 0 (scripts/wanderwall-stickers.mjs prints
-- the inserts). `subject` may say what to show; empty lets the model choose.
-- TAKE ONE OFF THE MAP: hidden = true.
--
-- WRITES: the service role only. Reads are public, minus hidden rows.
-- Idempotent. Contains REVOKEs.

create table if not exists public.map_stickers (
  -- cc:town, folded the way find-place/place.ts townKey folds it
  key         text primary key check (char_length(key) between 4 and 120),
  city        text not null check (char_length(city) between 1 and 80),
  country     text not null check (char_length(country) between 1 and 80),
  cc          text not null check (cc ~ '^[A-Z]{2}$'),
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  -- places this near wear it when no sticker carries their own name
  km          real not null default 35 check (km between 1 and 200),
  subject     text not null default '' check (char_length(subject) <= 400),
  -- bundled = a file in the site; world = painted ahead; trip = a city on a map
  source      text not null default 'trip' check (source in ('bundled', 'world', 'trip')),
  art_state   text not null default 'queued' check (art_state in ('queued', 'painting', 'ready', 'failed')),
  art_at      timestamptz,
  attempts    int  not null default 0,
  error       text check (char_length(error) <= 200),
  picture_url text,
  hidden      boolean not null default false,
  created_at  timestamptz not null default now()
);

alter table public.map_stickers enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'map_stickers' and policyname = 'map_stickers_read'
  ) then
    create policy map_stickers_read on public.map_stickers for select using (not hidden);
  end if;
end $$;

-- Default privileges grant ALL on new public tables to these two (the 038 lesson).
revoke all on table public.map_stickers from anon, authenticated;
grant select (key, city, cc, lat, lng, km, art_state, picture_url, hidden) on table public.map_stickers to anon, authenticated;
grant all on table public.map_stickers to service_role;

comment on table public.map_stickers is
  'Wanderwall city stickers: the painted cut-out each city wears on the trip map and in Places. Service-role writes only (find-place).';

-- The first eight, drawn by hand-written prompts and shipped with the site.
insert into public.map_stickers (key, city, country, cc, lat, lng, km, source, art_state, picture_url) values
  ('SG:singapore', 'Singapore', 'Singapore', 'SG', 1.3, 103.84, 30, 'bundled', 'ready', '/wanderwall/stickers/singapore.webp'),
  ('MY:johorbahru', 'Johor Bahru', 'Malaysia', 'MY', 1.49, 103.75, 40, 'bundled', 'ready', '/wanderwall/stickers/johor-bahru.webp'),
  ('TH:kosamui', 'Ko Samui', 'Thailand', 'TH', 9.52, 100.03, 60, 'bundled', 'ready', '/wanderwall/stickers/ko-samui.webp'),
  ('TH:bangkok', 'Bangkok', 'Thailand', 'TH', 13.75, 100.52, 60, 'bundled', 'ready', '/wanderwall/stickers/bangkok.webp'),
  ('VN:hochiminh', 'Ho Chi Minh City', 'Vietnam', 'VN', 10.78, 106.69, 60, 'bundled', 'ready', '/wanderwall/stickers/ho-chi-minh-city.webp'),
  ('VN:danang', 'Da Nang', 'Vietnam', 'VN', 16.2, 107.9, 90, 'bundled', 'ready', '/wanderwall/stickers/da-nang.webp'),
  ('VN:halong', 'Ha Long', 'Vietnam', 'VN', 20.95, 107.05, 70, 'bundled', 'ready', '/wanderwall/stickers/ha-long.webp'),
  ('HK:hongkong', 'Hong Kong', 'Hong Kong', 'HK', 22.3, 114.17, 45, 'bundled', 'ready', '/wanderwall/stickers/hong-kong.webp')
on conflict (key) do nothing;

-- Every two minutes, and only when there is something to do: a city waiting for
-- its sticker, or a photo pinned a moment ago. Once an hour regardless, for a
-- route a host has just planned.
-- No credential: the call carries no input, and what it may paint is decided
-- by the rows above and capped per day (WANDERWALL_STICKERS_PER_DAY).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'map-stickers',
  '*/2 * * * *',
  $$
  select net.http_post(
    url     := 'https://zrtftliozslrjomxbfrr.supabase.co/functions/v1/find-place',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body    := '{"op": "stickers"}'::jsonb,
    timeout_milliseconds := 120000
  )
  where extract(minute from now()) < 2
     or exists (select 1 from public.map_pins where created_at > now() - interval '5 minutes')
     or exists (
       select 1 from public.map_stickers
        where attempts < 3 and source <> 'bundled' and (art_state = 'queued'
           or (art_state = 'painting' and art_at < now() - interval '5 minutes')
           or (art_state = 'failed' and art_at < now() - interval '10 minutes'))
     );
  $$
);
