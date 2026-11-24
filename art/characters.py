# Builds the four Blendling variants in Blender, each with idle animations, and renders their portraits.
# Run: blender -b --python art/characters.py -- <models_dir> <portraits_dir> [cast.png]
#
# Every variant: faces +X, stands on Z = 0, about 1.2 units long (Blender Z up; glTF turns it into three.js +Y up).
# Materials: "Skin" is repainted at runtime with the player's colour and pattern; "EyeWhite" and "Pupil" are fixed.
# Animations: "Breathe" (shape key), "Tail" (shape key), "Look" (pupils). Variants are cosmetic only.
import math
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
MODELS, PORTRAITS = argv[0], argv[1]
CAST = argv[2] if len(argv) > 2 else None

VARIANTS = {
    "classic": dict(body=(0.38, 0.19, 0.21), hip=(0.25, 0.15, 0.17), head=(0.19, 0.15, 0.16), snout=0.11, casque=(0.15, 0.045, 0.07),
                    leg=0.058, leg_len=1.0, eye=0.052, tail=1.0, spikes=0, color=(0.3, 0.68, 0.32)),
    "puff": dict(body=(0.4, 0.25, 0.25), hip=(0.28, 0.2, 0.2), head=(0.22, 0.18, 0.18), snout=0.1, casque=(0.1, 0.04, 0.05),
                 leg=0.065, leg_len=0.8, eye=0.066, tail=0.75, spikes=0, color=(0.92, 0.55, 0.7)),
    "noodle": dict(body=(0.48, 0.14, 0.16), hip=(0.32, 0.12, 0.13), head=(0.17, 0.13, 0.13), snout=0.13, casque=(0.12, 0.035, 0.05),
                   leg=0.045, leg_len=1.05, eye=0.048, tail=1.35, spikes=0, color=(0.95, 0.75, 0.25)),
    "crest": dict(body=(0.38, 0.19, 0.22), hip=(0.25, 0.15, 0.17), head=(0.19, 0.15, 0.17), snout=0.11, casque=(0.2, 0.05, 0.14),
                  leg=0.058, leg_len=1.0, eye=0.052, tail=1.0, spikes=7, color=(0.35, 0.5, 0.9)),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, rough=0.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = rough
    return m


def build(name, v):
    scene = bpy.context.scene
    SKIN = material("Skin", (0.85, 0.85, 0.85))
    EYE = material("EyeWhite", (0.95, 0.95, 0.93), 0.25)
    PUPIL = material("Pupil", (0.02, 0.02, 0.03), 0.2)

    mb = bpy.data.metaballs.new("Meta")
    mb.resolution = 0.025
    mb.render_resolution = 0.018
    mb.threshold = 0.6
    meta = bpy.data.objects.new("Meta", mb)
    scene.collection.objects.link(meta)

    def ell(co, r, stiff=2.0, rot=None):
        e = mb.elements.new(type="ELLIPSOID")
        e.co = Vector(co)
        e.size_x, e.size_y, e.size_z = r
        e.radius = 1.0
        e.stiffness = stiff
        if rot:
            e.rotation = rot

    def ball(co, r, stiff=2.0):
        e = mb.elements.new(type="BALL")
        e.co = Vector(co)
        e.radius = r
        e.stiffness = stiff

    def capsule(a, b, r, stiff=2.2):
        a, b = Vector(a), Vector(b)
        e = mb.elements.new(type="CAPSULE")
        d = b - a
        e.co = (a + b) / 2
        e.size_x = d.length / 2
        e.radius = r
        e.stiffness = stiff
        e.rotation = Vector((1, 0, 0)).rotation_difference(d.normalized())

    bx, by, bz = v["body"]
    stretch = bx / 0.38
    L = v["leg_len"]
    body_z = 0.27 * (0.85 + 0.15 * L)
    ell((0.0, 0, body_z), v["body"])
    ell((-0.14 * stretch, 0, body_z + 0.04), v["hip"])
    ell((0.06, 0, body_z + bz * 0.62), (bx * 0.78, by * 0.37, 0.1))  # dorsal ridge
    if name == "noodle":
        ell((-0.3, 0, body_z + 0.02), (0.22, 0.12, 0.13))
    neck_x = 0.24 * stretch
    ell((neck_x, 0, body_z + 0.05), (0.18, by * 0.8, 0.15))
    hx = 0.4 * stretch
    ell((hx, 0, body_z + 0.07), v["head"])
    ell((hx + 0.15, 0, body_z + 0.04), (v["snout"], v["head"][1] * 0.66, 0.09))
    ell((hx - 0.08, 0, body_z + 0.14 + v["casque"][2] * 0.35), v["casque"], stiff=2.5,
        rot=Vector((0, 1, 0)).rotation_difference(Vector((0.3, 1, 0)).normalized()))
    for k in range(v["spikes"]):
        x = 0.27 - k * 0.062
        ell((x, 0, body_z + bz * 0.62 + 0.05), (0.04, 0.025, 0.07), stiff=2.6)
    eye_r = v["eye"]
    for s in (-1, 1):
        ball((hx + 0.06, (v["head"][1] - 0.03) * s, body_z + 0.1), eye_r * 1.65, stiff=2.6)
    for side in (-1, 1):
        for fx, kx in ((0.18 * stretch, 0.24 * stretch), (-0.18 * stretch, -0.14 * stretch)):
            knee_z = 0.12 * L
            capsule((fx, by * 0.63 * side, body_z - 0.07), (kx, (by + 0.02) * side, knee_z), v["leg"])
            capsule((kx, (by + 0.02) * side, knee_z), (kx + 0.03, (by + 0.03) * side, 0.03), v["leg"] * 0.86)
            ell((kx + 0.05, (by + 0.03) * side, 0.025), (0.06, 0.045, 0.025), stiff=2.5)

    bpy.context.view_layer.objects.active = meta
    meta.select_set(True)
    bpy.ops.object.convert(target="MESH")
    body = bpy.context.view_layer.objects.active

    # tail
    cu = bpy.data.curves.new("TailCurve", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.055 * (by / 0.19) ** 0.5
    cu.bevel_resolution = 6
    cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER")
    t = v["tail"]
    x0 = -0.26 * stretch
    pts = [(x0, 0, body_z + 0.03, 1.1), (x0 - 0.24 * t, 0, body_z - 0.02, 0.85), (x0 - 0.36 * t, 0, 0.1, 0.65),
           (x0 - 0.26 * t, 0, 0.03, 0.5), (x0 - 0.16 * t, 0, 0.1, 0.38), (x0 - 0.24 * t, 0, 0.17, 0.28), (x0 - 0.31 * t, 0, 0.11, 0.2)]
    if t > 1.2:  # an extra coil
        pts += [(x0 - 0.27 * t, 0, 0.07, 0.15), (x0 - 0.23 * t, 0, 0.11, 0.12)]
    sp.bezier_points.add(len(pts) - 1)
    for bp, (x, y, z, r) in zip(sp.bezier_points, pts):
        bp.co = (x, y, z)
        bp.radius = r
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    tail = bpy.data.objects.new("Tail", cu)
    scene.collection.objects.link(tail)
    bpy.ops.object.select_all(action="DESELECT")
    tail.select_set(True)
    bpy.context.view_layer.objects.active = tail
    bpy.ops.object.convert(target="MESH")

    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    tail.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    skin = bpy.context.view_layer.objects.active
    skin.name = f"Blendling_{name}"
    skin.data.remesh_voxel_size = 0.012
    bpy.ops.object.voxel_remesh()
    sm = skin.modifiers.new("Smooth", "CORRECTIVE_SMOOTH")
    sm.iterations = 8
    dec = skin.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.22
    bpy.ops.object.modifier_apply(modifier="Smooth")
    bpy.ops.object.modifier_apply(modifier="Decimate")
    skin.data.shade_smooth()
    skin.data.materials.append(SKIN)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")

    # ---------------------------------------------------------------- shape keys
    skin.shape_key_add(name="Basis")
    me = skin.data
    me.calc_normals_split() if hasattr(me, "calc_normals_split") else None
    breathe = skin.shape_key_add(name="Breathe")
    curl = skin.shape_key_add(name="TailCurl")
    tail_start = x0 - 0.05
    tail_end = min(p[0] for p in pts)
    pivot = Vector((tail_start, 0, 0.18))
    for i, vert in enumerate(me.vertices):
        co = vert.co
        w = max(0.0, 1 - abs(co.x) / (bx + 0.05)) * (1.0 if co.z > 0.12 else 0.0)
        breathe.data[i].co = co + vert.normal * 0.018 * w
        if co.x < tail_start and co.z < body_z + 0.1:
            k = min(1.0, (tail_start - co.x) / max(0.05, tail_start - tail_end))
            ang = -0.45 * k
            rel = co - pivot
            rot = Matrix.Rotation(ang, 3, "Y")
            curl.data[i].co = pivot + rot @ rel
        else:
            curl.data[i].co = co

    # ---------------------------------------------------------------- eyes
    pupils = []
    for s in (-1, 1):
        ex, ey, ez = hx + 0.085, (v["head"][1] + 0.025) * s, body_z + 0.105
        bpy.ops.mesh.primitive_uv_sphere_add(radius=eye_r, segments=24, ring_count=16, location=(ex, ey, ez))
        e = bpy.context.active_object
        e.name = f"Eye_{name}_{'L' if s > 0 else 'R'}"
        e.data.shade_smooth()
        e.data.materials.append(EYE)
        e.parent = skin
        bpy.ops.mesh.primitive_uv_sphere_add(radius=eye_r * 0.5, segments=16, ring_count=10, location=(ex + eye_r * 0.6, ey + eye_r * 0.65 * s, ez + 0.005))
        p = bpy.context.active_object
        p.name = f"Pupil_{name}_{'L' if s > 0 else 'R'}"
        p.data.shade_smooth()
        p.data.materials.append(PUPIL)
        p.parent = skin
        pupils.append(p)

    # ---------------------------------------------------------------- animation (24 fps)
    scene.render.fps = 24
    keys = skin.data.shape_keys
    keys.use_relative = True
    kb = keys.key_blocks["Breathe"]
    for f, val in ((1, 0.0), (36, 1.0), (72, 0.0)):
        kb.value = val
        kb.keyframe_insert("value", frame=f)
    kt = keys.key_blocks["TailCurl"]
    for f, val in ((1, 0.0), (60, 1.0), (96, 0.2), (144, 0.0)):
        kt.value = val
        kt.keyframe_insert("value", frame=f)
    if keys.animation_data and keys.animation_data.action:
        keys.animation_data.action.name = f"Idle_{name}"
    for p in pupils:
        base = p.location.copy()
        for f, dx, dz in ((1, 0, 0), (40, 0.012, 0.004), (80, -0.006, -0.004), (120, 0, 0)):
            p.location = base + Vector((dx, 0, dz))
            p.keyframe_insert("location", frame=f)
        p.animation_data.action.name = f"Look_{name}_{p.name[-1]}"
    scene.frame_start, scene.frame_end = 1, 144
    tris = sum(len(p.vertices) - 2 for p in skin.data.polygons)
    return skin, SKIN, tris


def export(path):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_apply=False,
        export_yup=True,
        export_animations=True,
        export_morph=True,
        export_morph_normal=False,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
    )


def studio(target, dist, lens=50, transparent=True, size=(512, 512), samples=48):
    scene = bpy.context.scene
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    cam.location = target + Vector((dist * 0.75, -dist, dist * 0.45))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    scene.camera = cam
    key = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "AREA"))
    key.data.energy = 120
    key.data.size = 2
    key.location = target + Vector((1.5, -1.5, 2.0))
    key.rotation_euler = (target - key.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(key)
    rim = bpy.data.objects.new("Rim", bpy.data.lights.new("Rim", "AREA"))
    rim.data.energy = 80
    rim.data.size = 1.5
    rim.location = target + Vector((-1.5, 1.2, 1.2))
    rim.rotation_euler = (target - rim.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(rim)
    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.9, 0.92, 0.95, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.25
    scene.world = world
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.film_transparent = transparent
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"


import json

report = {}
for name, v in VARIANTS.items():
    reset()
    skin, SKIN, tris = build(name, v)
    export(f"{MODELS}/blendling-{name}.glb")
    report[name] = tris
    # portrait
    SKIN.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*v["color"], 1)
    bpy.context.scene.frame_set(36)
    studio(Vector((0.08, 0, 0.22)), 1.6)
    bpy.context.scene.render.filepath = f"{PORTRAITS}/blendling-{name}.png"
    bpy.ops.render.render(write_still=True)
print("CHARACTERS", json.dumps(report))

if CAST:
    reset()
    for i, (name, v) in enumerate(VARIANTS.items()):
        bpy.ops.import_scene.gltf(filepath=f"{MODELS}/blendling-{name}.glb")
        for o in bpy.context.selected_objects:
            if o.parent is None:
                o.location = (0, (i - 1.5) * 0.85, 0)
                o.rotation_euler = (0, 0, math.radians(-25 + i * 8))
            if o.type == "MESH" and o.data.materials and o.data.materials[0].name.startswith("Skin"):
                m = material(f"Cast{name}", v["color"])
                o.data.materials[0] = m
    bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.data.materials.append(material("Floor", (0.55, 0.42, 0.3), 0.8))
    studio(Vector((0, 0, 0.3)), 3.6, lens=40, transparent=False, size=(1920, 1080), samples=96)
    bpy.context.scene.render.filepath = CAST
    bpy.ops.render.render(write_still=True)
    print("CAST", CAST)
