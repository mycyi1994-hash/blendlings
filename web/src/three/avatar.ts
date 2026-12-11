// The Blendling: a slim, small-headed mannequin made in Blender (art/mannequin.py) with four paintable parts
// (head, torso, arms, legs), a walk cycle and six cosmetic poses. A primitive stand-in is used until the model loads.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { MINI_SCALE, PARTS, PART_ON_BACK, POSES, type Look, type Patch, type V3 } from "../game/room.ts";
import { normalFor, paintTexture } from "./paint.ts";
import { Skin, subdivide, type BodyHit, type Fine } from "./skin.ts";

/** Height of a Blendling in the world, metres. */
export const BODY_H = 0.63;
/** Height of the Blender model (art/mannequin.py). */
const MODEL_H = 0.871;
/** Pattern tiles per model metre on the body. */
const SKIN_REPEAT = 2;

/** The model, its body meshes (one per part) split finer once so brush paint has vertices to sit on (see skin.ts). */
type Template = { scene: THREE.Object3D; clips: THREE.AnimationClip[]; fine: Fine[] };

/** Matte like the room's surfaces. On a spot, a Blendling's skin takes the light of the surface it copies: its
 *  normals bend toward that surface's normal (legs: the surface, the rest: the backdrop), so a perfect paint job
 *  really vanishes instead of giving itself away with round shading. Purely visual; the contract never sees it. */
function bodyMaterial(name: string) {
  const m = new THREE.MeshStandardMaterial({ name, roughness: 0.85, metalness: 0 });
  const camo = { uCamoNormal: { value: new THREE.Vector3(0, 1, 0) }, uCamoMix: { value: 0 }, uBrushOn: { value: 0 } };
  m.userData.camo = camo;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, camo);
    // brush paint: a colour per vertex (alpha: painted or not), laid over the part's base coat
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 brush;\nvarying vec4 vBrush;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvBrush = brush;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uCamoNormal;\nuniform float uCamoMix;\nuniform float uBrushOn;\nvarying vec4 vBrush;")
      .replace(
        "#include <map_fragment>",
        [
          "#include <map_fragment>",
          // colour arrives times alpha (see Skin.show), so rgb / a is the paint itself all the way to a stroke's edge;
          // alpha is a point's own paint blurred with its neighbours', and the edge sits where that crosses 0.4
          "\tif ( uBrushOn > 0.5 && vBrush.a > 0.02 ) {",
          "\t\tvec3 bs = clamp( vBrush.rgb / vBrush.a, 0.0, 1.0 );",
          "\t\tvec3 bl = mix( pow( ( bs + 0.055 ) / 1.055, vec3( 2.4 ) ), bs / 12.92, vec3( lessThanEqual( bs, vec3( 0.04045 ) ) ) );",
          "\t\tdiffuseColor.rgb = mix( diffuseColor.rgb, bl, smoothstep( 0.3, 0.5, vBrush.a ) );",
          "\t}",
        ].join("\n"),
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n\tnormal = normalize( mix( normal, normalize( ( viewMatrix * vec4( uCamoNormal, 0.0 ) ).xyz ), uCamoMix ) );",
      );
  };
  m.customProgramCacheKey = () => "blendling-camo-brush-soft2";
  return m;
}
const CAMO_MIX = 0.85;
let template: Template | null = null;

export async function loadAvatarModel(url: string) {
  const g = await new GLTFLoader().loadAsync(url);
  const fine: Fine[] = [];
  g.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const f = subdivide(m.geometry);
    m.geometry = f.geo;
    fine.push({ base: f.base, edges: f.edges });
  });
  template = { scene: g.scene, clips: g.animations, fine };
  return true;
}
export const avatarModelLoaded = () => template !== null;

/** Bright kit for seekers, so you can tell yourself apart in third person. */
export const SEEKER_LOOK: Look = { paints: [6 * 8 + 6, 2 * 8 + 5, 2 * 8 + 5, 20 * 8 + 2], patterns: [0, 1, 1, 0], pose: 0 };
export const NEUTRAL_LOOK: Look = { paints: [5 * 8 + 6, 5 * 8 + 6, 5 * 8 + 6, 5 * 8 + 6], patterns: [0, 0, 0, 0], pose: 0 };

