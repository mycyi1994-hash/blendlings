# Builds every static asset of the Atelier in Blender and exports web/public/models/room.glb:
#   - furniture ("prop_*", blocks paint shots) built inside the exact volumes in art/room.json,
#   - the shell and decoration ("decor_*", never blocks shots): upper walls, ceiling, beams, mouldings, window with
#     an outdoor view, curtains, door, shelves with books and plants, a gallery of paintings, a clock, a pegboard of
#     tools, a cork board of sketches, pendant lamps, hanging planters and string lights,
#   - tileable textures generated with numpy and embedded in the GLB.
# Hideable surfaces are drawn by the game, so nothing here may cover a patch face.
# Run: blender -b --python art/room_assets.py -- art/room.json art/build/backdrop.png web/public/models/room.glb
import json
import math
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
ROOM = json.load(open(argv[0]))
BACKDROP = argv[1]
OUT = argv[2]
rnd = random.Random(42)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
P = ROOM["props"]
W, H, D = ROOM["room"]["w"], ROOM["room"]["h"], ROOM["room"]["d"]


def b(v):
    """three.js (x, y up, z) -> Blender (x, -z, y up)."""
    return Vector((v[0], -v[2], v[1]))


def bs(size):
    return Vector((size[0], size[2], size[1]))


def hsl(h, s, l):
    import colorsys

    return np.array(colorsys.hls_to_rgb(h / 360, l, s))


# ================================================================ textures (numpy, deterministic)
N = 512


def value_noise(cells, seed, n=N):
    r = np.random.default_rng(seed).random((cells, cells))
    x = np.linspace(0, cells, n, endpoint=False)
    i0 = np.floor(x).astype(int)
    f = x - i0
    f = f * f * (3 - 2 * f)
    i1 = (i0 + 1) % cells
    a, b_, c, d = r[np.ix_(i0, i0)], r[np.ix_(i0, i1)], r[np.ix_(i1, i0)], r[np.ix_(i1, i1)]
    fx, fy = f[None, :], f[:, None]
    return (a * (1 - fx) + b_ * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(base, octaves, seed, n=N):
    out = np.zeros((n, n))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(base * 2**o, seed + o, n)
        tot += amp
        amp *= 0.5
    return out / tot


def colorize(t, stops):
    t = np.clip(t, 0, 1)
    pos = np.array([p for p, _ in stops])
    cols = np.array([c for _, c in stops], dtype=float)
    return np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], -1)


def to_image(name, rgb):
    n = rgb.shape[0]
    img = bpy.data.images.new(name, n, n)
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((n, n, 1))], -1)[::-1]
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.update()
    img.pack()
    return img


def shade(rgb, k):
    return tuple(min(1.0, c * k) for c in rgb)


def wood_tex(light, dark, seed):
    y = np.linspace(0, 1, N, endpoint=False)[:, None]
    warp = fbm(4, 4, seed) * 0.35
    rings = (np.sin((y * 9 + warp) * 2 * np.pi) + 1) / 2
    t = rings * 0.65 + fbm(32, 3, seed + 10) * 0.35
    return colorize(t, [(0.0, dark), (0.55, light), (1.0, shade(light, 0.85))])


def fabric_tex(base, seed, weave=96):
    x = np.linspace(0, 1, N, endpoint=False)
    w = ((np.sin(x[None, :] * 2 * np.pi * weave) * np.sin(x[:, None] * 2 * np.pi * weave)) + 1) / 2
    t = w * 0.35 + fbm(16, 3, seed) * 0.65
    return colorize(t, [(0.0, shade(base, 0.72)), (1.0, shade(base, 1.3))])


def velvet_tex(base, seed):
    t = fbm(6, 5, seed)
    return colorize(t, [(0.0, shade(base, 0.65)), (0.5, base), (1.0, shade(base, 1.45))])


def plaster_tex(base, seed):
    t = fbm(8, 6, seed) * 0.7 + np.random.default_rng(seed).random((N, N)) * 0.3
    return colorize(t, [(0.0, shade(base, 0.93)), (1.0, shade(base, 1.05))])


def lacquer_tex(base, seed):
    t = fbm(3, 3, seed)
    return colorize(t, [(0.0, shade(base, 0.9)), (1.0, shade(base, 1.08))])


def knit_tex(base, seed):
    x = np.linspace(0, 1, N, endpoint=False)
    xx, yy = np.meshgrid(x, x)
    cols = (xx * 24) % 1
    rows = (yy * 32 + np.abs(cols - 0.5)) % 1
    stitch = np.sin(rows * np.pi) ** 0.6 * (1 - 0.6 * np.abs(cols - 0.5))
    t = stitch * 0.8 + fbm(16, 2, seed) * 0.2
    return colorize(t, [(0.0, shade(base, 0.55)), (1.0, shade(base, 1.25))])


def ceramic_tex(base, seed):
    t = fbm(4, 4, seed)
    rgb = colorize(t, [(0.0, shade(base, 0.85)), (1.0, shade(base, 1.15))])
    r = np.random.default_rng(seed).random((N, N))
    rgb[r > 0.996] *= 0.55
    return rgb


def metal_tex(base, seed):
    brushed = np.repeat(np.random.default_rng(seed).random((N, 1)), N, 1)
    t = brushed * 0.5 + fbm(8, 2, seed) * 0.5
    return colorize(t, [(0.0, shade(base, 0.78)), (1.0, base)])


def foliage_tex(seed):
    t = fbm(24, 4, seed)
    t = (t - t.min()) / (t.max() - t.min())
    return colorize(t, [(0.0, (0.04, 0.14, 0.04)), (0.45, (0.12, 0.34, 0.11)), (0.8, (0.24, 0.5, 0.18)), (1.0, (0.4, 0.62, 0.25))])


def leaf_tex(seed):
    n = 256
    x = np.linspace(0, 1, n)
    s, t = np.meshgrid(x, x)  # s along the leaf, t across
    across = np.abs(t - 0.5) * 2
    vein = np.exp(-((t - 0.5) ** 2) / 0.0004)
    side = np.exp(-(((across - (s * 0.9 - 0.1) % 0.18 * 5.5) % 1) ** 2) / 0.002) * 0.25
    base = 0.45 + 0.3 * (1 - across) + fbm(8, 3, seed, n) * 0.15
    rgb = colorize(base, [(0.0, (0.05, 0.2, 0.05)), (1.0, (0.22, 0.52, 0.16))])
    rgb += (vein + side)[..., None] * np.array([0.25, 0.3, 0.12])
    return rgb


def terracotta_tex(seed):
    return colorize(fbm(12, 5, seed), [(0.0, (0.4, 0.16, 0.07)), (1.0, (0.66, 0.31, 0.15))])


def cork_tex(seed):
    rgb = colorize(fbm(48, 3, seed), [(0.0, (0.45, 0.3, 0.16)), (1.0, (0.7, 0.52, 0.3))])
    r = np.random.default_rng(seed).random((N, N))
    rgb[r > 0.985] *= 0.6
    return rgb


