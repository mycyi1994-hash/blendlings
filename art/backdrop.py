# Renders the view through the Atelier's window: rolling hills, a tree line, a few rooftops and a warm sky.
# Run: blender -b --python art/backdrop.py -- art/build/backdrop.png [samples]
import math
import random
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
OUT = argv[0]
SAMPLES = int(argv[1]) if len(argv) > 1 else 48
rnd = random.Random(11)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def mat(name, rgb, rough=0.8, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Roughness"].default_value = rough
    if emit:
        p.inputs["Emission Color"].default_value = (*rgb, 1)
        p.inputs["Emission Strength"].default_value = emit
    return m


GRASS = [mat("Grass1", (0.18, 0.42, 0.12)), mat("Grass2", (0.3, 0.55, 0.16)), mat("Grass3", (0.12, 0.32, 0.14))]
TREE = [mat("Tree1", (0.07, 0.25, 0.07)), mat("Tree2", (0.12, 0.35, 0.1)), mat("Tree3", (0.2, 0.42, 0.12))]
TRUNK = mat("Trunk", (0.25, 0.15, 0.08))
WALLS = [mat("House1", (0.92, 0.85, 0.72)), mat("House2", (0.85, 0.55, 0.42)), mat("House3", (0.75, 0.8, 0.88))]
ROOF = [mat("Roof1", (0.55, 0.18, 0.12)), mat("Roof2", (0.25, 0.27, 0.35))]

# Ground everywhere, so nothing shows through
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 120, -1.2))
g = bpy.context.active_object
g.scale = (600, 300, 1)
g.data.materials.append(GRASS[0])

# Hills: displaced, subdivided planes at increasing distance
for i, (dist, height, m) in enumerate(((40, 3, GRASS[0]), (70, 7, GRASS[2]), (120, 14, GRASS[1]))):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, dist, -1))
    h = bpy.context.active_object
    h.scale = (300, 140, 1)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.subdivide(number_cuts=60)
    bpy.ops.object.mode_set(mode="OBJECT")
    for v in h.data.vertices:
        x, y = v.co.x, v.co.y
        v.co.z += height * (0.5 + 0.5 * math.sin(x * 0.04 + i * 1.7)) * (0.6 + 0.4 * math.sin(x * 0.11 + i)) * max(0.0, 1 - (abs(y) / 70) ** 2)
    h.data.materials.append(m)
    bpy.ops.object.shade_smooth()

# Trees: cone and sphere crowns along the first ridge
for k in range(70):
    x = rnd.uniform(-90, 90)
    y = rnd.uniform(38, 75)
    z = -1 + 3 * (0.5 + 0.5 * math.sin(x * 0.04)) * 0.8
    s = rnd.uniform(1.6, 3.2)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.15 * s, depth=1.2 * s, location=(x, y, z + 0.6 * s))
    bpy.context.active_object.data.materials.append(TRUNK)
    if rnd.random() < 0.5:
        bpy.ops.mesh.primitive_cone_add(radius1=1.1 * s, depth=3.2 * s, location=(x, y, z + 2.4 * s))
    else:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.3 * s, location=(x, y, z + 2.0 * s))
    crown = bpy.context.active_object
    crown.data.materials.append(rnd.choice(TREE))
    bpy.ops.object.shade_smooth()

# A cluster of little houses
for k in range(9):
    x = rnd.uniform(-35, 35)
    y = rnd.uniform(45, 65)
    z = -1 + 7 * 0.6
    w, d, h = rnd.uniform(3, 6), rnd.uniform(3, 5), rnd.uniform(2.5, 4)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2))
    house = bpy.context.active_object
    house.scale = (w, d, h)
    house.data.materials.append(rnd.choice(WALLS))
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=max(w, d) * 0.75, depth=2, location=(x, y, z + h + 1), rotation=(0, 0, math.pi / 4))
    bpy.context.active_object.data.materials.append(rnd.choice(ROOF))

# Sky
world = bpy.data.worlds.new("Sky")
world.use_nodes = True
nt = world.node_tree
nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputWorld")
sky = nt.nodes.new("ShaderNodeTexSky")
sky.sky_type = "NISHITA"
sky.sun_elevation = math.radians(18)
sky.sun_rotation = math.radians(200)
sky.air_density = 1.2
sky.dust_density = 2.0
bg = nt.nodes.new("ShaderNodeBackground")
bg.inputs[1].default_value = 0.75
nt.links.new(sky.outputs[0], bg.inputs[0])
nt.links.new(bg.outputs[0], out.inputs[0])
scene.world = world

sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
sun.data.energy = 2.2
sun.data.color = (1.0, 0.85, 0.65)
sun.rotation_euler = (math.radians(60), 0, math.radians(200))
scene.collection.objects.link(sun)

cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
scene.collection.objects.link(cam)
cam.location = (0, -6, 9)
cam.rotation_euler = (Vector((0, 80, 6)) - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.lens = 28
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = False  # this Blender build ships without OpenImageDenoise
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = -1.3
scene.render.resolution_x, scene.render.resolution_y = 2048, 1024
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("BACKDROP", OUT)
