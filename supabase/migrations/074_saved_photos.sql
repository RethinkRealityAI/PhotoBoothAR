-- 074_saved_photos.sql
-- Guests keep their photos in an account.
--
-- A guest posts without signing in; the only proof that a phone made a post is
-- the one-time secret it was handed (`post_secrets`, 035). When that guest
-- signs up or signs in, the phone shows those secrets to
-- `save_posts_to_account` and the photos become theirs on any phone.
--
-- RULES
--   * One account per photo (`post_id` is the key): the first to claim it
--     keeps it until they let it go. Two people who pass one phone around can
--     therefore never both hold the same photo.
--   * `posts.session_id` is public, so it is never accepted as proof.
--   * No client policy on either table. Every read and write goes through the
--     functions below, which act for auth.uid() only.
--   * Nothing is copied. A photo deleted by its guest or its host, or with its
--     event, leaves the account too (cascade).
--
-- `post_holds`: a new account has to be confirmed from an email, often in a
-- different browser from the one holding the secrets. The phone puts its photos
-- aside under a random code BEFORE signing up; the code travels in the new
-- user's own metadata and is spent on their first visit. A hold is one row per
-- post, needs the post's secret, and is worthless after 7 days.
--
-- Idempotent and additive. Run it as ONE transaction: a SECURITY DEFINER
-- function is callable by everyone until its REVOKE has run (the 022 lesson).

begin;

create table if not exists public.saved_posts (
  post_id  uuid primary key references public.posts(id) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  saved_at timestamptz not null default now()
);
create index if not exists saved_posts_user_idx on public.saved_posts (user_id, saved_at desc);
alter table public.saved_posts enable row level security;
comment on table public.saved_posts is
  'Which account a guest photo was kept in. RLS on with zero policies: only the 074 functions read or write it.';

create table if not exists public.post_holds (
  post_id uuid primary key references public.posts(id) on delete cascade,
  code    uuid not null,
  held_at timestamptz not null default now()
);
create index if not exists post_holds_code_idx on public.post_holds (code);
alter table public.post_holds enable row level security;
comment on table public.post_holds is
  'Photos put aside while a new account waits for its email confirmation. RLS on with zero policies.';

revoke all on public.saved_posts, public.post_holds from anon, authenticated;

-- The posts in `p_items` ([{ "id": uuid, "token": uuid }, …], 200 at most)
-- whose secret is right. Anything malformed is skipped, never an error.
create or replace function public.proven_posts(p_items jsonb)
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select distinct s.post_id
  from (
    select i.value->>'id' as id, i.value->>'token' as token
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end)
      with ordinality as i(value, n)
    where i.n <= 200
  ) x
  join post_secrets s on s.post_id::text = lower(x.id) and s.token::text = lower(x.token);
$$;

-- Keep these in my account. Returns the ids that are mine now (also the ones
-- that already were) and the ids another account holds.
create or replace function public.save_posts_to_account(p_items jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_ids  uuid[];
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select coalesce(array_agg(p), '{}') into v_ids from proven_posts(p_items) p;
  insert into saved_posts (post_id, user_id)
  select unnest(v_ids), v_user
  on conflict (post_id) do nothing;
  return (
    select jsonb_build_object(
      'saved', coalesce(jsonb_agg(s.post_id) filter (where s.user_id = v_user), '[]'::jsonb),
      'taken', coalesce(jsonb_agg(s.post_id) filter (where s.user_id <> v_user), '[]'::jsonb))
    from saved_posts s where s.post_id = any (v_ids)
  );
end $$;

-- Put photos aside before signing up. Returns the code, or null when nothing
-- was proven. Signed out on purpose.
create or replace function public.hold_posts(p_items jsonb)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_code uuid := gen_random_uuid();
  v_n    int;
begin
  insert into post_holds (post_id, code)
  select p, v_code from proven_posts(p_items) p
  on conflict (post_id) do update set code = excluded.code, held_at = now();
  get diagnostics v_n = row_count;
  return case when v_n > 0 then v_code end;
end $$;

-- Spend a hold code: its photos become mine, unless another account got there.
create or replace function public.claim_held_posts(p_code uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_ids  uuid[];
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  with spent as (
    delete from post_holds h where h.code = p_code returning h.post_id, h.held_at
  )
  select coalesce(array_agg(post_id) filter (where held_at > now() - interval '7 days'), '{}')
    into v_ids from spent;
  insert into saved_posts (post_id, user_id)
  select unnest(v_ids), v_user
  on conflict (post_id) do nothing;
  return (select coalesce(jsonb_agg(s.post_id), '[]'::jsonb)
          from saved_posts s where s.post_id = any (v_ids) and s.user_id = v_user);
end $$;

-- Everything kept in my account, newest first, from every event. The delete
-- secret comes along, so a guest can take a photo down from any phone.
create or replace function public.my_saved_posts()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(r.row order by r.at desc), '[]'::jsonb)
  from (
    select p.created_at as at, jsonb_build_object(
      'id', p.id,
      'url', p.image_url,
      'kind', coalesce(p.media_type, 'image'),
      'message', p.message,
      'takenAt', p.created_at,
      'event', p.event_id,
      'eventName', coalesce(e.name, p.event_id),
      'eventOpen', coalesce(e.status = 'live', false),
      'onWall', p.approved and not p.hidden,
      'token', s.token
    ) as row
    from saved_posts k
    join posts p on p.id = k.post_id
    left join events e on e.slug = p.event_id
    left join post_secrets s on s.post_id = p.id
    where k.user_id = auth.uid()
    order by p.created_at desc
    limit 1000
  ) r;
$$;

-- Not mine after all: the photo leaves my account (the event keeps it), and
-- the phone that took it may give it to someone else.
create or replace function public.drop_saved_posts(p_ids uuid[])
returns int
language plpgsql volatile security definer set search_path = public
as $$
declare v_n int;
begin
  delete from saved_posts where user_id = auth.uid() and post_id = any (p_ids);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.proven_posts(jsonb) from public, anon, authenticated;
revoke all on function public.save_posts_to_account(jsonb) from public, anon;
revoke all on function public.hold_posts(jsonb) from public;
revoke all on function public.claim_held_posts(uuid) from public, anon;
revoke all on function public.my_saved_posts() from public, anon;
revoke all on function public.drop_saved_posts(uuid[]) from public, anon;
grant execute on function public.save_posts_to_account(jsonb) to authenticated;
grant execute on function public.hold_posts(jsonb) to anon, authenticated;
grant execute on function public.claim_held_posts(uuid) to authenticated;
grant execute on function public.my_saved_posts() to authenticated;
grant execute on function public.drop_saved_posts(uuid[]) to authenticated;

commit;