def pegboard_tex(seed):
    rgb = np.ones((N, N, 3)) * np.array([0.82, 0.74, 0.6])
    yy, xx = np.mgrid[0:N, 0:N]
    holes = ((xx % 32 - 16) ** 2 + (yy % 32 - 16) ** 2) < 16
    rgb[holes] = (0.25, 0.2, 0.14)
    return rgb * (0.92 + 0.08 * fbm(8, 2, seed)[..., None])


def paper_tex(seed, kind):
    n = 256
    rgb = np.ones((n, n, 3)) * np.array([0.96, 0.94, 0.88])
    r = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n]
    if kind == 0:  # a sketched chameleon-ish swirl
        for k in range(5):
            cx, cy, rad = r.uniform(70, 190), r.uniform(70, 190), r.uniform(20, 70)
            ring = np.abs(np.hypot(xx - cx, yy - cy) - rad) < 1.4
            rgb[ring] = (0.25, 0.25, 0.3)
    elif kind == 1:  # colour swatches
        for k in range(9):
            x0, y0 = 20 + (k % 3) * 75, 20 + (k // 3) * 75
            rgb[y0 : y0 + 60, x0 : x0 + 60] = hsl(r.uniform(0, 360), 0.55, r.uniform(0.35, 0.75))
    else:  # ruled notes with scribbles
        rgb[(yy % 20) == 0] = (0.6, 0.75, 0.9)
        for k in range(10):
            y = 24 + k * 20
            x1 = int(r.uniform(120, 230))
            rgb[y - 4 : y - 2, 20:x1] = (0.2, 0.2, 0.35)
    return rgb


def clock_tex():
    n = 256
    rgb = np.ones((n, n, 3)) * np.array([0.97, 0.94, 0.86])
    yy, xx = np.mgrid[0:n, 0:n]
    rr = np.hypot(xx - n / 2, yy - n / 2)
    ang = np.arctan2(yy - n / 2, xx - n / 2)
    ticks = (rr > 100) & (rr < 116) & (np.abs(((ang / (2 * np.pi) * 12) % 1) - 0.5) > 0.47)
    rgb[ticks] = (0.12, 0.12, 0.14)
    for a, L, w in ((-np.pi / 2 + 0.6, 70, 4), (-np.pi / 2 - 2.0, 100, 2.5)):  # hour and minute hands
        d = np.abs(-(xx - n / 2) * np.sin(a) + (yy - n / 2) * np.cos(a))
        along = (xx - n / 2) * np.cos(a) + (yy - n / 2) * np.sin(a)
        rgb[(d < w) & (along > -10) & (along < L)] = (0.12, 0.12, 0.14)
    rgb[rr < 6] = (0.85, 0.2, 0.2)
    return rgb


def art_tex(seed):
    """Six original abstract paintings for the gallery wall."""
    n = 512
    r = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n] / n
    style = seed % 6
    base_h = r.uniform(0, 360)
    rgb = np.ones((n, n, 3)) * hsl(base_h, 0.35, 0.85)
    if style == 0:  # concentric rings
        cx, cy = r.uniform(0.3, 0.7, 2)
        d = np.hypot(xx - cx, yy - cy)
        for k in range(7):
            rgb[(d > k * 0.07) & (d < k * 0.07 + 0.05)] = hsl(base_h + k * 40, 0.6, 0.55)
    elif style == 1:  # colour blocks
        for k in range(8):
            x0, y0 = r.uniform(0, 0.8, 2)
            w, h = r.uniform(0.15, 0.45, 2)
            rgb[(xx > x0) & (xx < x0 + w) & (yy > y0) & (yy < y0 + h)] = hsl(base_h + r.uniform(-90, 90), 0.6, r.uniform(0.4, 0.7))
    elif style == 2:  # sunset bands with a sun
        for k in range(6):
            rgb[(yy > k / 6)] = hsl(20 + k * 12, 0.7, 0.75 - k * 0.07)
        rgb[np.hypot(xx - 0.5, yy - 0.55) < 0.16] = (1.0, 0.85, 0.5)
    elif style == 3:  # waves
        for k in range(10):
            wave = 0.1 * k + 0.04 * np.sin(xx * 12 + k)
            rgb[(yy > wave) & (yy < wave + 0.05)] = hsl(base_h + k * 18, 0.55, 0.5)
    elif style == 4:  # scattered dots
        for k in range(60):
            cx, cy = r.random(2)
            rgb[np.hypot(xx - cx, yy - cy) < r.uniform(0.02, 0.07)] = hsl(base_h + r.uniform(-60, 60), 0.6, r.uniform(0.4, 0.7))
    else:  # a quiet green chameleon on a branch
        rgb[:] = hsl(110, 0.25, 0.82)
        rgb[(yy > 0.6) & (yy < 0.64)] = (0.4, 0.27, 0.15)
        body = ((xx - 0.48) / 0.2) ** 2 + ((yy - 0.52) / 0.09) ** 2 < 1
        rgb[body] = (0.3, 0.6, 0.3)
        rgb[np.hypot(xx - 0.66, yy - 0.5) < 0.06] = (0.3, 0.6, 0.3)
        rgb[np.hypot(xx - 0.69, yy - 0.48) < 0.02] = (1, 1, 1)
        tail = np.abs(np.hypot(xx - 0.25, yy - 0.6) - 0.06) < 0.015
        rgb[tail & (xx < 0.3)] = (0.3, 0.6, 0.3)
    # canvas texture
    rgb *= (0.94 + 0.06 * fbm(64, 2, seed, n))[..., None]
    return rgb


def book_tex(base, seed):
    n = 128
    rgb = colorize(fbm(16, 3, seed, n), [(0.0, shade(base, 0.8)), (1.0, shade(base, 1.1))])
    for y0 in (14, 22, 104, 112):  # spine bands
        rgb[y0 : y0 + 3] = shade(base, 1.6)
    return rgb


IMG = {}


def tex(name, fn):
    if name not in IMG:
        IMG[name] = to_image(name, fn())
    return IMG[name]


def backdrop_image():
    img = bpy.data.images.load(BACKDROP)
    px = np.array(img.pixels[:]).reshape(img.size[1], img.size[0], 4)
    rows = img.size[1]  # Blender stores rows bottom-up
    crop = px[int(rows * 0.30) : int(rows * 0.88), :, :3]  # treetops, rooftops and sky
    h, w = crop.shape[:2]
    out = bpy.data.images.new("backdrop_view", w, h)
    out.pixels.foreach_set(np.concatenate([crop, np.ones((h, w, 1))], -1).astype(np.float32).ravel())
    out.update()
    out.pack()
    return out


# ================================================================ materials

MATS = {}


