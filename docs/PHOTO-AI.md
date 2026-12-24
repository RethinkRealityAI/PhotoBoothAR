# Photo AI

Five features on one quick look at each new photo or clip: a safety check, smart
search tags, highlights, caption ideas, and a trip story per day of a map.

## Who decides what is on

`public.photo_ai_for(slug)` (migration 068) is the ONE authority, for the edge
functions and the browser (`usePhotoAi(slug)`): legacy events never; then the
platform switch (`platform_settings.photo_ai`: `mode` off | selected | all, the
`events` list, one switch per feature, `dailyMax`); then the host's own switch
(`events.config.photoAi.<feature>`, absent = on). `/admin/photo-ai` flips the
platform one, Settings the host one.

## How a photo moves

1. `submit-post` saves it. Safety on: `approved = false` + a `post_checks` row
   (`checking`). The guest gets their answer straight away; `post.approved` in
   that answer is the HOST's moderation mode, and `check: 'running'` says the
   look is under way. Then it calls `photo-ai` `check`.
2. `photo-ai` asks Gemini once (verdict, tags, score, blurry, captions) and calls
   `finish_post_check`, which writes `posts.ai_tags` and publishes the photo
   unless it was flagged (or the host approves every photo by hand).
3. The wall and map hear it as an UPDATE. A pin made meanwhile is touched by the
   `posts_photo_ai_after_update` trigger, so open maps get it too.

FAIL OPEN: an error, a timeout, the daily limit or a clip over 15 MB publishes
the photo as `skipped`; `photo_ai_sweep()` (every minute) does the same for a
check that died. Never change this to fail closed: a Google outage would empty
every wall.

A flagged photo waits in Moderation. Approving or hiding it from ANY screen
records the decision (same trigger); that is the false alarm rate.

## Rules

- Tags never describe people (`cleanAiTags` drops them whatever the model says).
  The score judges the picture, never how anyone looks. Nobody is recognised.
- Scores, verdicts and captions are private (`post_checks`: members + admins).
  Only `posts.ai_tags` and `trip_stories` are public.
- `ai_calls` = one row per AI call, for every feature on the platform: never
  guest words, names or pictures. Copy `photo-ai/aiLog.ts` to log another one.
- Guest words go to the model only inside `fenced()`.
- Old photos are not looked at: those guests were never told.

## Files

- `supabase/functions/photo-ai/`: `index.ts`, and pure `prompt.ts`, `story.ts`,
  `aiLog.ts` (tested from `src/lib/photoAi/*.test.ts`). Deploy all five files
  with `verify_jwt` on. Model: secret `GEMINI_MODEL_PHOTO`, else the default.
- `src/lib/photoAi/spec.ts` (pure), `client.ts` (every read and write),
  `tripDays.ts` (pure).
- Deploy order: migration, `photo-ai`, `submit-post`, then the site.
