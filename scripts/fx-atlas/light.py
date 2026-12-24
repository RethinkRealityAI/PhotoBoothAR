"""public/fx/light.webp: everything that is light or air rather than an object.
Rows of 8 cells of 128 px:
  0-1 fire puffs (16, additive, neutral: the booth colours them by age)
  2   soft snow clumps x4, ice crystals x4
  3   glint, bokeh disc, soft glow, glitter fleck x3, smoke x2
plus public/fx/bubble.webp, one 256 px soap bubble with thin-film colours."""
import os
import numpy as np
from PIL import Image, ImageFilter, ImageDraw

C = 128
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/fx')
rng = np.random.default_rng(7)
yy, xx = np.mgrid[0:C, 0:C].astype(np.float32)
u, v = (xx + .5) / C * 2 - 1, (yy + .5) / C * 2 - 1
R = np.hypot(u, v)


def noise(n, scale, seed):
    g = np.random.default_rng(seed)
    out = np.zeros((n, n), np.float32)
    amp, tot = 1., 0.
    for o in range(5):
        k = max(2, int(scale * 2 ** o))
        im = Image.fromarray((g.random((k, k)) * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
        out += amp * np.asarray(im, np.float32) / 255
        tot += amp
        amp *= .55
    return out / tot


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cell(rgb, a):
    out = np.zeros((C, C, 4), np.uint8)
    out[..., :3] = np.clip(rgb * 255, 0, 255)
    out[..., 3] = np.clip(a * 255, 0, 255)
    return out


sheet = np.zeros((C * 4, C * 8, 4), np.uint8)


def put(i, im):
    r, c = divmod(i, 8)
    sheet[r * C:(r + 1) * C, c * C:(c + 1) * C] = im


# Fire: ridged, domain-warped noise eaten away from the edge, so a puff has tongues.
big = noise(512, 5, 1)
for i in range(16):
    ox, oy = rng.integers(0, 380, 2)
    n1 = big[oy:oy + C, ox:ox + C]
    warp = (n1 - .5) * 90
    n2 = noise(256, 4, 40 + i)
    sx = np.clip(xx + 64 + warp, 0, 255).astype(int)
    sy = np.clip(yy + 64 + np.roll(warp, 17, 0), 0, 255).astype(int)
    n = n2[sy, sx]
    ridge = 1 - np.abs(n - .5) * 5.5
    body = smooth(.95, .15, R + (n - .5) * 1.5)
    a = np.clip(body * (.35 + .9 * np.clip(ridge, 0, 1)), 0, 1) * smooth(1, .72, R)
    put(i, cell(np.ones((C, C, 3)), a ** 1.25))

# Snow: real flakes at arm's length are ragged soft clumps, not six-pointed icons.
for i in range(4):
    a = np.zeros((C, C), np.float32)
    for _ in range(16):
        r0 = rng.random() * .42
        t = rng.random() * 6.283
        s = .09 + rng.random() * .15
        a = np.maximum(a, np.exp(-(((u - np.cos(t) * r0) ** 2 + (v - np.sin(t) * r0) ** 2) / s ** 2)) * (.6 + rng.random() * .4))
    a *= .75 + .5 * (noise(C, 12, 90 + i) - .5)
    sh = .9 + .1 * (1 - v)
    put(16 + i, cell(np.stack([sh * .97, sh * .985, sh], -1), np.clip(a * 1.25, 0, 1)))

# Ice crystals: refractive arms with bright rims, for the few flakes near the lens.
for i in range(4):
    S = 4
    im = Image.new('L', (C * S, C * S), 0)
    d = ImageDraw.Draw(im)
    g = np.random.default_rng(200 + i)
    tw = [(g.uniform(.2, .8), g.uniform(.1, .3)) for _ in range(5)]
    for k in range(6):
        a = k * np.pi / 3
        ca, sa = np.cos(a), np.sin(a)
        P = lambda r, o=0.: ((ca * r - sa * o + 1) * C * S / 2, (sa * r + ca * o + 1) * C * S / 2)
        d.line([P(0), P(.9)], fill=255, width=S * 5)
        for r, l in tw:
            l *= 1.05 - r * .5
            for s in (1, -1):
                d.line([P(r), P(r + l * .62, s * l)], fill=235, width=S * 3)
        d.polygon([P(.24, -.1), P(.34), P(.24, .1), P(.1)], fill=120)
    full = np.asarray(im.resize((C, C), Image.LANCZOS), np.float32) / 255
    soft = np.asarray(im.filter(ImageFilter.GaussianBlur(S * 3)).resize((C, C), Image.LANCZOS), np.float32) / 255
    gy, gx = np.gradient(soft)
    light = np.clip(.78 - gx * 6 - gy * 8, .45, 1.3)
    put(20 + i, cell(np.stack([light * .9, light * .97, light * 1.04], -1), np.clip(full * .92 + soft * .28, 0, 1)))

# A lens glint: tight core, halo, and hair-thin uneven rays that die off fast.
ang = np.arctan2(v, u)
ray = np.zeros_like(R)
for a0, ln, w in [(.35, .95, .012), (.35 + np.pi / 2, .6, .011), (.35 + np.pi / 4, .34, .01), (.35 - np.pi / 4, .4, .01), (1.25, .28, .009)]:
    along = u * np.cos(a0) + v * np.sin(a0)
    off = -u * np.sin(a0) + v * np.cos(a0)
    ray += np.exp(-(off / (w * (1.15 - np.minimum(1, abs(along) / ln) * .8))) ** 2) * np.clip(1 - abs(along) / ln, 0, 1) ** 2.2
gl = np.exp(-(R / .055) ** 2) + .38 * np.exp(-(R / .17) ** 2) + .1 * np.exp(-(R / .42) ** 2) + ray * .85
put(24, cell(np.ones((C, C, 3)), np.clip(gl, 0, 1) * smooth(1, .85, R)))
# Bokeh: a flat disc, brighter at the rim, with a faint onion ring.
disc = smooth(.9, .84, R) * (.46 + .4 * smooth(.62, .86, R) + .008 * np.sin(R * 40))
put(25, cell(np.ones((C, C, 3)), disc))
put(26, cell(np.ones((C, C, 3)), np.clip(np.exp(-(R / .36) ** 2) - np.exp(-(1 / .36) ** 2), 0, 1)))
# Glitter: a hexagonal flake seen at three tilts (matte, half lit, blazing).
for i, (sq, lo, hi) in enumerate([(1., .45, .7), (.62, .6, 1.), (.85, .95, 1.1)]):
    hu, hv = u / .5, v / (.5 * sq)
    h = np.maximum(abs(hu) * .866 + abs(hv) * .5, abs(hv))
    put(27 + i, cell(np.repeat((lo + (hi - lo) * (.5 - .5 * (hu + hv) * .7))[..., None], 3, 2), smooth(1.03, .95, h)))
for i in range(2):
    n = noise(C, 3, 300 + i)
    put(30 + i, cell(np.ones((C, C, 3)), np.clip(smooth(.95, 0, R + (n - .5) * 1.1) * .8, 0, 1)))
Image.fromarray(sheet, 'RGBA').save(os.path.join(OUT, 'light.webp'), quality=82, alpha_quality=88, method=6)

# Soap bubble: thin-film interference by thickness and angle, Fresnel rim, window reflections.
N = 256
y, x = np.mgrid[0:N, 0:N].astype(np.float32)
u, v = (x + .5) / N * 2 - 1, (y + .5) / N * 2 - 1
u, v = u / .96, v / .96
R = np.hypot(u, v)
z = np.sqrt(np.clip(1 - R ** 2, 0, 1))
fres = .035 + .965 * (1 - z) ** 3.2
thick = 330 + 260 * (v * .5 + .5) + 190 * (noise(N, 3, 11) - .5) + 60 * np.sin(u * 3 + v * 4)
cosr = np.sqrt(1 - (1 - z ** 2) / 1.33 ** 2)
rgb = np.stack([np.sin(2 * np.pi * 1.33 * thick * cosr / w) ** 2 for w in (640., 535., 450.)], -1)
win = np.zeros_like(R)
for cx, cy, w, h, k in [(-.42, -.5, .17, .2, .95), (.46, .52, .11, .12, .4)]:
    e = np.maximum(abs((u - cx) + (v - cy) * .35) / w, abs((v - cy) - (u - cx) * .3) / h)
    win = np.maximum(win, smooth(1.06, .9, e) * k * (1 - .8 * (abs((u - cx) + (v - cy) * .35) < .012)))
al = np.clip(fres * 1.05 + .05 + win, 0, 1) * smooth(1, .975, R)
col = rgb * .85 + .3 + win[..., None]
im = np.zeros((N, N, 4), np.uint8)
im[..., :3] = np.clip(col, 0, 1) * 255
im[..., 3] = al * 255
Image.fromarray(im, 'RGBA').save(os.path.join(OUT, 'bubble.webp'), quality=88, method=6)