def material(name, image=None, rough=0.7, metal=0.0, color=(0.8, 0.8, 0.8), emit=0.0, emit_image=None):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    p.inputs["Base Color"].default_value = (*color, 1)
    if image is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image
        nt.links.new(t.outputs[0], p.inputs["Base Color"])
    if emit_image is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = emit_image
        nt.links.new(t.outputs[0], p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value = emit
        p.inputs["Base Color"].default_value = (0, 0, 0, 1)
    elif emit:
        p.inputs["Emission Color"].default_value = (*color, 1)
        p.inputs["Emission Strength"].default_value = emit
    MATS[name] = m
    return m


def upper_rgb(name):
    w = next(x for x in ROOM["upperWalls"] if x["name"] == name)
    return tuple(hsl(*w["hsl"]))


M = {
    "wood_dark": material("WoodDark", tex("wood_dark", lambda: wood_tex((0.38, 0.22, 0.11), (0.18, 0.09, 0.04), 1)), 0.55),
    "wood_light": material("WoodLight", tex("wood_light", lambda: wood_tex((0.72, 0.52, 0.3), (0.45, 0.29, 0.15), 2)), 0.6),
    "wood_honey": material("WoodHoney", tex("wood_honey", lambda: wood_tex((0.85, 0.62, 0.32), (0.55, 0.34, 0.14), 21)), 0.5),
    "fabric_navy": material("FabricNavy", tex("fabric_navy", lambda: fabric_tex((0.16, 0.18, 0.4), 3)), 0.95),
    "fabric_cream": material("FabricCream", tex("fabric_cream", lambda: fabric_tex((0.93, 0.85, 0.66), 4)), 0.9),
    "velvet_teal": material("VelvetTeal", tex("velvet_teal", lambda: velvet_tex((0.15, 0.52, 0.52), 22)), 0.85),
    "velvet_mustard": material("VelvetMustard", tex("velvet_mustard", lambda: velvet_tex((0.75, 0.55, 0.12), 23)), 0.85),
    "knit_green": material("KnitGreen", tex("knit_green", lambda: knit_tex((0.3, 0.68, 0.4), 24)), 0.95),
    "lacquer_plum": material("LacquerPlum", tex("lacquer_plum", lambda: lacquer_tex((0.36, 0.18, 0.55), 25)), 0.3),
    "lacquer_red": material("LacquerRed", tex("lacquer_red", lambda: lacquer_tex((0.62, 0.14, 0.12), 26)), 0.3),
    "lacquer_violet": material("LacquerViolet", tex("lacquer_violet", lambda: lacquer_tex((0.58, 0.2, 0.36), 27)), 0.35),
    "ceramic_blue": material("CeramicBlue", tex("ceramic_blue", lambda: ceramic_tex((0.28, 0.42, 0.78), 28)), 0.25),
    "ceramic_white": material("CeramicWhite", tex("ceramic_white", lambda: ceramic_tex((0.9, 0.88, 0.82), 29)), 0.25),
    "ceramic_ochre": material("CeramicOchre", tex("ceramic_ochre", lambda: ceramic_tex((0.78, 0.55, 0.22), 30)), 0.3),
    "foliage": material("Foliage", tex("foliage", lambda: foliage_tex(5)), 0.75),
    "leaf": material("Leaf", tex("leaf", lambda: leaf_tex(31)), 0.5),
    "metal": material("Metal", tex("metal", lambda: metal_tex((0.72, 0.74, 0.78), 6)), 0.35, 0.9),
    "iron": material("Iron", tex("iron", lambda: metal_tex((0.16, 0.16, 0.17), 7)), 0.45, 0.8),
    "brass": material("Brass", tex("brass", lambda: metal_tex((0.85, 0.65, 0.3), 32)), 0.3, 1.0),
    "terracotta": material("Terracotta", tex("terracotta", lambda: terracotta_tex(8)), 0.9),
    "plaster_blue": material("PlasterBlue", tex("plaster_blue", lambda: plaster_tex(upper_rgb("Blue wall"), 33)), 0.95),
    "plaster_green": material("PlasterGreen", tex("plaster_green", lambda: plaster_tex(upper_rgb("Green wall"), 34)), 0.95),
    "plaster_peach": material("PlasterPeach", tex("plaster_peach", lambda: plaster_tex(upper_rgb("Peach wall"), 35)), 0.95),
    "plaster_cream": material("PlasterCream", tex("plaster_cream", lambda: plaster_tex((0.86, 0.8, 0.7), 36)), 0.95),
    "plaster_white": material("PlasterWhite", tex("plaster_white", lambda: plaster_tex((0.95, 0.93, 0.89), 37)), 0.95),
    "trim": material("Trim", None, 0.45, color=(0.95, 0.93, 0.88)),
    "linen": material("Linen", tex("linen", lambda: fabric_tex((0.9, 0.8, 0.62), 38, weave=140)), 0.95),
    "rope": material("Rope", tex("rope", lambda: fabric_tex((0.8, 0.68, 0.5), 39, weave=40)), 0.95),
    "cork": material("Cork", tex("cork", lambda: cork_tex(40)), 0.95),
    "pegboard": material("Pegboard", tex("pegboard", lambda: pegboard_tex(41)), 0.9),
    "clock": material("ClockFace", tex("clock", clock_tex), 0.6),
    "canvas": material("Canvas", None, 0.95, color=(0.93, 0.91, 0.86)),
    "bulb": material("Bulb", None, 0.3, color=(1.0, 0.85, 0.55), emit=6.0),
    "fairy": material("FairyLight", None, 0.3, color=(1.0, 0.75, 0.4), emit=12.0),
    "glass": material("Glass", None, 0.05, color=(0.75, 0.85, 0.9)),
    "view": material("WindowView", None, 1.0, emit=1.0, emit_image=backdrop_image()),
    "paint_drip_a": material("PaintRed", None, 0.2, color=(0.85, 0.2, 0.22)),
    "paint_drip_b": material("PaintBlue", None, 0.2, color=(0.2, 0.4, 0.85)),
    "paint_drip_c": material("PaintYellow", None, 0.2, color=(0.95, 0.78, 0.2)),
}
for i in range(6):
    M[f"art{i}"] = material(f"Art{i}", tex(f"art{i}", lambda i=i: art_tex(100 + i)), 0.8)
for i in range(3):
    M[f"paper{i}"] = material(f"Paper{i}", tex(f"paper{i}", lambda i=i: paper_tex(200 + i, i)), 0.95)
BOOK_COLORS = [(0.55, 0.12, 0.12), (0.12, 0.25, 0.5), (0.15, 0.4, 0.2), (0.75, 0.6, 0.2), (0.45, 0.2, 0.45), (0.85, 0.8, 0.7), (0.2, 0.2, 0.22), (0.8, 0.4, 0.15)]
BOOKS = [material(f"Book{i}", tex(f"book{i}", lambda c=c, i=i: book_tex(c, 300 + i)), 0.8) for i, c in enumerate(BOOK_COLORS)]

# ================================================================ geometry helpers

made = []  # (object, kind)


def finish(o, name, mat, uv=1.0, kind=None, smooth=True, keep_uv=False):
    kind = kind or ("prop" if name.startswith("prop_") else "decor")
    o.name = name
    o.data.materials.clear()
    o.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if not keep_uv:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.cube_project(cube_size=uv, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    if smooth:
        o.data.shade_smooth()
    made.append((o, kind))
    return o


def box(name, center, size, mat, bevel=0.02, segs=3, uv=1.0, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=b(center))
    o = bpy.context.active_object
    o.scale = bs(size)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = o.modifiers.new("Bevel", "BEVEL")
        mod.width = min(bevel, min(size) / 2.2)
        mod.segments = segs
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier="Bevel")
        wn = o.modifiers.new("WN", "WEIGHTED_NORMAL")
        wn.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier="WN")
    if rot:
        o.rotation_euler = rot
    return finish(o, name, mat, uv)


