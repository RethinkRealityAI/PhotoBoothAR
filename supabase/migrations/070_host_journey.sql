-- 070_host_journey.sql — the new-host emails (host-journey) and replies by
-- email into the support inbox (support-inbound).
--
-- NOTHING SENDS after this runs: platform_settings.host_journey starts off,
-- the cron job checks that setting before it calls anything, and the function
-- checks it again.
--
-- Idempotent. Contains REVOKEs, so run the whole file in one transaction (the
-- SQL editor does): a SECURITY DEFINER function without its revoke is callable
-- by anyone at /rest/v1/rpc/.

begin;

-- One row per email per host. Doubles as the "already sent" memory and as what
-- /admin/host-emails shows. The zero uuid means "not about one event" (a null
-- would escape the unique key).
create table if not exists public.host_emails (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  step       text not null check (step ~ '^[a-z_]{2,40}$'),
  event_id   uuid not null default '00000000-0000-0000-0000-000000000000',
  to_email   text not null,
  status     text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  attempts   int  not null default 1,
  error      text,
  resend_id  text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (user_id, step, event_id)
);
create index if not exists host_emails_created_idx on public.host_emails (created_at desc);

create table if not exists public.host_email_prefs (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  token           uuid not null unique default gen_random_uuid(),
  unsubscribed_at timestamptz
);

alter table public.host_emails enable row level security;
alter table public.host_email_prefs enable row level security;
revoke all on public.host_emails, public.host_email_prefs from anon, authenticated;
grant select on public.host_emails to authenticated;
drop policy if exists host_emails_admin_read on public.host_emails;
create policy host_emails_admin_read on public.host_emails
  for select to authenticated using (public.is_platform_admin());
-- host_email_prefs has no policy on purpose: the token is a credential.

-- Every host the emails may write to, with what the rules need to decide.
-- Skipped: platform admins, people who only help on somebody else's event,
-- anyone who said stop, banned accounts and throwaway test addresses.
create or replace function public.host_journey_candidates(p_since timestamptz)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(h.row order by h.confirmed_at), '[]'::jsonb)
  from (
    select u.email_confirmed_at as confirmed_at, jsonb_build_object(
      'userId', u.id,
      'email', u.email,
      'name', coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
      'confirmedAt', u.email_confirmed_at,
      'sent', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'step', s.step, 'eventId', s.event_id, 'at', coalesce(s.sent_at, s.created_at))), '[]'::jsonb)
        from public.host_emails s
        -- A failed email may be tried again; one that may have left never is.
        where s.user_id = u.id and (s.status <> 'failed' or s.attempts >= 3)
      ),
      'events', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', e.id, 'slug', e.slug, 'name', e.name, 'status', e.status,
          'createdAt', e.created_at, 'startsAt', e.starts_at, 'endsAt', e.ends_at,
          'posts', p.n, 'lastPostAt', p.last_at) order by e.created_at desc), '[]'::jsonb)
        from public.events e
        join public.orgs o on o.id = e.org_id and o.owner_id = u.id
        cross join lateral (
          select count(*)::int as n, max(created_at) as last_at
          from public.posts where event_id = e.slug and approved and not hidden
        ) p
      )
    ) as row
    from auth.users u
    where u.email is not null
      and u.email_confirmed_at is not null
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until < now())
      and split_part(lower(u.email), '@', 2) not in ('mailinator.com', 'example.com', 'resend.app', 'resend.dev')
      and not public.is_platform_admin(u.id)
      -- Guests who only signed up to keep their photos (074) are not hosts.
      and (coalesce(u.raw_user_meta_data->>'signup_intent', '') <> 'guest'
           or exists (select 1 from public.orgs o where o.owner_id = u.id))
      and not exists (select 1 from public.host_email_prefs x where x.user_id = u.id and x.unsubscribed_at is not null)
      and (exists (select 1 from public.orgs o where o.owner_id = u.id)
           or not exists (select 1 from public.org_members m where m.user_id = u.id))
      and (u.email_confirmed_at >= p_since
           or exists (select 1 from public.events e join public.orgs o on o.id = e.org_id
                      where o.owner_id = u.id and e.created_at >= p_since))
    limit 2000
  ) h;
