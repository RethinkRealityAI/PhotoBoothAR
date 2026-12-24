-- 067_map_places.sql
-- Wanderwall: places guests add themselves ("Can't find it? Add it").
--
-- The `find-place` edge function reads what the guest typed, asks the AI model
-- where it is, checks the answer against our own city list, and keeps the answer here so the next guest finds it at once
-- and the globe knows how to draw it (a drawn landmark, then a 3D model).
--
-- WHAT IS STORED: the place, never who asked and never a phone's position.
-- WRITES: the service role only. Reads are public, minus hidden rows.
-- Idempotent and additive.

create table if not exists public.map_places (
  id           uuid primary key default gen_random_uuid(),
  -- cc:city:name, folded. One row per place, whoever asks first.
  key          text not null unique check (char_length(key) between 4 and 200),
  name         text not null check (char_length(name) between 1 and 80),
  city         text not null default '' check (char_length(city) <= 80),
  country      text not null check (char_length(country) between 1 and 80),
  cc           text not null check (cc ~ '^[A-Z]{2}$'),
  lat          double precision not null check (lat between -90 and 90),
  lng          double precision not null check (lng between -180 and 180),
  -- true = the exact spot was not certain, so the pin sits on its town
  approx       boolean not null default false,
  emoji        text not null default '📍' check (char_length(emoji) <= 16),
  blurb        text not null default '' check (char_length(blurb) <= 140),
  -- what guests typed (folded), so the same words need no second AI call
  terms        text[] not null default '{}',
  -- none -> drawing -> ready | failed
  art_state    text not null default 'none' check (art_state in ('none', 'drawing', 'ready', 'failed')),
  art_at       timestamptz,
  picture_url  text,
  -- none -> building -> ready | failed
  model_state  text not null default 'none' check (model_state in ('none', 'building', 'ready', 'failed')),
  model_at     timestamptz,
  model_task   text,
  model_url    text,
  hidden       boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists map_places_terms_idx on public.map_places using gin (terms);
create index if not exists map_places_art_idx on public.map_places (art_at) where art_at is not null;

alter table public.map_places enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'map_places' and policyname = 'map_places_read'
  ) then
    create policy map_places_read on public.map_places for select using (not hidden);
  end if;
end $$;

-- Default privileges grant ALL on new public tables to these two (the 038 lesson).
revoke all on table public.map_places from anon, authenticated;
-- `terms` (what guests typed) is not for the public.
grant select (id, name, city, country, cc, lat, lng, approx, emoji, blurb, art_state, picture_url, model_state, model_url, hidden, created_at)
  on table public.map_places to anon, authenticated;
grant all on table public.map_places to service_role;

comment on table public.map_places is
  'Wanderwall places added by guests through the find-place function: name, geocoded position and drawn landmark. Service-role writes only.';
