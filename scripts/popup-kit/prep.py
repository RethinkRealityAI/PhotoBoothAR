#!/usr/bin/env python3
"""
Prepare one piece of pop-up kit art (docs/POPUP-KITS.md).

  python3 scripts/popup-kit/prep.py <src> <dst.webp> [--key] [--trim]
      [--max 1400] [--sticker 14] [--sticker-colour '#FFF6E6'] [--quality 84]

  --key      knock out a flat chroma-green background (the model's ACTUAL
             green is measured, never assumed to be #00FF00) and remove spill
  --trim     crop to the painted pixels (transparent margins removed)
  --max      longest side of the result, in pixels
  --sticker  add a die-cut paper border this many pixels wide (at the output
             size) round the cut-out, like a sticker on card stock

Prints the output size and its width / height ratio: a kit layer's `w` / `h`
must have that same ratio or the piece is stretched.

Needs Pillow and numpy.
"""
import argparse
import numpy as np
from PIL import Image, ImageFilter


def key_green(im: Image.Image) -> Image.Image:
    a = np.asarray(im.convert('RGB')).astype(np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    gx = g - np.maximum(r, b)  # how far green leads the other two channels
    strong = gx > 0.35
    if strong.mean() < 0.01:
        raise SystemExit('--key: no flat green found (under 1% of the picture)')
    alpha = 1 - np.clip((gx - 0.10) / (0.28 - 0.10), 0, 1)
    g2 = np.where(gx > 0, np.maximum(r, b), g)  # despill
    out = Image.fromarray((np.dstack([r, g2, b, alpha]) * 255).round().astype(np.uint8), 'RGBA')
    out.putalpha(out.getchannel('A').filter(ImageFilter.GaussianBlur(0.6)))
    return out


def trim(im: Image.Image, pad: int = 2) -> Image.Image:
    box = im.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox()
    if box is None:
        raise SystemExit('--trim: the picture is fully transparent')
    l, t, r, b = box
    return im.crop((max(0, l - pad), max(0, t - pad), min(im.width, r + pad), min(im.height, b + pad)))


def sticker(im: Image.Image, px: int, colour: str) -> Image.Image:
    """A round-cornered paper border: the cut-out's alpha grown by `px`."""
    grown = Image.new('RGBA', (im.width + px * 4, im.height + px * 4), (0, 0, 0, 0))
    grown.paste(im, (px * 2, px * 2))
    a = grown.getchannel('A')
    # Blur then threshold = a round dilation (a square MaxFilter leaves corners).
    wide = a.filter(ImageFilter.GaussianBlur(px * 0.75)).point(lambda v: 255 if v > 18 else 0)
    wide = wide.filter(ImageFilter.GaussianBlur(1.0))
    rgb = tuple(int(colour[i:i + 2], 16) for i in (1, 3, 5))
    card = Image.new('RGBA', grown.size, rgb + (0,))
    card.putalpha(wide)
    return Image.alpha_composite(card, grown)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('src')
    p.add_argument('dst')
    p.add_argument('--key', action='store_true')
    p.add_argument('--trim', action='store_true')
    p.add_argument('--max', type=int, default=1400)
    p.add_argument('--sticker', type=int, default=0)
    p.add_argument('--sticker-colour', default='#FFF6E6')
    p.add_argument('--quality', type=int, default=84)
    args = p.parse_args()

    im = Image.open(args.src)
    im = key_green(im) if args.key else im.convert('RGBA' if 'A' in im.getbands() else 'RGB')
    if args.trim and im.mode == 'RGBA':
        im = trim(im)
    scale = min(1.0, args.max / max(im.size))
    if scale < 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    if args.sticker > 0 and im.mode == 'RGBA':
        im = trim(sticker(im, args.sticker, args.sticker_colour), pad=1)
    im.save(args.dst, 'WEBP', quality=args.quality, method=6)
    import os
    print(f'{args.dst}: {im.width}x{im.height} {im.mode} ratio {im.width / im.height:.4f} {os.path.getsize(args.dst) // 1024} KB')


if __name__ == '__main__':
    main()
