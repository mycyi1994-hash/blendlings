# Renders the Blendlings key art with Cycles from the same room data, furniture and character the game uses.
# Run: blender -b --python art/keyart.py -- art/room.json web/public/models <out.png> [samples]
import json
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
ROOM = json.load(open(argv[0]))
MODELS = argv[1]
OUT = argv[2]
SAMPLES = int(argv[3]) if len(argv) > 3 else 64
VIEW = argv[4] if len(argv) > 4 else "wide"
VARIANTS = ["classic", "puff", "noodle", "crest"]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
P = ROOM["patches"]


def b(v):
    return Vector((v[0], -v[2], v[1]))


def hsl_to_rgb(h, s, l):
    import colorsys

    r, g, bb = colorsys.hls_to_rgb(h / 360, l, s)
    return np.array([r, g, bb])


def srgb_to_linear(c):
    c = np.asarray(c)
    return np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)


def paint_image(color, pattern, name):
    """Same look as the game's paintTexture(): base colour, darker stripes or dots."""
    hue = (color >> 3) * 360 / 32
    shade = color & 7
    l = 0.22 + shade * 0.075
    base = hsl_to_rgb(hue, 0.55, l)
    dark = hsl_to_rgb(hue, 0.55, max(0, l - 0.09))
    n = 128
    img = np.tile(base, (n, n, 1))
    yy, xx = np.mgrid[0:n, 0:n]
    if pattern == 1:
        img[(xx % 32) < 14] = dark
    if pattern == 2:
        for y in range(16, n, 32):
            for x in range(16, n, 32):
                cx = x + ((y // 32) % 2) * 8
                img[(xx - cx) ** 2 + (yy - y) ** 2 < 49] = dark
    im = bpy.data.images.new(name, n, n)
    rgba = np.concatenate([img, np.ones((n, n, 1))], -1)[::-1]
    im.pixels.foreach_set(rgba.astype(np.float32).ravel())
    im.update()
    im.pack()
    return im


mat_cache = {}


def paint_material(color, pattern, repeat=1.0):
    key = (color, pattern, repeat)
    if key in mat_cache:
        return mat_cache[key]
    m = bpy.data.materials.new(f"Paint_{color}_{pattern}_{repeat}")
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = 0.85
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = paint_image(color, pattern, m.name)
    t.interpolation = "Closest"
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (repeat, repeat, 1)
    nt.links.new(tc.outputs["UV"], mp.inputs[0])
    nt.links.new(mp.outputs[0], t.inputs[0])
    nt.links.new(t.outputs[0], p.inputs["Base Color"])
    mat_cache[key] = m
    return m


def plain(name, rgb, rough=0.9, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*srgb_to_linear(rgb), 1)
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = (*srgb_to_linear(rgb), 1)
        p.inputs["Emission Strength"].default_value = emit
    return m


# ---------------------------------------------------------------- hideable surfaces
for p in P:
    u, v, n = b(p["u"]), b(p["v"]), b(p["normal"])
    c = b(p["center"])
    corners = [c + u * (su * p["hu"]) + v * (sv * p["hv"]) for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    me = bpy.data.meshes.new(f"patch{p['id']}")
    me.from_pydata([tuple(x) for x in corners], [], [(0, 1, 2, 3)])
    me.uv_layers.new()
    for i, (uu, vv) in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        me.uv_layers.active.data[i].uv = (uu, vv)
    if Vector(me.polygons[0].normal).dot(n) < 0:
        me.flip_normals()
    ob = bpy.data.objects.new(f"patch{p['id']}", me)
    scene.collection.objects.link(ob)
    repeat = max(1, round(max(p["hu"], p["hv"])))
    ob.data.materials.append(paint_material(p["color"], p["pattern"], repeat))

# The shell, decor and furniture all come from the game's own room.glb.
W, H, D = ROOM["room"]["w"], ROOM["room"]["h"], ROOM["room"]["d"]

# ---------------------------------------------------------------- furniture from the game's GLB
bpy.ops.import_scene.gltf(filepath=f"{MODELS}/room.glb")

# ---------------------------------------------------------------- Blendlings


def cell_point(p, cell, lift=0.0):
    ui, vi = cell >> 2, cell & 3
    fu = ((ui + 0.5) / 4) * 2 - 1
    fv = ((vi + 0.5) / 4) * 2 - 1
    return b(p["center"]) + b(p["u"]) * (fu * p["hu"]) + b(p["v"]) * (fv * p["hv"]) + b(p["normal"]) * lift


def blendling(patch_id, cell, color, pattern, yaw=0.0, variant=0):
    p = P[patch_id]
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f"{MODELS}/blendling-{VARIANTS[variant % 4]}.glb")
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new(f"B{patch_id}", None)
    scene.collection.objects.link(root)
    for o in new:
        if o.parent is None:
            o.parent = root
        if o.type == "MESH" and o.data.materials and o.data.materials[0].name.startswith("Skin"):
            o.data.materials[0] = paint_material(color, pattern, 3)
    fwd = b(p["u"])
    up = b(p["normal"])
    fwd = (Matrix.Rotation(yaw, 3, up) @ fwd).normalized()
    side = up.cross(fwd).normalized()
    rot = Matrix((fwd, side, up)).transposed()
    size = min(p["hu"], p["hv"]) * 0.5
    s = max(0.28, min(0.75, size * 1.25)) * 0.85
    root.matrix_world = Matrix.Translation(cell_point(p, cell, 0.01)) @ rot.to_4x4() @ Matrix.Scale(s, 4)
    return root


def by_name(name):
    return next(p for p in P if p["name"] == name)


def named(name, k=0):
    return [p for p in P if p["name"] == name][k]


# Perfectly camouflaged ones, hard to spot
for name, k, cell, yaw in (
    ("Rug", 0, 6, 0.6),
    ("Bookshelf", 1, 9, 1.57),
    ("Green wall panelling", 1, 6, 0.3),
    ("Couch seat", 1, 5, 2.4),
    ("Armchair seat", 0, 5, 1.0),
    ("Pouf", 0, 9, -0.6),
    ("Sideboard", 0, 10, 0.0),
):
    p = named(name, k)
    blendling(p["id"], cell, p["color"], p["pattern"], yaw, variant=hash(name) % 4 if False else len(name) % 4)
# A sloppy one on the blue panelling, just splattered
back = named("Blue wall panelling", 3)
blendling(back["id"], 9, (2 << 3) | 6, 0, 0.0, variant=3)
splat_at = cell_point(back, 9, 0.004)

# ---------------------------------------------------------------- paint splat and flying shots
splat_mat = plain("Splat", (1.0, 0.82, 0.3), 0.25)
bpy.ops.mesh.primitive_circle_add(vertices=24, radius=0.55, fill_type="NGON", location=splat_at)
spl = bpy.context.active_object
for i, vtx in enumerate(spl.data.vertices):
    k = 1 + (0.35 if i % 2 else -0.1) + 0.08 * math.sin(i * 2.3)
    vtx.co *= k
spl.rotation_euler = Vector((0, 0, 1)).rotation_difference(b(back["normal"])).to_euler()
spl.data.materials.append(splat_mat)
for i, t in enumerate((0.35, 0.55, 0.75)):
    start = b([2.2, 2.0, 3.2])
    pt = start.lerp(splat_at, t) + Vector((0, 0, math.sin(t * math.pi) * 0.4))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.07 - i * 0.012, location=pt)
    ball = bpy.context.active_object
    ball.data.materials.append(plain("Shot", (1.0, 0.36, 0.45), 0.3, emit=1.5))
    bpy.ops.object.shade_smooth()

# ---------------------------------------------------------------- light and camera
sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = 6
sun.data.color = (1.0, 0.9, 0.75)
sun.data.angle = math.radians(3)
sun.rotation_euler = (Vector((0, 0, 0)) - b([-3.0, 5.0, -9.0])).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(sun)
area = bpy.data.objects.new("Fill", bpy.data.lights.new("Fill", "AREA"))
area.data.energy = 1400
area.data.size = 5
area.location = (0, 0, H - 0.3)
scene.collection.objects.link(area)
lamp = bpy.data.objects.new("Lamp", bpy.data.lights.new("Lamp", "POINT"))
lamp.data.energy = 120
lamp.data.color = (1.0, 0.78, 0.5)
lamp.location = b([-4.2, 2.15, -1.2])
scene.collection.objects.link(lamp)
world = bpy.data.worlds.new("W")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.7, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
scene.world = world

cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
scene.collection.objects.link(cam)
if VIEW == "closeup":
    cam.location = b([-1.6, 1.25, 2.9])
    target = b([-4.0, 0.55, 0.9])
else:
    cam.location = b([3.4, 2.6, 4.5])
    target = b([-0.8, 1.0, -1.8])
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.lens = 32 if VIEW == "closeup" else 20
cam.data.dof.use_dof = False
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES
scene.cycles.max_bounces = 6
try:
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
except Exception:
    scene.cycles.use_denoising = False
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Punchy"
scene.view_settings.exposure = -0.1
scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
scene.render.resolution_percentage = 100
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("KEYART", OUT)
