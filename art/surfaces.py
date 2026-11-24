# Detail and normal maps for the three paint patterns, shared by hideable surfaces and Blendling skins
# (same maps on both sides keeps camouflage fair).
#   plain   -> plaster: soft trowel marks
#   stripes -> planks: grain along the stripes, grooves at the stripe edges
#   dots    -> knit: fine weave with slightly raised dots
# Geometry matches the game's paint canvas (512 px, stripes every 128 px, 56 px wide; dots every 128 px).
# Run: blender -b --python art/surfaces.py -- <out_dir>
import sys

import bpy
import numpy as np

OUT = sys.argv[sys.argv.index("--") + 1]
N = 512


def value_noise(cells, seed, nx=N, ny=N):
    r = np.random.default_rng(seed).random((cells, cells))
    def axis(n):
        x = np.linspace(0, cells, n, endpoint=False)
        i0 = np.floor(x).astype(int)
        f = x - i0
        return i0, (i0 + 1) % cells, f * f * (3 - 2 * f)
    iy0, iy1, fy = axis(ny)
    ix0, ix1, fx = axis(nx)
    a, b, c, d = r[np.ix_(iy0, ix0)], r[np.ix_(iy0, ix1)], r[np.ix_(iy1, ix0)], r[np.ix_(iy1, ix1)]
    fx, fy = fx[None, :], fy[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(base, octaves, seed):
    out, amp, tot = np.zeros((N, N)), 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(base * 2**o, seed + o)
        tot += amp
        amp *= 0.5
    return out / tot


yy, xx = np.mgrid[0:N, 0:N]

# plaster
h_plain = fbm(6, 6, 1)
d_plain = 0.9 + 0.1 * h_plain

# planks: grain stretched along y, grooves at stripe edges (x % 128 == 0 and == 56)
grain = value_noise(4, 2, nx=N, ny=N) * 0.5 + value_noise(8, 3, nx=N, ny=N) * 0.5
streak = np.repeat(value_noise(64, 5)[:1, :], N, 0)  # smooth lengthwise grain
dx = np.minimum(np.abs((xx % 128) - 0), np.abs((xx % 128) - 128))
dx = np.minimum(dx, np.abs((xx % 128) - 56))
groove = np.clip(1 - dx / 3.0, 0, 1)
h_stripes = 0.6 * streak + 0.4 * grain - 0.8 * groove
d_stripes = np.clip(0.86 + 0.1 * streak + 0.06 * grain - 0.35 * groove, 0, 1)

# knit: weave + raised dots (dot centres every 128 px, odd rows shifted 32 px, radius 28 px)
weave = (np.sin(xx / N * 2 * np.pi * 64) * np.sin(yy / N * 2 * np.pi * 64) + 1) / 2
dots = np.zeros((N, N))
for cy in range(64, N + 128, 128):
    for cx in range(64, N + 128, 128):
        ox = cx + ((cy // 128) % 2) * 32
        for sx in (-N, 0, N):
            for sy in (-N, 0, N):
                r = np.hypot(xx - (ox + sx), yy - (cy + sy))
                dots = np.maximum(dots, np.clip(1 - r / 28, 0, 1) ** 0.5)
h_dots = 0.35 * weave + 0.65 * dots
d_dots = 0.82 + 0.12 * weave + 0.06 * dots


def normal_from_height(h, strength):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-gx, gy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def save(name, rgb):
    img = bpy.data.images.new(name, N, N)
    if rgb.ndim == 2:
        rgb = np.stack([rgb] * 3, -1)
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((N, N, 1))], -1)[::-1]
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.filepath_raw = f"{OUT}/{name}.png"
    img.file_format = "PNG"
    img.save()


for name, d, h, s in (("plain", d_plain, h_plain, 6.0), ("stripes", d_stripes, h_stripes, 4.0), ("dots", d_dots, h_dots, 8.0)):
    save(f"detail-{name}", d)
    save(f"normal-{name}", normal_from_height(h, s))
print("SURFACES written to", OUT)