def cyl(name, center, radius, height, mat, axis="y", verts=24, uv=0.5, r2=None):
    rot = {"y": (0, 0, 0), "x": (0, math.pi / 2, 0), "z": (math.pi / 2, 0, 0)}[axis]
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=height, location=b(center), rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius, radius2=r2, depth=height, location=b(center), rotation=rot)
    return finish(bpy.context.active_object, name, mat, uv)


def sphere(name, center, radius, mat, scale=(1, 1, 1), sub=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=radius, location=b(center))
    o = bpy.context.active_object
    o.scale = (scale[0], scale[2], scale[1])
    return finish(o, name, mat, 0.3)


def quad(name, center, u, v, hu, hv, mat, normal=None):
    """A flat rectangle with 0..1 UVs (three.js vectors)."""
    c, U, V = b(center), b(u), b(v)
    verts = [c - U * hu - V * hv, c + U * hu - V * hv, c + U * hu + V * hv, c - U * hu + V * hv]
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(x) for x in verts], [], [(0, 1, 2, 3)])
    uvl = me.uv_layers.new()
    for i, uv in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uvl.data[i].uv = uv
    if normal is not None and Vector(me.polygons[0].normal).dot(b(normal)) < 0:
        me.flip_normals()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return finish(o, name, mat, keep_uv=True, smooth=False)


def mesh_grid(name, fn, nu, nv, mat):
    """Builds a surface from fn(s, t) -> three.js point, s, t in [0, 1]; UVs are (s, t)."""
    verts, faces, uvs = [], [], []
    for j in range(nv + 1):
        for i in range(nu + 1):
            verts.append(tuple(b(fn(i / nu, j / nv))))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            faces.append((a, a + 1, a + nu + 2, a + nu + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    uvl = me.uv_layers.new()
    for poly in me.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices):
            i, j = vi % (nu + 1), vi // (nu + 1)
            uvl.data[li].uv = (i / nu, j / nv)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return finish(o, name, mat, keep_uv=True)


def leaf(name, base, direction, length, width, droop, mat, twist=0.0):
    d = Vector(direction).normalized()
    side = d.cross(Vector((0, 1, 0)))
    if side.length < 1e-3:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d).normalized()
    base = Vector(base)

    def f(s, t):
        w = width * math.sin(math.pi * min(1, s * 1.05)) ** 0.8
        p = base + d * (s * length) + side * ((t - 0.5) * 2 * w) + up * (abs(t - 0.5) * w * 0.4 * (1 + twist))
        p.y -= droop * s * s
        return [p.x, p.y, p.z]

    return mesh_grid(name, f, 8, 2, mat)


# ================================================================ shell


def wall_strip(name, x0, x1, y0, y1, wall, mat):
    """Rectangle on a wall. wall in back/front/left/right; x is along the wall."""
    cx, cy, hu, hv = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2
    if wall == "back":
        return quad(name, [cx, cy, -D / 2], [1, 0, 0], [0, 1, 0], hu, hv, mat, normal=[0, 0, 1])
    if wall == "front":
        return quad(name, [cx, cy, D / 2], [1, 0, 0], [0, 1, 0], hu, hv, mat, normal=[0, 0, -1])
    if wall == "left":
        return quad(name, [-W / 2, cy, cx], [0, 0, 1], [0, 1, 0], hu, hv, mat, normal=[1, 0, 0])
    return quad(name, [W / 2, cy, cx], [0, 0, 1], [0, 1, 0], hu, hv, mat, normal=[-1, 0, 0])


# Upper walls (y 2..4), the back one with a window opening
WIN = (0.2, 2.8, 2.3, 3.7)
wall_strip("decor_upper_back_l", -5, WIN[0], 2, 4, "back", M["plaster_blue"])
wall_strip("decor_upper_back_r", WIN[1], 5, 2, 4, "back", M["plaster_blue"])
wall_strip("decor_upper_back_t", WIN[0], WIN[1], WIN[3], 4, "back", M["plaster_blue"])
wall_strip("decor_upper_back_b", WIN[0], WIN[1], 2, WIN[2], "back", M["plaster_blue"])
wall_strip("decor_upper_left", -5, 5, 2, 4, "left", M["plaster_green"])
wall_strip("decor_upper_right", -5, 5, 2, 4, "right", M["plaster_peach"])
wall_strip("decor_front_wall", -5, 5, 0, 4, "front", M["plaster_cream"])
ceil = quad("decor_ceiling", [0, H, 0], [1, 0, 0], [0, 0, 1], W / 2, D / 2, M["plaster_white"], normal=[0, -1, 0])

# Window: outdoor view, reveal, frame, mullions, sill, rod and curtains
wx, wy = (WIN[0] + WIN[1]) / 2, (WIN[2] + WIN[3]) / 2
ww, wh = WIN[1] - WIN[0], WIN[3] - WIN[2]
quad("decor_window_view", [wx, wy, -D / 2 - 0.35], [1, 0, 0], [0, 1, 0], ww / 2 + 0.6, wh / 2 + 0.4, M["view"], normal=[0, 0, 1])
for nm, c, s in (
    ("l", [WIN[0] - 0.0, wy, -D / 2 - 0.15], [0.02, wh, 0.3]),
    ("r", [WIN[1] + 0.0, wy, -D / 2 - 0.15], [0.02, wh, 0.3]),
    ("t", [wx, WIN[3], -D / 2 - 0.15], [ww, 0.02, 0.3]),
    ("b", [wx, WIN[2], -D / 2 - 0.15], [ww, 0.02, 0.3]),
):
    box(f"decor_window_reveal_{nm}", c, s, M["plaster_white"], bevel=0)
for nm, c, s in (
    ("l", [WIN[0] + 0.04, wy, -D / 2 - 0.02], [0.08, wh, 0.06]),
    ("r", [WIN[1] - 0.04, wy, -D / 2 - 0.02], [0.08, wh, 0.06]),
    ("t", [wx, WIN[3] - 0.04, -D / 2 - 0.02], [ww, 0.08, 0.06]),
    ("b", [wx, WIN[2] + 0.04, -D / 2 - 0.02], [ww, 0.08, 0.06]),
    ("mv", [wx, wy, -D / 2 - 0.02], [0.05, wh, 0.05]),
    ("mh", [wx, wy + 0.1, -D / 2 - 0.02], [ww, 0.05, 0.05]),
):
    box(f"decor_window_frame_{nm}", c, s, M["trim"], bevel=0.008)