type Pivots = Record<"hips" | "chest" | "head" | "armL" | "armR" | "foreL" | "foreR" | "legL" | "legR" | "shinL" | "shinR", THREE.Object3D>;

export class Avatar {
  readonly root = new THREE.Group();
  private mats: THREE.MeshStandardMaterial[];
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentName = "";
  private pivots: Pivots | null = null;
  private fallbackPose = "Pose_Stand";
  private walkPhase = 0;
  private walkSpeed = 0;
  private flash: { part: number; until: number } | null = null;
  private climbState: "hang" | "move" | null = null;
  /** Brush paint on the body (the Blender model only; the stand-in mannequin has none). */
  skin: Skin | null = null;
  private mini = false;
  look: Look;

  constructor(look: Look) {
    this.look = look;
    this.mats = PARTS.map((name) => bodyMaterial(name));
    const body = template ? this.fromModel(template) : this.fallback();
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    this.root.add(body);
    this.root.scale.setScalar(BODY_H / MODEL_H);
    this.setLook(look);
    this.play(poseClip(look.pose), 0);
  }

  private fromModel(t: Template) {
    const model = cloneSkinned(t.scene);
    const skinned: THREE.SkinnedMesh[] = [];
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const swap = (mat: THREE.Material) => {
        const k = PARTS.indexOf(mat.name as (typeof PARTS)[number]);
        return k >= 0 ? this.mats[k] : mat;
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
      if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(m as unknown as THREE.SkinnedMesh);
    });
    if (skinned.length && skinned.length === t.fine.length) {
      this.skin = new Skin(skinned, this.root, t.fine);
      for (const mat of this.mats) mat.userData.camo.uBrushOn.value = 1;
    }
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of t.clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
    return model;
  }

  /** Primitive mannequin with pivots, posed in code. */
  private fallback() {
    const [head, torso, arms, legs] = this.mats;
    const g = new THREE.Group();
    const piv = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
      const o = new THREE.Group();
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    const mesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, y = 0, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.y = y;
      m.scale.set(sx, sy, sz);
      parent.add(m);
      return m;
    };
    const hips = piv(g, 0, 0.4);
    mesh(hips, new THREE.SphereGeometry(0.17, 32, 24), torso, 0.02, 1.05, 0.8, 0.9);
    const chest = piv(hips, 0, 0.08);
    mesh(chest, new THREE.SphereGeometry(0.19, 32, 24), torso, 0.12, 1, 1.05, 0.85);
    const headP = piv(chest, 0, 0.3);
    mesh(headP, new THREE.SphereGeometry(0.17, 32, 24), head, 0.12);
    const limb = (len: number, r: number) => new THREE.CapsuleGeometry(r, len, 8, 20).translate(0, -len / 2 - r * 0.3, 0);
    const armL = piv(chest, 0.2, 0.2);
    const armR = piv(chest, -0.2, 0.2);
    const legL = piv(hips, 0.085, -0.05);
    const legR = piv(hips, -0.085, -0.05);
    const parts: Partial<Pivots> = { hips, chest, head: headP, armL, armR, legL, legR };
    for (const [arm, key] of [[armL, "foreL"], [armR, "foreR"]] as const) {
      mesh(arm, limb(0.1, 0.06), arms);
      const fore = piv(arm, 0, -0.15);
      mesh(fore, limb(0.08, 0.055), arms);
      parts[key] = fore;
    }
    for (const [leg, key] of [[legL, "shinL"], [legR, "shinR"]] as const) {
      mesh(leg, limb(0.1, 0.075), legs);
      const shin = piv(leg, 0, -0.17);
      mesh(shin, limb(0.08, 0.07), legs);
      const foot = mesh(shin, new THREE.SphereGeometry(0.075, 20, 14), legs, -0.17, 1, 0.6, 1.4);
      foot.position.z = 0.03;
      parts[key] = shin;
    }
    this.pivots = parts as Pivots;
    return g;
  }

  /** Repaints the parts. The pose only changes through setPose. */
  setLook(look: Look) {
    this.look = { ...look, pose: this.look?.pose ?? look.pose };
    PARTS.forEach((_, k) => {
      const m = this.mats[k];
      const pattern = look.patterns[k] ?? 0;
      m.map = paintTexture(look.paints[k] ?? 0, pattern, SKIN_REPEAT);
      const n = normalFor(pattern, SKIN_REPEAT);
      m.normalMap = n;
      if (n) m.normalScale.set(0.6, 0.6);
      m.needsUpdate = true;
    });
  }

  setPose(pose: number) {
    this.look = { ...this.look, pose };
    if (this.walkSpeed < 0.05) this.play(poseClip(pose));
    this.skin?.moved();
  }

  /** On a spot: shade like the surfaces it copies. null: normal round shading (walking, seeking). */
  setCamouflage(patch: Patch | null) {
    const back: V3 = patch && patch.backName !== patch.name ? patch.facing : (patch?.normal ?? [0, 1, 0]);
    PARTS.forEach((_, k) => {
      const camo = this.mats[k].userData.camo;
      camo.uCamoMix.value = patch ? CAMO_MIX : 0;
      if (patch) camo.uCamoNormal.value.fromArray(PART_ON_BACK[k] ? back : patch.normal);
    });
  }

  /** Small or full size. */
  setMini(mini: boolean) {
    this.mini = mini;
    this.root.scale.setScalar((BODY_H / MODEL_H) * (mini ? MINI_SCALE : 1));
    this.skin?.moved();
  }
  get isMini() {
    return this.mini;
  }
  /** How tall this Blendling stands, metres. */
  get height() {
    return BODY_H * (this.mini ? MINI_SCALE : 1);
  }

  /** Where a ray (world space) meets the body as posed, or null. */
  raycast(ray: THREE.Ray, maxAgeMs?: number): BodyHit | null {
    return this.skin ? this.skin.raycast(ray, maxAgeMs) : null;
  }

  /** Glow one part for a moment, e.g. when its paint tab is picked. */
  highlight(part: number) {
    this.flash = { part, until: performance.now() + 700 };
  }

  /** Walking speed in m/s; 0 shows the pose. */
  setMoving(speed: number) {
    const was = this.walkSpeed > 0.05;
    this.walkSpeed = speed;
    const now = speed > 0.05;
    if (now && !was) this.play("Walk");
    if (!now && was) this.play(poseClip(this.look.pose));
    const walk = this.actions.get("Walk");
    // the walk cycle covers about half a body height per second
    if (walk && now) walk.timeScale = THREE.MathUtils.clamp(speed / (BODY_H * 0.9), 0.8, 3.2);
  }

  /** On a wall: hands up holding on while hanging, hand over hand while climbing. null: back to normal. Older
   *  models without these clips fall back to the star pose and the walk cycle. */
  setClimbing(state: "hang" | "move" | null) {
    if (state === this.climbState) return;
    this.climbState = state;
    if (state === "move") {
      const clip = this.actions.has("Climb") ? "Climb" : "Walk";
      this.play(clip, 0.15);
      const a = this.actions.get(clip);
      if (a) a.timeScale = clip === "Climb" ? 1.5 : 2.2;
    } else if (state === "hang") this.play(this.actions.has("Hang") ? "Hang" : "Pose_Star", 0.2);
    else {
      this.walkSpeed = 0;
      this.play(poseClip(this.look.pose));
    }
  }

  wave() {
    const a = this.actions.get("Wave");
    if (!a || !this.mixer) return;
    a.reset().setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = false;
    this.play("Wave", 0.2);
    const done = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== a) return;
      this.mixer?.removeEventListener("finished", done as never);
      this.play(poseClip(this.look.pose), 0.4);
    };
    this.mixer.addEventListener("finished", done as never);
  }

  private play(name: string, fade = 0.25) {
    if (name === this.currentName) return;
    this.currentName = name;
    if (this.pivots) {
      this.fallbackPose = name;
      return;
    }
    const next = this.actions.get(name) ?? this.actions.get("Pose_Stand");
    if (!next || next === this.current) return;
    next.reset().play();
    if (next.loop !== THREE.LoopOnce) next.time = Math.random() * next.getClip().duration;
    if (this.current && fade > 0) next.crossFadeFrom(this.current, fade, false);
    else if (this.current) this.current.stop();
    this.current = next;
  }

  update(dt: number) {
    this.mixer?.update(dt);
    if (this.pivots) this.poseFallback(dt);
    const f = this.flash;
    PARTS.forEach((_, k) => {
      const m = this.mats[k];
      const on = f && f.part === k && performance.now() < f.until;
      const glow = on ? 0.35 + 0.35 * Math.sin(performance.now() / 70) : 0;
      if (m.emissiveIntensity !== glow) {
        m.emissive.setHex(on ? 0xffffff : 0x000000);
        m.emissiveIntensity = glow;
      }
    });
    if (f && performance.now() >= f.until) this.flash = null;
  }

  private poseFallback(dt: number) {
    const p = this.pivots!;
    const pose = FALLBACK_POSES[this.fallbackPose] ?? FALLBACK_POSES.Pose_Stand;
    for (const k of Object.keys(p) as (keyof Pivots)[]) {
      const r = pose[k] ?? [0, 0, 0];
      p[k].rotation.set(r[0], r[1], r[2]);
    }
    p.hips.position.y = pose.y ?? 0.4;
    if (this.fallbackPose === "Walk") {
      this.walkPhase += dt * Math.max(1, this.walkSpeed) * 6;
      const s = Math.sin(this.walkPhase);
      p.legL.rotation.x = s * 0.6;
      p.legR.rotation.x = -s * 0.6;
      p.armL.rotation.x = -s * 0.5;
      p.armR.rotation.x = s * 0.5;
      p.hips.position.y = 0.4 + Math.abs(Math.cos(this.walkPhase)) * 0.03;
    }
  }

  dispose() {
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
    this.skin?.dispose();
  }
}