$$;

-- Take one email before sending it. Returns nothing when it has been taken,
-- so two overlapping runs can never both send it.
create or replace function public.claim_host_email(p_user uuid, p_step text, p_event uuid, p_email text)
returns table (id uuid, token uuid)
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_id uuid;
  v_token uuid;
begin
  insert into public.host_email_prefs (user_id) values (p_user) on conflict (user_id) do nothing;
  select x.token into v_token from public.host_email_prefs x
   where x.user_id = p_user and x.unsubscribed_at is null;
  if v_token is null then return; end if;

  insert into public.host_emails as h (user_id, step, event_id, to_email)
  values (p_user, p_step, coalesce(p_event, '00000000-0000-0000-0000-000000000000'), p_email)
  on conflict (user_id, step, event_id) do update
    set status = 'sending', attempts = h.attempts + 1, error = null, to_email = excluded.to_email
    where h.status = 'failed' and h.attempts < 3
  returning h.id into v_id;
  if v_id is null then return; end if;
  return query select v_id, v_token;
end;
$$;

-- The cron job's credential: random, made here, never in a file (the 047 way).
select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'host_journey_cron_token',
  'Presented by the host-journey cron job to the host-journey function (070).'
)
where not exists (select 1 from vault.secrets where name = 'host_journey_cron_token');

create or replace function public.host_journey_token_ok(p_token text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(
    p_token is not null and char_length(p_token) >= 32
    and exists (select 1 from vault.decrypted_secrets
                where name = 'host_journey_cron_token' and decrypted_secret = p_token),
    false);
$$;

revoke all on function public.host_journey_candidates(timestamptz) from public, anon, authenticated;
revoke all on function public.claim_host_email(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.host_journey_token_ok(text) from public, anon, authenticated;
grant execute on function public.host_journey_candidates(timestamptz) to service_role;
grant execute on function public.claim_host_email(uuid, text, uuid, text) to service_role;
grant execute on function public.host_journey_token_ok(text) to service_role;

insert into public.platform_settings (key, value, note)
values ('host_journey', '{"on": false}'::jsonb,
        'New-host emails. Switched on at /admin/host-emails; "since" keeps older hosts out.')
on conflict (key) do nothing;

-- Replies by email: Resend may deliver the same webhook twice.
alter table public.support_messages add column if not exists inbound_email_id text;
create unique index if not exists support_messages_inbound_uq
  on public.support_messages (inbound_email_id) where inbound_email_id is not null;

-- Whose account an email address is, for support-inbound.
create or replace function public.host_by_email(p_email text)
returns table (user_id uuid, org_id uuid)
language sql stable security definer set search_path = public
as $$
  select u.id, (select m.org_id from public.org_members m where m.user_id = u.id limit 1)
  from auth.users u
  where lower(u.email) = lower(p_email) and u.email_confirmed_at is not null
  limit 1;
$$;
revoke all on function public.host_by_email(text) from public, anon, authenticated;
grant execute on function public.host_by_email(text) to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
-- cron.schedule replaces a job of the same name.
select cron.schedule(
  'host-journey',
  '7,37 * * * *',
  $cron$
  select net.http_post(
    url     := 'https://zrtftliozslrjomxbfrr.supabase.co/functions/v1/host-journey',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-token', (select decrypted_secret from vault.decrypted_secrets where name = 'host_journey_cron_token' limit 1)
    ),
    body    := '{"op":"run"}'::jsonb,
    timeout_milliseconds := 55000
  )
  where exists (select 1 from public.platform_settings where key = 'host_journey' and value->'on' = 'true'::jsonb);
  $cron$
);

commit;
