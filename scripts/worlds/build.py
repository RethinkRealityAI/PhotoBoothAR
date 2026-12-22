#!/usr/bin/env python3
"""
Scenes tab places: Poly Haven panoramas (CC0) to public/worlds/<id>.webp
(4096x2048) plus the round tile pictures in public/worlds/thumbs/<id>.webp.

  python3 scripts/worlds/build.py <folder with the 8k tonemapped JPGs> [id ...]

The JPGs come from
  https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/<source>.jpg
`heading` must match src/lib/scenes/sceneSpec.ts (sceneSpec.test.ts checks the files exist).
"""
import os
import sys

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'worlds')
MAX_BYTES = 1_350_000
# id, Poly Haven source, heading (0..1 across the picture)
WORLDS = [
    ('sunset', 'the_sky_is_on_fire', .63),
    ('city', 'shanghai_bund', .63),
    ('beach', 'secluded_beach', .5),
    ('snow-village', 'blaubeuren_church_square', .5),
    ('ballroom', 'ballroom', .47),
    ('milky-way', 'rogland_clear_night', .47),
    ('waterfall', 'blue_grotto', .36),
    ('arena', 'circus_arena', .51),
    ('golden-sea', 'venice_sunset', .58),
    ('snow-forest', 'snowy_forest_path_01', .41),
]


def night(a):
    """A long exposure reads as grey haze: put the night back, keep the stars."""
    a = np.clip((a - .06) * 1.12, 0, 1) ** 1.45 * 1.25
    return a * np.array([.90, .97, 1.18], dtype=np.float32)


def stage(a):
    """The arena's lights are blown out: deeper, richer."""
    luma = a.mean(2, keepdims=True)
    return np.clip(luma + (a - luma) * 1.25, 0, 1) ** 1.7 * .98


GRADES = {'milky-way': night, 'arena': stage}


def view(a, u, pitch, vfov, size):
    """A straight look into the panorama (for the tiles)."""
    H, W = a.shape[:2]
    f = (size / 2) / np.tan(np.radians(vfov) / 2)
    x, y = np.meshgrid(np.arange(size) - size / 2 + .5, size / 2 - np.arange(size) - .5)
    p = np.radians(pitch)
    y2, z2 = y * np.cos(p) + f * np.sin(p), f * np.cos(p) - y * np.sin(p)
    lon, lat = np.arctan2(x, z2), np.arctan2(y2, np.hypot(x, z2))
    px = ((u + lon / 2 / np.pi) % 1 * W).astype(int) % W
    py = np.clip(((.5 - lat / np.pi) * H).astype(int), 0, H - 1)
    return a[py, px]


def main():
    src, only = sys.argv[1], set(sys.argv[2:])
    os.makedirs(os.path.join(OUT, 'thumbs'), exist_ok=True)
    for wid, name, heading in WORLDS:
        if only and wid not in only:
            continue
        im = Image.open(os.path.join(src, f'{name}.jpg'))
        im.draft('RGB', (4096, 2048))
        im = im.convert('RGB').resize((4096, 2048), Image.LANCZOS)
        if wid in GRADES:
            a = GRADES[wid](np.asarray(im, dtype=np.float32) / 255)
            im = Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255))
        out, q = os.path.join(OUT, f'{wid}.webp'), 76
        while True:
            im.save(out, quality=q, method=4)
            if os.path.getsize(out) < MAX_BYTES or q <= 44:
                break
            q -= 8
        tile = Image.fromarray(view(np.asarray(im), heading, 5, 46, 384)).resize((192, 192), Image.LANCZOS)
        tile.save(os.path.join(OUT, 'thumbs', f'{wid}.webp'), quality=82)
        print(wid, q, os.path.getsize(out) // 1024, 'KB')


main()
