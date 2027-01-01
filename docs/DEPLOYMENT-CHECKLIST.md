# Beamwall — Go-Live / Operator Checklist

Everything needed to take the platform (PR #5) from "merged" to "live and
charging". The platform is **safe-by-default**: every integration below degrades
gracefully until its key is set, so you can enable them one at a time.

Supabase project: `zrtftliozslrjomxbfrr`. Migrations 001–036 (two files are
numbered 030 — do not renumber) and all edge functions (incl. `admin-api`,
`stripe-webhook`) are **already applied/deployed** to it; `037` and `038`
ship with the Wave A+B commits on the PR #44 branch and are applied at its
merge (§2a, sequence B). Set secrets in
**Supabase → Project Settings → Edge Functions → Secrets** (or `supabase secrets set`).

---

## 0. Before merging PR #5 — protect the 3 live sites  ⚠️ REQUIRED

These are the only steps that must happen **before** `main` changes, because
today all three legacy Netlify sites build from `main`.

- [ ] In Netlify, repoint each legacy site's **production branch** to
      `legacy-events` (Site config → Build & deploy → Branches):
      **galabooth**, **jennajake**, **theadetoyis**.
      (The `legacy-events` branch is already pushed, frozen at the pre-platform tip.)
- [ ] Create the new platform site **`beamwall`** (Netlify): link this repo,
      production branch `main`, build `npm run build`, publish `dist`. Env:
      `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (same values as the legacy
      sites). **Do NOT set `VITE_EVENT`** — its absence is what makes `/` the
      marketing/login page.
- [ ] After the first `beamwall` deploy, verify all three legacy sites still
      load, capture, and beam (they read the same DB; migration 003 grandfathers
      their anon access).

> These two Netlify actions couldn't be automated from the build container
> (MCP writes were approval-gated); they're ~2 minutes each in the Netlify UI.

## 1. Auth (Supabase) — needed for any host to sign up

- [ ] Supabase → Authentication: confirm **Email** sign-in is on (email
      confirmation recommended — the Legacy-org auto-claim only fires on a
      *confirmed* `dapo@rethinkreality.ai` signup).
- [ ] (Optional) Enable **Google OAuth** (client id/secret in Supabase Auth →
      Providers; the app already calls `signInWithGoogle`).
- [ ] Sign up once as `dapo@rethinkreality.ai` and confirm → this claims the
      "Legacy Events" org so the 3 legacy events appear in your `/host` dashboard.
- [ ] **Platform admin** — migration `009` seeds `dapo@rethinkreality.ai` into
      `platform_admins` (and re-claims on confirm), so the cross-tenant super-admin
      console at `/admin` unlocks with that same login (no separate password). In-UI
      add/remove of other admins ships with the admin suite (PR #10, Phase 5); until
      then grant one by inserting into `platform_admins`. See [ADMIN-SUITE.md](ADMIN-SUITE.md).

## 1b. Auth email / SMTP  ⚠️ LAUNCH GATE — blocks beta invites

Supabase's **built-in SMTP is best-effort and rate-limited to roughly 2–4
emails per hour** (shared infra, no deliverability guarantees). Every signup
confirmation, magic link, and password reset goes through it — at beta scale
invites will silently stall in the queue. **Do not send beta invites until a
custom SMTP provider is wired.**

Steps (recommended provider: **Resend** — we already plan `RESEND_API_KEY` for
card email in §4, so one account covers both):

- [ ] In Resend: **Domains → Add domain** for your sender domain (e.g.
      `rethinkreality.ai` or `beamwall.app`) and add the DKIM/SPF DNS records it
      shows; wait for the domain to read **Verified**.
- [ ] In Resend: create an **API key**. For SMTP, the key doubles as the
      password.
- [ ] Supabase Dashboard → **Project Settings → Auth → SMTP Settings** (project
      `zrtftliozslrjomxbfrr`): enable **Custom SMTP** with
      - Host: `smtp.resend.com`
      - Port: `465` (or `587` STARTTLS)
      - Username: `resend`
      - Password: *the Resend API key*
      - Sender address: a verified-domain address, e.g.
        `Beamwall <auth@beamwall.app>` (must match the verified domain)
- [ ] Same page: raise the **email rate limit** from the default to a sane beta
      value (e.g. 100/hour) — the default cap stays low even after custom SMTP
      until you change it.
- [ ] **Verify delivery**: sign up on the deployed site with a fresh address
      (e.g. a `+smtp-test` alias) and confirm the confirmation email lands in
      **under a minute**, from your sender address, not spam-foldered. Also
      trigger **Forgot password** once and confirm that email arrives too.

**Owner note (2026-07-21): Resend SMTP settings are wired** — remaining boxes
are the rate-limit bump and the live delivery check above.

### Branded email templates (paste-in — there is no API/MCP path for these)

The six on-brand HTML templates live in **`supabase/email-templates/`**
(the platform's dusk look with Beamy, written by `scripts/build-auth-emails.mjs`:
change the script, not the files; Supabase `{{ .X }}` variables already in
place). Merge first: the picture is served from `beamwall.app/email/v1/`. The
Supabase MCP server exposes no auth-config tool, so
they must be pasted once by hand:

[Authentication → Emails](https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/auth/templates) → for each template below, paste the file's full
contents into **Message body (HTML)** and set the subject:

| Dashboard template | Repo file | Subject line |
|---|---|---|
| Confirm signup | `confirm-signup.html` | Confirm your email for Beamwall |
| Invite user | `invite.html` | You're invited to Beamwall |
| Magic link | `magic-link.html` | Your Beamwall sign-in link |
| Change email address | `change-email.html` | Confirm your new Beamwall email |
| Reset password | `reset-password.html` | Reset your Beamwall password |
| Reauthentication | `reauthentication.html` | Your Beamwall verification code |

- [ ] All six pasted + subjects set
- [ ] Send yourself one of each (signup + forgot-password at minimum) and
      confirm they render with Beamy, the card and the white button.

Until the remaining boxes are checked, treat beta invites as **blocked**.

## 2. AI generation — Gemini (default), then Meshy / Higgsfield

- [x] `GEMINI_API_KEY` — **SET (2026-07-07)**; rotate post-deploy and restrict
      the new key to the Generative Language API in Google Cloud console.
      Enables AI frame/sticker generation (server-only). Without it,
      image gen returns `ai_not_configured` (credits auto-refunded).
      Also powers `ai-event-designer` (the /host/new Event Concierge chat);
      without the key it returns `ai_not_configured` and the client falls
      back to the local keyword planner — the chat flow keeps working.
- [ ] `MESHY_API_KEY` — enables 3D-prop generation (image/text → GLB).
- [ ] `HIGGSFIELD_API_KEY` + `HIGGSFIELD_API_URL` — optional premium image
      provider; Gemini is the default and works alone.

### 2a. AI agent functions — multi-file deploys, model overrides, telemetry (added 2026-09-02, PR #44)

Four AI functions now deploy as MORE THAN ONE FILE. The MCP
`deploy_edge_function` call takes an explicit `files[]` — **a missing sibling
is an import error at boot, and every request to that function 500s** (the
PR #28 class: nothing in the repo gates a Deno import). Deploy lists:

| Function | Files (all required) | verify_jwt |
|---|---|---|
| `ai-event-designer` | `index.ts` · `prompt.ts` · `tools.generated.ts` · `profiles.ts` · `deno.json` | ON |
| `validate-challenge-photo` | `index.ts` · `deno.json` | **OFF** (anon guest check, as today) |
| `find-place` | `index.ts` · `place.ts` · `deno.json` | **OFF** (guests add a place on the map; uses `GEMINI_API_KEY`, and `MESHY_API_KEY` for a 3D landmark) |
| `ai-generate-image` | `index.ts` · `frameLayout.ts` · `deno.json` | ON |
| `ai-generate-3d` | `index.ts` · `pieceGeometry.ts` · `deno.json` | ON |

`tools.generated.ts` is GENERATED — never hand-edit it; run
`npm run gen:agent-tools` after any change to `src/lib/copilotTools.ts`
(`src/lib/copilotTools.drift.test.ts` fails CI otherwise).

**Optional secrets** (all read at request time — a change is a secret edit,
not a redeploy; an invalid value is ignored and the default stands):

| Secret | Default | Range |
|---|---|---|
| `GEMINI_MODEL_CREATE` / `_COPILOT` / `_SCENE` | `gemini-2.5-flash` | model id, `/^[a-z0-9.-]+$/i` |
| `GEMINI_THINKING_CREATE` / `_COPILOT` / `_SCENE` | 0 / 0 / 512 | integer 0..8192 |
| `GEMINI_TEMPERATURE_CREATE` / `_COPILOT` / `_SCENE` | 0.6 / 0.2 / 0.5 | number 0..2 |
| `GEMINI_MAX_TOKENS_CREATE` / `_COPILOT` / `_SCENE` | 2048 / 3072 / 4096 | integer 256..8192 (raised automatically to clear the thinking budget) |
| `GEMINI_MODEL_COPY` / `GEMINI_THINKING_COPY` / `GEMINI_TEMPERATURE_COPY` / `GEMINI_MAX_TOKENS_COPY` (added with Wave A+B) | `gemini-2.5-flash` / 0 / 0.7 / 1024 (flash-lite until 2026-11-17 — retired for this key, 404) | same ranges as above — the `copy` mode (four guest lines written once per event) |
| `GEMINI_MODEL_VALIDATE` | `gemini-2.5-flash` (flash-lite until 2026-11-17 — retired for this key; the check fails OPEN, so a dead model silently disables it) | model id, for `validate-challenge-photo` |

Per-attempt timeouts are fixed in code (create/copilot 25s, scene 40s,
copy 15s, validate 12s) with ONE retry on network/abort/5xx only.

**Deploy sequence A — PR #44 playbook hardening** (order matters — the
function inserts into the table, and the client tolerates absent `turnId` but
the server must accept absent `surface`/`lastTurn`):

- [x] 1. Apply `supabase/migrations/036_agent_turns.sql` (MCP `apply_migration`),
      then read back with `execute_sql`: `select count(*) from public.agent_turns`
      → 0, and `get_advisors` shows no new security finding (RLS on, no policies).
      DONE 2026-09-02 (`20260902131409 036_agent_turns`; RLS on, 0 policies).
- [x] 2. `get_edge_function` snapshot of the live `ai-event-designer` source →
      deploy with all FIVE files → read the deployed source back and diff every
      file (hand-transcribed payloads have lost bytes before) → boot-probe TWICE:
      once without a JWT (expect the gateway's `401 UNAUTHORIZED_NO_AUTH_HEADER` —
      proves routing only, the isolate never runs) and once with the anon key as
      `Bearer` (expect the function's OWN `401 {"error":"unauthorized"}` — that
      body only exists if index.ts and every sibling import booted). Never 500.
      DONE 2026-09-02: **v22**, five files byte-identical, both probes as expected.
- [x] 3. Deploy `validate-challenge-photo` (verify_jwt OFF), `ai-generate-image`
      (3 files), `ai-generate-3d` (3 files) the same way.
      DONE 2026-09-02: validate-challenge-photo **v4** (verify_jwt off, `{}` →
      handled `400 invalid_body`), ai-generate-image **v21**, ai-generate-3d **v11**
      — all byte-identical read-backs, handler-level 401 on the anon-key probe.
- [ ] 4. Live checks: two consecutive copilot turns in `/host/concierge`, then
      `select id, mode, surface, model, attempts, latency_ms, prompt_tokens,
      cached_tokens, error_code from agent_turns order by id desc limit 3`
      — expect `cached_tokens > 0` on the second turn (proves the static prompt
      prefix stayed byte-stable); press thumbs on a reply → that row's
      `feedback` = 1 or -1; `query_logs` shows no `agent_turns insert failed`;
      compare `validate-challenge-photo` latency in `query_logs` for a day and
      keep or revert `GEMINI_MODEL_VALIDATE` on the numbers.

`agent_turns` stores no message text (sizes, tokens, latency, model, the
proposal JSON ≤ 8 KB, error code, feedback); retention is intended at 90 days
but no purge job exists yet — `delete from public.agent_turns where created_at
< now() - interval '90 days'` is the manual step.

**Deploy sequence B — Wave A+B (same branch, commits `3764c16` → `1bb879a` +
the concierge-ui work; server-first, order matters).** Live before this wave:
`ai-event-designer` **v22** · `validate-challenge-photo` **v4** ·
`send-keepsakes` **v1** · `create-event` **v9**; migrations through `036`.

- [ ] 1. Apply `supabase/migrations/037_agent_turns_copy_mode.sql` — the
      `agent_turns.mode` CHECK gains `'copy'`. MUST land before the
      `ai-event-designer` deploy: without it a copy turn still answers, but every
      one logs `agent_turns insert failed` and returns `turnId` null. Read back:
      `select pg_get_constraintdef(oid) from pg_constraint where conname =
      'agent_turns_mode_check'` → contains `'copy'`.
- [ ] 2. Apply `supabase/migrations/038_challenge_checks.sql` — NEW table
      `challenge_checks` (one row per AI photo-check verdict: event slug,
      challenge uuid, pass, confidence, reason ≤240, model, latency_ms; NO session
      id / IP / image), RLS on with ONE policy (`challenge_checks_member_read`,
      members of the event's org, select only), client write grants revoked, and a
      2000-per-event-per-24h cap trigger that RAISES `challenge_check_cap`. MUST
      land before the `validate-challenge-photo` deploy (its insert is
      fire-and-forget, so a missing table is only a warning — but the stats stay
      empty). Read back: `list_tables` shows RLS on + 1 policy, the trigger
      `challenge_check_cap_trg` exists, `get_advisors` shows no new security
      finding.
- [ ] 3. `ai-event-designer` — all FIVE files (`index.ts` · `prompt.ts` ·
      `tools.generated.ts` · `profiles.ts` · `deno.json`), verify_jwt ON, the same
      snapshot → deploy → byte-diff read-back → two-probe boot check as step 2 of
      sequence A above. This version adds the fourth request mode `copy` (needs
      `eventUuid` + `copyInput {name, eventType, brief, tagline}`, answers
      `{reply, copy: {tagline, welcomeIntro, thankYou, keepsakeIntro}, turnId}`,
      `403 forbidden` for a non-member), the create-mode `# Deferral` section +
      `plan.brief`, the copilot `update_brief` tool + `add_challenge_pack.packId`,
      `MAX_ACTIONS` 5 (one spender, last) and `sceneContext` ≤1500 chars.
- [ ] 4. `validate-challenge-photo` (`index.ts` · `deno.json`, verify_jwt
      **OFF** as today) — inserts one `challenge_checks` row per verdict.
- [ ] 5. `send-keepsakes` (`index.ts` · `deno.json`, verify_jwt **OFF** as
      today — the mail-client unsubscribe GET carries no headers) — reads
      `events.config.copy.keepsakeIntro` (string ≤160) into the email intro, stock
      intro otherwise.
- [ ] 6. `create-event` (`index.ts` · `deno.json`, verify_jwt ON) — `eventType`
      `'corporate'` is now accepted (the Corporate template used to get `400
      invalid_body`).
- [ ] 7. Live checks: in `/host/new` say "you decide" → the plan card fills
      name/template/accent and the event is created with a starter pack (N
      challenges + 1 card) and `events.config->'brief'` set; then `select id,
      mode, model, error_code from agent_turns where mode = 'copy' order by id
      desc limit 3` → one row per new event with `model =
      'gemini-2.5-flash'` and `error_code` null, and that event's
      `config->'copy'->>'generatedAt'` set (go live again → no second copy row);
      a guest photo-check on a validating challenge → `select count(*) from
      challenge_checks` grows by 1 and the Challenges tab shows "1 checked";
      `send-keepsakes` preview op renders the `keepsakeIntro` line; create an
      event from the Corporate template → 200. `query_logs` shows no
      `agent_turns insert failed` / `challenge_checks insert failed`.

## 3. Billing — Stripe (test first)

- [x] `STRIPE_SECRET_KEY` (test/sandbox mode) — set 2026-07-06.
- [x] Stripe **webhook endpoint** →
      `https://zrtftliozslrjomxbfrr.supabase.co/functions/v1/stripe-webhook`
      with events `checkout.session.completed`, `invoice.payment_succeeded`,
      `customer.subscription.updated`, `customer.subscription.deleted`.
      `STRIPE_WEBHOOK_SECRET` set 2026-07-06.
- [x] Test `credit_pack` in test mode → confirmed 2026-07-06: real checkout session,
      webhook signature verified, `credit_ledger` + `orders` both updated correctly.
- [ ] Test `event_package` and `pro_subscription` the same way (only `credit_pack` has
      been proven end-to-end so far) — confirm `event_plans`/`subscriptions` update and
      the watermark drops on that event.
- [ ] **Provision the product catalogue** (added 2026-07-28, migration 029): in
      `/admin/catalog` press **Provision in Stripe** — creates one Product + one
      Price per active `billing_catalog` row, idempotent via `lookup_key`. Run it
      once in test mode, and AGAIN after the live-key swap (live mode has its own
      objects). Until provisioned, `stripe-checkout` falls back to inline
      `price_data`, so selling never stops either way.
- [ ] **Go live**: swap `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` for LIVE-mode values
      — this means a NEW webhook endpoint in Stripe's live mode (test-mode and live-mode
      webhook endpoints/secrets are separate) and a new signing secret. Until this swap,
      no real money can move even though sandbox billing works end-to-end.

