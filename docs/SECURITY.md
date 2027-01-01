# Security: what protects Beamwall, and what to do in an attack

Written 2027-01-01, after reading how another small app was attacked for 26 hours by automated traffic.
This repository is public: never describe an open hole here. Write those in the project files, then close them.

## What an attacker tries, and what answers it

| They try | What answers it |
|---|---|
| Made-up accounts for free credits | Robot check on sign-up, sign-in, reset and resend (`src/lib/captcha.ts`, enforced by Supabase Auth). One sign-up bonus per owner, 5 organisations per owner (migration 051). AI for hosts is off unless `/admin` says otherwise |
| A burst of parallel requests to get past a limit | Counters are counted in one database statement (`bump_guest_quota`, migration 073) |
| Running up the AI bill | Limits per phone, per address, per event and over all events; no count, no AI call |
| Made-up payment messages | `stripe-webhook` checks Stripe's signature before reading anything |
| Made-up sign-in apps | Supabase's OAuth server is off: nobody can register one |
| Instructions hidden in a chat message or photo | The AI can only propose; the app checks every proposal and a person confirms it. Photos are marked as data |
| Filling the error log or the alarms | Error reports stop at 2,000 an hour over all senders; one alert per kind in six hours, 12 alert emails a day |
| Looking for tables with secrets | Row level security on every table. Keys live in edge function secrets, never in tables or the page |

Addresses are not blocked: the other app saw 3,739 of them, and a venue's guests share one.
Guests never get a robot check. They take photos without an account and that stays so.

## The security watch

Every five minutes the database compares the last hour with a limit per reading (`security_readings()`) and, above it,
records an alert and emails it (`security-watch`). `/admin` shows the readings, the alerts and a "Send a test alert" button.
Press it after every change here, and once a month: an alarm nobody has tested is not an alarm.

The address is `SUPPORT_NOTIFY_EMAIL`. Limits: `platform_settings.security_watch`, for example
`{"on": true, "limits": {"photos": 3000}}` before a very large event.

It cannot see requests that Supabase refused before they reached the database, or a flood that reads without writing.
Those are in Supabase's logs: https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/logs/explorer

## The first hour

1. Read the alert and open the page it links to. Is a real event on? Then it may just be a good party.
2. Close the door that is being used. Each of these is a switch and can be switched back:
   - sign-ups: https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/auth/providers ("Allow new users to sign up")
   - one event: set it to ended in `/admin/events`. Its guests stop posting; its photos stay.
   - AI: `/admin/features` (AI tools for hosts) and `/admin/photo-ai`.
   - everything Gemini: remove `GEMINI_API_KEY` in the function secrets. Booths keep working without it.
3. Write down what you saw, what you changed and how to undo it, in the log below.
4. Ask what you would try next in their place, and check that.
5. Afterwards: undo what you no longer need, and remove what they made.

## Undo

| Protection | How to undo it |
|---|---|
| Robot check | Turn captcha off in Supabase first (https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/auth/protection), then clear `VITE_TURNSTILE_SITE_KEY` in Netlify and deploy. Never the other way round: with captcha on and no key, nobody can sign in with a password |
| Security watch | `platform_settings.security_watch` `on: false`, or `select cron.unschedule('security-watch');` |
| Counters | Redeploy the previous `submit-post`, `validate-challenge-photo`, `photo-ai` and `find-place`; the SQL function can stay |

## Log

| Date | What happened | What changed |
|---|---|---|
| 2026-12-31 | One outside address looked for `api_keys`, `settings` and `config` tables and got nothing | None needed |
| 2027-01-01 | Full check against the published attack | This page, migration 073, robot check, security watch |
