-- 061: Photo tags — the people in a photo and its hashtags.
--
-- Guests tag people by name (free text, Instagram-style) and add hashtags
-- (#afterparty, the host's #ForeverWeDO) when they post from the booth or the
-- upload page; the live wall searches them. Rules: src/lib/postTags.ts.
--
--   people text[]  names as typed (cleaned), at most 10
--   tags   text[]  hashtags WITHOUT '#', case as typed, at most 10
--
-- Writes: submit-post (service role) on finalize, and its `untag` action (a
-- guest taking a name off a photo); hosts edit through the existing
-- posts_member_update policy (migration 003). No new policy: anon still cannot
-- write posts, and the public read policy already covers these columns.
--
-- Additive only: a constant default is a metadata-only change (no table
-- rewrite), old clients never select the columns by name, and the realtime
-- frame simply carries two more fields. Idempotent, no DROP.

alter table public.posts add column if not exists people text[] not null default '{}';
alter table public.posts add column if not exists tags text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'posts_tags_size' and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts add constraint posts_tags_size check (
      coalesce(array_length(people, 1), 0) <= 10
      and coalesce(array_length(tags, 1), 0) <= 10
    );
  end if;
end $$;
