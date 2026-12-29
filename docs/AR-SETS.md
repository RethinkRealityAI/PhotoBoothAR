# AR sets: a small scene that builds itself around the guest

An AR set is a tile in the booth's Props tab. It opens the AR page (back camera),
the guest picks the spot where somebody will stand, and several separate pieces
come up out of the floor, drop in or switch on around them. A tap, or the Replay
button, plays the entrance again, while filming too.

## Put one in an event

An `experiences` row, kind `3d_attachment`, `asset_url` null, a portrait picture as
`thumbnail_url`, and

    config.arSet = "now-showing"
    config.arSet = { "set": "now-showing", "text": { "star": "Ada" } }

Direct link: `/e/<slug>/booth?ar=<row id>`. `text` replaces the set's own words, so
one set can serve many events.

## Make one: `public/ar-sets/<id>/set.json`

    { "width": 2.4,
      "text": { "star": "OUR STAR" },
      "pieces": [ { "type": "platform", "at": [0,0,0], "in": "rise", "delay": 0, "dur": 0.9,
                    "params": { "r": 1.1 } }, ... ] }

Metres. Origin = the floor where the guest stands, +z toward the phone, +x to the
right of the picture. At most 24 pieces. Unknown or broken values fall back
(`normalizeArSet` in `src/lib/world/arSet.ts`), a piece that cannot be built is left out.

| field | values |
|---|---|
| `type` | a builder in `src/lib/world/set/pieces/index.ts` |
| `at`, `turn`, `tilt`, `size` | place, degrees about y, degrees about x, scale |
| `in` | `rise` (out of the floor) `drop` `grow` `unfold` (stands up from flat) `left` `right` `none` |
| `delay`, `dur` | seconds |
| `idle` | `still` `float` `sway` `turn` `swing` |
| `front` | true = drawn over the guest. Default: `at` z above 0. **Floor pieces must say `false`.** |
| `params` | the builder's own settings. Strings may use `{event}`, `{guest}` and the set's `text` keys. Colours: a hex, `accent` or `accent2` (the event's) |

Look at it without a phone: `/ar-set-preview?set=<id>` (localhost and deploy
previews; `t=` freezes it, all options in `src/pages/dev/ArSetPreview.tsx`).

## A new kind of piece

A `PieceBuilder` (`src/lib/world/set/build.ts`): `(kit, piece) => { object, height?, tick? }`.

- `object` stands on y = 0 and faces +z. The engine does the entrance, the idle and
  the draw order; `tick(t, clock, dt)` moves the inside of the piece. `t` starts
  again at a replay and is huge when the scene simply stands there, so every
  movement must END in the finished state. `clock` never restarts: use it for loops.
- Make everything through `kit` (`src/lib/world/set/kit.ts`) or pass it to
  `kit.own(...)`, or it leaks when the guest picks another tile.
- What shines uses `kit.lamp`, `kit.glow`, `Bulbs` or `GLOW_BLEND`: the canvas lies
  over the camera picture, so plain additive blending shows nothing, and the AR page
  dims every other material to match the room.
- A `ShaderMaterial` on a piece that rises needs `clipping: true` and the clipping
  chunks (see `kit.glow`), or it shows below the floor.
- Tone mapping greys pure white: give white faces some `emissive` (the `shine` of
  `letters`).

## Two kinds: 3D (the default) and big space

Dapo, 2026-12-28: a "scene" here means 3D objects that BUILD INTO something, not a
place you stand in (that is the Scenes tab), and the main thing is clear space in
the middle for one or two people.

- **3D, the default for new sets** (`book-launch-3d`, `now-showing-3d`,
  `bon-voyage-3d`): solid objects standing straight on the real floor. No stage, no
  painted floor, no backdrop, unless the story needs one. Works in a normal room.
- **Big space** (`book-launch`, `now-showing`, `bon-voyage`): a floor or stage under
  everything. Kept for filming where there is a lot of room. Do not change them.

The layout that works: one tall hero on the left, one or two pieces on the right
(centres 0.7 to 0.85 m out, 0.45 to 0.8 m back), a title overhead at 2 m and up, and
low standing words in front (letters 0.12 to 0.16 m). Nothing between 0.15 and 1.95 m
high where |x| < 0.55 and z > -0.35: that is where two people stand. Check with
`guest=2` on the preview page, at `dist=2.6` and `3.2`.

Build, do not just appear. Things that landed well: parts that fly in and lock (book),
columns that shoot up and catch a roof (cinema), an arch that grows from both feet
(voyage), a tower of words that drops word by word, a pen that writes standing
letters, a trunk that opens and lets a skyline out, a strip of film or a ribbon that
sweeps behind the guests. Then keep one or two small things alive for ever.

Also good for: product launches (the product assembles itself), brand activations,
wedding arches and monograms, milestone numbers, sports wins, graduations, trade show
stands, film and series promos, promo footage.

## What makes a good one

- A portrait phone about 3.2 m away sees roughly 1.9 m across and 3.5 m up where the
  guest stands (a little more behind them). Build tall and narrow, nothing important
  past 0.95 m either side; keep the middle 0.8 m clear for people up to about 1.9 m.
- Set `renderOrder` on meshes, never on a group: three.js sorts groups first and the
  piece would be drawn over the people (`layer()` resets it, `tick` must not undo it).
- Floor words must lie above the stage they are on (`at` y = the stage's height).
- One hero, two or three supporting pieces, one line on the floor. Not a pile.
- Real materials (metal, lacquer, velvet, paper, glass) and real art. No balloons,
  no stickers, no primitive-looking 3D.
- Everything has arrived by about 5 seconds; the hero arrives early, a burst or the
  lights finish it.
- Budget: under about 250k triangles, 60 draw calls and 3 MB of files. No shadow
  maps, no post-processing, no transmission materials, no per-frame canvas painting.