## 4. Greeting-card email — Resend

- [ ] `RESEND_API_KEY` — enables the "email this card" button. Without it,
      publish still works; email returns `email_not_configured`.
- [ ] `PUBLIC_SITE_URL` (e.g. `https://beamwall.app` or the beamwall Netlify URL)
      — used as the card-link domain in emails (hardcoded fallback otherwise).
- [ ] (Optional) `CARDS_FROM_EMAIL` — verified Resend sender
      (default `Beamwall <cards@beamwall.app>`; must be a domain you've verified
      in Resend).

### 4a. Scheduled card delivery (added 2026-11-19, migration 047)

Hosts pick a date, time and time zone per card; at that moment the card
publishes itself and is emailed. Pieces:

- [x] Migration `047_card_scheduled_delivery` — applied live 2026-11-19
      (columns, `claim_due_card_deliveries`, `card_delivery_token_ok`, the Vault
      secret `card_delivery_cron_token` generated IN the database, cron job
      `card-deliveries` every 5 min that only calls out when a card is due).
      Nothing to copy anywhere: the token never leaves Postgres.
- [ ] Deploy `card-publish` with **verify_jwt OFF** (the cron call has no JWT;
      every host action still runs `auth.getUser` itself). Read back + diff,
      then boot-probe: POST `{"action":"deliver_due"}` with no token → the
      function's own `401 {"error":"unauthorized"}`.
