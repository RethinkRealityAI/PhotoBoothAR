-- 060: Beamwall Plus storage (15 GB of photos & videos).
--
-- Plus is sold with "15 GB of photos & videos" but nothing measured it. This
-- adds up the guest photos and videos (the `posts` bucket) of every event the
-- org runs ON Plus, i.e. events without their own Event Pass. An event with
-- its own pass is paid for separately and never counts against Plus.
--
-- Two entry points, same split as 028's resolver:
--   org_plus_storage_raw(org)  service_role only (submit-post's guest check)
--   my_plus_storage(org)       a member of that org (the Billing meter)
-- The limit lives here once; src/lib/plans.ts PLUS.storageGb must match
-- (pinned by plans.test.ts).
-- Idempotent, no DROP.

create or replace function public.org_plus_storage_raw(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'plus', exists (
      select 1 from public.subscriptions s
       where s.org_id = p_org and s.status in ('active', 'trialing')
         and (s.current_period_end is null or s.current_period_end > now())
    ),
    'usedBytes', coalesce((
      select sum((o.metadata->>'size')::bigint)
        from storage.objects o
        join public.events e
          on e.org_id = p_org
         and coalesce(e.plan_tier, 'free') = 'free'
         and split_part(o.name, '/', 1) = e.slug
       where o.bucket_id = 'posts'
    ), 0),
    'limitBytes', 15::bigint * 1024 * 1024 * 1024
  );
$$;

create or replace function public.my_plus_storage(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_org_member(p_org) then
    return null;
  end if;
  return public.org_plus_storage_raw(p_org);
end;
$$;

revoke all on function public.org_plus_storage_raw(uuid) from public;
revoke all on function public.org_plus_storage_raw(uuid) from anon, authenticated;
grant execute on function public.org_plus_storage_raw(uuid) to service_role;

revoke all on function public.my_plus_storage(uuid) from public;
revoke all on function public.my_plus_storage(uuid) from anon;
grant execute on function public.my_plus_storage(uuid) to authenticated, service_role;