const poseClip = (pose: number) => `Pose_${POSES[pose] ?? POSES[0]}`;

type FallbackPose = Partial<Record<keyof Pivots, [number, number, number]>> & { y?: number };
const FALLBACK_POSES: Record<string, FallbackPose> = {
  Pose_Stand: { armL: [0, 0, 0.15], armR: [0, 0, -0.15] },
  Walk: {},
  Wave: { armL: [0, 0, 2.6], foreL: [0, 0, 0.4] },
  Pose_Crouch: { y: 0.22, hips: [0.3, 0, 0], legL: [-1.9, 0, 0], legR: [-1.9, 0, 0], shinL: [2.2, 0, 0], shinR: [2.2, 0, 0], armL: [-1.2, 0, 0.2], armR: [-1.2, 0, -0.2], chest: [0.4, 0, 0] },
  Pose_Sit: { y: 0.12, legL: [-1.5, 0, 0.08], legR: [-1.5, 0, -0.08], armL: [-0.3, 0, 0.4], armR: [-0.3, 0, -0.4] },
  Pose_Star: { y: 0.42, armL: [0, 0, 2.1], armR: [0, 0, -2.1], legL: [0, 0, 0.5], legR: [0, 0, -0.5] },
  Hang: { armL: [0, 0, 2.7], armR: [0, 0, -2.7], legL: [0, 0, 0.12], legR: [0, 0, -0.12] },
  Climb: { armL: [0, 0, 2.4], armR: [0, 0, -2.0], legL: [-0.6, 0, 0.5], legR: [0, 0, -0.2] },
  Pose_Curl: { y: 0.16, hips: [1.2, 0, 0], chest: [0.6, 0, 0], head: [0.4, 0, 0], legL: [-2.4, 0, 0], legR: [-2.4, 0, 0], shinL: [2.4, 0, 0], shinR: [2.4, 0, 0], armL: [-1.8, 0, 0.3], armR: [-1.8, 0, -0.3] },
  Pose_Lie: { y: 0.1, hips: [-1.5, 0, 0], armL: [0, 0, 0.5], armR: [0, 0, -0.5], legL: [0, 0, 0.12], legR: [0, 0, -0.12] },
};
