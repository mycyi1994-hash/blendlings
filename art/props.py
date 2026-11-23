# Builds the Atelier's furniture in Blender from art/room.json and exports web/public/models/room.glb,
# plus tileable baked textures (wood, fabric, foliage, metal) embedded in the GLB.
# Rule: any face that carries a hideable patch keeps a tiny bevel, so the flat patch sits on a flat face.
# Run: blender -b --python art/props.py -- art/room.json <out.glb>
#
# The furniture must stay inside the volumes in room.json: those volumes decide which cells are covered and are
# compiled into the contract. Hideable surfaces are drawn by the game itself, so nothing here may stick out
# over a patch face. Objects named "prop_*" block shots like solid furniture; "decor_*" never do.
import json
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
ROOM = json.load(open(argv[0]))
OUT = argv[1]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.cycles.device = "CPU"


def b(v):
    """three.js (x, y up, z) -> Blender (x, -z, y up)."""
    return Vector((v[0], -v[2], v[1]))


def bs(size):
    return Vector((size[0], size[2], size[1]))


# ---------------------------------------------------------------- tileable textures (numpy, deterministic)
import numpy as np

N = 512
rng = np.random.default_rng(7)


def value_noise(cells, seed):
    """Tileable value noise in [0, 1]."""
    r = np.random.default_rng(seed).random((cells, cells))
    x = np.linspace(0, cells, N, endpoint=False)
    i0 = np.floor(x).astype(int)
    f = x - i0
    f = f * f * (3 - 2 * f)
    i1 = (i0 + 1) % cells
    a = r[np.ix_(i0, i0)]
    b_ = r[np.ix_(i0, i1)]
    c = r[np.ix_(i1, i0)]
    d = r[np.ix_(i1, i1)]
    fx = f[None, :]
    fy = f[:, None]
    return (a * (1 - fx) + b_ * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(base, octaves, seed):
    out = np.zeros((N, N))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(base * 2**o, seed + o)
        tot += amp
        amp *= 0.5
    return out / tot


def colorize(t, stops):
    t = np.clip(t, 0, 1)
    pos = np.array([p for p, _ in stops])
    cols = np.array([c for _, c in stops])
    return np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], -1)


def to_image(name, rgb):
    img = bpy.data.images.new(name, N, N)
    rgba = np.concatenate([rgb, np.ones((N, N, 1))], -1)[::-1]
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.pack()
    return img


def wood_tex(light, dark, seed):
    y = np.linspace(0, 1, N, endpoint=False)[:, None]
    warp = fbm(4, 4, seed) * 0.35
    rings = (np.sin((y * 9 + warp) * 2 * np.pi) + 1) / 2
    grain = fbm(32, 3, seed + 10)
    t = rings * 0.65 + grain * 0.35
    return colorize(t, [(0.0, dark), (0.55, light), (1.0, tuple(c * 0.85 for c in light))])


def fabric_tex(base, seed):
    x = np.linspace(0, 1, N, endpoint=False)
    weave = ((np.sin(x[None, :] * 2 * np.pi * 96) * np.sin(x[:, None] * 2 * np.pi * 96)) + 1) / 2
    t = weave * 0.35 + fbm(16, 3, seed) * 0.65
    lo = tuple(c * 0.72 for c in base)
    hi = tuple(min(1, c * 1.3) for c in base)
    return colorize(t, [(0.0, lo), (1.0, hi)])


def foliage_tex(seed):
    t = fbm(24, 4, seed)
    t = (t - t.min()) / (t.max() - t.min())
    return colorize(t, [(0.0, (0.04, 0.14, 0.04)), (0.45, (0.12, 0.34, 0.11)), (0.8, (0.24, 0.5, 0.18)), (1.0, (0.4, 0.62, 0.25))])


def metal_tex(base, seed):
    streak = value_noise(8, seed)[:, :1].repeat(N, 1)
    brushed = np.repeat(np.random.default_rng(seed).random((N, 1)), N, 1)
    t = brushed * 0.5 + fbm(8, 2, seed) * 0.3 + streak * 0.2
    return colorize(t, [(0.0, tuple(c * 0.8 for c in base)), (1.0, base)])


def terracotta_tex(seed):
    t = fbm(12, 5, seed)
    return colorize(t, [(0.0, (0.4, 0.16, 0.07)), (1.0, (0.66, 0.31, 0.15))])


def srgb_to_linear(c):
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