- [ ] `RESEND_API_KEY` (§4). Until it is set, due cards stay scheduled with
      `delivery_error = 'email_not_configured'` (host sees "Waiting to send"),
      are retried every 30 min, and are NOT published early.
- Verify: `select jobname, status, return_message from cron.job_run_details d
  join cron.job j using (jobid) where jobname = 'card-deliveries' order by
  start_time desc limit 5;` and the function log line
  `deliver_due {"claimed":…}` (counts only — no names or addresses are logged).

## 4b. Support desk — new-ticket email (added 2026-07-28)

- [ ] `SUPPORT_NOTIFY_EMAIL` — the inbox that gets a Resend email when a
      customer or guest files a support ticket (`support-api` v1 is deployed;
      migrations 023–026 are live). Email is deliberately never load-bearing:
      without this secret, tickets still land in `/admin/support` and the DB row
      is always written first — only the notification is skipped.
      Uses the same `RESEND_API_KEY` + `PUBLIC_SITE_URL` as §4.

## 4c. Media retention — enforcing what the plans promise (added 2026-11-19)

Plans promise 7 / 90 / 365 / 730 days; until this, nothing removed anything.
Ships **off**: nothing is emailed or deleted until the owner moves the mode.

- [ ] Apply `043_video_length_tiers` (clip lengths, video on Free, Deluxe 730 d)
      and `044_media_retention` (`event_retention` ledger, service-role only).