box("decor_window_sill", [wx, WIN[2] - 0.04, -D / 2 + 0.07], [ww + 0.3, 0.06, 0.2], M["wood_honey"], bevel=0.01)
cyl("decor_curtain_rod", [wx, 3.88, -D / 2 + 0.12], 0.02, ww + 1.6, M["brass"], axis="x")
for side, x0 in (("l", WIN[0] - 0.75), ("r", WIN[1] + 0.05)):
    def curtain(s, t, x0=x0):
        x = x0 + s * 0.7
        y = 3.86 - t * 1.7
        z = -D / 2 + 0.1 + 0.045 * math.sin(s * math.pi * 7) * (0.6 + 0.4 * t)
        return [x, y, z]

    mesh_grid(f"decor_curtain_{side}", curtain, 28, 10, M["linen"])
    for k in range(10):  # rings
        bpy.ops.mesh.primitive_torus_add(major_radius=0.035, minor_radius=0.006, location=b([x0 + 0.035 + k * 0.07, 3.88, -D / 2 + 0.12]), rotation=(0, math.pi / 2, 0))
        finish(bpy.context.active_object, f"decor_curtain_ring_{side}{k}", M["brass"])

# Beams, crown moulding, chair rail, baseboards
for z in (-3, 0, 3):
    box(f"decor_beam_{z}", [0, H - 0.1, z], [W, 0.2, 0.24], M["wood_dark"], bevel=0.015, uv=2)
for nm, c, s in (
    ("back", [0, H - 0.06, -D / 2 + 0.05], [W, 0.12, 0.1]),
    ("front", [0, H - 0.06, D / 2 - 0.05], [W, 0.12, 0.1]),
    ("left", [-W / 2 + 0.05, H - 0.06, 0], [0.1, 0.12, D]),
    ("right", [W / 2 - 0.05, H - 0.06, 0], [0.1, 0.12, D]),
):
    box(f"decor_crown_{nm}", c, s, M["trim"], bevel=0.02, segs=4)
for nm, c, s in (
    ("back_l", [-2.4, 2.035, -D / 2 + 0.02], [5.2, 0.07, 0.04]),
    ("back_r", [3.9, 2.035, -D / 2 + 0.02], [2.2, 0.07, 0.04]),
    ("left", [-W / 2 + 0.02, 2.035, 0], [0.04, 0.07, D]),
    ("right", [W / 2 - 0.02, 2.035, 0], [0.04, 0.07, D]),
):
    box(f"decor_rail_{nm}", c, s, M["trim"], bevel=0.01)
for nm, c, s in (
    ("back", [0, 0.045, -D / 2 + 0.015], [W, 0.09, 0.03]),
    ("front", [0, 0.045, D / 2 - 0.015], [W, 0.09, 0.03]),
    ("left", [-W / 2 + 0.015, 0.045, 0], [0.03, 0.09, D]),
    ("right", [W / 2 - 0.015, 0.045, 0], [0.03, 0.09, D]),
):
    box(f"decor_base_{nm}", c, s, M["trim"], bevel=0.008)

# Front wall: panelled door, cork board with sketches, pegboard of tools, apron on a hook
dz = D / 2 - 0.03
box("decor_door", [-2.8, 1.15, dz], [1.1, 2.3, 0.05], M["wood_honey"], bevel=0.01)
for i, (px, py) in enumerate(((-3.06, 1.65), (-2.54, 1.65), (-3.06, 0.6), (-2.54, 0.6))):
    box(f"decor_door_panel_{i}", [px, py, dz - 0.03], [0.38, 0.75 if py > 1 else 0.7, 0.02], M["wood_light"], bevel=0.008)
for nm, c, s in (("l", [-3.4, 1.2, dz], [0.08, 2.4, 0.07]), ("r", [-2.2, 1.2, dz], [0.08, 2.4, 0.07]), ("t", [-2.8, 2.4, dz], [1.28, 0.08, 0.07])):
    box(f"decor_door_casing_{nm}", c, s, M["trim"], bevel=0.01)