TEX = {
    "wood_dark": to_image("wood_dark", wood_tex((0.38, 0.22, 0.11), (0.18, 0.09, 0.04), 1)),
    "wood_light": to_image("wood_light", wood_tex((0.72, 0.52, 0.3), (0.45, 0.29, 0.15), 2)),
    "fabric_navy": to_image("fabric_navy", fabric_tex((0.16, 0.18, 0.4), 3)),
    "fabric_cream": to_image("fabric_cream", fabric_tex((0.93, 0.85, 0.66), 4)),
    "foliage": to_image("foliage", foliage_tex(5)),
    "metal": to_image("metal", metal_tex((0.72, 0.74, 0.78), 6)),
    "iron": to_image("iron", metal_tex((0.16, 0.16, 0.17), 7)),
    "terracotta": to_image("terracotta", terracotta_tex(8)),
}


def mat(name, tex=None, rough=0.7, metal=0.0, color=(0.8, 0.8, 0.8), emit=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    p.inputs["Base Color"].default_value = (*color, 1)
    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = TEX[tex]
        nt.links.new(t.outputs[0], p.inputs["Base Color"])
    if emit:
        p.inputs["Emission Color"].default_value = (*color, 1)
        p.inputs["Emission Strength"].default_value = emit
    return m


M = {
    "wood_dark": mat("WoodDark", "wood_dark", 0.55),
    "wood_light": mat("WoodLight", "wood_light", 0.6),
    "fabric_navy": mat("FabricNavy", "fabric_navy", 0.95),
    "fabric_cream": mat("FabricCream", "fabric_cream", 0.9, color=(1, 1, 1), emit=0.0),
    "foliage": mat("Foliage", "foliage", 0.75),
    "metal": mat("Metal", "metal", 0.35, 0.9),
    "iron": mat("Iron", "iron", 0.45, 0.8),
    "terracotta": mat("Terracotta", "terracotta", 0.9),
    "canvas": mat("Canvas", None, 0.95, color=(0.93, 0.91, 0.86)),
    "bulb": mat("Bulb", None, 0.3, color=(1.0, 0.92, 0.75), emit=4.0),
}

# ---------------------------------------------------------------- geometry helpers

made = []


def finish(o, name, material, uv_scale=1.0):
    o.name = name
    o.data.materials.clear()
    o.data.materials.append(material)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=uv_scale, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()
    for poly in o.data.polygons:
        poly.use_smooth = True
    o.data.shade_smooth()
    made.append(o)
    return o


def box(name, center, size, material, bevel=0.02, segs=3, uv=1.0):
    """center/size in three.js coordinates."""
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
    return finish(o, name, material, uv)


def cyl(name, center, radius, height, material, axis="y", verts=24):
    rot = {"y": (0, 0, 0), "x": (0, math.pi / 2, 0), "z": (math.pi / 2, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=height, location=b(center), rotation=rot)
    o = bpy.context.active_object
    return finish(o, name, material, 0.5)


def leaves(name, center, radius, material, n, region, seed):
    """Little clusters of leaves scattered over the allowed region (three.js min/max box)."""
    import random

    rnd = random.Random(seed)
    for i in range(n):
        p = [rnd.uniform(region[0][k], region[1][k]) for k in range(3)]
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=radius * rnd.uniform(0.7, 1.2), location=b(p))
        o = bpy.context.active_object
        o.scale = (rnd.uniform(0.8, 1.3), rnd.uniform(0.8, 1.3), rnd.uniform(0.6, 1.0))
        finish(o, f"{name}_{i}", material, 0.3)


P = ROOM["props"]

# 0 Bookshelf carcass (front and top are hideable patches: keep them flat)
box("prop_bookshelf", P[0]["center"], P[0]["size"], M["wood_dark"], bevel=0.015)

# 1-4 Couch: raised seat on legs, rolled arms
seat = P[1]
sc, ss = seat["center"], seat["size"]
box("prop_couch_seat", [sc[0], 0.31, sc[2]], [ss[0], 0.38, ss[2]], M["fabric_navy"], bevel=0.02, segs=3)
for dx in (-1, 1):
    for dz in (-1, 1):
        cyl(
            f"prop_couch_leg_{dx}_{dz}",
            [sc[0] + dx * (ss[0] / 2 - 0.12), 0.06, sc[2] + dz * (ss[2] / 2 - 0.12)],
            0.04,
            0.12,
            M["wood_dark"],
        )
box("prop_couch_back", P[2]["center"], P[2]["size"], M["fabric_navy"], bevel=0.02, segs=3)
box("prop_couch_arm_a", P[3]["center"], P[3]["size"], M["fabric_navy"], bevel=0.025, segs=3)
box("prop_couch_arm_b", P[4]["center"], P[4]["size"], M["fabric_navy"], bevel=0.025, segs=3)

# 5-7 Planter, stem and clipped topiary
box("prop_planter", P[5]["center"], P[5]["size"], M["terracotta"], bevel=0.015)
cyl("prop_stem", P[6]["center"], 0.05, P[6]["size"][1], M["wood_dark"])
box("prop_topiary", P[7]["center"], P[7]["size"], M["foliage"], bevel=0.025, segs=3)
tc, ts = P[7]["center"], P[7]["size"]
top = tc[1] + ts[1] / 2
# leaves only on the top, back and green-wall side, never on the hideable front (+z) or right (+x) faces
leaves("decor_leaf_top", None, 0.09, M["foliage"], 26, [[tc[0] - 0.5, top, tc[2] - 0.5], [tc[0] + 0.45, top + 0.06, tc[2] + 0.5]], 1)
leaves("decor_leaf_back", None, 0.08, M["foliage"], 14, [[tc[0] - 0.5, tc[1] - 0.45, tc[2] - 0.57], [tc[0] + 0.5, tc[1] + 0.5, tc[2] - 0.53]], 2)
leaves("decor_leaf_side", None, 0.08, M["foliage"], 14, [[tc[0] - 0.57, tc[1] - 0.45, tc[2] - 0.5], [tc[0] - 0.53, tc[1] + 0.5, tc[2] + 0.45]], 3)

# 8 Work table: top slab on four legs (the floor underneath stays visible)
t = P[8]
tcn, tsz = t["center"], t["size"]
box("prop_table_top", [tcn[0], 0.76, tcn[2]], [tsz[0], 0.08, tsz[2]], M["wood_light"], bevel=0.015)
box("prop_table_apron", [tcn[0], 0.67, tcn[2]], [tsz[0] - 0.16, 0.1, tsz[2] - 0.16], M["wood_light"], bevel=0.01)
for dx in (-1, 1):
    for dz in (-1, 1):
        box(
            f"prop_table_leg_{dx}_{dz}",
            [tcn[0] + dx * (tsz[0] / 2 - 0.08), 0.36, tcn[2] + dz * (tsz[2] / 2 - 0.08)],
            [0.07, 0.72, 0.07],
            M["wood_light"],
            bevel=0.01,
        )

# 9-10 Easel and canvas
ec = P[9]["center"]
for dx in (-1, 1):
    o = box(f"prop_easel_leg_{dx}", [ec[0] + dx * 0.45, 1.05, ec[2] + 0.02], [0.05, 2.1, 0.05], M["wood_light"], bevel=0.008)
    o.rotation_euler = (0, -dx * 0.18, 0)
    bpy.ops.object.select_all(action="DESELECT")
o = box("prop_easel_back", [ec[0], 0.95, ec[2] - 0.35], [0.05, 1.9, 0.05], M["wood_light"], bevel=0.008)
o.rotation_euler = (-0.35, 0, 0)
box("prop_easel_ledge", [ec[0], 1.07, ec[2] + 0.06], [1.7, 0.04, 0.12], M["wood_light"], bevel=0.008)
cv = P[10]
box("prop_canvas", cv["center"], cv["size"], M["canvas"], bevel=0.006)

# 11-12 Crates with darker corner posts inside the volume
for i in (11, 12):
    c, s = P[i]["center"], P[i]["size"]
    box(f"prop_crate_{i}", c, [s[0] - 0.002, s[1] - 0.002, s[2] - 0.002], M["wood_light"], bevel=0.012)
    for dx in (-1, 1):
        for dz in (-1, 1):
            box(
                f"decor_crate_post_{i}_{dx}_{dz}",
                [c[0] + dx * (s[0] / 2 - 0.04), c[1], c[2] + dz * (s[2] / 2 - 0.04)],
                [0.081, s[1] + 0.001, 0.081],
                M["wood_dark"],
                bevel=0.008,
            )

# 13-15 Floor lamp
box("prop_lamp_base", P[13]["center"], P[13]["size"], M["iron"], bevel=0.012)
cyl("prop_lamp_pole", P[14]["center"], 0.025, P[14]["size"][1], M["iron"])
box("prop_lamp_shade", P[15]["center"], P[15]["size"], M["fabric_cream"], bevel=0.012)
lc = P[15]["center"]
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.09, location=b([lc[0], lc[1] - 0.18, lc[2]]))
finish(bpy.context.active_object, "decor_lamp_bulb", M["bulb"])

# 16 Paint tin with a wire handle
pc, ps = P[16]["center"], P[16]["size"]
box("prop_paint_tin", pc, ps, M["metal"], bevel=0.015)
bpy.ops.mesh.primitive_torus_add(major_radius=ps[0] / 2 - 0.03, minor_radius=0.012, location=b([pc[0], pc[1] + ps[1] / 2, pc[2]]), rotation=(0, 0, 0))
h = bpy.context.active_object
h.rotation_euler = (math.pi / 2, 0, 0)
finish(h, "decor_tin_handle", M["iron"])

for o in made:
    o.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format="JPEG",
    export_jpeg_quality=85,
)
print("PROPS exported", OUT, len(made), "objects")
