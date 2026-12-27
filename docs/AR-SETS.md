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

## What makes a good one

- A portrait phone about 3.2 m away sees roughly 1.9 m across and 3.5 m up where the
  guest stands (a little more behind them). Build tall and narrow, nothing important
  past 0.95 m either side; keep the middle 0.8 m clear for people up to about 1.9 m.
- Floor words must lie above the stage they are on (`at` y = the stage's height).
- One hero, two or three supporting pieces, one line on the floor. Not a pile.
- Real materials (metal, lacquer, velvet, paper, glass) and real art. No balloons,
  no stickers, no primitive-looking 3D.
- Everything has arrived by about 5 seconds; the hero arrives early, a burst or the
  lights finish it.
- Budget: under about 250k triangles, 60 draw calls and 3 MB of files. No shadow
  maps, no post-processing, no transmission materials, no per-frame canvas painting.