sphere("decor_door_knob", [-2.38, 1.05, dz - 0.07], 0.04, M["brass"])
box("decor_cork_frame", [0.1, 1.75, D / 2 - 0.025], [1.9, 1.1, 0.04], M["wood_honey"], bevel=0.01)
box("decor_cork", [0.1, 1.75, D / 2 - 0.05], [1.78, 0.98, 0.02], M["cork"], bevel=0)
for i in range(6):
    px, py = -0.6 + (i % 3) * 0.7, 1.98 - (i // 3) * 0.5
    a = rnd.uniform(-0.12, 0.12)
    o = quad(f"decor_sketch_{i}", [px, py, D / 2 - 0.065], [math.cos(a), math.sin(a), 0], [-math.sin(a), math.cos(a), 0], 0.2, 0.17, M[f"paper{i % 3}"], normal=[0, 0, -1])
    sphere(f"decor_pin_{i}", [px, py + 0.13, D / 2 - 0.075], 0.015, M["paint_drip_a"])
box("decor_pegboard", [3.3, 1.6, D / 2 - 0.025], [2.2, 1.5, 0.03], M["pegboard"], bevel=0.005, uv=2.2)
for i in range(5):  # brushes
    x = 2.5 + i * 0.12
    cyl(f"decor_peg_brush_{i}", [x, 1.95, D / 2 - 0.08], 0.012, 0.35, M["wood_light"])
    cyl(f"decor_peg_bristle_{i}", [x, 1.74, D / 2 - 0.08], 0.018, 0.08, M["iron"], r2=0.008)
for i, (L, wdt) in enumerate(((0.6, 0.05), (0.45, 0.04))):  # rulers
    box(f"decor_peg_ruler_{i}", [3.3 + i * 0.15, 1.55, D / 2 - 0.06], [wdt, L, 0.01], M["wood_honey"], bevel=0.003)
for i in range(2):  # scissors loops
    bpy.ops.mesh.primitive_torus_add(major_radius=0.05, minor_radius=0.012, location=b([3.85 + i * 0.09, 1.9, D / 2 - 0.06]), rotation=(math.pi / 2, 0, 0))
    finish(bpy.context.active_object, f"decor_scissor_loop_{i}", M["paint_drip_a"])
box("decor_scissor_blade", [3.9, 1.7, D / 2 - 0.06], [0.03, 0.3, 0.01], M["metal"], bevel=0.003)
# palette (kidney shape: two discs)
for i, (x, r) in enumerate(((4.05, 0.17), (4.2, 0.13))):
    cyl(f"decor_palette_{i}", [x, 1.2, D / 2 - 0.05], r, 0.015, M["wood_honey"], axis="z", verts=32)
for i, col in enumerate(("paint_drip_a", "paint_drip_b", "paint_drip_c")):
    sphere(f"decor_palette_paint_{i}", [3.95 + i * 0.09, 1.25, D / 2 - 0.065], 0.03, M[col], scale=(1, 1, 0.4))
cyl("decor_hook", [-1.5, 1.85, D / 2 - 0.05], 0.015, 0.1, M["brass"], axis="z")


def apron(s, t):
    x = -1.5 + (s - 0.5) * 0.55 * (0.7 + 0.3 * t)
    y = 1.82 - t * 0.85
    z = D / 2 - 0.06 - 0.03 * math.sin(s * math.pi * 3) * t
    return [x, y, z]


mesh_grid("decor_apron", apron, 10, 10, M["linen"])

# Green wall shelves with books, jars of brushes, succulents and vases
SHELVES = [(-4.1, -1.4, 2.45), (0.3, 2.9, 3.1), (-3.6, -1.9, 3.35)]
for si, (z0, z1, y) in enumerate(SHELVES):
    box(f"decor_shelf_{si}", [-W / 2 + 0.13, y, (z0 + z1) / 2], [0.26, 0.04, z1 - z0], M["wood_honey"], bevel=0.006)
    for zz in (z0 + 0.15, z1 - 0.15):
        box(f"decor_shelf_bracket_{si}_{zz:.1f}", [-W / 2 + 0.08, y - 0.08, zz], [0.16, 0.14, 0.02], M["iron"], bevel=0.004)
    z = z0 + 0.06
    while z < z1 - 0.06:
        r = rnd.random()
        if r < 0.62:  # a run of books
            for k in range(rnd.randint(3, 7)):
                t = rnd.uniform(0.025, 0.06)
                h = rnd.uniform(0.17, 0.3)
                dep = rnd.uniform(0.15, 0.21)
                if z + t > z1 - 0.05:
                    break
                lean = rnd.uniform(-0.12, 0.12) if k == 0 else 0
                box(f"decor_book_{si}_{z:.2f}", [-W / 2 + 0.03 + dep / 2, y + 0.02 + h / 2, z + t / 2], [dep, h, t], rnd.choice(BOOKS), bevel=0.004, uv=0.3, rot=(lean, 0, 0))
                z += t + 0.003
            z += 0.04
        elif r < 0.75:  # jar of brushes
            cyl(f"decor_jar_{si}_{z:.2f}", [-W / 2 + 0.13, y + 0.1, z + 0.06], 0.05, 0.16, M["ceramic_white"])
            for k in range(4):
                o = cyl(f"decor_jar_brush_{si}_{z:.2f}_{k}", [-W / 2 + 0.13 + rnd.uniform(-0.02, 0.02), y + 0.24, z + 0.06 + rnd.uniform(-0.02, 0.02)], 0.008, 0.25, M["wood_light"])
            z += 0.16
        elif r < 0.88:  # succulent
            cyl(f"decor_succ_pot_{si}_{z:.2f}", [-W / 2 + 0.13, y + 0.07, z + 0.07], 0.06, 0.1, M["terracotta"], r2=0.045)
            for k in range(9):
                a = k / 9 * math.tau
                cyl(
                    f"decor_succ_leaf_{si}_{z:.2f}_{k}",
                    [-W / 2 + 0.13 + 0.03 * math.cos(a), y + 0.15, z + 0.07 + 0.03 * math.sin(a)],
                    0.018,
                    0.09,
                    M["foliage"],
                    r2=0.002,
                    verts=8,
                )
            z += 0.17
        else:  # vase
            sphere(f"decor_vase_{si}_{z:.2f}", [-W / 2 + 0.13, y + 0.13, z + 0.08], 0.08, M["ceramic_ochre"], scale=(1, 1.5, 1))
            z += 0.19

# Gallery of paintings and a clock on the peach wall
GALLERY = [(-3.6, 3.0, 0.9, 1.1), (-2.2, 3.25, 0.7, 0.6), (-2.2, 2.6, 0.7, 0.45), (-0.4, 3.0, 1.3, 0.9), (2.0, 3.2, 0.8, 0.7), (3.6, 2.95, 1.0, 1.2)]
for i, (z, y, w, h) in enumerate(GALLERY):
    box(f"decor_frame_{i}", [W / 2 - 0.03, y, z], [0.04, h + 0.1, w + 0.1], M["wood_dark"] if i % 2 else M["brass"], bevel=0.01)
    quad(f"decor_art_{i}", [W / 2 - 0.055, y, z], [0, 0, -1], [0, 1, 0], w / 2, h / 2, M[f"art{i}"], normal=[-1, 0, 0])
cyl("decor_clock_rim", [W / 2 - 0.04, 3.45, 0.85], 0.24, 0.06, M["iron"], axis="x", verts=48)
o = quad("decor_clock_face", [W / 2 - 0.075, 3.45, 0.85], [0, 0, -1], [0, 1, 0], 0.21, 0.21, M["clock"], normal=[-1, 0, 0])
# A big canvas over the bookshelf on the blue wall
box("decor_big_frame", [-2.5, 3.2, -D / 2 + 0.03], [2.6, 1.0, 0.04], M["wood_dark"], bevel=0.01)
quad("decor_big_art", [-2.5, 3.2, -D / 2 + 0.055], [1, 0, 0], [0, 1, 0], 1.22, 0.42, M["art3"], normal=[0, 0, 1])

# Ceiling: pendant lamps, hanging planters with vines, string lights
for i, x in enumerate((-2.4, 0.9, 3.4)):
    cyl(f"decor_pendant_cord_{i}", [x, H - 0.4, 0], 0.006, 0.8, M["iron"])
    cyl(f"decor_pendant_shade_{i}", [x, H - 0.88, 0], 0.07, 0.22, (M["velvet_teal"], M["brass"], M["lacquer_red"])[i], r2=0.3, verts=40)
    sphere(f"decor_pendant_bulb_{i}", [x, H - 1.0, 0], 0.06, M["bulb"])
for i, (x, z) in enumerate(((2.5, -3.0), (-1.4, 3.0))):
    py = 2.85
    for k in range(4):
        a = k / 4 * math.tau + 0.4
        top, bot = Vector((x, H - 0.22, z)), Vector((x + 0.14 * math.cos(a), py + 0.1, z + 0.14 * math.sin(a)))
        mid = (top + bot) / 2
        length = (top - bot).length
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.006, depth=length, location=b(list(mid)))
        rope = bpy.context.active_object
        dirb = b(list(bot - top)).normalized()
        rope.rotation_euler = Vector((0, 0, 1)).rotation_difference(dirb).to_euler()
        finish(rope, f"decor_macrame_{i}_{k}", M["rope"])
    cyl(f"decor_hanging_pot_{i}", [x, py, z], 0.17, 0.22, M["ceramic_ochre"] if i else M["terracotta"], r2=0.12)
    for k in range(7):  # trailing vines
        a = k / 7 * math.tau
        sx, sz = x + 0.16 * math.cos(a), z + 0.16 * math.sin(a)
        length = rnd.uniform(0.4, 0.9)
        for j in range(int(length / 0.08)):
            yy = py + 0.08 - j * 0.08
            leaf(
                f"decor_vine_{i}_{k}_{j}",
                [sx + 0.03 * math.sin(j), yy, sz + 0.03 * math.cos(j)],
                [math.cos(a + j), -0.3, math.sin(a + j)],
                0.09,
                0.035,
                0.01,
                M["leaf"],
            )
