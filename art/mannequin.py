# blender -b --python art/mannequin.py -- web/public/models web/public/img art/build
#
# Builds the Blendling player character: a chubby, faceless, smooth mannequin ("통통한 졸라맨" made of soft balls),
# rigs and animates it, exports web/public/models/blendling.glb and renders its portrait and pose thumbnails.
# The optional third argument (a review folder, gitignored) also gets a cast shot and deformation check sheets.
#
# Built in Blender's Z-up space facing -Y, so after the default +Y-up glTF export it faces +Z in three.js,
# with +Y up and the origin on the floor between the feet. Height is 0.872 m (the game scales it).
#
# Mesh: one skinned mesh made of closed shells (head, torso, neck, capsule limb segments, mitten hands, feet),
#   subdivided once and smooth shaded, with no face, so a well-painted body has nothing that gives it away.
#   Materials are fully matte, like the room's surfaces. Each limb segment is rigid to its bone and ends in a ball
#   centred on its joint, so
#   elbows, knees, shoulders and hips stay round and closed at any angle; the torso is weighted over hips/spine/chest.
# Materials: "Head", "Torso" (torso + neck), "Arms" (arms + hands), "Legs" (legs + feet) are painted by the game.
# UVs, in metres (1 UV unit = 1 m of surface; textures should repeat): on every part U runs around the part and
#   V along it. U is the angle around the part times its largest girth / 2pi (u = 0 at the front, seam at the
#   back, or under the sole for feet), so lines of constant U are the vertex columns and a texture that varies
#   along U (stripes) runs straight down the body and limbs. V is arc length along the part, increasing upward on
#   head, torso, arms and legs and from heel to toe on feet.
# Animations (24 fps): "Walk" 1.0 s, "Wave" 1.5 s and "Climb" 1.0 s loops, and "Hang" and
#   "Pose_Stand/Crouch/Sit/Star/Curl/Lie" 2.5 s breathing loops. In every pose the lowest point is on the floor (y = 0) on every frame; all poses except
#   Stand are also centred over the origin.
import json
import math
import os
import struct
import sys
import time

import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
MODELS = argv[0] if len(argv) > 0 else "web/public/models"
IMGS = argv[1] if len(argv) > 1 else "web/public/img"
BUILD = argv[2] if len(argv) > 2 else None
GLB = os.path.join(MODELS, "blendling.glb")
SKIP = set(os.environ.get("MANNEQUIN_SKIP", "").split(","))  # dev shortcut: any of img, check, uv, cast
FPS = 24
R = math.radians
T0 = time.time()


def log(msg):
    print(f"[{time.time() - T0:6.1f}s] {msg}", flush=True)


