# Pop-up kits: a branded pop-up card for an event we build

A pop-up card (`template: 'popup'`) opens as a paper diorama. Out of the box it
wears one of the stock occasion designs. An event **we** build can carry a
**kit**: its own painted pieces, colours, faces and lettering, so every pop-up
card made for that event opens as that event's own scene. First kit: `ash-35`
(`public/popup-kits/ash-35/`).

A kit is data, never code: one JSON object plus the images it names. Rules and
validation live in `src/lib/popupKit.ts` (tested in `popupKit.test.ts`), the
painting in `src/components/cards/templates/popupKitPaint.ts`, the stage in
`popupScene.tsx` (`KitStage`). A kit that fails validation is ignored and the
card opens in its stock design, so a kit can never break a card.

## 1. Where a kit lives (two ways)

| | `events.config.popupKit` | Art | Needs a deploy |
|---|---|---|---|
| Shipped | `"<id>"` | `public/popup-kits/<id>/` + `kit.json`, committed | yes (a normal site deploy) |
| Inline | the kit object itself (max 16 KB) | public `assets` bucket | **no** |

Inline is the fast path from a Claude session with the Beamwall connector:

1. `upload_asset {file_name:"sky.webp", folder:"<slug>", source_url|base64}` for each piece (returns its public URL).
2. `update_event {slug, config_patch:{popupKit:{ v:1, id:"<slug>", cover:{…}, layers:[…], … }}}`.

Without the connector: `update events set config = jsonb_set(config, '{popupKit}', '"<id>"') where slug = '<slug>';`

`card-view` passes the value to the card page untouched; the page validates it.
Preview a shipped kit on any pop-up card, before anything is attached:
`/c/<publicId>?template=popup&kit=<id>`.

## 2. The stage (world units)

The card lies on a table. The **floor page** is flat; the **wall page** hinges
up on the back edge. Signature panels sit on the wall either side of the stage.

- Stage: **1.1 wide**, **1.4 deep** (wall to front edge), wall **1.4 tall**.
- Every layer is hinged to the floor `d` in front of the wall and stands
  parallel to it, `w` wide and `h` tall, centred at `x` (0 = middle).
- `w / h` **must equal the image's width / height** (a test fails at 2% off).
- The camera looks slightly down (about 14 degrees). A piece in front hides
  what is behind it below roughly `its h - 0.25 x (distance between them)`.
  Keep front pieces low and wide, tall pieces at the back.
- Up to 10 layers. Each is a texture on a phone: longest side 1400 px is plenty.

A composition that works (Ash's):

| d | Piece | w x h | Notes |
|---|---|---|---|
| 0.10 | Backdrop painting (sky) | 1.0 x 1.25 | `arch: true` rounds the top and foils the edge |
| 0.26 | Frame (trees left and right, open middle) | 1.1 x 1.08 | `tabs: true` |
| 0.46 | Structure with a sign (gantry, arch, marquee) | 1.08 x 0.80 | `tabs: true`, lettering on the sign |
| 0.54 | Low filler (flower bed) | 1.08 x 0.22 | hides the feet of what is behind |
| 0.60 | The celebrant (photo cut-out, sticker border) | 0.215 x 0.50 | centre |
| 0.78 / 0.80 | Character and prop cut-outs | about 0.35 wide | `x` left and right, `sway` 0.02 to 0.03 |
| 1.18 | Title ribbon | 0.94 x 0.20 | `{title}` lettering |

Plus `box` (a box fold between `d0` and `d1`: a labelled podium, or a wrapped
present when `label` is empty), `ornaments` (foil stars or small images on
threads, tied `ornamentTop` of the way up layer `ornamentLayer`), `paper`
(stationery for the signature panels: keep it pale so ink reads), `floor`
(the stage floor, seen from above, top edge at the wall), `wall`, and `cover`
(a panorama about 2.2 : 1 across the whole closed card; a phone shows its
middle 56%, so keep the lettering there).

## 3. Art

Painted by us, in the event's own look (match the event's theme pack). Generate
with Higgsfield `gpt_image_2_6`, the event's hero art as the style reference:

- Rectangular pieces (cover, backdrop, floor, paper): ask for the full bleed.
- Cut-outs: ask for "die-cut paper craft piece, thick cream border" and end
  the prompt with the chroma rule used for Frames: *"on a SOLID FLAT PURE
  CHROMA GREEN background (#00FF00), no gradients, no shadows on the green;
  nothing in the artwork is green"*. Say foliage is purple, teal or gold, never
  green, or the keyer eats it.
- Signs, ribbons and plaques: ask for them **blank**. Lettering is set by the
  app in foil or ink, so wording can change without new art.
- The celebrant: `remove_background` on a photo the event already uses, then a
  sticker border (below). Follow the event's notes on naming and likeness.
- No real brands' logos. No green.

Prepare each piece:

```bash
python3 scripts/popup-kit/prep.py gen/pines.png  public/popup-kits/<id>/pines.webp --key --trim --max 1400
python3 scripts/popup-kit/prep.py gen/gantry.png public/popup-kits/<id>/gantry.webp --trim --max 1400     # already transparent
python3 scripts/popup-kit/prep.py gen/cover.png  public/popup-kits/<id>/cover.webp --max 2048 --quality 86
python3 scripts/popup-kit/prep.py cut/ash.png    public/popup-kits/<id>/ash.webp --trim --max 900 --sticker 12
```

It prints each result's `ratio` (width / height): set the layer's `w` and `h`
to that ratio. A whole kit should stay near 2 MB.

## 4. Lettering

`texts` on the cover, any layer, and each floor sheet (`floorTexts.left` /
`.right`). Positions are fractions of that piece (`x` 0 left to 1 right, `y` 0
top to 1 bottom, at the text's centre); `size` is the type size as a fraction
of the piece's height; `maxW` shrinks a long line to fit.

```json
{ "t": "{title}", "x": 0.5, "y": 0.47, "size": 0.3, "font": "display", "italic": true, "weight": 700, "color": "#35195F", "maxW": 0.5 }
{ "t": "HYROX QUEEN", "x": 0.515, "y": 0.229, "size": 0.088, "font": "display", "weight": 700, "foil": true, "tracking": 0.14, "maxW": 0.46 }
```

- `{title}` is the card's title, `{name}` who it is for: one kit letters every
  card of its event.
- `font`: `display` / `script` (the kit's `fonts`, loaded from `fonts.href`,
  which must be a stylesheet under `/fonts/`; `/fonts/theme-packs.css` carries
  the theme-pack faces) or `text` (the card's own).
- `foil: true` = metal in the kit's accent. Use it for display lettering; a
  hairline script is too thin for small foil, set that in ink (`color`).
- To place lettering on a painted sign, measure the sign in the image (its
  centre and width as fractions) rather than guessing.

## 5. Check it

1. `npx vitest run src/lib/popupKit.test.ts` (validates every shipped kit:
   files exist, proportions, size cap).
2. Open `/c/<publicId>?template=popup&kit=<id>` on a phone-sized and a wide
   window. Look at: the closed cover (lettering inside the middle), the fold
   (nothing pokes through the cover), the open stage (nothing important hidden
   behind a front piece, lettering sits on its sign), a signature panel.
3. Attach it (section 1) and open a real card of the event.

At merge of the change that added kits: deploy `card-view` (after migration
063) and `beamwall-mcp` (it must know the `popupKit` config key).