for row, z in enumerate((-1.6, 1.7)):
    pts = []
    n = 34
    for k in range(n + 1):
        s = k / n
        x = -4.6 + s * 9.2
        y = H - 0.25 - 0.55 * (1 - (2 * s - 1) ** 2)
        pts.append(Vector((x, y, z)))
    for k in range(n):
        a, c = pts[k], pts[k + 1]
        mid = (a + c) / 2
        bpy.ops.mesh.primitive_cylinder_add(vertices=5, radius=0.004, depth=(c - a).length, location=b(list(mid)))
        wire = bpy.context.active_object
        wire.rotation_euler = Vector((0, 0, 1)).rotation_difference(b(list(c - a)).normalized()).to_euler()
        finish(wire, f"decor_fairy_wire_{row}_{k}", M["iron"])
        if k % 2 == 0:
            sphere(f"decor_fairy_{row}_{k}", list(a + Vector((0, -0.04, 0))), 0.025, M["fairy"], sub=1)

# ================================================================ furniture (inside the contract volumes)

# 0 Bookshelf
box("prop_bookshelf", P[0]["center"], P[0]["size"], M["wood_dark"], bevel=0.015)
# 1-4 Couch: raised seat on legs, back, arms, a throw blanket over the outer side of an arm
seat = P[1]
sc, ss = seat["center"], seat["size"]
box("prop_couch_seat", [sc[0], 0.31, sc[2]], [ss[0], 0.38, ss[2]], M["fabric_navy"], bevel=0.02)
for dx in (-1, 1):
    for dzz in (-1, 1):
        cyl(f"prop_couch_leg_{dx}_{dzz}", [sc[0] + dx * (ss[0] / 2 - 0.12), 0.06, sc[2] + dzz * (ss[2] / 2 - 0.12)], 0.04, 0.12, M["wood_dark"], r2=0.03)
box("prop_couch_back", P[2]["center"], P[2]["size"], M["fabric_navy"], bevel=0.02)
box("prop_couch_arm_a", P[3]["center"], P[3]["size"], M["fabric_navy"], bevel=0.025)
box("prop_couch_arm_b", P[4]["center"], P[4]["size"], M["fabric_navy"], bevel=0.025)
arm = P[4]


def throw(s, t):
    x = arm["center"][0] - 0.55 + s * 1.1
    y = 0.78 - t * 0.6
    z = arm["center"][2] + arm["size"][2] / 2 + 0.02 + 0.03 * math.sin(s * 9) * t
    return [x, y, z]


mesh_grid("decor_throw", throw, 16, 8, M["velvet_mustard"])
# 5-7 Planter, stem, clipped topiary with leaves on the free faces
box("prop_planter", P[5]["center"], P[5]["size"], M["terracotta"], bevel=0.015)
cyl("prop_stem", P[6]["center"], 0.05, P[6]["size"][1], M["wood_dark"])
box("prop_topiary", P[7]["center"], P[7]["size"], M["foliage"], bevel=0.025)
tc, ts = P[7]["center"], P[7]["size"]
for k in range(60):
    face = k % 3
    if face == 0:
        p = [tc[0] + rnd.uniform(-0.5, 0.5), tc[1] + ts[1] / 2 + 0.02, tc[2] + rnd.uniform(-0.5, 0.5)]
    elif face == 1:
        p = [tc[0] + rnd.uniform(-0.5, 0.5), tc[1] + rnd.uniform(-0.5, 0.5), tc[2] - ts[2] / 2 - 0.02]
    else:
        p = [tc[0] - ts[0] / 2 - 0.02, tc[1] + rnd.uniform(-0.5, 0.5), tc[2] + rnd.uniform(-0.5, 0.5)]
    sphere(f"decor_topiary_leaf_{k}", p, rnd.uniform(0.06, 0.1), M["foliage"], scale=(1, 0.7, 1), sub=1)
# 8 Work table with a drawer, and clutter underneath (those floor cells are covered anyway)
t = P[8]
tcn, tsz = t["center"], t["size"]
box("prop_table_top", [tcn[0], 0.76, tcn[2]], [tsz[0], 0.08, tsz[2]], M["wood_light"], bevel=0.015)
box("prop_table_apron", [tcn[0], 0.67, tcn[2]], [tsz[0] - 0.16, 0.1, tsz[2] - 0.16], M["wood_light"], bevel=0.01)
box("decor_table_drawer", [tcn[0], 0.67, tcn[2] + tsz[2] / 2 - 0.075], [0.6, 0.08, 0.01], M["wood_honey"], bevel=0.004)
sphere("decor_table_knob", [tcn[0], 0.67, tcn[2] + tsz[2] / 2 - 0.065], 0.015, M["brass"])
for dx in (-1, 1):
    for dzz in (-1, 1):
        cyl(f"prop_table_leg_{dx}_{dzz}", [tcn[0] + dx * (tsz[0] / 2 - 0.08), 0.36, tcn[2] + dzz * (tsz[2] / 2 - 0.08)], 0.035, 0.72, M["wood_light"], r2=0.025)
for k in range(4):
    box(f"decor_sketchbook_{k}", [tcn[0] - 0.6 + rnd.uniform(-0.05, 0.05), 0.02 + k * 0.035, tcn[2] + rnd.uniform(-0.1, 0.1)], [0.42, 0.03, 0.3], rnd.choice(BOOKS), bevel=0.004, rot=(0, 0, rnd.uniform(-0.3, 0.3)))
box("decor_toolbox", [tcn[0] + 0.5, 0.12, tcn[2]], [0.5, 0.24, 0.26], M["lacquer_red"], bevel=0.02)
cyl("decor_toolbox_handle", [tcn[0] + 0.5, 0.28, tcn[2]], 0.012, 0.3, M["iron"], axis="x")
# 9-10 Easel, canvas, brushes on the ledge
ec = P[9]["center"]
for dx in (-1, 1):
    box(f"prop_easel_leg_{dx}", [ec[0] + dx * 0.45, 1.05, ec[2] + 0.02], [0.05, 2.1, 0.05], M["wood_light"], bevel=0.008, rot=(0, -dx * 0.18, 0))
box("prop_easel_back", [ec[0], 0.95, ec[2] - 0.35], [0.05, 1.9, 0.05], M["wood_light"], bevel=0.008, rot=(-0.35, 0, 0))
box("prop_easel_ledge", [ec[0], 1.07, ec[2] + 0.06], [1.7, 0.04, 0.12], M["wood_light"], bevel=0.008)
box("prop_canvas", P[10]["center"], P[10]["size"], M["canvas"], bevel=0.006)
for k in range(4):
    cyl(f"decor_ledge_brush_{k}", [ec[0] - 0.5 + k * 0.25, 1.1, ec[2] + 0.06], 0.01, 0.3, M["wood_honey"], axis="x")
for k, col in enumerate(("paint_drip_a", "paint_drip_b", "paint_drip_c")):
    cyl(f"decor_tube_{k}", [ec[0] + 0.45 + k * 0.08, 1.1, ec[2] + 0.06], 0.018, 0.12, M[col], axis="z")
