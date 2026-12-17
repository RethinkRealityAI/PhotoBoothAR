# Partnerships hub upkeep

The partnerships hub (`/hub/p7m2k9qx`, `SALES_HUB_PATH`) is what the sales team
reads before every call. It goes stale the day something ships without it, so
keeping it current is part of finishing any platform task, plus a weekly sweep.

## When it fires

Update the hub **in the same branch** when the work:

- ships or changes anything a host, guest or buyer can see (a Look type, a booth
  or wall control, a keepsake, a host tool, a plan or price, a limit);
- removes or retires something the hub mentions (search the hub files for it);
- builds or runs a real client event that could be a case study;
- changes a commercial rule (prices, what is gated, what we will not promise).

Nothing customer-visible changed (a refactor, a fix that restores intended
behaviour, internal tooling)? No hub change. Say so in the PR body in one line.

## Where things go

| What changed | File | What to do |
|---|---|---|
| A sellable feature | `src/lib/salesFeatures.ts` | Add or edit a card in the right group. Set `added: 'YYYY-MM-DD'` to the day it goes live (merge day). Never write `tag: 'New'`: the badge and the "What's new" strip come from `added` and drop off after `NEW_FOR_DAYS`. Use `tag` only for 'Paid plans', 'Enterprise add-on', 'Done for you', 'Free plan', 'Coming soon'. |
| Anything in the hub at all | `src/lib/salesFeatures.ts` | Bump `HUB_UPDATED` (a test fails if a card is dated after it). |
| A real client event | `src/lib/salesShowcase.ts` | Add it with `tier: 'client'`, a one-line `pitch`, and a `proof` story with real numbers (query `posts` for counts; say plainly if most came from one phone). Card art = one of the event's own Frame thumbs with no faces, added as an `event-<slug>` key in `src/pages/sales/salesImages.ts`. Update `proof` after the party. |
| Positioning, objections, rules | `src/lib/salesContent.ts` (`CHEAT_SHEET`, `OBJECTIONS`) | Remove lines the product has outgrown; add the new answer. |
| Self-serve prices | `src/lib/salesOffers.ts` | Keep in step with `src/lib/plans.ts` `planCards()`. Dated promos ("$19 until Jan 6") must come out the day after they end. |
| Decks | `src/lib/salesContent.ts` (`DECKS`) | Prospect copy: only shipped features, never "filters", never a recap page or white-label (tests enforce). |

## Rules (tests enforce most)

- Vocabulary: Looks = Frames / Props / Paint / Effects. Never "filters".
- Honest claims only: if it needs a plan, our team, or a switch we flip, say so
  (`Done for you`, `Paid plans`). Host AI is off: AI work is done for you.
- One speakable line per card (≤ 140 chars, ends with punctuation), detail ≤ 160.
- Demo links: public pages only, no sign-in, never `/host`, `/admin`, `/hub`.
- Client events: no faces, no guest names, no private photos. Never a client's
  photos in the library, guides or decks. Sending a client link on, or naming a
  client in writing, needs Dapo's OK (the Showcase card says so).
- Never list TEST / E2E / pricing / probe events (salesShowcase.test.ts).
- Personal favours (friends' birthdays) are not case studies unless Dapo says so.

## Weekly sweep (scheduled)

A scheduled task runs this every week. By hand, it is the same:

1. `git log origin/main --since=<HUB_UPDATED> --first-parent --format='%h %ad %s'`
   and read the merged PR titles and bodies.
2. Live events since then (read-only SQL, Supabase project `zrtftliozslrjomxbfrr`):
   `select slug, name, status, created_at, (select count(*) from posts p where p.event_id = e.slug) from events e where created_at > '<HUB_UPDATED>' order by created_at desc;`
   Skip test-looking slugs. Re-check every Showcase client event's post count.
3. Walk every tab: anything retired, renamed, now wrong, or a dated promo past its date?
4. Make the edits above, run `npx vitest run src/lib/sales`, `npm run lint`,
   `npm test`, `npm run build`.
5. Push a branch and open a DRAFT PR titled "Hub refresh: <date>". Merging needs Dapo's OK.
   Nothing to change? Bump nothing, open nothing, say so in one line.