- [ ] Deploy `media-retention` with **verify_jwt OFF** (pg_cron sends no JWT;
      the shared secret is the authorization). Also redeploy `stripe-webhook`
      (its fallback feature snapshot gained `videoMaxSec`; verify_jwt OFF as before).
- [ ] Secrets: `RETENTION_CRON_SECRET` (≥16 chars, random), optional
      `RETENTION_FROM_EMAIL`; reuses `RESEND_API_KEY` + `PUBLIC_SITE_URL`.
- [ ] Dry run: POST with header `x-retention-secret` and read the `report`
      (mode `off` = report only). Then schedule the daily cron (commented block
      at the end of migration 044).
- [ ] `RETENTION_ENFORCE=notify` → reminders go out (14 days ahead); after
      reading a few, `RETENTION_ENFORCE=purge`. A purge never happens without a
      reminder sent ≥14 days earlier, never on a live event, never on the three
      legacy slugs, and the clock never starts before 2026-11-19.
- Removes guest captures only (`posts/<slug>/` + `posts` rows). Frames, assets,
  keepsake cards and the event itself stay.

## 4d. Next-day keepsake autopilot — album email + event film (added 2026-11-19)

The morning after an event (10 AM local the day after `starts_at`, or 12h after
the host ends it; nothing older than 7 days), every guest who opted in gets the
album email automatically; paid events (`watermark = false` in the resolver)
also get a ~40s film of the night that plays on `/r/<slug>#film`. Pieces:
migration `050_keepsake_autopilot` (`events.ended_at` + trigger, `keepsake_runs`),
`send-keepsakes` ops `due`/`finish` (deploys as TWO files: `index.ts` +
`autopilot.ts`, plus `deno.json`; verify_jwt stays OFF), the worker
`scripts/keepsake-worker.mjs`, run hourly by `.github/workflows/keepsake-films.yml`
on free public-repo runners (renders with the runner's Chrome; ~3.5 min per film).

- [ ] Generate one random secret (≥32 chars), e.g. `openssl rand -hex 32`.
- [ ] Supabase → Edge Functions → Secrets: `KEEPSAKE_WORKER_SECRET` = that value.
- [ ] GitHub → repo Settings → Secrets and variables → Actions → New repository
      secret: `KEEPSAKE_WORKER_SECRET` = the SAME value.
- [ ] `RESEND_API_KEY` (§4) — without it `due` answers 503 before claiming
      anything, so no event loses its one next-day send to a missing key.
- [ ] (Optional) `KEEPSAKES_FROM_EMAIL` — verified Resend sender
      (default `Beamwall <photos@beamwall.app>`).
- [ ] Verify: Actions → Keepsake films → Run workflow. With nothing due the log
      says `0 event(s) due`. Logs are PUBLIC: the worker prints counts only.
- Turn off per event: Share & Print → "Send automatically the next day"
  (`config.keepsakes.autoSend = false`).
- Inspect runs (service role): `select * from keepsake_runs order by claimed_at desc`.

## 4e. Session + error monitoring — PostHog (added 2026-11-25)

Free tier covers us many times over (Nov 2026: 5,000 replays, 100,000
exceptions, 1M events a month, no card needed). Without a key nothing breaks:
errors still land in Supabase `client_errors`, now with a `breadcrumbs` trail
and surface/event/user/device in `context`.

1. Sign up at posthog.com → **US Cloud** (the `/ingest` proxy in netlify.toml
   points at US; an EU project needs both hosts there changed to `eu.*`).
2. Project settings → copy the **Project API key** (`phc_…`; public by design).
3. Netlify → site `beamwall` → Site configuration → Environment variables →
   add `VITE_POSTHOG_KEY` = that key (all deploy contexts) → trigger a deploy
   (Vite inlines it at build time, so a deploy is required).
4. PostHog project settings: turn **Session replay** ON, **Error tracking**
   (exception autocapture) ON, **Record canvas** OFF (we also block every
   `<video>`/`<canvas>` in code), **Capture console logs** ON.
5. Claude access: claude.ai → Settings → Connectors → add the official
   PostHog MCP (`https://mcp.posthog.com/mcp`) so a thread can query errors,
   replays and per-session timelines directly.
6. Check: open a booth on a phone, switch looks, background the tab, come
   back. PostHog → Activity shows `booth_opened`, `camera_started`,
   `look_switched`, `booth_hidden`/`booth_visible`; Replay shows the session
   with the camera area blacked out.

What is recorded (src/lib/telemetry.ts, components/booth/useBoothTelemetry.ts):
`camera_started` (once per booth visit, at the camera's first picture, with
`ms_to_first_frame`), `camera_opened` (every stream: first, flip, re-open),
`camera_lost/regained` (with outage ms), `camera_flapping` and
`camera_stuck` (also written to `client_errors` as `BoothIncident`),
`camera_error`, `tracker_state`/`tracker_failed`, `look_switched`,
`booth_hidden/visible`, pageviews, exceptions, web vitals (LCP/CLS/FCP/INP),
and the funnel (src/lib/funnelEvents.ts; no names, emails or messages):
`photo_captured`, `post_send_started`, `post_sent`, `post_send_failed`,
`capture_downloaded`, `capture_shared`, `album_optin_shown`,
`album_optin_submitted`, `post_handoff_opened`, `host_signed_up`,
`event_created`, `event_went_live`, `checkout_started`, `checkout_returned`. Guests are anonymous; signed-in
hosts/admins are identified by account id + email. The live wall never
records a replay. Find a session in Supabase with
`select created_at, message, context from client_errors where session_id = '<telemetry_session>'`.

## 4f. Return-visit caching — service worker (added 2026-11-27)

Nothing to provision: the worker ships with the platform build (`/sw.js`,
`netlify.toml` serves it uncached). To check it on a deploy, open any booth
with `?cachedebug` and reload: the chip shows files "From this device" on the
second load.

**Switching it off** (if a deploy ever misbehaves because of it): in Netlify →
Environment variables add `VITE_SW` = `off` (builds scope) and redeploy. Every
visitor's worker and saved files are removed on their next page load. Delete
the variable and redeploy to turn it back on.

## 4g. Analytics and capacity — /admin/analytics (was /admin/usage)

Already live: migration `057_capacity_samples` (per-minute pg_cron sample) and edge fn `admin-usage` (verify_jwt ON). The database tab works with no setup; Stripe uses the existing `STRIPE_SECRET_KEY`. Two optional secrets fill in the rest, both added at https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/functions/secrets :

| Secret | Where to get it | Shows |
|---|---|---|
| `POSTHOG_PERSONAL_API_KEY` | https://us.posthog.com/settings/user-api-keys (scope: Query read, project 767934) | visitors per day, busiest 5 minutes, events vs the free 1M, and in Analytics the guest journey, shots taken, saves and failed sends |
| `NETLIFY_API_TOKEN` | https://app.netlify.com/user/applications#personal-access-tokens | bandwidth used this billing period |

The analytics pages and their agent run on migration `069_analytics` and edge fn `admin-analytics` (verify_jwt ON, five files: index.ts, catalog.ts, agent.ts, posthog.ts, deno.json; both live since 2026-12-24). The agent uses the existing `GEMINI_API_KEY`; `GEMINI_MODEL_ANALYTICS` overrides its model. AI list prices are rows in `analytics.ai_prices`: update them when a provider changes a price.

Optional overrides: `POSTHOG_PROJECT_ID` (767934), `POSTHOG_HOST` (https://us.posthog.com), `NETLIFY_ACCOUNT_SLUG` (rethinkrealityai). After a plan change (spend cap off, compute upgrade) update `PLAN_LIMITS` in `src/lib/capacity.ts`.

## 4h. Photo AI (added 2026-12-24, migration 068)

How it works: docs/PHOTO-AI.md. Uses the existing `GEMINI_API_KEY`; optional `GEMINI_MODEL_PHOTO`.

- [x] Migration 068 applied, `photo-ai` (five files, verify_jwt ON) and `submit-post` deployed. On for `photo-ai-test` only.
- [ ] At merge: deploy `send-keepsakes` (`index.ts`, `autopilot.ts`, `deno.json`; verify_jwt **OFF**) so the album film leads with highlights.
      Look up the live version first: another branch may have deployed since.
- [ ] Before all events: confirm at https://aistudio.google.com/api-keys that the key's project is on a **paid** tier (free-tier
      photos may be used by Google), and decide on the age clause in the Gemini API terms.
- [ ] Turn it on: https://beamwall.app/admin/photo-ai (Selected events, or All events). The same page is the off switch.

## 4i. Host emails and replies into support (added 2026-12-25, migration 070)

Everything ships OFF. In this order:

- [ ] Merge first: the emails' pictures (`public/email/journey/v1`) and the stop page are served by the site.
- [ ] Run `supabase/migrations/070_host_journey.sql` in the SQL editor
      (https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/sql/new). It holds REVOKEs, so paste the whole file.
- [ ] Deploy `host-journey` (`index.ts`, `journey.ts`, `deno.json`) and `support-inbound` (`index.ts`, `inbound.ts`,
      `deno.json`), both verify_jwt **OFF**. Probe: host-journey `{"op":"run"}` without a token answers its own 401.
- [ ] Resend webhook for `email.received` to `https://zrtftliozslrjomxbfrr.supabase.co/functions/v1/support-inbound`;
      its signing secret becomes `RESEND_WEBHOOK_SECRET`
      (https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/functions/secrets). The webhook covers the whole
      Resend account; the function ignores mail that is not for our four addresses. `RESEND_API_KEY` must be a
      full-access key: a sending-only one cannot read the message (the function answers 502 and Resend retries).
- [ ] Email support@beamwall.app from an outside address: a ticket appears in /admin/support. Do this BEFORE the
      next step, because every host email says "just reply".
- [ ] https://beamwall.app/admin/host-emails: "Send me this one", then the switch (asks for a mailing address).
- [ ] Resend's free plan sends 100 emails a day in total, sign-up confirmations and other businesses' mail included.
      Host emails stop at 40 a day by themselves (`dailyMax` in `platform_settings.host_journey`).

## 4j. Protection against automated attacks (added 2027-01-01, migration 073)

What it is and how to undo it: docs/SECURITY.md. In this order:

- [ ] Run `supabase/migrations/073_security_watch.sql` and record it in `schema_migrations`.
- [ ] Deploy `security-watch` (`index.ts`, `alerts.ts`, `deno.json`), verify_jwt **OFF**. Probe: a POST answers `{"ok":true}`.
- [ ] THEN deploy `submit-post` (verify_jwt as it is), `validate-challenge-photo`, `photo-ai` and `find-place`. They call
      `bump_guest_quota` from 073: deployed before it, every guest upload fails.
- [ ] Merge, open https://beamwall.app/admin and press "Send a test alert". The email arrives within five minutes.
- [ ] Turnstile widget (Managed) for `beamwall.app`: https://dash.cloudflare.com/?to=/:account/turnstile . The SITE key
      becomes `VITE_TURNSTILE_SITE_KEY` in Netlify (Builds scope), then deploy and check that sign-in still works.
- [ ] LAST: captcha on in Supabase with the SECRET key
      (https://supabase.com/dashboard/project/zrtftliozslrjomxbfrr/auth/protection). Before the step above, this locks
      everyone out of password sign-in. Scripts of ours that sign in with a password stop working too.
- [ ] Same page: leaked password protection on.

## 5. Keepsake MP4 film — HeyGen HyperFrames (Deluxe add-on)

Ships **disabled** by default (`card-render` returns `render_not_configured`,
credits refunded). To enable:

- [ ] Upload the composition `hyperframes/keepsake-film/` (index.html +
      gsap.min.js) to HeyGen HyperFrames once → record its **asset id**.
- [ ] ⚠️ **RE-UPLOAD after any change to `hyperframes/keepsake-film/index.html`.**
      HeyGen renders the ASSET it holds, not the repo file, so an edit here is
      invisible in production until the bundle is re-uploaded (and, if the
      upload mints a new id, `HEYGEN_HYPERFRAMES_ASSET_ID` is updated). This is
      outstanding NOW: the composition gained a late-`--variables` wait (it
      polls up to 3s and rebuilds the film in place when the payload lands),
      which is what stops a cloud render from silently producing a film with no
      card data in it. Verified in a real browser — with the runtime populating
      at 400ms, the film rebuilds into the SAME paused timeline instance.
- [ ] `RENDER_BACKEND=hyperframes`, `HEYGEN_HYPERFRAMES_API_KEY`,
      `HEYGEN_HYPERFRAMES_ASSET_ID` (+ optional `HEYGEN_HYPERFRAMES_API_URL`).
- [ ] ⚠️ **Validate the cloud render contract** — the submit/poll API shape is an
      informed assumption (no public HeyGen REST docs were reachable); it's
      isolated to one place in `card-render`/`card-render-status`. Confirm
      endpoints/fields against the real API before charging for films. Fallback:
      the AWS-Lambda self-host path (`npx hyperframes lambda`).
- [ ] ⚠️ Validate **video** contributions render on the cloud producer (the local
      producer composites runtime `<video>` as a themed backdrop + caption; the
      web card plays video fine). Consider a poster-still treatment if needed.

## 6. Custom domains (later)

Point `beamwall.app` (or chosen domain) at the beamwall Netlify site. Per-event
custom subdomains are a future enhancement (a `custom_domains` table +
hostname→slug resolution — not built yet).

---

## Verification once keys are in

- `supabase/tests/rls-probes.sql` → all PASS (tenant isolation).
- End-to-end on beamwall: signup → create event → QR → AR capture → wall →
  AI frame (Gemini) → publish a card → email → (Deluxe) render film.
- The three legacy sites: capture → wall, unchanged.

## Where the money model lives

Pricing/packaging is in
`docs/superpowers/specs/2026-07-03-saas-platform-strategy.md` (§2–§4). Credit
costs and tier entitlements are the single source of truth in
`src/lib/entitlements.ts` (client) mirrored in the edge functions (server).