# 11-12 Crates with corner posts and plank grooves on the sides
for i in (11, 12):
    c, s = P[i]["center"], P[i]["size"]
    box(f"prop_crate_{i}", c, [s[0] - 0.002, s[1] - 0.002, s[2] - 0.002], M["wood_light"], bevel=0.012)
    for dx in (-1, 1):
        for dzz in (-1, 1):
            box(f"decor_crate_post_{i}_{dx}_{dzz}", [c[0] + dx * (s[0] / 2 - 0.04), c[1], c[2] + dzz * (s[2] / 2 - 0.04)], [0.081, s[1] + 0.001, 0.081], M["wood_dark"], bevel=0.008)
        for k in range(1, 4):
            box(f"decor_crate_groove_{i}_{dx}_{k}", [c[0] + dx * (s[0] / 2 + 0.001), c[1] - s[1] / 2 + k * s[1] / 4, c[2]], [0.004, 0.012, s[2] - 0.16], M["wood_dark"], bevel=0)
# 13-15 Floor lamp
box("prop_lamp_base", P[13]["center"], P[13]["size"], M["iron"], bevel=0.012)
cyl("prop_lamp_pole", P[14]["center"], 0.025, P[14]["size"][1], M["iron"])
box("prop_lamp_shade", P[15]["center"], P[15]["size"], M["fabric_cream"], bevel=0.012)
lc = P[15]["center"]
sphere("decor_lamp_bulb", [lc[0], lc[1] - 0.18, lc[2]], 0.09, M["bulb"])
# 16 Paint tin with handle and drips down the sides
pc, ps = P[16]["center"], P[16]["size"]
box("prop_paint_tin", pc, ps, M["metal"], bevel=0.015)
bpy.ops.mesh.primitive_torus_add(major_radius=ps[0] / 2 - 0.03, minor_radius=0.012, location=b([pc[0], pc[1] + ps[1] / 2, pc[2]]))
h = bpy.context.active_object
h.rotation_euler = (math.pi / 2, 0, 0)
finish(h, "decor_tin_handle", M["iron"])
for k in range(5):
    x = pc[0] - 0.22 + k * 0.11
    L = rnd.uniform(0.08, 0.3)
    box(f"decor_drip_{k}", [x, pc[1] + ps[1] / 2 - L / 2, pc[2] + ps[2] / 2 + 0.004], [0.04, L, 0.008], M["paint_drip_a"], bevel=0.004)
# 17-20 Armchair: raised on tapered legs, rolled arms, tall back
seatc, seats = P[17]["center"], P[17]["size"]
box("prop_armchair_seat", [seatc[0], 0.28, seatc[2]], [seats[0], 0.32, seats[2]], M["velvet_teal"], bevel=0.02)
box("prop_armchair_back", [P[18]["center"][0], 0.61, P[18]["center"][2]], [P[18]["size"][0], 0.98, P[18]["size"][2]], M["velvet_teal"], bevel=0.02)
for i in (19, 20):
    c, s = P[i]["center"], P[i]["size"]
    box(f"prop_armchair_arm_{i}", [c[0], 0.41, c[2]], [s[0], 0.58, s[2]], M["velvet_teal"], bevel=0.02)
for dx, dzz in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
    cyl(f"prop_armchair_leg_{dx}_{dzz}", [seatc[0] + dx * 0.5 - (0.15 if dx < 0 else 0), 0.06, seatc[2] + dzz * 0.62], 0.035, 0.12, M["wood_dark"], r2=0.022)
for k in range(5):  # tufting buttons on the outer arm faces
    for i in (19, 20):
        c, s = P[i]["center"], P[i]["size"]
        sphere(f"decor_tuft_{i}_{k}", [c[0] - 0.4 + k * 0.2, 0.42, c[2] + (s[2] / 2 + 0.005) * (-1 if i == 19 else 1)], 0.015, M["velvet_teal"], scale=(1, 1, 0.5), sub=1)
# 21 Louvered sideboard with brass plinth on its sides
box("prop_sideboard", P[21]["center"], P[21]["size"], M["lacquer_plum"], bevel=0.012)
sbc, sbs = P[21]["center"], P[21]["size"]
for dx in (-1, 1):
    box(f"decor_sideboard_trim_{dx}", [sbc[0] + dx * (sbs[0] / 2 + 0.003), 0.05, sbc[2]], [0.006, 0.1, sbs[2] - 0.04], M["brass"], bevel=0)
# 22 Painter's stool: lacquered seat, splayed legs, brass foot ring
stc, sts = P[22]["center"], P[22]["size"]
box("prop_stool_seat", stc, sts, M["lacquer_red"], bevel=0.012)
for k in range(4):
    a = k / 4 * math.tau + math.pi / 4
    top = Vector((stc[0] + 0.13 * math.cos(a), 0.56, stc[2] + 0.13 * math.sin(a)))
    bot = Vector((stc[0] + 0.2 * math.cos(a), 0.0, stc[2] + 0.2 * math.sin(a)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.02, depth=(top - bot).length, location=b(list((top + bot) / 2)))
    leg = bpy.context.active_object
    leg.rotation_euler = Vector((0, 0, 1)).rotation_difference(b(list(top - bot)).normalized()).to_euler()
    finish(leg, f"prop_stool_leg_{k}", M["wood_light"])
bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.01, location=b([stc[0], 0.22, stc[2]]))
finish(bpy.context.active_object, "decor_stool_ring", M["brass"])
# 23 Knitted pouf
box("prop_pouf", P[23]["center"], P[23]["size"], M["knit_green"], bevel=0.03, uv=0.6)
# 24 Fiddle-leaf fig in a ceramic pot
fc, fs = P[24]["center"], P[24]["size"]
box("prop_fig_pot", fc, fs, M["ceramic_blue"], bevel=0.015)
trunk_top = [fc[0] - 0.1, 2.0, fc[2] - 0.05]
cyl("decor_fig_trunk", [fc[0] - 0.05, 1.35, fc[2]], 0.035, 1.3, M["wood_dark"], r2=0.02)
for k in range(26):
    y = 1.0 + k * 0.045
    a = k * 2.4
    leaf(
        f"decor_fig_leaf_{k}",
        [fc[0] - 0.05, y, fc[2]],
        [math.cos(a) * 0.9, 0.45, math.sin(a) * 0.9 - 0.2],
        rnd.uniform(0.3, 0.42),
        rnd.uniform(0.12, 0.16),
        0.06,
        M["leaf"],
    )
# 25 Drum side table with a brass band
dc, ds = P[25]["center"], P[25]["size"]
box("prop_side_table", dc, ds, M["lacquer_violet"], bevel=0.015)
box("decor_side_band", [dc[0], 0.08, dc[2]], [ds[0] + 0.01, 0.03, ds[2] + 0.01], M["brass"], bevel=0.004)

# ================================================================ merge by kind + material and export

groups = {}
for o, kind in made:
    key = (kind, o.data.materials[0].name)
    groups.setdefault(key, []).append(o)
final = []
for (kind, matname), objs in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.view_layer.objects.active
    merged.name = f"{kind}_{matname}"
    final.append(merged)

stats = {"objects_built": len(made), "meshes_exported": len(final), "materials": len(MATS) + len(BOOKS), "textures": len(IMG) + 1}
stats["triangles"] = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in final)
print("ROOMSTATS", json.dumps(stats))

bpy.ops.object.select_all(action="DESELECT")
for o in final:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format="JPEG",
    export_jpeg_quality=78,
)
print("ROOM exported", OUT)
