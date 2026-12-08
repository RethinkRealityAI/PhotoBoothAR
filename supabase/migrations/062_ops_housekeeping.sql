-- 062_ops_housekeeping — Dec 8 2026 platform audit follow-ups. Additive and
-- idempotent: no table, column or row the product reads is removed.
--
-- 1. support-attachments-purge (024) FAILS every night: a direct
--    `delete from storage.objects` is refused by storage.protect_delete since
--    Supabase moved storage deletes behind the Storage API. Verified live
--    2026-12-08: the `support` bucket holds 0 objects and no code path uploads
--    to it (support_messages.attachments is always '[]'), so the job has never
--    had anything to remove. It is unscheduled; the function stays (harmless,
--    service-role only). Whoever ships support attachments must sweep them
--    through the Storage API (media-retention's walk), never SQL.
--
-- 2. ops_purge(): retention for the operational logs that nothing trims today.
--    Windows are generous; business records (orders, guest_contacts, posts,
--    support tickets, stripe_webhook_events idempotency keys, ai_designer_usage
--    spend history) are deliberately NOT touched.
--      agent_turns       90 days  (the window 036 states and never enforced)
--      guest_quota        2 days  (longest submit-post window is 1 day; an
--                                  expired row only restarts its counter)
--      challenge_checks 180 days
--      email_send_log    90 days  (the send caps read the last 24 h)
--      mcp_audit        180 days
--
-- 3. media-retention daily at 09:07 UTC through pg_net, like 019. The call
--    happens only once the vault holds `retention_cron_secret` (the SAME value
--    as the function's RETENTION_CRON_SECRET), and the function itself is
--    report-only until RETENTION_ENFORCE is moved to notify / purge. So
--    applying this changes nothing until the owner sets both secrets.
--
-- 4. RLS initplan fix (advisor auth_rls_initplan): 13 policies call auth.uid()
--    per row; `(select auth.uid())` is evaluated once per statement. Same
--    roles, same commands, same logic — ALTER POLICY, never drop/create.
--
-- 5. posts indexes for the wall's newest-first page read and the two FKs the
--    advisor flags as unindexed.

-- ── 1 ────────────────────────────────────────────────────────────────────
select cron.unschedule('support-attachments-purge')
where exists (select 1 from cron.job where jobname = 'support-attachments-purge');

-- ── 2 ────────────────────────────────────────────────────────────────────
create or replace function public.ops_purge()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n_turns int; n_quota int; n_checks int; n_mail int; n_mcp int;
begin
  delete from public.agent_turns      where created_at   < now() - interval '90 days';
  get diagnostics n_turns = row_count;
  delete from public.guest_quota      where window_start < now() - interval '2 days';
  get diagnostics n_quota = row_count;
  delete from public.challenge_checks where created_at   < now() - interval '180 days';
  get diagnostics n_checks = row_count;
  delete from public.email_send_log   where created_at   < now() - interval '90 days';
  get diagnostics n_mail = row_count;
  delete from public.mcp_audit        where created_at   < now() - interval '180 days';
  get diagnostics n_mcp = row_count;
  return jsonb_build_object(
    'agent_turns', n_turns, 'guest_quota', n_quota, 'challenge_checks', n_checks,
    'email_send_log', n_mail, 'mcp_audit', n_mcp
  );
end $$;

revoke all on function public.ops_purge() from public, anon, authenticated;
grant execute on function public.ops_purge() to service_role;

select cron.unschedule('ops-purge')
where exists (select 1 from cron.job where jobname = 'ops-purge');

select cron.schedule('ops-purge', '29 4 * * *', $$select public.ops_purge();$$);

-- ── 3 ────────────────────────────────────────────────────────────────────
select cron.unschedule('media-retention')
where exists (select 1 from cron.job where jobname = 'media-retention');

select cron.schedule(
  'media-retention',
  '7 9 * * *',
  $$
  select net.http_post(
    url     := 'https://zrtftliozslrjomxbfrr.supabase.co/functions/v1/media-retention',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-retention-secret', (
        select decrypted_secret from vault.decrypted_secrets where name = 'retention_cron_secret' limit 1
      )
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000
  )
  where exists (select 1 from vault.decrypted_secrets where name = 'retention_cron_secret');
  $$
);

-- ── 4 ────────────────────────────────────────────────────────────────────
alter policy profiles_own_read   on public.profiles using (id = (select auth.uid()));
alter policy profiles_own_update on public.profiles
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter policy platform_admins_self_read on public.platform_admins using (user_id = (select auth.uid()));

alter policy sales_team_read on public.sales_team
  using ((user_id = (select auth.uid())) or is_platform_admin());

alter policy sales_prospects_delete on public.sales_prospects
  using (is_sales_member() and ((owner_id = (select auth.uid())) or is_platform_admin()));
alter policy sales_prospects_insert on public.sales_prospects
  with check (is_sales_member() and (owner_id = (select auth.uid())));
alter policy sales_prospects_update on public.sales_prospects
  using (is_sales_member() and ((owner_id = (select auth.uid())) or is_platform_admin()))
  with check (is_sales_member() and ((owner_id = (select auth.uid())) or is_platform_admin()));

alter policy sales_activities_delete on public.sales_activities
  using (is_sales_member() and ((actor_id = (select auth.uid())) or is_platform_admin()));
alter policy sales_activities_insert on public.sales_activities
  with check (is_sales_member() and (actor_id = (select auth.uid())));

alter policy sales_booking_pages_insert on public.sales_booking_pages
  with check (is_sales_member() and (user_id = (select auth.uid())));
alter policy sales_booking_pages_update on public.sales_booking_pages
  using ((user_id = (select auth.uid())) or is_platform_admin())
  with check ((user_id = (select auth.uid())) or is_platform_admin());

alter policy sales_bookings_delete on public.sales_bookings
  using (is_sales_member() and ((rep_id = (select auth.uid())) or is_platform_admin()));
alter policy sales_bookings_update on public.sales_bookings
  using (is_sales_member() and ((rep_id = (select auth.uid())) or is_platform_admin()))
  with check (is_sales_member() and ((rep_id = (select auth.uid())) or is_platform_admin()));

-- ── 5 ────────────────────────────────────────────────────────────────────
create index if not exists posts_event_created_idx on public.posts (event_id, created_at desc);
create index if not exists posts_challenge_id_idx  on public.posts (challenge_id);
create index if not exists posts_experience_id_idx on public.posts (experience_id);
