-- 072_gestures_flag.sql
--
-- "Gestures": the smile / open mouth / wink / kiss / head tilt reactions in the
-- guest booth, their hints and the hand button. One flag for the whole
-- platform, created OFF (Dapo, 2026-12-29: "Turn gestures off all events for
-- now ... Dont even show the icon. This should be a feature flag").
--
-- OFF is the kill switch, so it beats every plan, customer and event setting.
-- Nothing on any event is changed: each keeps its own gesture choices and they
-- come back as they were.
--
-- Turn gestures back on (either works):
--   /admin/features -> "Gestures in the booth" -> On
--   update public.feature_flags set killed = false, killed_value = null,
--     killed_reason = null, killed_at = null where key = 'gestures';
--
-- The browser reads it through event_features(slug) (028), which loops over
-- feature_flags, so no function changes. A missing row or a failed read is OFF
-- (src/lib/gesturesFlag.ts).
--
-- Idempotent.

insert into public.feature_flags
  (key, label, description, category, value_type, paid, killable, sort, killed, killed_value, killed_reason, killed_at)
values
  ('gestures', 'Gestures',
   'Looks that react to a smile, an open mouth, a wink, a kiss or a head tilt, with their hints and the hand button in the booth.',
   'capture', 'boolean', false, true, 27,
   true, 'false'::jsonb, 'Off for all events for now (Dapo, 2026-12-29)', now())
on conflict (key) do nothing;

insert into public.plan_feature_defaults (tier, flag_key, value) values
  ('free',       'gestures', 'true'::jsonb),
  ('essentials', 'gestures', 'true'::jsonb),
  ('premium',    'gestures', 'true'::jsonb),
  ('deluxe',     'gestures', 'true'::jsonb)
on conflict (tier, flag_key) do nothing;
