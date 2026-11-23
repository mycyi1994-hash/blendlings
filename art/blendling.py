# Builds the Blendling character in Blender and exports web/public/models/blendling.glb.
# Run: blender -b --python art/blendling.py -- <out.glb> [preview.png]
#
# Conventions (Blender, Z up): the model faces +X, stands on Z = 0, about 1.2 units long.
# glTF export turns this into three.js +X forward, +Y up.
# Materials: "Skin" is repainted at runtime (paint colour + pattern), "EyeWhite" and "Pupil" are fixed.
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = argv[0] if argv else "blendling.glb"
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, rough=0.55, sss=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    if sss:
        b.inputs["Subsurface Weight"].default_value = sss
    return m


SKIN = material("Skin", (0.85, 0.85, 0.85), 0.5)
EYE = material("EyeWhite", (0.95, 0.95, 0.93), 0.25)
PUPIL = material("Pupil", (0.02, 0.02, 0.03), 0.2)


# ---------------------------------------------------------------- body from metaballs
mb = bpy.data.metaballs.new("BodyMeta")
mb.resolution = 0.025
mb.render_resolution = 0.018
mb.threshold = 0.6
body_obj = bpy.data.objects.new("BodyMeta", mb)
scene.collection.objects.link(body_obj)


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


def capsule(a, b, r, stiff=2.0):
    a, b = Vector(a), Vector(b)
    e = mb.elements.new(type="CAPSULE")
    d = b - a
    e.co = (a + b) / 2
    e.size_x = d.length / 2
    e.radius = r
    e.stiffness = stiff
    e.rotation = Vector((1, 0, 0)).rotation_difference(d.normalized())


# Laterally flattened, high-backed chameleon body
ell((0.0, 0, 0.27), (0.38, 0.19, 0.21))
ell((-0.14, 0, 0.31), (0.25, 0.15, 0.17))
ell((0.06, 0, 0.40), (0.30, 0.07, 0.10))  # dorsal ridge
ell((0.24, 0, 0.32), (0.18, 0.15, 0.15))  # neck, fuses body and head
# Head, snout, swept-back casque
ell((0.40, 0, 0.34), (0.19, 0.15, 0.16))
ell((0.55, 0, 0.31), (0.11, 0.10, 0.09))
ell((0.30, 0, 0.47), (0.15, 0.045, 0.07), stiff=2.5, rot=Vector((0, 1, 0)).rotation_difference(Vector((0.3, 1, 0)).normalized()))
# Eye turrets
for s in (-1, 1):
    ball((0.46, 0.12 * s, 0.37), 0.085, stiff=2.6)
# Short, sturdy legs: shoulder -> elbow -> foot, splayed like a chameleon's
for side in (-1, 1):
    for fx, kx in ((0.18, 0.24), (-0.18, -0.14)):
        capsule((fx, 0.12 * side, 0.20), (kx, 0.21 * side, 0.12), 0.058, stiff=2.2)
        capsule((kx, 0.21 * side, 0.12), (kx + 0.03, 0.22 * side, 0.03), 0.05, stiff=2.2)
        ell((kx + 0.05, 0.22 * side, 0.025), (0.06, 0.045, 0.025), stiff=2.5)

bpy.context.view_layer.objects.active = body_obj
body_obj.select_set(True)
bpy.ops.object.convert(target="MESH")
body = bpy.context.view_layer.objects.active
body.name = "Body"

# ---------------------------------------------------------------- curled tail from a curve
cu = bpy.data.curves.new("TailCurve", "CURVE")
cu.dimensions = "3D"
cu.bevel_depth = 0.055
cu.bevel_resolution = 6
cu.use_fill_caps = True
sp = cu.splines.new("BEZIER")
# Out of the hips, down and back, then a tight spiral curl
pts = [
    (-0.26, 0.0, 0.30, 1.1),
    (-0.50, 0.0, 0.25, 0.85),
    (-0.62, 0.0, 0.10, 0.65),
    (-0.52, 0.0, 0.00 + 0.03, 0.5),
    (-0.42, 0.0, 0.10, 0.38),
    (-0.50, 0.0, 0.17, 0.28),
    (-0.57, 0.0, 0.11, 0.2),
]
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

# ---------------------------------------------------------------- merge skin, remesh, smooth
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
tail.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
skin = bpy.context.view_layer.objects.active
skin.name = "Blendling"
skin.data.remesh_voxel_size = 0.012
bpy.ops.object.voxel_remesh()
sm = skin.modifiers.new("Smooth", "CORRECTIVE_SMOOTH")
sm.iterations = 8
sm.smooth_type = "LENGTH_WEIGHTED"
dec = skin.modifiers.new("Decimate", "DECIMATE")
dec.ratio = 0.22
bpy.ops.object.modifier_apply(modifier="Smooth")
bpy.ops.object.modifier_apply(modifier="Decimate")
bpy.ops.object.shade_smooth()
skin.data.materials.append(SKIN)

# UVs for the paint pattern
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- eyes
for s in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.052, segments=24, ring_count=16, location=(0.485, 0.175 * s, 0.375))
    e = bpy.context.active_object
    e.name = f"Eye{'L' if s > 0 else 'R'}"
    bpy.ops.object.shade_smooth()
    e.data.materials.append(EYE)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.026, segments=16, ring_count=10, location=(0.515, 0.215 * s, 0.38))
    p = bpy.context.active_object
    p.name = f"Pupil{'L' if s > 0 else 'R'}"
    bpy.ops.object.shade_smooth()
    p.data.materials.append(PUPIL)
    p.parent = skin
    e.parent = skin

# Centre: feet on the ground, midpoint at the origin
skin.location = (-0.0, 0, 0)
tris = sum(len(p.vertices) - 2 for p in skin.data.polygons)
print(f"BLENDLING skin triangles: {tris}")

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_apply=True,
    export_yup=True,
    export_materials="EXPORT",
    export_normals=True,
    export_texcoords=True,
)
print("BLENDLING exported", OUT)

# ---------------------------------------------------------------- optional preview render
if PREVIEW:
    SKIN.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.25, 0.65, 0.3, 1)
    bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.data.materials.append(material("Floor", (0.8, 0.75, 0.65), 0.8))
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    cam.location = (1.1, -1.55, 0.75)
    d = Vector((0.0, 0.0, 0.3)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 50
    scene.camera = cam
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(30))
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.85, 0.9, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    scene.world = world
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y = 640, 420
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print("BLENDLING preview", PREVIEW)