def lin(hexstr):
    """sRGB hex -> linear RGB tuple."""
    c = [int(hexstr[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# ------------------------------------------------------------------------------------------------ body plan
# Blender metres, Z up, facing -Y; the character's left (.L) is +X.
HEAD_C, HEAD_R = Vector((0, 0, 0.768)), (0.102, 0.098, 0.104)  # radii x, y, z; top of head at z = 0.872
ARM_OUT = R(18)  # rest angle of the arms away from the body
ARM_DIR = Vector((math.sin(ARM_OUT), 0, -math.cos(ARM_OUT)))
SH = Vector((0.094, 0.0, 0.552))  # left shoulder pivot
UA_LEN, FA_LEN, HAND_LEN = 0.112, 0.1, 0.082
EL = SH + ARM_DIR * UA_LEN
WR = EL + ARM_DIR * FA_LEN
HIP = Vector((0.066, 0.0, 0.31))
KNEE = Vector((0.066, 0.0, 0.19))
ANK = Vector((0.068, 0.0, 0.07))
TOE = Vector((0.068, -0.08, 0.028))
R_SH, R_EL, R_FA, R_WR = 0.042, 0.038, 0.035, 0.031  # shoulder ball, elbow ball, forearm start, wrist
R_HIP, R_KN, R_SN, R_AN = 0.057, 0.05, 0.046, 0.041  # hip ball, knee ball, shin start, ankle

BONES = [  # name, head, tail, parent, connected  (parents listed before children)
    ("root", (0, 0, 0), (0, 0, 0.12), None, False),
    ("hips", (0, 0, 0.33), (0, 0, 0.42), "root", False),
    ("spine", (0, 0, 0.42), (0, 0, 0.49), "hips", True),
    ("chest", (0, 0, 0.49), (0, 0, 0.62), "spine", True),
    ("neck", (0, 0, 0.62), (0, 0, 0.69), "chest", True),
    ("head", (0, 0, 0.69), (0, 0, 0.872), "neck", True),
]
for side, sx in (("L", 1), ("R", -1)):
    m = lambda v: Vector((v.x * sx, v.y, v.z))
    BONES += [
        (f"upper_arm.{side}", m(SH), m(EL), "chest", False),
        (f"forearm.{side}", m(EL), m(WR), f"upper_arm.{side}", True),
        (f"hand.{side}", m(WR), m(WR + ARM_DIR * HAND_LEN), f"forearm.{side}", True),
        (f"thigh.{side}", m(HIP), m(KNEE), "hips", False),
        (f"shin.{side}", m(KNEE), m(ANK), f"thigh.{side}", True),
        (f"foot.{side}", m(ANK), m(TOE), f"shin.{side}", True),
    ]
BONE = {b[0]: (Vector(b[1]), Vector(b[2]), b[3]) for b in BONES}
MATS = ["Head", "Torso", "Arms", "Legs"]


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def neck_weights(p):
    """The neck tube bends from the chest through the neck into the head, so it never shows as a stiff stalk."""
    wc = 1 - smoothstep(0.6, 0.65, p.z)
    wh = smoothstep(0.665, 0.715, p.z)
    return {"chest": wc, "neck": max(0.0, 1 - wc - wh), "head": wh}


def torso_weights(p):
    wh = 1 - smoothstep(0.39, 0.46, p.z)
    wc = smoothstep(0.47, 0.545, p.z)
    return {"hips": wh, "spine": max(0.0, 1 - wh - wc), "chest": wc}


# ------------------------------------------------------------------------------------------------ mesh builder
class Builder:
    def __init__(self):
        self.verts, self.weights = [], []
        self.faces, self.uvs, self.mats, self.smooth = [], [], [], []

    def lathe(self, A, D, S, rings, seg, mat, weight, smooth=False, v_start=0.0, floor=None):
        """Closed surface around the axis A + D*t. rings: (t, front, back, side+, side-); zero radii = a pole.
        S is the 'front' direction (u = 0); the UV seam runs along -S. Returns V at the last ring."""
        D = D.normalized()
        S = (S - D * S.dot(D)).normalized()
        W = D.cross(S)
        pts_all = []
        for t, sf, sb, wp, wn in rings:
            c = A + D * t
            if max(sf, sb, wp, wn) < 1e-7:
                pts_all.append(c)
                continue
            pts = []
            for k in range(seg):
                phi = math.pi + 2 * math.pi * k / seg  # k = 0 at the back seam, k = seg/2 at the front
                cs, sn = math.cos(phi), math.sin(phi)
                p = c + S * ((sf if cs >= 0 else sb) * cs) + W * ((wp if sn >= 0 else wn) * sn)
                if floor is not None and p.z < floor:
                    p.z = floor
                pts.append(p)
            pts_all.append(pts)
        # U: arc length around the widest ring, per vertex column, centred on the front
        widest = max((p for p in pts_all if not isinstance(p, Vector)), key=lambda q: sum((q[(k + 1) % seg] - q[k]).length for k in range(seg)))
        cum = [0.0]
        for k in range(seg):
            cum.append(cum[-1] + (widest[(k + 1) % seg] - widest[k]).length)
        col_u = [c - cum[seg // 2] for c in cum]
        # V: mean meridian arc length
        ring_v = [v_start]
        for a, b in zip(pts_all, pts_all[1:]):
            if isinstance(a, Vector) or isinstance(b, Vector):
                pole, ring = (a, b) if isinstance(a, Vector) else (b, a)
                d = sum((pole - q).length for q in ring) / seg
            else:
                d = sum((a[k] - b[k]).length for k in range(seg)) / seg
            ring_v.append(ring_v[-1] + d)
        w = weight if callable(weight) else (lambda p, b=weight: {b: 1.0})
        idx = [self._v(p, w) if isinstance(p, Vector) else [self._v(q, w) for q in p] for p in pts_all]
        for j in range(len(pts_all) - 1):
            a, b, va, vb = idx[j], idx[j + 1], ring_v[j], ring_v[j + 1]
            for k in range(seg):
                k1 = (k + 1) % seg
                u0, u1 = col_u[k], col_u[k + 1]
                if isinstance(a, int):
                    self._f((a, b[k1], b[k]), [((u0 + u1) / 2, va), (u1, vb), (u0, vb)], mat, smooth)
                elif isinstance(b, int):
                    self._f((a[k], a[k1], b), [(u0, va), (u1, va), ((u0 + u1) / 2, vb)], mat, smooth)
                else:
                    self._f((a[k], a[k1], b[k1], b[k]), [(u0, va), (u1, va), (u1, vb), (u0, vb)], mat, smooth)
        return ring_v[-1]

    def capsule(self, P0, P1, r0, r1, seg, mat, bone, n0=3, n1=3, nb=2, bulge=0.0, v_start=0.0, S=Vector((0, -1, 0))):
        """Rounded cone from a ball of radius r0 at P0 to a ball of radius r1 at P1 (V = v_start at P0)."""
        L = (P1 - P0).length
        prof = [(-r0 * math.cos(R(90) * i / n0), r0 * math.sin(R(90) * i / n0)) for i in range(n0 + 1)]
        prof += [(s * L, r0 + (r1 - r0) * s + bulge * math.sin(math.pi * s)) for s in (i / nb for i in range(1, nb))]
        prof += [(L + r1 * math.cos(R(90) * i / n1), r1 * math.sin(R(90) * i / n1)) for i in range(n1, -1, -1)]
        cap = 2 * n0 * r0 * math.sin(math.pi / (4 * n0))  # meridian length of the first cap
        self.lathe(P0, P1 - P0, S, [(t, r, r, r, r) for t, r in prof], seg, mat, bone, v_start=v_start - cap)
        return v_start + math.hypot(L, r1 - r0)

    def _v(self, p, wfn):
        self.verts.append(p.copy())
        self.weights.append(wfn(p))
        return len(self.verts) - 1

    def _f(self, idx, uv, mat, smooth):
        self.faces.append(idx)
        self.uvs.append(uv)
        self.mats.append(MATS.index(mat))
        self.smooth.append(smooth)


def ellipsoid_rings(n, rs, rw, rd):
    """Rings of an ellipsoid: rd = half length along the axis, rs/rw = cross-section radii."""
    return [(-rd * math.cos(math.pi * i / n), rs * math.sin(math.pi * i / n), rs * math.sin(math.pi * i / n),
             rw * math.sin(math.pi * i / n), rw * math.sin(math.pi * i / n)) for i in range(n + 1)]


def build_body(B):
    up, front = Vector((0, 0, 1)), Vector((0, -1, 0))
    # head: a small ball, a little fuller below the equator (cheeks)
    hx, hy, hz = HEAD_R
    rings = []
    for i in range(13):
        th = math.pi * i / 12
        s = math.sin(th) * (1.0 + 0.035 * math.sin(th) ** 2 * (1 if i < 6 else 0.3))
        rings.append((-hz * math.cos(th), hy * s, hy * s, hx * s, hx * s))
    B.lathe(HEAD_C, up, front, rings, 18, "Head", "head", v_start=HEAD_C.z - hz)
    # torso: a pear, widest low at the belly, rounded at the crotch and closing under the head
    prof = [  # z, front, back, half width
        (0.262, 0.0, 0.0, 0.0), (0.27, 0.04, 0.038, 0.053), (0.284, 0.07, 0.067, 0.085), (0.306, 0.09, 0.085, 0.106),
        (0.338, 0.102, 0.093, 0.116), (0.375, 0.106, 0.094, 0.116), (0.42, 0.104, 0.09, 0.112),
        (0.468, 0.097, 0.086, 0.104), (0.515, 0.088, 0.08, 0.095), (0.556, 0.078, 0.074, 0.084),
        (0.594, 0.068, 0.066, 0.071), (0.628, 0.054, 0.053, 0.055), (0.652, 0.034, 0.032, 0.033), (0.664, 0.0, 0.0, 0.0),
    ]
    B.lathe(Vector((0, 0, 0)), up, front, [(z, f, b, w, w) for z, f, b, w in prof], 16, "Torso", torso_weights, v_start=0.262)
    # neck (mostly hidden under the head)
    B.capsule(Vector((0, 0, 0.6)), Vector((0, 0, 0.71)), 0.048, 0.048, 12, "Torso", neck_weights, n0=2, n1=2, nb=4, v_start=0.6)
    for sx, side in ((1, "L"), (-1, "R")):
        m = lambda v: Vector((v.x * sx, v.y, v.z))
        # mitten hand: a flat rounded paddle with a thumb nub on the front; built tip -> wrist so V runs upward
        tip = WR + ARM_DIR * HAND_LEN
        hand = [(t, 0.04 * s, 0.04 * s, 0.028 * s, 0.028 * s) for t, s in
                ((0, 0), (0.01, 0.56), (0.025, 0.83), (0.045, 0.98), (0.065, 1.0), (0.083, 0.88), (0.098, 0.6), (0.106, 0))]
        B.lathe(m(tip), m(-ARM_DIR), front, hand, 10, "Arms", f"hand.{side}", v_start=tip.z)
        th = m(WR + ARM_DIR * 0.032) + Vector((0, -0.04, 0))
        B.lathe(th, (m(ARM_DIR) * 0.7 + front).normalized(), up, ellipsoid_rings(4, 0.016, 0.014, 0.02), 8, "Arms", f"hand.{side}", v_start=th.z)
        # arm, built wrist -> shoulder; the upper arm owns the visible elbow ball, the forearm tucks into it
        v = B.capsule(m(WR), m(EL), R_WR, R_FA, 10, "Arms", f"forearm.{side}", n0=3, n1=2, bulge=0.002, v_start=WR.z)
        B.capsule(m(EL), m(SH), R_EL, R_SH, 10, "Arms", f"upper_arm.{side}", n0=3, n1=3, bulge=0.004, v_start=v)
        # leg, built ankle -> hip; the thigh owns the visible knee ball
        v = B.capsule(m(ANK), m(KNEE), R_AN, R_SN, 12, "Legs", f"shin.{side}", n0=2, n1=2, bulge=0.003, v_start=ANK.z)
        B.capsule(m(KNEE), m(HIP), R_KN, R_HIP, 12, "Legs", f"thigh.{side}", n0=3, n1=3, bulge=0.006, v_start=v)
        # foot: a rounded stubby shoe with a flat sole at z = 0; axis heel -> toe, UV seam under the sole
        heel = m(Vector((ANK.x, 0.048, 0.031)))
        foot = [(t, top, bot, w, w) for t, w, top, bot in
                ((0.0, 0.0, 0.0, 0.0), (0.01, 0.027, 0.027, 0.027), (0.031, 0.041, 0.04, 0.036), (0.062, 0.046, 0.042, 0.036),
                 (0.095, 0.049, 0.037, 0.036), (0.12, 0.046, 0.029, 0.032), (0.136, 0.034, 0.02, 0.023), (0.143, 0.0, 0.0, 0.0))]
        B.lathe(heel, Vector((0, -1, 0)), up, foot, 12, "Legs", f"foot.{side}", floor=0.0, v_start=0.0)


def make_mesh(B):
    me = bpy.data.meshes.new("Blendling")
    me.from_pydata([tuple(v) for v in B.verts], [], B.faces)
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    li = 0
    for poly, fuv, mi, sm in zip(me.polygons, B.uvs, B.mats, B.smooth):
        poly.material_index = mi
        poly.use_smooth = True  # smooth everywhere: no facets
        for c in fuv:
            uv.data[li].uv = c
            li += 1
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return me


def material(name, color, rough=0.9):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = rough
    for key in ("Specular IOR Level", "Specular"):  # matte like the room: no glossy highlight
        if key in p.inputs:
            p.inputs[key].default_value = 0.15
    return m


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    B = Builder()
    build_body(B)
    me = make_mesh(B)
    mats = {}
    for name in MATS:
        mats[name] = material(name, lin("d4d4d0"))
        me.materials.append(mats[name])
    arm_data = bpy.data.armatures.new("Rig")
    arm = bpy.data.objects.new("Blendling", arm_data)
    scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for name, h, t, parent, conn in BONES:
        eb = arm_data.edit_bones.new(name)
        eb.head, eb.tail = Vector(h), Vector(t)
        eb.roll = 0
        if parent:
            eb.parent = arm_data.edit_bones[parent]
            eb.use_connect = conn
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    body = bpy.data.objects.new("BlendlingMesh", me)
    scene.collection.objects.link(body)
    body.parent = arm
    groups = {name: body.vertex_groups.new(name=name) for name, *_ in BONES}
    for i, w in enumerate(B.weights):
        for bone, val in w.items():
            if val > 1e-4:
                groups[bone].add([i], val, "REPLACE")
    # one Catmull-Clark level, applied before skinning: round silhouettes; weights and UVs are interpolated
    bpy.context.view_layer.objects.active = body
    sub = body.modifiers.new("Smooth", "SUBSURF")
    sub.levels = sub.render_levels = 1
    sub.uv_smooth = "PRESERVE_BOUNDARIES"
    bpy.ops.object.modifier_apply(modifier=sub.name)
    mod = body.modifiers.new("Rig", "ARMATURE")
    mod.object = arm
    mod.use_deform_preserve_volume = False  # plain linear blend skinning, like three.js
    return arm, body, mats, sum(len(p.vertices) - 2 for p in body.data.polygons)


# ------------------------------------------------------------------------------------------------ posing
# A pose spec maps bone -> either an Euler (degrees, XYZ) applied in armature axes relative to the parent's pose,
# or {"aim": world direction} to point the bone along a direction in armature space.
# "_ik": {side: (target(J) -> wrist position, pole direction or None for "elbow out")} places the hands with a
# two-bone arm IK, where J holds the posed joint positions (J["knee.L"], ...). "_loc" shifts the hips (metres).
def sym(d):
    out = dict(d)
    for k, v in d.items():
        if k.endswith(".L") and k[:-2] + ".R" not in d:
            if isinstance(v, dict):
                a = v["aim"]
                out[k[:-2] + ".R"] = {"aim": (-a[0], a[1], a[2]), "twist": -v.get("twist", 0)}
            else:
                out[k[:-2] + ".R"] = (v[0], -v[1], -v[2])
    return out


def add(spec, bone, delta):
    a = spec.get(bone, (0, 0, 0))
    spec[bone] = tuple(x + y for x, y in zip(a, delta))


def mirror_x(v):
    return Vector((-v[0], v[1], v[2]))


def solve(spec, offset):
    """Forward kinematics with aims and arm IK. Returns parent-relative rotations and posed joint positions."""
    def run(over):
        P, rel, J = {}, {}, {}
        for name, (h, t, parent) in BONE.items():
            Pp = P[parent] if parent else Matrix.Identity(3)
            e = over.get(name, spec.get(name, (0, 0, 0)))
            if isinstance(e, dict):
                aim = Vector(e["aim"]).normalized()
                Wm = Matrix.Rotation(R(e.get("twist", 0)), 3, aim) @ (t - h).normalized().rotation_difference(aim).to_matrix()
                Rm = Pp.inverted() @ Wm
            else:
                Rm = Euler([R(a) for a in e], "XYZ").to_matrix()
            P[name], rel[name] = Pp @ Rm, Rm
            if parent:
                ph = BONE[parent][0]
                J[name] = J[parent] + Pp @ (h - ph)
            else:
                J[name] = h.copy()
            if name == "hips":
                J[name] = J[name] + Vector(spec.get("_loc", (0, 0, 0))) + offset
        joints = dict(J)
        for side in ("L", "R"):
            joints[f"knee.{side}"] = J[f"shin.{side}"]
            joints[f"ankle.{side}"] = J[f"foot.{side}"]
            joints[f"hip.{side}"] = J[f"thigh.{side}"]
            joints[f"shoulder.{side}"] = J[f"upper_arm.{side}"]
            joints[f"wrist.{side}"] = J[f"hand.{side}"]
        return rel, joints

    rel, J = run({})
    if "_ik" in spec:
        over = {}
        for side, (target, pole) in spec["_ik"].items():
            if pole is None:
                left, front, up = body_frame(J)
                pole = left * (1 if side == "L" else -1) + up * 0.2
            S, T, pole = J[f"shoulder.{side}"], target(J), Vector(pole)
            d = T - S
            L = min(max(d.length, abs(UA_LEN - FA_LEN) + 1e-3), UA_LEN + FA_LEN - 1e-3)
            n = d.normalized()
            x = (UA_LEN**2 - FA_LEN**2 + L * L) / (2 * L)
            hgt = math.sqrt(max(UA_LEN**2 - x * x, 0.0))
            pp = (pole - n * pole.dot(n)).normalized()
            E = S + n * x + pp * hgt
            over[f"upper_arm.{side}"] = {"aim": E - S}
            over[f"forearm.{side}"] = {"aim": S + n * L - E}
        rel, J = run(over)
    return rel, J


def apply_spec(arm, spec, offset=Vector()):
    rel, _ = solve(spec, offset)
    for pb in arm.pose.bones:
        Bm = pb.bone.matrix_local.to_3x3()
        pb.rotation_quaternion = (Bm.inverted() @ rel[pb.name] @ Bm).to_quaternion()
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    hips = arm.pose.bones["hips"]
    d = Vector(spec.get("_loc", (0, 0, 0))) + offset
    hips.location = hips.bone.matrix_local.to_3x3().inverted() @ d


def eval_points(obj):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    M = np.array(ev.matrix_world)
    co = co @ M[:3, :3].T + M[:3, 3]
    ev.to_mesh_clear()
    return co


def breathe(spec, b, arms=True):
    add(spec, "spine", (-0.8 * b, 0, 0))
    add(spec, "chest", (-1.5 * b, 0, 0))
    add(spec, "neck", (1.0 * b, 0, 0))
    add(spec, "head", (0.9 * b, 0, 0))
    if arms:
        add(spec, "upper_arm.L", (0, -2.0 * b, 0))
        add(spec, "upper_arm.R", (0, 2.0 * b, 0))
    return spec


def lerp(a, b, t):
    return a + (b - a) * t


POSES = {}


def pose(name):
    def deco(fn):
        POSES[name] = fn
        return fn

    return deco


@pose("Stand")
def p_stand(b):
    s = sym({"upper_arm.L": (-4, 4, 0), "forearm.L": (-14, 0, 0), "hand.L": (-4, 4, 0), "thigh.L": (0, -1.5, 0), "foot.L": (0, 1.5, 0)})
    s["head"] = (2, -3, 0)
    return breathe(s, b)


@pose("Crouch")
def p_crouch(b):
    # deep squat on flat feet, knees wide, hands on the knees, looking ahead
    s = sym({
        "thigh.L": {"aim": (0.45, -1, 0.14)}, "shin.L": {"aim": (0.1, 0.34, -1)}, "foot.L": {"aim": (0.24, -0.88, -0.42)},
        "hand.L": (-20, 0, 0),
    })
    s.update({"hips": (18, 0, 0), "spine": (10, 0, 0), "chest": (6, 0, 0), "neck": (-10, 0, 0), "head": (-16, 0, 0)})
    s["_ik"] = {
        "L": (lambda J: J["knee.L"] + Vector((0.01, 0.0, 0.075)), (1, 0.6, 0.1)),
        "R": (lambda J: J["knee.R"] + Vector((-0.01, 0.0, 0.075)), (-1, 0.6, 0.1)),
    }
    return breathe(s, b, arms=False)


@pose("Sit")
def p_sit(b):
    # on the floor, legs out in front, hands resting on the thighs
    s = sym({
        "thigh.L": {"aim": (0.16, -1, 0.0)}, "shin.L": {"aim": (0.2, -1, -0.1)}, "foot.L": {"aim": (0.3, -0.3, 1)},
        "hand.L": (-25, 0, 0),
    })
    s.update({"hips": (-6, 0, 0), "spine": (3, 0, 0), "chest": (4, 0, 0), "neck": (0, 0, 0), "head": (5, 6, 0)})
    s["_ik"] = {
        "L": (lambda J: lerp(J["hip.L"], J["knee.L"], 0.62) + Vector((0.035, 0, 0.09)), (1, 0.6, 0)),
        "R": (lambda J: lerp(J["hip.R"], J["knee.R"], 0.62) + Vector((-0.035, 0, 0.09)), (-1, 0.6, 0)),
    }
    return breathe(s, b, arms=False)


@pose("Star")
def p_star(b):
    # spread-eagled flat, as if plastered against a wall
    s = sym({
        "upper_arm.L": {"aim": (1, 0.02, 0.62)}, "forearm.L": {"aim": (1, 0.02, 0.74)}, "hand.L": (0, 0, 0),
        "thigh.L": {"aim": (0.64, 0.02, -1)}, "shin.L": {"aim": (0.6, 0.02, -1)}, "foot.L": {"aim": (0.1, -0.92, -0.4)},
    })
    s.update({"spine": (-2, 0, 0), "chest": (-1, 0, 0), "head": (-5, 0, 0)})
    return breathe(s, b, arms=False)


def body_frame(J):
    """(left, front, up) unit vectors of the posed pelvis/chest, for IK targets that follow the body."""
    left = (J["hip.L"] - J["hip.R"]).normalized()
    up = (J["neck"] - J["hips"]).normalized()
    up = (up - left * up.dot(left)).normalized()
    return left, left.cross(up), up


@pose("Curl")
def p_curl(b):
    # balled up on the floor: knees drawn up, arms wrapped round the shins, back rounded, head bowed onto the knees
    s = sym({
        "thigh.L": {"aim": (0.12, -0.74, 0.62)}, "shin.L": {"aim": (0.02, 0.12, -1)}, "foot.L": {"aim": (0.06, -0.92, -0.38)},
        "hand.L": (-10, 0, 0),
    })
    s.update({"hips": (-10, 0, 0), "spine": (20, 0, 0), "chest": (18, 0, 0), "neck": (6, 0, 0), "head": (16, 0, 0)})

    def hug(sd, sg):
        def target(J):
            left, front, up = body_frame(J)
            return lerp(J[f"knee.{sd}"], J[f"ankle.{sd}"], 0.4) + front * 0.075 - left * (0.075 * sg)
        return target

    s["_ik"] = {"L": (hug("L", 1), None), "R": (hug("R", -1), None)}
    return breathe(s, b, arms=False)


@pose("Lie")
def p_lie(b):
    # flat on its back, face up; the big head tilts the body a few degrees so head and back both rest on the floor
    s = sym({
        "thigh.L": {"aim": (0.16, -1, -0.2)}, "shin.L": {"aim": (0.14, -1, -0.03)}, "foot.L": {"aim": (0.35, -0.3, 1)},
        "upper_arm.L": {"aim": (0.62, -1, -0.3)}, "forearm.L": {"aim": (0.5, -1, -0.12)}, "hand.L": (0, 0, 0),
    })
    s.update({"hips": (-84.5, 0, 0), "neck": (5, 0, 0), "head": (4, -6, 0)})
    return breathe(s, b, arms=False)


def walk_spec(f):
    p = 2 * math.pi * f / 24
    sn, cs = math.sin(p), math.cos(p)
    s = {}
    for side, sg in (("L", 1), ("R", -1)):
        fwd = sg * sn  # this leg's swing: -1 behind .. +1 in front
        swing = max(0.0, sg * cs)  # > 0 while this leg travels forward
        s[f"thigh.{side}"] = (-30 * fwd - 12 * swing, 0, 0)
        s[f"shin.{side}"] = (55 * swing**1.5, 0, 0)
        foot_world = -16 * fwd + 12 * swing
        s[f"foot.{side}"] = (foot_world - (s[f"thigh.{side}"][0] + s[f"shin.{side}"][0]), 0, 0)
        s[f"upper_arm.{side}"] = (32 * fwd - 4, 6 * sg, 0)
        s[f"forearm.{side}"] = (-20 - 18 * max(0.0, -fwd), 0, 0)
        s[f"hand.{side}"] = (0, 4 * sg, 0)
    s["hips"] = (0, 0, 8 * sn)
    s["spine"] = (4, -4 * cs, -4 * sn)
    s["chest"] = (2, 0, -7 * sn)
    s["neck"] = (0, 2 * cs, 3 * sn)
    s["head"] = (1 + 2.5 * math.cos(2 * p), 2 * cs, 2 * sn)
    s["_loc"] = (-0.014 * cs, 0, 0)
    return s


def climb_spec(f):
    """Climbing a wall in front of you (-Y): hands reach up in turn, the opposite knee comes up and out, frog-style,
    so the knees never push into the wall; the head looks up the wall."""
    p = 2 * math.pi * f / 24
    s = {}
    for side, sg in (("L", 1), ("R", -1)):
        a = 0.5 + 0.5 * sg * math.sin(p)  # 1: this hand at the top of its reach
        k = 1 - a  # the diagonal: left hand up with right knee up
        mix = lambda lo, hi, t: tuple(sg * x if i == 0 else x for i, x in enumerate(lerp(Vector(lo), Vector(hi), t)))
        s[f"upper_arm.{side}"] = {"aim": mix((0.6, -0.45, 0.35), (0.3, -0.32, 1), a)}
        s[f"forearm.{side}"] = {"aim": mix((0.25, -0.75, 0.75), (0.12, -0.28, 1), a)}
        s[f"hand.{side}"] = (-10, 0, 0)
        s[f"thigh.{side}"] = {"aim": mix((0.2, -0.06, -1), (0.75, -0.35, -0.45), k)}
        s[f"shin.{side}"] = {"aim": mix((0.1, 0.04, -1), (0.25, -0.05, -1), k)}
        s[f"foot.{side}"] = {"aim": (0.05 * sg, -1, -0.25)}
    s["hips"] = (0, 0, 5 * math.sin(p))
    s["spine"] = (-3, 0, -3 * math.sin(p))
    s["chest"] = (-3, 0, -3 * math.sin(p))
    s["neck"] = (-4, 0, 0)
    s["head"] = (-14, 0, 2 * math.sin(p))
    return s


def hang_spec(b):
    """Hanging still on a wall: both hands up holding on, legs dangling a little apart, looking up."""
    s = sym({
        "upper_arm.L": {"aim": (0.3, -0.26, 1)}, "forearm.L": {"aim": (0.14, -0.3, 1)}, "hand.L": (-10, 0, 0),
        "thigh.L": {"aim": (0.16, -0.1, -1)}, "shin.L": {"aim": (0.1, 0.06, -1)}, "foot.L": {"aim": (0.05, -0.7, -1)},
    })
    s.update({"spine": (-2, 0, 0), "neck": (-3, 0, 0), "head": (-12, 0, 0)})
    return breathe(s, b, arms=False)


def walk_lift(f):  # a little hop at each passing position
    return 0.014 * max(0.0, math.cos(4 * math.pi * f / 24)) ** 2


def wave_spec(f):
    p = 2 * math.pi * f / 12  # three waves in 1.5 s
    s = sym({"upper_arm.L": (-4, 4, 0), "forearm.L": (-14, 0, 0), "hand.L": (-4, 4, 0), "thigh.L": (0, -1.5, 0), "foot.L": (0, 1.5, 0)})
    fa = Vector((-0.4 - 0.36 * math.sin(p), -0.18, 1))
    s["upper_arm.R"] = {"aim": (-1, -0.22, 0.42)}
    s["forearm.R"] = {"aim": tuple(fa)}
    s["hand.R"] = {"aim": tuple(Matrix.Rotation(R(-22) * math.sin(p - 0.9), 3, "Y") @ fa)}
    s["spine"] = (0, 3, 0)
    s["chest"] = (-2, 1.5 + 1.2 * math.sin(p), 0)
    s["neck"] = (0, -3, 0)
    s["head"] = (-3 + 1.5 * math.sin(2 * p / 3), -8 + 1.5 * math.sin(p), 0)
    return s


def build_actions(arm, body):
    """Returns {action: (frames, specs, hips offsets)}; grounding/centring measured on the deformed mesh."""
    plans, report = {}, {}
    for name, fn in POSES.items():
        frames = list(range(0, 61))
        specs = [fn(math.sin(2 * math.pi * f / 60)) for f in frames]
        lo, box = 1e9, None
        for f in range(0, 61, 5):
            apply_spec(arm, specs[f])
            co = eval_points(body)
            lo = min(lo, co[:, 2].min())
            if f == 0:
                box = (co.min(0), co.max(0))
        c = (box[0] + box[1]) / 2 if name != "Stand" else np.zeros(3)
        plans[f"Pose_{name}"] = (frames, specs, [Vector((-c[0], -c[1], -lo))] * len(frames))
        report[name] = [round(float(x), 3) for x in (box[1] - box[0])]
    frames = list(range(0, 25))
    specs = [walk_spec(f) for f in frames]
    offs = []
    for f, sp in zip(frames, specs):
        apply_spec(arm, sp)
        offs.append(Vector((0, 0, -eval_points(body)[:, 2].min() + walk_lift(f))))
    offs[-1] = offs[0]
    plans["Walk"] = (frames, specs, offs)
    frames = list(range(0, 37))
    specs = [wave_spec(f) for f in frames]
    lo = 1e9
    for f in range(0, 37, 3):
        apply_spec(arm, specs[f])
        lo = min(lo, eval_points(body)[:, 2].min())
    plans["Wave"] = (frames, specs, [Vector((0, 0, -lo))] * len(frames))
    # on a wall: centred over the origin like the poses, lowest point on the floor
    for name, frames, specs in (("Climb", list(range(0, 25)), [climb_spec(f) for f in range(0, 25)]),
                                ("Hang", list(range(0, 61)), [hang_spec(math.sin(2 * math.pi * f / 60)) for f in range(0, 61)])):
        lo, box = 1e9, None
        for f in range(0, len(frames), 3):
            apply_spec(arm, specs[f])
            co = eval_points(body)
            lo = min(lo, co[:, 2].min())
            box = (co.min(0), co.max(0)) if box is None else (np.minimum(box[0], co.min(0)), np.maximum(box[1], co.max(0)))
        c = (box[0] + box[1]) / 2
        plans[name] = (frames, specs, [Vector((-c[0], -c[1], -lo))] * len(frames))
        report[name] = [round(float(x), 3) for x in (box[1] - box[0])]
    apply_spec(arm, {})
    print("POSE_SIZES", json.dumps(report))
    return plans


def key_actions(arm, plans):
    arm.animation_data_create()
    ad = arm.animation_data
    for name in ["Walk", "Wave", "Climb", "Hang"] + [f"Pose_{p}" for p in POSES]:
        frames, specs, offs = plans[name]
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        ad.action = act
        prev = {}
        for f, sp, off in zip(frames, specs, offs):
            apply_spec(arm, sp, off)
            for pb in arm.pose.bones:
                q = pb.rotation_quaternion.copy()
                if pb.name in prev and prev[pb.name].dot(q) < 0:
                    q.negate()
                    pb.rotation_quaternion = q
                prev[pb.name] = q
                pb.keyframe_insert("rotation_quaternion", frame=f, group=pb.name)
                pb.keyframe_insert("location", frame=f, group=pb.name)
                if f in (frames[0], frames[-1]):
                    pb.keyframe_insert("scale", frame=f, group=pb.name)
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"
        track = ad.nla_tracks.new()
        track.name = name
        track.strips.new(name, frames[0], act)
        ad.action = None
    apply_spec(arm, {})


def use_action(arm, name, frame):
    ad = arm.animation_data
    ad.use_nla = False
    ad.action = bpy.data.actions[name]
    bpy.context.scene.frame_set(frame)


# ------------------------------------------------------------------------------------------------ export + verify
def export():
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=GLB,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,
        export_morph=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_nla_strips=True,
        export_force_sampling=True,
        export_frame_step=1,
        export_optimize_animation_size=True,
        export_anim_single_armature=True,
        export_reset_pose_bones=True,
        export_rest_position_armature=True,
        export_def_bones=False,
        export_cameras=False,
        export_lights=False,
    )


def inspect_glb(path):
    with open(path, "rb") as fh:
        data = fh.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    g = json.loads(data[20 : 20 + jlen])
    acc = g["accessors"]
    mats = [m["name"] for m in g["materials"]]
    prims, tris = {}, 0
    for mesh in g["meshes"]:
        for pr in mesh["primitives"]:
            a = acc[pr["attributes"]["POSITION"]]
            prims[mats[pr["material"]]] = (a["min"], a["max"], a["count"])
            tris += acc[pr["indices"]]["count"] // 3
    anims = {an["name"]: round(max(acc[s["input"]]["max"][0] for s in an["samplers"]), 3) for an in g.get("animations", [])}
    lo = [round(min(p[0][i] for p in prims.values()), 4) for i in range(3)]
    hi = [round(max(p[1][i] for p in prims.values()), 4) for i in range(3)]
    return dict(
        bytes=len(data), materials=mats, triangles=tris, animations=anims,
        joints=[g["nodes"][j]["name"] for j in g["skins"][0]["joints"]],
        bounds=(lo, hi), verts=sum(p[2] for p in prims.values()),
        uv=all("TEXCOORD_0" in pr["attributes"] for m in g["meshes"] for pr in m["primitives"]),
    )


# ------------------------------------------------------------------------------------------------ rendering
def studio(scene, center, scale=1.0, transparent=True, size=(512, 512), samples=64, floor_color=None):
    for o in list(scene.objects):
        if o.type in ("LIGHT", "CAMERA") or o.name.startswith("Floor"):
            bpy.data.objects.remove(o)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam

    def light(name, energy, size_, offset):
        lo = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA"))
        lo.data.energy = energy * scale**2
        lo.data.size = size_ * scale
        lo.location = center + Vector(offset) * scale
        lo.rotation_euler = (center - lo.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    light("Key", 170, 1.6, (-1.6, -2.0, 2.4))
    light("Fill", 40, 3.0, (2.8, -1.2, 0.9))
    light("Rim", 130, 1.2, (1.2, 2.4, 1.9))
    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.92, 0.94, 0.97, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.22
    scene.world = world
    bpy.ops.mesh.primitive_plane_add(size=40 * scale, location=(center.x, center.y, 0))
    fl = bpy.context.active_object
    fl.name = "Floor"
    if floor_color is None:
        fl.is_shadow_catcher = True
    else:
        fl.data.materials.append(material("FloorMat", floor_color, 0.85))
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False  # this Blender build has no OpenImageDenoise
    scene.cycles.max_bounces = 6
    scene.render.film_transparent = transparent
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
    return cam


def frame_camera(cam, pts, view_dir, fill=0.86, lens=80, aspect=1.0):
    """Look along -view_dir and fit the points to `fill` of the frame, centred (iterative perspective fit)."""
    cam.data.lens = lens
    cam.data.sensor_fit = "AUTO"
    tan_h = 18.0 / lens  # 36 mm sensor across the larger image side
    tan_w, tan_v = (tan_h, tan_h / aspect) if aspect >= 1 else (tan_h * aspect, tan_h)
    vd = Vector(view_dir).normalized()
    f = -vd
    right = f.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(f)
    P = np.asarray(pts)
    target, dist = Vector(P.mean(0)), 4.0
    for _ in range(10):
        rel = P - np.array(target + vd * dist)
        z = rel @ np.array(f)
        x, y = (rel @ np.array(right)) / z, (rel @ np.array(up)) / z
        target = target + right * ((x.min() + x.max()) / 2 * dist) + up * ((y.min() + y.max()) / 2 * dist)
        dist *= max((x.max() - x.min()) / 2 / tan_w, (y.max() - y.min()) / 2 / tan_v) / fill
    cam.location = target + vd * dist
    cam.rotation_euler = f.to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_start, cam.data.clip_end = 0.01, 200


def set_color(mat, col):
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*col, 1)


def render(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def tile(paths, cols, out, bg=0.93):
    imgs = []
    for p in paths:
        im = bpy.data.images.load(p)
        w, h = im.size
        imgs.append(np.array(im.pixels[:]).reshape(h, w, 4))
        bpy.data.images.remove(im)
    h, w = imgs[0].shape[:2]
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.ones((rows * h, cols * w, 4))
    sheet[..., :3] = bg
    for i, a in enumerate(imgs):
        y0 = (rows - 1 - i // cols) * h  # Blender images are stored bottom-up
        c = i % cols
        sheet[y0 : y0 + h, c * w : (c + 1) * w, :3] = a[..., :3] * a[..., 3:4] + bg * (1 - a[..., 3:4])
    im = bpy.data.images.new("sheet", cols * w, rows * h, alpha=True)
    im.pixels[:] = sheet.ravel()
    im.filepath_raw = out
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
    for p in paths:
        os.remove(p)


def pattern_image(name, color_hex, pattern):
    """The game's paint canvas (web/src/three/paint.ts): 512 px, stripes 56/128 px along U, or staggered dots."""
    n = 512
    base = np.array(lin(color_hex))
    dark = base * 0.62
    yy, xx = np.mgrid[0:n, 0:n]
    mask = np.zeros((n, n), bool)
    if pattern == "stripes":
        mask = (xx % 128) < 56
    elif pattern == "dots":
        for y in range(64, n + 128, 128):
            for x in range(64, n + 128, 128):
                cx = x + ((y - 64) // 128) % 2 * 32
                for sx, sy in ((0, 0), (-n, 0), (0, -n), (-n, -n)):
                    mask |= (xx - cx - sx) ** 2 + (yy - y - sy) ** 2 < 28**2
    rgb = np.where(mask[..., None], dark, base)
    px = np.concatenate([rgb[::-1], np.ones((n, n, 1))], axis=2)  # canvas rows are top-down
    im = bpy.data.images.new(name, n, n)
    im.colorspace_settings.name = "Linear Rec.709"
    im.pixels[:] = px.ravel()
    im.pack()
    return im


def paint_pattern(mat, color_hex, pattern, repeat=2.0):
    """Paint a material like the game does: canvas texture, `repeat` tiles per UV unit (SKIN_REPEAT = 2)."""
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type in ("TEX_IMAGE", "TEX_COORD", "MAPPING"):
            nt.nodes.remove(n)
    if pattern == "plain":
        set_color(mat, lin(color_hex))
        return
    tc, mp, tx = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping"), nt.nodes.new("ShaderNodeTexImage")
    mp.inputs["Scale"].default_value = (repeat, repeat, 1)
    tx.image = pattern_image(f"{mat.name}_{pattern}", color_hex, pattern)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], tx.inputs["Vector"])
    nt.links.new(tx.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])


# ------------------------------------------------------------------------------------------------ main
NEUTRAL = "e6e2da"
TEAL = "2bb3a6"
VIEW = (0.62, -1.0, 0.4)  # three-quarter view from the front, slightly above
PARTS = ("Head", "Torso", "Arms", "Legs")

arm, body, mats, tris = build()
log(f"built, {tris} triangles")
plans = build_actions(arm, body)
log("measured poses")
key_actions(arm, plans)
log("keyed actions")
for t in arm.animation_data.nla_tracks:
    t.mute = False
arm.animation_data.use_nla = True
os.makedirs(MODELS, exist_ok=True)
export()
print("BLENDLING", json.dumps(inspect_glb(GLB)))
log("exported")

scene = bpy.context.scene
os.makedirs(IMGS, exist_ok=True)
use_action(arm, "Pose_Stand", 0)
pts = eval_points(body)
cam = studio(scene, Vector(pts.mean(0)), samples=96)
if "img" not in SKIP:
    for k in PARTS:
        set_color(mats[k], lin(TEAL))
    frame_camera(cam, pts, (0.62, -1.0, 0.3), fill=0.86)
    render(os.path.join(IMGS, "blendling.png"))
    for k in PARTS:
        set_color(mats[k], lin(NEUTRAL))
    scene.render.resolution_x = scene.render.resolution_y = 256
    scene.cycles.samples = 128
    for p in POSES:
        use_action(arm, f"Pose_{p}", 0)
        pts = eval_points(body)
        frame_camera(cam, pts, VIEW, fill=0.86)
        render(os.path.join(IMGS, f"pose-{p.lower()}.png"))
log("portrait + thumbnails")

if BUILD:
    os.makedirs(BUILD, exist_ok=True)
    tmp = os.path.join(BUILD, "_tile")
    os.makedirs(tmp, exist_ok=True)
    scene.cycles.samples = 32
    scene.render.resolution_x = scene.render.resolution_y = 360
    turn = [(0, -1, 0.15), (1, -0.15, 0.15), (0, 1, 0.15), (-0.7, -0.7, 0.6)]
    sheets = [(p, f"Pose_{p}", [0], turn, 4) for p in POSES]
    sheets += [("Walk", "Walk", [0, 3, 6, 9, 12, 15, 18, 21], [(1, -0.15, 0.12)], 4),
               ("Wave", "Wave", [0, 3, 6, 9], [(0.25, -1, 0.15)], 4),
               ("Climb", "Climb", [0, 3, 6, 9, 12, 15, 18, 21], [(0.15, 1, 0.2)], 4),
               ("ClimbSide", "Climb", [0, 6, 12, 18], [(1, -0.1, 0.1)], 4),
               ("Hang", "Hang", [0], turn, 4)]
    only = os.environ.get("MANNEQUIN_CHECKS")  # dev shortcut: comma-separated sheet labels
    sheets = [sh for sh in sheets if not only or sh[0] in only.split(",")]
    for label, act, frames, views, cols in ([] if "check" in SKIP else sheets):
        paths = []
        for fr in frames:
            use_action(arm, act, fr)
            pts = eval_points(body)
            for d in views:
                frame_camera(cam, pts, d, fill=0.86)
                paths.append(os.path.join(tmp, f"{label}_{len(paths)}.png"))
                render(paths[-1])
        tile(paths, cols, os.path.join(BUILD, f"mannequin-check-{label.lower()}.png"))
        log(f"check {label}")
    # UV check with the game's own patterns (stripes and dots, 2 tiles per metre)
    paths = []
    for looks in () if "uv" in SKIP else ({"Head": ("f2c14e", "dots"), "Torso": ("3b82c4", "stripes"), "Arms": ("e0603a", "dots"), "Legs": ("3b82c4", "stripes")},
                  {"Head": ("3b82c4", "stripes"), "Torso": ("f2c14e", "dots"), "Arms": ("3b82c4", "stripes"), "Legs": ("e0603a", "dots")}):
        for k, (c, pat) in looks.items():
            paint_pattern(mats[k], c, pat)
        for p, d in (("Stand", (0.35, -1, 0.2)), ("Stand", (-0.4, 1, 0.6)), ("Curl", (0.7, -0.7, 0.5))):
            use_action(arm, f"Pose_{p}", 0)
            pts = eval_points(body)
            frame_camera(cam, pts, d, fill=0.88)
            paths.append(os.path.join(tmp, f"uv_{len(paths)}.png"))
            render(paths[-1])
    if paths:
        tile(paths, 3, os.path.join(BUILD, "mannequin-check-uv.png"))
        log("check uv")
    os.rmdir(tmp)

if BUILD and "cast" not in SKIP:
    # cast: re-import the exported .glb six times (this also proves the file), one pose and paint job each
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    looks = [
        dict(Head=("f4c542", "plain"), Torso=("e8553f", "plain"), Arms=("f4c542", "plain"), Legs=("3c5aa6", "plain")),
        dict(Head=("8fd3c7", "plain"), Torso=("2f7f8f", "stripes"), Arms=("f2a65a", "plain"), Legs=("2f7f8f", "plain")),
        dict(Head=("f7b2c4", "plain"), Torso=("f6f1e7", "plain"), Arms=("f7b2c4", "plain"), Legs=("6b5ca5", "plain")),
        dict(Head=("b6e27a", "plain"), Torso=("3f8f4f", "dots"), Arms=("b6e27a", "plain"), Legs=("e8d6a8", "plain")),
        dict(Head=("ff9b54", "plain"), Torso=("7a4fa0", "plain"), Arms=("ffd166", "plain"), Legs=("ff9b54", "stripes")),
        dict(Head=("9ecbf2", "plain"), Torso=("f4f1e8", "plain"), Arms=("2b5fa8", "plain"), Legs=("2b5fa8", "plain")),
    ]
    yaw = [-25, -30, -40, -10, -30, -100]
    x, all_pts = 0.0, []
    for i, p in enumerate(POSES):
        before_obj, before_act = set(bpy.data.objects), set(bpy.data.actions)
        bpy.ops.import_scene.gltf(filepath=GLB)
        new = [o for o in bpy.data.objects if o not in before_obj]
        rig = next(o for o in new if o.type == "ARMATURE")
        meshes = [o for o in new if o.type == "MESH" and o.material_slots]
        for o in new:
            if o.type == "MESH" and not o.material_slots:  # importer's bone display shapes
                o.hide_render = True
        act = next(a for a in bpy.data.actions if a not in before_act and a.name.startswith(f"Pose_{p}"))
        rig.animation_data.use_nla = False
        rig.animation_data.action = act
        scene.frame_set(0)
        for o in meshes:
            for slot in o.material_slots:
                base = slot.material.name.split(".")[0]
                if base in looks[i]:
                    slot.material = slot.material.copy()
                    paint_pattern(slot.material, *looks[i][base])
        if i == 0:  # orientation check on the re-imported file: the toes must point to the front (-Y)
            co = np.vstack([eval_points(o) for o in meshes])
            low = co[co[:, 2] < 0.05]
            print("REIMPORT stand bounds", co.min(0).round(3).tolist(), co.max(0).round(3).tolist(),
                  "feet y", round(float(low[:, 1].min()), 3), round(float(low[:, 1].max()), 3))
        rig.rotation_mode = "XYZ"  # the importer leaves objects in quaternion mode
        rig.rotation_euler = (0, 0, R(yaw[i]))
        co = np.vstack([eval_points(o) for o in meshes])
        w = co[:, 0].max() - co[:, 0].min()
        rig.location.x = x + w / 2 - (co[:, 0].max() + co[:, 0].min()) / 2
        x += w + 0.2
        all_pts.append(np.vstack([eval_points(o) for o in meshes]))
    log("cast imported")
    pts = np.vstack(all_pts)
    cam = studio(scene, Vector(pts.mean(0)), scale=1.6, transparent=False, size=(1600, 900), samples=80, floor_color=lin("d9cbb8"))
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (*lin("eef1f5"), 1)
    frame_camera(cam, pts, (0.15, -1.0, 0.32), fill=0.9, lens=55, aspect=16 / 9)
    render(os.path.join(BUILD, "mannequin-cast.png"))
log("DONE")
