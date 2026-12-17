-- 063_popup_cards — the Pop-up card keepsake (lib/popupCard.ts).
--
-- 1. card_contributions gains what a SIGNER leaves on a pop-up card:
--      style          jsonb  how their signature is written (kind type|ink,
--                            ink id, handwriting face id); normalised by the
--                            client (normalizeSignStyle), so junk is harmless.
--      ink_path       text   a drawn signature (transparent PNG) in the
--                            private 'cards' bucket, same prefix rule as
--                            media_path (card-contribute verifies it).
--      voice_path     text   a voice note (<= 60 s audio) in the same bucket.
--      voice_seconds  numeric
--    All nullable and additive: every existing row and every card in another
--    template reads exactly as before. Writes stay with card-contribute
--    (service role); members keep their existing update/delete policies.
--
-- 2. card_unlocks: one row per card whose host spent credits to unlock the
--    SHOWPIECE pop-up designs + foil inks (Dapo, 2026-12-16: "Defaults
--    included, showpieces premium"). It is a separate table, not a column on
--    cards, because members can update any column of their own cards; only
--    card-publish (service role, after spend_credits) writes here.
--
-- Idempotent, and written without DROP statements (new objects only).

alter table public.card_contributions
  add column if not exists style jsonb,
  add column if not exists ink_path text,
  add column if not exists voice_path text,
  add column if not exists voice_seconds numeric;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'card_contributions_style_size'
  ) then
    alter table public.card_contributions
      add constraint card_contributions_style_size
      check (style is null or pg_column_size(style) <= 1024);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'card_contributions_voice_seconds_range'
  ) then
    alter table public.card_contributions
      add constraint card_contributions_voice_seconds_range
      check (voice_seconds is null or (voice_seconds >= 0 and voice_seconds <= 120));
  end if;
end $$;

create table if not exists public.card_unlocks (
  card_id uuid primary key references public.cards(id) on delete cascade,
  credits int not null check (credits >= 0),
  unlocked_at timestamptz not null default now()
);

alter table public.card_unlocks enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'card_unlocks' and policyname = 'card_unlocks_member_read'
  ) then
    create policy card_unlocks_member_read on public.card_unlocks
      for select to authenticated
      using (public.is_event_member(public.card_event(card_id)));
  end if;
end $$;

-- Supabase's default privileges grant ALL to anon/authenticated on every new
-- public table: members read through the policy above; nobody but the
-- service role writes.
revoke all on public.card_unlocks from anon, authenticated;
grant select on public.card_unlocks to authenticated;
