// The 3D room: Three.js scene, the player's Blendling in first or third person, picking, shots and reveals.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BASE_RADIUS, GRID, GRID_MAP, IS_ATELIER, LEVEL, PARTS, PATCHES, PROPS, ROOM, UPPER_WALLS, WORST, ZONE_OF, catchRadius, extraAt, hidePosAt, paintHsl, regionAt, shotPosAt, tileRect, worldX, worldZ, type Extra, type Look, type Patch, type V3 } from "../game/room.ts";
import { Avatar, BODY_H, NEUTRAL_LOOK, loadAvatarModel } from "./avatar.ts";
import { buildHouse } from "./house.ts";
import { loadSurfaceMaps, paintTexture, surfaceMaterial } from "./paint.ts";

export { paintTexture } from "./paint.ts";

/** A point on something in the room (any wall, floor or piece of furniture) and the way that face looks. */
/** actor: the hidden Blendling whose body is under the crosshair (the id it was added with), if any. */
export type Aim = { point: V3; normal: V3; dist: number; actor?: number };
/** The brush while you paint yourself. paint null: the eraser. size: radius in model metres (see BRUSH_SIZES). */
export type Brush = { paint: number | null; size: number; tool?: DrawTool };
/** brush: free-hand. fill: the paint bucket. spray: specks. line: a straight stroke from press to release. */
export type DrawTool = "brush" | "fill" | "spray" | "line";
export type Role = "hide" | "seek";
export type ViewMode = "first" | "third";
/** drag: the mouse cannot be captured here, so you look around by dragging.
 *  here: the floor region you would hide on if you settled where you stand (null: stairs, mid-air, on a wall). */
export type PlayStatus = {
  view: ViewMode;
  locked: boolean;
  drag: boolean;
  perched: boolean;
  hopping: boolean;
  climbing: boolean;
  aim: Aim | null;
  here: number | null;
};

const v3 = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);
type Hit = { point: THREE.Vector3; normal: THREE.Vector3 };
/** Width of a paint splat (m). */
const SPLAT = 0.55;
const forward = (yaw: number) => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
const UP = new THREE.Vector3(0, 1, 0);

/** How far a Blendling can hop to stick to a surface (metres from its chest). */
export const REACH = 3.2;
const EYE = BODY_H * 0.88;
const RADIUS = 0.13;
const STEP = 0.12;
const SPAWN = new THREE.Vector3(LEVEL.spawn.x, 0, LEVEL.spawn.z);
/** How far away a seeker can point at a room to look into it (m). */
const LOOK_REACH = 20;
const _look = new THREE.Vector3();
const _lookDir = new THREE.Vector3();
/** Walking and running speed (m/s). */
const WALK = 3.5;
const RUN = 6;
/** Climbing a wall: up (Space held) and sideways (A/D), m/s. Let go of Space and you hang where you are. */
const CLIMB = 2.6;
/** Take-off speed of a jump (m/s): about 0.6 m high. */
const JUMP = 3.5;
const CLIMB_SIDE = 1.6;

// ---------------------------------------------------------------- collision with furniture

type Box = { min: THREE.Vector3; max: THREE.Vector3 };
const SOLIDS: Box[] = (IS_ATELIER ? PROPS.filter((b) => Math.min(b.size[0], b.size[2]) > 0.2) : [...LEVEL.walls, ...PROPS]).map((b) => ({
  min: new THREE.Vector3(b.center[0] - b.size[0] / 2, b.center[1] - b.size[1] / 2, b.center[2] - b.size[2] / 2),
  max: new THREE.Vector3(b.center[0] + b.size[0] / 2, b.center[1] + b.size[1] / 2, b.center[2] + b.size[2] / 2),
}));
// A 2 m grid over the boxes, so each check looks at a handful instead of every box on the map.
const CELL = 2;
const BOXES = new Map<number, Box[]>();
const cellKey = (i: number, j: number) => i * 100003 + j;
for (const b of SOLIDS)
  for (let i = Math.floor((b.min.x - 0.5) / CELL); i <= Math.floor((b.max.x + 0.5) / CELL); i++)
    for (let j = Math.floor((b.min.z - 0.5) / CELL); j <= Math.floor((b.max.z + 0.5) / CELL); j++) {
      const k = cellKey(i, j);
      const list = BOXES.get(k);
      if (list) list.push(b);
      else BOXES.set(k, [b]);
    }
const NONE: Box[] = [];
const near = (x: number, z: number) => BOXES.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? NONE;
/** Every box in the cells a segment's footprint touches (each once). */
function nearSegment(a: THREE.Vector3, b: THREE.Vector3) {
  const out = new Set<Box>();
  for (let i = Math.floor(Math.min(a.x, b.x) / CELL); i <= Math.floor(Math.max(a.x, b.x) / CELL); i++)
    for (let j = Math.floor(Math.min(a.z, b.z) / CELL); j <= Math.floor(Math.max(a.z, b.z) / CELL); j++)
      for (const box of BOXES.get(cellKey(i, j)) ?? NONE) out.add(box);
  return out;
}
const B = LEVEL.bounds;
const clampX = (x: number, m = 0.25) => THREE.MathUtils.clamp(x, B.x0 + m, B.x1 - m);
const clampZ = (z: number, m = 0.25) => THREE.MathUtils.clamp(z, B.z0 + m, B.z1 - m);
/** The ceiling above a point at height y: the lowest one over it (a basement's, or the storey's above). Open sky: high up. */
function ceilingAt(x: number, z: number, y: number) {
  let h = 200;
  for (const c of LEVEL.ceilings) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && c.h > y + 0.3 && c.h < h) h = c.h;
  return h;
}

function groundAt(x: number, z: number, y: number) {
  let g = IS_ATELIER ? 0 : -40;
  for (const b of near(x, z))
    if (x > b.min.x - 0.05 && x < b.max.x + 0.05 && z > b.min.z - 0.05 && z < b.max.z + 0.05 && b.max.y <= y + STEP) g = Math.max(g, b.max.y);
  return g;
}
function blockedAt(x: number, z: number, y: number) {
  if (x < B.x0 + 0.25 || x > B.x1 - 0.25 || z < B.z0 + 0.25 || z > B.z1 - 0.25) return true;
  return near(x, z).some(
    (b) => x > b.min.x - RADIUS && x < b.max.x + RADIUS && z > b.min.z - RADIUS && z < b.max.z + RADIUS && b.max.y > y + STEP && b.min.y < y + BODY_H,
  );
}
// ---------------------------------------------------------------- climbing
/** What you can climb: walls, fences and buildings, never furniture or other objects (those are scenery you walk
 *  round). The Atelier keeps its own walls. */
const WALL_BOXES = new Set<Box>(IS_ATELIER ? [] : SOLIDS.slice(0, LEVEL.walls.length));
const CLIMBABLE: Box[] = IS_ATELIER
  ? [
      ...SOLIDS,
      ...[
        [B.x0 - 1, B.x0, B.z0, B.z1],
        [B.x1, B.x1 + 1, B.z0, B.z1],
        [B.x0, B.x1, B.z0 - 1, B.z0],
        [B.x0, B.x1, B.z1, B.z1 + 1],
      ].map(([x0, x1, z0, z1]) => ({ min: new THREE.Vector3(x0, 0, z0), max: new THREE.Vector3(x1, LEVEL.ceilings[0].h, z1) })),
    ]
  : SOLIDS;
/** The highest climbable box a point is inside. */
function solidAt(x: number, y: number, z: number) {
  let best: Box | null = null;
  for (const b of IS_ATELIER ? CLIMBABLE : near(x, z))
    if ((IS_ATELIER || WALL_BOXES.has(b)) && x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && y > b.min.y && y < b.max.y && (!best || b.max.y > best.max.y)) best = b;
  return best;
}
/** The highest top you can hop onto from the floor (Space, facing it): tables, beds, benches, workbenches. */
const LEDGE = 1.5;
/** A top right in front of you that you can hop onto: higher than a step, at most LEDGE above your feet, with room
 *  to stand on it and nothing taller in between. Standing up there is only for the view: hiding is on floors. */
function ledgeAhead(pos: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 | null {
  for (const ahead of [0.15, 0.3, 0.45]) {
    const x = pos.x + dir.x * (RADIUS + ahead);
    const z = pos.z + dir.z * (RADIUS + ahead);
    const top = groundAt(x, z, pos.y + LEDGE);
    if (top <= pos.y + STEP + 0.02 || top > pos.y + LEDGE) continue;
    if (blockedAt(x, z, top) || ceilingAt(x, z, top) - top < BODY_H + 0.05) continue;
    let clear = true;
    for (let d = 0.05; d < RADIUS + ahead && clear; d += 0.08) clear = !blockedAt(pos.x + dir.x * d, pos.z + dir.z * d, top);
    if (clear) return new THREE.Vector3(x, top, z);
  }
  return null;
}
type Wall = { n: THREE.Vector3; face: number };
/** A wall right in front of you (feet at pos, facing dir): its outward normal and where its face is. */
function wallAhead(pos: THREE.Vector3, dir: THREE.Vector3): Wall | null {
  // a few depths, so thin things (a ladder, a fence) count as well as thick walls
  for (const ahead of [0.06, 0.14, 0.22])
    for (const h of [0.2, 0.5, 0.85]) {
      const q = pos.clone().addScaledVector(dir, RADIUS + ahead);
      const w = wallFace(pos, solidAt(q.x, pos.y + h * BODY_H, q.z));
      if (w) return w;
    }
  return null;
}
function wallFace(pos: THREE.Vector3, b: Box | null): Wall | null {
  if (!b || b.max.y <= pos.y + STEP) return null;
  const dx = pos.x < b.min.x ? b.min.x - pos.x : pos.x > b.max.x ? pos.x - b.max.x : 0;
  const dz = pos.z < b.min.z ? b.min.z - pos.z : pos.z > b.max.z ? pos.z - b.max.z : 0;
  if (dx === 0 && dz === 0) return null;
  if (dx >= dz) return pos.x < b.min.x ? { n: new THREE.Vector3(-1, 0, 0), face: b.min.x } : { n: new THREE.Vector3(1, 0, 0), face: b.max.x };
  return pos.z < b.min.z ? { n: new THREE.Vector3(0, 0, -1), face: b.min.z } : { n: new THREE.Vector3(0, 0, 1), face: b.max.z };
}

/** Pulls a camera back toward its target so it never ends up inside furniture or outside the room. */
const CLIP_BOX = new THREE.Box3();
const CLIP_HIT = new THREE.Vector3();
function clipCamera(target: THREE.Vector3, want: THREE.Vector3) {
  const d = want.clone().sub(target);
  let t = 1;
  const ray = new THREE.Ray(target, d.clone().normalize());
  const len = d.length();
  const hit = CLIP_HIT;
  for (const b of nearSegment(target, want)) {
    if (target.x > b.min.x && target.x < b.max.x && target.z > b.min.z && target.z < b.max.z && target.y > b.min.y && target.y < b.max.y) continue;
    if (ray.intersectBox(CLIP_BOX.set(b.min, b.max), hit)) t = Math.min(t, (hit.distanceTo(target) - 0.12) / len);
  }
  const out = target.clone().add(d.multiplyScalar(Math.max(0.15, t)));
  out.x = clampX(out.x, 0.12);
  out.z = clampZ(out.z, 0.12);
  out.y = THREE.MathUtils.clamp(out.y, groundAt(out.x, out.z, target.y) + 0.12, ceilingAt(target.x, target.z, target.y) - 0.12);
  return out;
}

type Play = {
  role: Role;
  avatar: Avatar;
  pos: THREE.Vector3; // feet
  yaw: number;
  pitch: number;
  vy: number;
  grounded?: boolean;
  view: ViewMode;
  /** Hiding where you stood: frozen in a pose, painting yourself against the floor region under you. */
  perch: { pose: number; surface: Patch } | null;
  /** On a wall: climbing while Space is held, hanging still otherwise. */
  climb: Wall | null;
  hop: { from: THREE.Vector3; to: THREE.Vector3; fromQ: THREE.Quaternion; toQ: THREE.Quaternion; k: number; dur: number; arc: number; done: () => void } | null;
  orbit: { yaw: number; pitch: number; dist: number };
  /** Sitting on a spot switched the view to third person; stepping off goes back to first. */
  backToFirst: boolean;
};

// ---------------------------------------------------------------- the scene

export class Room {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private patchMeshes: THREE.Mesh[] = [];
  /** Your hiding spot's catch box, drawn only on your own screen while you paint. */
  private catchBox: THREE.Object3D | null = null;
  /** The House: invisible boxes that stop shots (walls, furniture). */
  private blockers: THREE.Object3D | null = null;
  /** Built-in stand-ins (shell and furniture) replaced once the Blender models load. */
  private fallback: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private frame = 0;
  private clock = new THREE.Clock();
  private animations: ((t: number, dt: number) => boolean)[] = [];
  private hoverMarker: THREE.Mesh;
  /** Seeking: two squares round where a ball would land. Whoever hides inside the small one is found however well
   *  they painted; the big one finds only sloppy painters (a hider's catch box grows with bad paint). */
  private reach = [reachSquare(BASE_RADIUS, 0xffffff, 0.85, 0.12), reachSquare(catchRadius(WORST), 0xff5d73, 0.55, 0)];
  /** Painting yourself with the brush: on while a brush is set (a click on your body then paints instead of picking a part). */
  private brush: Brush | null = null;
  private undo: Uint8Array[] = [];
  /** A brush stroke ended, was undone or wiped: how many points of your body carry brush paint, and undo steps left. */
  onBrush?: (painted: number, undo: number) => void;
  private throwId = 0;
  private throws: number[] = [];
  private dropped = new Set<number>();
  private markers = new THREE.Group();
  private actors = new THREE.Group();
  private avatars = new Set<Avatar>();
  private idleSpin = true;
  private keys = new Set<string>();
  private notes = new THREE.Group();
  private play: Play | null = null;
  private stick = { x: 0, y: 0 };
  /** Pointer lock refused (some browsers and embeds): drag to look, click to act, like on touch screens. */
  private noLock = false;
  private lastStatus = "";
  /** A click (or tap) on the room while playing: the point under the crosshair or finger, or null (sky). */
  onPlayPick?: (p: Aim | null) => void;
  /** E while hiding: settle where you stand. */
  onHideHere?: () => void;
  /** E while seeking: look into the area you stand in. */
  onLookHere?: () => void;
  onPlayStatus?: (s: PlayStatus) => void;
  /** A click on your own Blendling while it sits on a spot: the part (0 head, 1 torso, 2 arms, 3 legs). */
  onPartPick?: (part: number) => void;
  /** The eyedropper: while it is on, a click as you paint takes the colour under it (see sampleColor). */
  onSample?: (rgb: [number, number, number]) => void;
  private dropper = false;
  setDropper(on: boolean) {
    this.dropper = on;
    this.renderer.domElement.style.cursor = on ? "crosshair" : "";
  }

  constructor(readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = IS_ATELIER ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.03, 100);
    this.camera.position.set(1.2, 2.8, 4.3);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.1, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 6.2;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.addEventListener("start", () => {
      this.idleSpin = false;
      this.showToken++;
    });

    this.scene.add(this.markers, this.actors, this.notes);

    this.hoverMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }),
    );
    this.hoverMarker.renderOrder = 10;
    this.hoverMarker.visible = false;
    this.scene.add(this.hoverMarker);
    for (const q of this.reach) {
      q.visible = false;
      this.scene.add(q);
    }

    const el = this.renderer.domElement;
    let down: { x: number; y: number; moved: boolean; id: number } | null = null;
    let stroke: { x: number; y: number; changed: number; tool: DrawTool; x0: number; y0: number; base: Uint8Array } | null = null;
    /** One touch of the tool at a screen point; a spray is wider and thinner than the brush. */
    const dabAt = (x: number, y: number, age: number) => {
      const skin = this.play?.avatar.skin;
      const b = this.brush;
      if (!skin || !b) return 0;
      const h = this.play!.avatar.raycast(this.rayAt(x, y), age);
      if (!h) return 0;
      return b.tool === "spray" ? skin.dab(h, b.size * 1.9, b.paint, 0.22) : skin.dab(h, b.size, b.paint);
    };
    /** A straight stroke across the screen, from where the press began. */
    const lineTo = (x: number, y: number) => {
      const skin = this.play?.avatar.skin;
      if (!skin || !stroke) return;
      skin.restore(stroke.base);
      const n = Math.min(160, Math.max(1, Math.ceil(Math.hypot(x - stroke.x0, y - stroke.y0) / 4)));
      let changed = 0;
      for (let i = 0; i <= n; i++) changed += dabAt(stroke.x0 + ((x - stroke.x0) * i) / n, stroke.y0 + ((y - stroke.y0) * i) / n, 400);
      stroke.changed = changed;
    };
    /** A stroke is over: one that painted nothing leaves no undo step. */
    const endStroke = () => {
      if (!stroke) return;
      if (!stroke.changed) this.undo.pop();
      stroke = null;
      this.brushChanged();
    };
    // Browsers often report one huge movement around the moment the mouse is captured, sometimes before the
    // capture event itself: ignore mouse motion for a moment after asking for it, and cap any single jump.
    let lockAt = 0;
    el.addEventListener("pointerdown", (e) => {
      if (stroke && down && e.pointerId !== down.id) return; // a palm or second finger while painting
      if (this.play && !this.play.perch && e.pointerType === "mouse" && !this.isLocked() && !this.noLock && el.requestPointerLock) {
        // the first click only captures the mouse
        lockAt = performance.now();
        Promise.resolve(el.requestPointerLock()).catch(() => {
          this.noLock = true;
          this.status(true);
        });
        down = null;
        return;
      }
      down = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
      // the brush: a press on your own body starts a stroke; a press anywhere else still turns the camera
      stroke = null;
      const skin = this.play?.avatar.skin;
      if (skin && this.brush && !this.dropper && this.play!.perch && !this.play!.hop && this.play!.view === "third" && (e.pointerType !== "mouse" || e.button === 0)) {
        const h = this.play!.avatar.raycast(this.rayAt(e.clientX, e.clientY), 0);
        if (h) {
          const base = skin.snapshot();
          this.undo.push(base);
          if (this.undo.length > 24) this.undo.shift();
          const tool = this.brush.tool ?? "brush";
          const changed = tool === "fill" ? skin.fill(h, this.brush.paint) : dabAt(e.clientX, e.clientY, 0);
          stroke = { x: e.clientX, y: e.clientY, changed, tool, x0: e.clientX, y0: e.clientY, base };
          try {
            el.setPointerCapture(e.pointerId);
          } catch {}
        }
      }
    });
    document.addEventListener("pointerlockerror", () => {
      this.noLock = true;
      this.status(true);
    });
    el.addEventListener("pointermove", (e) => {
      if (this.play && down && down.id === e.pointerId && stroke) {
        if (stroke.tool === "fill") return; // the bucket pours once, on the press
        if (stroke.tool === "line") {
          lineTo(e.clientX, e.clientY);
          return;
        }
        // dab along the way the pointer came, so a fast stroke leaves no gaps
        const n = Math.min(16, Math.max(1, Math.ceil(Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) / 5)));
        for (let i = 1; i <= n; i++) stroke.changed += dabAt(stroke.x + ((e.clientX - stroke.x) * i) / n, stroke.y + ((e.clientY - stroke.y) * i) / n, 400);
        stroke.x = e.clientX;
        stroke.y = e.clientY;
        return;
      }
      if (this.play && down && down.id === e.pointerId && !this.isLocked()) {
        const dx = e.clientX - down.x;
        const dy = e.clientY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > 6) down.moved = true;
        if (down.moved) {
          this.look(e.movementX * (e.pointerType === "mouse" ? 1 : 1.6), e.movementY * (e.pointerType === "mouse" ? 1 : 1.6));
        }
      }
    });
    el.addEventListener("pointerup", (e) => {
      if (down && e.pointerId !== down.id) return;
      const was = down;
      down = null;
      if (stroke) return endStroke();
      if (this.play) {
        if (this.isLocked()) this.playPick(0, 0);
        else if (was && !was.moved) {
          if (this.dropper && this.play.perch) {
            const rgb = this.sampleColor(e.clientX, e.clientY);
            if (rgb) this.onSample?.(rgb);
            return;
          }
          // sitting on a spot: a click on your own body picks that part to paint
          const k = this.play.perch && !this.play.hop ? this.pickOwnPart(e) : -1;
          if (k >= 0) this.onPartPick?.(k);
          else this.playPick(...this.ndc(e.clientX, e.clientY));
        }
        return;
      }
      if (was && !was.moved) this.idleSpin = false;
    });
    // the system took the touch away (a call, a gesture): the stroke so far stays, nothing is clicked
    el.addEventListener("pointercancel", (e) => {
      if (down && e.pointerId !== down.id) return;
      down = null;
      endStroke();
    });
    el.addEventListener("wheel", (e) => {
      if (this.play?.perch && this.play.view === "third") this.play.orbit.dist = THREE.MathUtils.clamp(this.play.orbit.dist * (1 + e.deltaY * 0.001), 0.6, 3.2);
    });
    document.addEventListener("pointerlockchange", () => {
      lockAt = performance.now();
      this.status(true);
    });
    const cap = (v: number) => Math.max(-90, Math.min(90, v));
    document.addEventListener("mousemove", (e) => {
      if (!this.isLocked() || performance.now() - lockAt < 250) return;
      this.look(cap(e.movementX), cap(e.movementY));
    });

    const MOVE_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "q", "e", "shift", " "];
    const onKey = (e: KeyboardEvent, isDown: boolean) => {
      const k = e.key.toLowerCase();
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      // A button clicked during play (the view switch, the guide's close) keeps the focus: Space would press it again
      // instead of jumping. While playing, Space is always the jump key.
      if (tag === "BUTTON" && k === " ") {
        if (!this.play) return;
        e.preventDefault();
        (e.target as HTMLElement).blur();
      }
      if (isDown && this.play && k === "v" && !e.repeat) this.setView(this.play.view === "first" ? "third" : "first");
      if (isDown && this.play && k === " " && !e.repeat) {
        e.preventDefault();
        this.jump();
      }
      if (isDown && this.play && k === "e" && !e.repeat) this.useKey();
      if (!MOVE_KEYS.includes(k)) return;
      if (isDown) {
        this.keys.add(k);
        this.idleSpin = false;
      } else this.keys.delete(k);
    };
    window.addEventListener("keydown", (e) => onKey(e, true));
    window.addEventListener("keyup", (e) => onKey(e, false));
    window.addEventListener("blur", () => this.keys.clear());

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const loop = () => {
      this.frame = requestAnimationFrame(loop);
      this.tick();
    };
    loop();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private build() {
    const s = this.scene;
    s.background = new THREE.Color(0x101a14);

    // Soft image-based light so painted surfaces read the same everywhere
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    s.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.35;
    if (!IS_ATELIER) {
      this.buildHouseScene();
      this.addPatches();
      return;
    }

    s.add(new THREE.HemisphereLight(0xfff6e8, 0x4a3524, 0.55));
    // Afternoon sun coming in through the window in the blue wall
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.4);
    sun.position.set(2.5, 7, -9);
    sun.target.position.set(0, 0, 1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -8;
    sun.shadow.camera.right = sun.shadow.camera.top = 8;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 4;
    s.add(sun, sun.target);
    const lamp = new THREE.PointLight(0xffc477, 7, 7, 1.5);
    lamp.position.set(-4.2, 2.15, -1.2);
    s.add(lamp);
    const mat = (color: number | string, roughness = 0.85, extra: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness, ...extra });
    for (const x of [-2.4, 0.9, 3.4]) {
      const pendant = new THREE.PointLight(0xffe6c4, 2.6, 7, 1.5);
      pendant.position.set(x, 2.9, 0);
      s.add(pendant);
    }

    const decor = (m: THREE.Mesh, shadow = true) => {
      m.userData.decor = true;
      m.castShadow = shadow;
      m.receiveShadow = true;
      s.add(m);
      this.fallback.push(m);
      return m;
    };
    // Upper walls (not hideable)
    for (const w of UPPER_WALLS) {
      const [h, sat, l] = paintHsl(w.color);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w.size[0], w.size[1]), mat(new THREE.Color().setHSL(h / 360, sat, l).getHex(), 0.95));
      m.position.set(...w.center);
      m.lookAt(new THREE.Vector3(...w.center).add(v3(w.normal)));
      decor(m, false);
    }
    // Ceiling with beams
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d), mat(0xf1ebe0, 0.95));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM.h;
    decor(ceiling, false);
    for (const z of [-3, 0, 3]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(ROOM.w, 0.18, 0.22), mat(0x7a5432, 0.7));
      beam.position.set(0, ROOM.h - 0.09, z);
      decor(beam);
    }
    // Pendant lamp
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.6), mat(0x222222));
    cord.position.set(0, ROOM.h - 0.3, 0);
    decor(cord, false);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.3, 24, 1, true), mat(0x2f4a3a, 0.5, { side: THREE.DoubleSide }));
    shade.position.set(0, ROOM.h - 0.68, 0);
    decor(shade, false);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff3d1 }));
    bulb.position.set(0, ROOM.h - 0.78, 0);
    decor(bulb, false);

    // Front wall with a window and a door (not hideable)
    const front = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.h), mat(0xd9ccb6, 0.95));
    front.position.set(0, ROOM.h / 2, ROOM.d / 2);
    front.rotation.y = Math.PI;
    decor(front, false);
    const sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.6),
      new THREE.MeshBasicMaterial({ color: 0xcfeaff }),
    );
    sky.position.set(1.6, 2.35, ROOM.d / 2 - 0.02);
    sky.rotation.y = Math.PI;
    decor(sky, false);
    const frameMat = mat(0xf7f3ea, 0.6);
    for (const [w, h, x, y] of [
      [2.8, 0.1, 1.6, 3.2],
      [2.8, 0.1, 1.6, 1.5],
      [0.1, 1.8, 0.25, 2.35],
      [0.1, 1.8, 2.95, 2.35],
      [0.06, 1.6, 1.6, 2.35],
      [2.6, 0.06, 1.6, 2.35],
    ] as const) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), frameMat);
      b.position.set(x, y, ROOM.d / 2 - 0.04);
      decor(b, false);
    }
    const door = new THREE.Mesh(new RoundedBoxGeometry(1.2, 2.3, 0.08, 3, 0.03), mat(0x8a5a35, 0.6));
    door.position.set(-2.8, 1.15, ROOM.d / 2 - 0.04);
    decor(door, false);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), mat(0xd9b45a, 0.3, { metalness: 0.8 }));
    knob.position.set(-2.35, 1.1, ROOM.d / 2 - 0.1);
    decor(knob, false);
    // Picture frames on the front wall
    for (const [x, c] of [[-0.9, 0xe2649a], [4.0, 0x4fae5a]] as const) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.05), mat(0x3b2a1e, 0.5));
      f.position.set(x, 2.4, ROOM.d / 2 - 0.03);
      decor(f, false);
      const art = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.44), mat(c, 0.9));
      art.position.set(x, 2.4, ROOM.d / 2 - 0.06);
      art.rotation.y = Math.PI;
      decor(art, false);
    }
    // Baseboards (do not block shots: decor is ignored by picking)
    const base = mat(0xf3ede2, 0.6);
    for (const [w, d, x, z] of [
      [ROOM.w, 0.04, 0, -ROOM.d / 2 + 0.02],
      [0.04, ROOM.d, -ROOM.w / 2 + 0.02, 0],
      [0.04, ROOM.d, ROOM.w / 2 - 0.02, 0],
      [ROOM.w, 0.04, 0, ROOM.d / 2 - 0.02],
    ] as const) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), base);
      b.position.set(x, 0.05, z);
      decor(b, false);
    }

    // Furniture bodies, softened
    for (const p of PROPS) {
      const r = Math.min(0.04, Math.min(...p.size) / 4);
      const geo = Math.min(...p.size) > 0.09 ? new RoundedBoxGeometry(p.size[0], p.size[1], p.size[2], 3, r) : new THREE.BoxGeometry(...p.size);
      const m = new THREE.Mesh(geo, mat(p.color, 0.75));
      m.position.set(...p.center);
      m.castShadow = true;
      m.receiveShadow = true;
      this.fallback.push(m);
      s.add(m);
    }
    this.addPatches();
  }

  /** The House: sky, sun over the whole property, and every wall, floor and piece of furniture. */
  private buildHouseScene() {
    const s = this.scene;
    s.background = new THREE.Color(0xbfe0f2);
    s.fog = new THREE.Fog(0xcfe6f2, 80, 230);
    s.environmentIntensity = 0.3;
    s.add(new THREE.HemisphereLight(0xe8f4ff, 0x6f8f4a, 0.75));
    const sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
    sun.position.set(16, 30, 22);
    sun.target.position.set(0, 0, 2);
    this.sun = sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const e = 24;
    sun.shadow.camera.left = sun.shadow.camera.bottom = -e;
    sun.shadow.camera.right = sun.shadow.camera.top = e;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 110;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 1.5;
    s.add(sun, sun.target);
    // a little warm light indoors, where the roof keeps the sky out
    const fill = new THREE.DirectionalLight(0xffe2c0, 0.5);
    fill.position.set(-10, 20, -30);
    s.add(fill);
    const { blockers } = buildHouse(s, LEVEL);
    this.blockers = blockers;
    this.camera.far = 320;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(...LEVEL.overview.eye);
    this.controls.target.set(...LEVEL.overview.target);
    this.controls.maxDistance = 120;
    this.controls.maxPolarAngle = Math.PI * 0.48;
  }

  /** Floors and rugs. Pieces that look alike (same paint, pattern and tiling) are merged per area, so the big map
   *  draws about a third fewer meshes; scan tints still go per area, since each mesh belongs to one area. */
  private addPatches() {
    const s = this.scene;
    const groups = new Map<string, { geos: THREE.BufferGeometry[]; p: Patch; repeat: number; zone: number | null }>();
    // the level's spots, then surfaces that are only scenery here (the rest of The House, on Sepolia)
    for (const p of [...PATCHES, ...(LEVEL.scenery ?? [])]) {
      const spot = PATCHES[p.id] === p;
      const repeat = Math.max(1, Math.round(Math.max(p.hu, p.hv)));
      const geo = new THREE.PlaneGeometry(p.hu * 2, p.hv * 2);
      const u = v3(p.u);
      const n = v3(p.normal);
      // PlaneGeometry spans x/y with normal +z; map x -> u, z -> n, y -> n x u (right-handed)
      const vv = new THREE.Vector3().crossVectors(n, u);
      geo.applyMatrix4(new THREE.Matrix4().makeBasis(u, vv, n).setPosition(v3(p.center)));
      const zone = spot ? ZONE_OF[p.id] : null;
      const where = zone ?? `${Math.floor(p.center[0] / 24)},${Math.floor(p.center[2] / 24)}`;
      const key = `${where}|${p.color}|${p.pattern}|${repeat}|${p.ground ? 1 : 0}`;
      const g = groups.get(key);
      if (g) g.geos.push(geo);
      else groups.set(key, { geos: [geo], p, repeat, zone });
    }
    for (const { geos, p, repeat, zone } of groups.values()) {
      const geo = geos.length > 1 ? mergeGeometries(geos, false)! : geos[0];
      if (geos.length > 1) geos.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(geo, surfaceMaterial(paintTexture(p.color, p.pattern, repeat), p.pattern, repeat));
      mesh.receiveShadow = true;
      // floors sit a hair above the house's own floor and rugs a hair above them: pull each layer forward in depth
      const m = mesh.material as THREE.Material;
      m.polygonOffset = true;
      m.polygonOffsetFactor = m.polygonOffsetUnits = p.ground ? -1 : -2;
      if (zone !== null) {
        mesh.userData.zone = zone;
        this.patchMeshes.push(mesh);
      } else mesh.userData.decor = true;
      s.add(mesh);
    }
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.inset > 0) this.camera.setViewOffset(w, h, 0, Math.min(this.inset, h * 0.7) / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Pixels covered at the bottom of the screen (the paint dock). The picture shifts up by half of that, so what the
   *  camera looks at (your Blendling, while you paint) sits in the middle of what is left. Clicks and labels follow,
   *  since they go through the same projection. */
  private inset = 0;
  setInset(px: number) {
    const v = Math.max(0, Math.round(px));
    if (v === this.inset) return;
    this.inset = v;
    this.resize();
  }

  // Adaptive quality: if frames stay slow, drop the resolution, then redraw shadows less often. Shadows are never
  // switched off mid-game, since that recompiles every shader and freezes the screen for a moment.
  private slowFrames = 0;
  private quality = 2;
  private shadowEvery = 1;
  private frameNo = 0;
  private adapt(raw: number) {
    if (this.quality === 0 || raw > 0.5) return; // a tab switch or a load, not a slow frame
    this.slowFrames = raw > 0.03 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames < 60) return;
    this.slowFrames = 0;
    this.quality--;
    if (this.quality === 1) {
      this.renderer.setPixelRatio(1);
      this.resize();
    } else this.shadowEvery = 2;
  }

  /** The House's sun: its shadow box follows you (or what the camera looks at), so the big map keeps sharp shadows. */
  private sun: THREE.DirectionalLight | null = null;
  private followSun() {
    const sun = this.sun;
    if (!sun) return;
    const f = this.play ? this.play.pos : this.controls.target;
    const cam = sun.shadow.camera;
    const texel = (cam.right - cam.left) / sun.shadow.mapSize.x;
    // snap to whole shadow texels so the edges do not crawl as you move
    const x = Math.round(f.x / texel) * texel;
    const z = Math.round(f.z / texel) * texel;
    sun.target.position.set(x, 0, z);
    sun.position.set(x + 16, 30, z + 22);
  }

  /** True once prepare() has built the level and warmed it up; nothing is drawn before that. */
  ready = false;

  /** Builds the level, loads the models and compiles every shader and texture up front (the waiting room shows
   *  the progress), so the first frame in the map does not stall. */
  async prepare(base: string, progress: (k: number, step: string) => void) {
    const breathe = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const t0 = performance.now();
    progress(0.05, IS_ATELIER ? "Building the atelier" : "Building the house");
    await breathe();
    this.build();
    const t1 = performance.now();
    progress(0.5, "Fetching your Blendling");
    await breathe();
    const ok = await this.loadAssets(base);
    const t2 = performance.now();
    progress(0.75, "Warming up the lights");
    await breathe();
    // one Blendling in the scene so its shader compiles too
    const a = this.makeAvatar(NEUTRAL_LOOK);
    a.root.position.copy(SPAWN);
    this.scene.add(a.root);
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : [])
        for (const v of Object.values(mat)) if ((v as THREE.Texture)?.isTexture) textures.add(v as THREE.Texture);
    });
    for (const t of textures) this.renderer.initTexture(t);
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => this.renderer.compile(this.scene, this.camera));
    this.renderer.render(this.scene, this.camera);
    a.dispose();
    this.avatars.delete(a);
    const t3 = performance.now();
    console.info(`Blendlings: level ${Math.round(t1 - t0)} ms, models ${Math.round(t2 - t1)} ms, warm-up ${Math.round(t3 - t2)} ms (${textures.size} textures)`);
    this.ready = true;
    progress(1, "Ready");
    return ok;
  }

  private tick() {
    const raw = this.clock.getDelta();
    if (!this.ready) return;
    this.adapt(raw);
    const dt = Math.min(raw, 0.05);
    const t = this.clock.elapsedTime;
    if (this.play) this.tickPlay(dt);
    else this.tickOrbit(dt, t);
    this.animations = this.animations.filter((a) => a(t, dt));
    for (const a of this.avatars) a.update(dt);
    this.followSun();
    this.frameNo++;
    this.renderer.shadowMap.autoUpdate = this.frameNo % this.shadowEvery === 0;
    this.renderer.render(this.scene, this.camera);
  }

  private tickOrbit(dt: number, t: number) {
    if (this.idleSpin) {
      const a = t * 0.06;
      if (IS_ATELIER) this.camera.position.set(Math.sin(a) * 3.0, 2.5, Math.cos(a) * 3.0);
      else {
        // a slow flight around the property
        const [ex, ey, ez] = LEVEL.overview.eye;
        const [tx, , tz] = LEVEL.overview.target;
        const r = Math.hypot(ex - tx, ez - tz);
        const a0 = Math.atan2(ex - tx, ez - tz) + t * 0.025;
        this.camera.position.set(tx + Math.sin(a0) * r, ey, tz + Math.cos(a0) * r);
        this.controls.target.set(...LEVEL.overview.target);
      }
    }
    if (this.keys.size) {
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, UP);
      const mv = new THREE.Vector3();
      const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
      if (has("w", "arrowup")) mv.add(fwd);
      if (has("s", "arrowdown")) mv.sub(fwd);
      if (has("d", "arrowright")) mv.add(right);
      if (has("a", "arrowleft")) mv.sub(right);
      if (has("e")) mv.y += 1;
      if (has("q")) mv.y -= 1;
      mv.multiplyScalar((IS_ATELIER ? 2.6 : 9) * dt);
      const t2 = this.controls.target.clone().add(mv);
      t2.x = clampX(t2.x, 0.5);
      t2.z = clampZ(t2.z, 0.5);
      t2.y = THREE.MathUtils.clamp(t2.y, IS_ATELIER ? 0.2 : -4, IS_ATELIER ? 3.6 : 30);
      const applied = t2.sub(this.controls.target);
      this.controls.target.add(applied);
      this.camera.position.add(applied);
    }
    this.controls.update();
    const c = this.camera.position;
    if (IS_ATELIER) {
      c.x = THREE.MathUtils.clamp(c.x, -ROOM.w / 2 + 0.25, ROOM.w / 2 - 0.25);
      c.z = THREE.MathUtils.clamp(c.z, -ROOM.d / 2 + 0.25, ROOM.d / 2 - 0.25);
      c.y = THREE.MathUtils.clamp(c.y, 0.25, ROOM.h - 0.2);
    } else {
      c.x = THREE.MathUtils.clamp(c.x, B.x0 - 30, B.x1 + 30);
      c.z = THREE.MathUtils.clamp(c.z, B.z0 - 30, B.z1 + 30);
      c.y = THREE.MathUtils.clamp(c.y, 0.25, 110);
    }
  }

  private isLocked() {
    return document.pointerLockElement === this.renderer.domElement;
  }

  // ------------------------------------------------------------ playing as your Blendling

  /** Enter the room as your Blendling, at the door, over the shoulder by default (V switches to first person). */
  startPlay(role: Role, look: Look, view: ViewMode = "first") {
    this.endPlay();
    this.undo = []; // the last body's strokes are not this one's to take back
    const avatar = this.makeAvatar(look);
    this.scene.add(avatar.root);
    this.play = {
      role,
      avatar,
      // stand on whatever is at the spawn (the porch deck is higher than one step), the same rule the level test uses
      pos: SPAWN.clone().setY(groundAt(SPAWN.x, SPAWN.z, 0.3)),
      yaw: LEVEL.spawn.yaw,
      pitch: -0.08,
      vy: 0,
      view,
      perch: null,
      climb: null,
      hop: null,
      orbit: { yaw: 0, pitch: 0.3, dist: 1.7 },
      backToFirst: false,
    };
    this.controls.enabled = false;
    this.idleSpin = false;
    this.camFollowSet = false;
    this.status(true);
  }

  endPlay() {
    if (!this.play) return;
    this.play.avatar.dispose();
    this.avatars.delete(this.play.avatar);
    this.play = null;
    this.undo = [];
    this.hoverMarker.visible = false;
    for (const q of this.reach) q.visible = false;
    this.setCatchBox(null);
    if (this.isLocked()) document.exitPointerLock();
    // hand the camera back to the orbit view where we stand
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.controls.target.copy(this.camera.position).add(dir.multiplyScalar(1.5));
    this.controls.enabled = true;
  }

  get playing() {
    return this.play !== null;
  }

  setView(v: ViewMode) {
    if (!this.play) return;
    this.play.view = v;
    this.play.backToFirst = false;
    this.status(true);
  }

  setPlayLook(look: Look) {
    this.play?.avatar.setLook(look);
  }
  setPlayPose(pose: number) {
    const p = this.play;
    if (!p) return;
    p.avatar.setPose(pose);
    if (p.perch) p.perch.pose = pose;
  }
  highlightPart(part: number) {
    this.play?.avatar.highlight(part);
  }

  /** Small or full size, while you hide. */
  setPlayMini(mini: boolean) {
    this.play?.avatar.setMini(mini);
  }
  /** Turn on the spot while you hide (radians, left is positive). */
  turnPlay(by: number) {
    const p = this.play;
    if (!p?.perch || p.hop) return;
    p.yaw += by;
    p.avatar.root.quaternion.setFromAxisAngle(UP, p.yaw + Math.PI);
    p.avatar.skin?.moved();
  }
  /** The brush for painting your own body; null puts it away. */
  setBrush(b: Brush | null) {
    this.brush = b;
  }
  /** Whether brush paint works here (the stand-in mannequin, before the model loads, has none). */
  get canBrush() {
    return !!this.play?.avatar.skin;
  }
  private brushChanged() {
    this.onBrush?.(this.play?.avatar.skin?.painted ?? 0, this.undo.length);
  }
  undoBrush() {
    const last = this.undo.pop();
    if (last) this.play?.avatar.skin?.restore(last);
    this.brushChanged();
  }
  clearBrush() {
    const skin = this.play?.avatar.skin;
    if (!skin || !skin.painted) return;
    this.undo.push(skin.snapshot());
    skin.clear();
    this.brushChanged();
  }
  /** Brush paint for your body (packed, as it travels with a hide). */
  async setPlayBrush(data: Uint8Array | null) {
    await this.play?.avatar.skin?.unpack(data);
    this.undo = [];
    this.brushChanged();
  }
  /** Everything about how you stand right now that is only for the eye: exact spot, facing, size, brush paint. */
  async playExtra(): Promise<Extra | null> {
    const p = this.play;
    if (!p) return null;
    const brush = (await p.avatar.skin?.pack()) ?? null;
    const yaw = Math.atan2(Math.sin(p.yaw + Math.PI), Math.cos(p.yaw + Math.PI));
    return extraAt(p.pos.x, p.pos.z, p.pos.y, yaw, p.avatar.isMini, brush);
  }

  /** The ray from the camera through a point on the page. */
  private rayAt(clientX: number, clientY: number) {
    this.pointer.set(...this.ndc(clientX, clientY));
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster.ray;
  }
  private ndc(clientX: number, clientY: number): [number, number] {
    const r = this.renderer.domElement.getBoundingClientRect();
    return [((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1];
  }

  /** Touch joystick, -1..1 on both axes (y up = forward). */
  setStick(x: number, y: number) {
    this.stick = { x, y };
  }

  releaseMouse() {
    if (this.isLocked()) document.exitPointerLock();
  }

  /** Where you stand and look, for the map. */
  playerPos() {
    const p = this.play;
    if (!p) return null;
    const at = p.avatar.root.position;
    return { x: at.x, y: at.y, z: at.z, yaw: p.perch ? Math.atan2(-this.camera.getWorldDirection(new THREE.Vector3()).x, -this.camera.getWorldDirection(new THREE.Vector3()).z) : p.yaw };
  }

  private pickOwnPart(e: PointerEvent) {
    const p = this.play;
    if (!p || p.view !== "third") return -1;
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    for (const h of this.raycaster.intersectObject(p.avatar.root, true)) {
      const m = (h.object as THREE.Mesh).material;
      const name = (Array.isArray(m) ? m[h.face?.materialIndex ?? 0] : m)?.name;
      const k = PARTS.indexOf(name as (typeof PARTS)[number]);
      if (k >= 0) return k;
    }
    return -1;
  }

  /** Act on whatever is under the crosshair (touch action button, tests). */
  act() {
    this.playPick(0, 0);
  }

  private look(dx: number, dy: number) {
    const p = this.play;
    if (!p) return;
    if (p.perch && p.view === "third") {
      p.orbit.yaw -= dx * 0.006;
      p.orbit.pitch = THREE.MathUtils.clamp(p.orbit.pitch + dy * 0.005, -0.35, 1.35);
      return;
    }
    p.yaw -= dx * 0.0022;
    p.pitch = THREE.MathUtils.clamp(p.pitch - dy * 0.0022, -1.4, 1.4);
  }

  /** Space: step off a spot, hop onto the furniture in front of you, grab the wall in front of you, or jump. Holding it climbs (see climbTick). */
  jump() {
    const p = this.play;
    if (!p || p.hop) return;
    if (p.perch) return this.leavePerch();
    if (p.climb) return;
    // facing a table, a bed or a bench: hop up onto it (E still hides only on a floor)
    const ledge = p.grounded ? ledgeAhead(p.pos, forward(p.yaw)) : null;
    if (ledge) {
      const q = new THREE.Quaternion().setFromAxisAngle(UP, p.yaw + Math.PI);
      this.startHop(ledge, q, () => {
        p.pos.copy(ledge);
        p.vy = 0;
        p.grounded = true;
      });
      return;
    }
    const w = wallAhead(p.pos, forward(p.yaw));
    if (w) return this.grab(w);
    if (p.pos.y - groundAt(p.pos.x, p.pos.z, p.pos.y) < 0.01 && Math.abs(p.vy) < 0.01) p.vy = JUMP;
  }

  private grab(w: Wall) {
    const p = this.play!;
    p.climb = w;
    p.vy = 0;
    const off = RADIUS + 0.02;
    if (w.n.x) p.pos.x = w.face + w.n.x * off;
    else p.pos.z = w.face + w.n.z * off;
    p.avatar.setClimbing("hang");
    this.status(true);
  }

  private letGo() {
    const p = this.play!;
    if (!p.climb) return;
    p.pos.addScaledVector(p.climb.n, 0.04);
    p.climb = null;
    p.vy = 0;
    p.avatar.setClimbing(null);
    this.status(true);
  }

  /** On a wall: Space (or W, or the stick up) climbs, A/D move along it, S lets go; reaching the top climbs over. */
  private climbTick(dt: number) {
    const p = this.play!;
    const w = p.climb!;
    const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
    if (has("s", "arrowdown") || this.stick.y < -0.5) return this.letGo();
    const pos = p.pos;
    const along = new THREE.Vector3(-w.n.z, 0, w.n.x);
    const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    let side = this.stick.x;
    if (has("d", "arrowright")) side += 1;
    if (has("a", "arrowleft")) side -= 1;
    const climbing = has(" ", "w", "arrowup") || this.stick.y > 0.5;
    const wallAt = (x: number, y: number, z: number) => solidAt(x - w.n.x * (RADIUS + 0.06), y, z - w.n.z * (RADIUS + 0.06));
    // sideways, as long as the wall goes on and nothing is in the way
    if (side) {
      const step = along.clone().multiplyScalar(Math.sign(along.dot(right) || 1) * THREE.MathUtils.clamp(side, -1, 1) * CLIMB_SIDE * dt);
      const nx = pos.x + step.x;
      const nz = pos.z + step.z;
      if (!blockedAt(nx, nz, pos.y) && (wallAt(nx, pos.y + 0.3 * BODY_H, nz) || wallAt(nx, pos.y + 0.8 * BODY_H, nz))) {
        pos.x = nx;
        pos.z = nz;
      }
    }
    if (climbing) {
      const top = ceilingAt(pos.x, pos.z, pos.y) - BODY_H - 0.03;
      const y = Math.min(pos.y + CLIMB * dt, top);
      const low = wallAt(pos.x, y + 0.15 * BODY_H, pos.z);
      const upper = wallAt(pos.x, y + 0.6 * BODY_H, pos.z) || wallAt(pos.x, y + 0.95 * BODY_H, pos.z);
      if (upper) pos.y = y;
      else if (low) {
        // over the top: stand on it if it is deep enough, otherwise climb over and drop down the far side
        const depth = w.n.x ? low.max.x - low.min.x : low.max.z - low.min.z;
        const d = depth >= 2 * RADIUS ? Math.min(RADIUS + 0.12, depth / 2) : depth + RADIUS + 0.06;
        const to = pos.clone();
        if (w.n.x) to.x = w.face - w.n.x * d;
        else to.z = w.face - w.n.z * d;
        to.y = low.max.y;
        if (!blockedAt(to.x, to.z, to.y) && ceilingAt(to.x, to.z, to.y) - to.y > BODY_H + 0.05) {
          const q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-w.n.x, -w.n.z));
          this.startHop(to, q, () => {
            p.pos.copy(to);
            p.vy = 0;
          });
          return;
        }
      } else return this.letGo();
    }
    p.avatar.setClimbing(climbing || side ? "move" : "hang");
    const a = p.avatar.root;
    a.position.copy(pos).addScaledVector(w.n, -(RADIUS - 0.08));
    a.quaternion.setFromAxisAngle(UP, Math.atan2(-w.n.x, -w.n.z));
  }

  /** E: hiders settle where they stand. */
  private useKey() {
    const p = this.play;
    if (!p || p.hop) return;
    if (p.role === "hide" && !p.perch) this.onHideHere?.();
    if (p.role === "seek") this.onLookHere?.();
  }

  private chest() {
    const p = this.play!;
    return p.avatar.root.position.clone().add(new THREE.Vector3(0, BODY_H * 0.55, 0));
  }

  /** What the crosshair is on, with its distance from your Blendling. */
  private aim(): Aim | null {
    return this.aimAt(0, 0);
  }
  /** Seeking: what is under a screen point: the body of a hidden Blendling if one is in the way, else the room. */
  private aimAt(nx: number, ny: number): Aim | null {
    const world = this.pickAt(nx, ny); // leaves the ray in the raycaster
    const ray = this.raycaster.ray;
    let best = this.withDist(world);
    let bestD = world ? world.point.distanceTo(ray.origin) : Infinity;
    const centre = new THREE.Vector3();
    for (const c of this.actors.children) {
      const a = c.userData.avatar as Avatar | undefined;
      const id = c.userData.hider as number | undefined;
      if (!a || id === undefined || c.userData.found) continue;
      centre.copy(c.position).y += a.height * 0.5;
      if (ray.distanceSqToPoint(centre) > 0.7 * 0.7) continue;
      const h = a.raycast(ray, 300); // hiders sway a little: aim at where the body is now
      if (h && h.dist < bestD) {
        bestD = h.dist;
        best = { point: h.point.toArray() as V3, normal: h.normal.toArray() as V3, dist: this.play ? h.point.distanceTo(this.chest()) : 0, actor: id };
      }
    }
    return best;
  }
  private withDist(h: Hit | null): Aim | null {
    if (!h) return null;
    return { point: h.point.toArray() as V3, normal: h.normal.toArray() as V3, dist: this.play ? h.point.distanceTo(this.chest()) : 0 };
  }

  private playPick(nx: number, ny: number) {
    const p = this.play;
    if (!p || p.hop) return;
    // hiders hide with E or the Hide button: a click is only for looking around
    if (p.role === "seek") this.onPlayPick?.(this.aimAt(nx, ny));
  }

  private startHop(toPos: THREE.Vector3, toQ: THREE.Quaternion, done: () => void) {
    const p = this.play!;
    if (p.climb) {
      p.climb = null;
      p.avatar.setClimbing(null);
    }
    const from = p.avatar.root.position.clone();
    const d = from.distanceTo(toPos);
    p.hop = { from, to: toPos, fromQ: p.avatar.root.quaternion.clone(), toQ, k: 0, dur: 0.3 + d * 0.11, arc: Math.max(0.35, toPos.y - from.y + 0.45), done };
    p.avatar.setMoving(0);
    this.status(true);
  }

  /** Where your feet are, if you could hide there: standing (not climbing, jumping or hopping) on a floor region. */
  hereSpot() {
    const p = this.play;
    if (!p || p.hop || p.climb || !p.grounded) return null;
    return hidePosAt(p.pos.x, p.pos.y, p.pos.z);
  }

  /** Seeking: the floor region a look would open. The one the crosshair points into (through a door, across the
   *  garden, up to LOOK_REACH away), else the one under your feet. */
  lookSpot(aim: Aim | null = this.aim()): number | null {
    if (aim && aim.dist <= LOOK_REACH) {
      // a step back from what was hit, so a wall counts for the room it is seen from
      const from = this.camera.position;
      _look.set(aim.point[0], aim.point[1], aim.point[2]);
      _look.addScaledVector(_lookDir.copy(from).sub(_look).normalize(), 0.12);
      const r = regionAt(_look.x, _look.y, _look.z);
      if (r) return r.id;
    }
    return this.hereSpot()?.region ?? null;
  }

  /** Hide where you stand: freeze in a pose and paint yourself against the floor region under you. */
  settle(pose: number, surface: Patch) {
    const p = this.play;
    if (!p || p.perch || p.hop) return;
    if (this.isLocked()) document.exitPointerLock();
    p.perch = { pose, surface };
    p.avatar.setMoving(0);
    p.avatar.setPose(pose);
    p.avatar.setCamouflage(surface);
    // painting needs to see yourself against the floor: the camera swings up behind you
    p.orbit = { yaw: p.yaw, pitch: 0.45, dist: 1.8 };
    if (p.view === "first") {
      p.view = "third";
      p.backToFirst = true;
    }
    this.status(true);
  }

  /** Stand up and walk again. */
  leavePerch() {
    const p = this.play;
    if (!p?.perch) return;
    p.perch = null;
    p.avatar.setCamouflage(null);
    p.avatar.setPose(0);
    p.avatar.setMini(false);
    this.setCatchBox(null);
    if (p.backToFirst) {
      p.view = "first";
      p.backToFirst = false;
    }
    p.vy = 0;
    this.status(true);
  }

  /** Your catch box while you paint: balls landing inside this square find you. Only you see it. */
  setCatchBox(box: { gx: number; gz: number; y: number; radius: number } | null) {
    this.catchBox?.removeFromParent();
    this.catchBox = null;
    if (!box) return;
    this.catchBox = reachSquare(box.radius, 0xff5d73, 0.8, 0.07);
    this.catchBox.position.set(worldX(GRID_MAP, box.gx), box.y + 0.04, worldZ(GRID_MAP, box.gz));
    this.scene.add(this.catchBox);
  }

  /** A paint ball from your Blendling to a point, where it splats: gold on a Blendling you found, cream on a miss.
   *  Returns how long the ball flies (ms). */
  throwAt(at: V3, normal: V3, kind: "hit" | "miss") {
    const id = ++this.throwId;
    this.throws.push(id);
    const p = this.play;
    const target = v3(at).addScaledVector(v3(normal), 0.03);
    const from = p ? (p.view === "first" ? this.camera.position.clone().add(new THREE.Vector3(0.05, -0.1, 0)) : this.chest().add(new THREE.Vector3(0, 0.15, 0))) : this.camera.position.clone();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xfff4d6, emissiveIntensity: 0.3 }));
    ball.position.copy(from);
    this.markers.add(ball);
    const start = performance.now();
    const dist = from.distanceTo(target);
    const dur = 90 + dist * 32;
    this.animations.push(() => {
      const k = Math.min(1, (performance.now() - start) / dur);
      ball.position.lerpVectors(from, target, k);
      ball.position.y += Math.sin(k * Math.PI) * Math.min(0.25, dist * 0.03);
      if (k < 1 && !this.dropped.has(id)) return true;
      ball.removeFromParent();
      if (this.dropped.has(id)) return false; // the round ended while it flew
      const color = kind === "hit" ? 0xff5d73 : 0xfff1cf;
      const blob = new THREE.Mesh(splatGeometry(), new THREE.MeshStandardMaterial({ color, roughness: 0.4, transparent: true, opacity: 0.92, depthWrite: false }));
      this.orientMarker(blob, at, normal, 0.02, SPLAT * (kind === "hit" ? 0.3 : 0.55));
      this.markers.add(blob);
      return false;
    });
    return dur;
  }

  /** A hidden Blendling you hit: its cover is blown. It stops blending in, lights up and waves, with its name over
   *  its head. */
  revealActor(id: number, name = "") {
    for (const c of this.actors.children) {
      const a = c.userData.avatar as Avatar | undefined;
      if (!a || c.userData.hider !== id || c.userData.found) continue;
      c.userData.found = true;
      a.setCamouflage(null);
      c.add(glowRing(0xff5d73));
      if (name) {
        // a child of the scaled body: undo the scale so the tag reads the same on a mini
        const tag = nameTag(name);
        const k = c.scale.x || 1;
        tag.position.y = (a.height + 0.14) / k;
        tag.scale.multiplyScalar(1 / k);
        c.add(tag);
      }
      this.popIn(a, 380, 0.6);
      a.wave();
      for (let k = 0; k < PARTS.length; k++) a.highlight(k);
    }
  }

  private popIn(a: Avatar, ms: number, from = 0.001) {
    const target = a.root.scale.x;
    a.root.scale.setScalar(target * from);
    const start = performance.now();
    this.animations.push(() => {
      const k = Math.min(1, (performance.now() - start) / ms);
      a.root.scale.setScalar(Math.max(0.001, target * (from + (1 - from) * (1 + Math.sin(k * Math.PI) * 0.35) * k)));
      if (k >= 1) a.skin?.moved();
      return k < 1;
    });
  }

  private tickPlay(dt: number) {
    const p = this.play!;
    const a = p.avatar;
    if (p.hop) {
      const h = p.hop;
      h.k = Math.min(1, h.k + dt / h.dur);
      const e = h.k < 0.5 ? 2 * h.k * h.k : 1 - Math.pow(-2 * h.k + 2, 2) / 2;
      a.root.position.lerpVectors(h.from, h.to, e);
      a.root.position.y += Math.sin(h.k * Math.PI) * h.arc;
      a.root.quaternion.slerpQuaternions(h.fromQ, h.toQ, e);
      if (h.k >= 1) {
        p.hop = null;
        h.done();
        this.status(true);
      }
    } else if (p.climb) this.climbTick(dt);
    else if (!p.perch) this.walk(dt);
    else {
      // hiding: A / D (or the stick) turn you on the spot
      const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
      const turn = (has("a", "arrowleft") ? 1 : 0) - (has("d", "arrowright") ? 1 : 0) - this.stick.x;
      if (turn) this.turnPlay(turn * 2.2 * dt);
    }
    a.root.visible = p.view === "third";
    this.placeCamera(dt);
    const m = this.hoverMarker.material as THREE.MeshBasicMaterial;
    if (p.role === "seek") {
      // where a ball would land
      const aim = this.aim();
      if (aim) {
        this.orientMarker(this.hoverMarker, aim.point, aim.normal, 0.02, 0.2);
        m.color.setHex(0xff5d73);
        m.opacity = 0.9;
      }
      this.hoverMarker.visible = !!aim && !p.hop;
      this.status(false, aim, this.lookSpot(aim));
      return;
    }
    // hiding: a ring at your feet, gold where you can hide
    const here = p.perch ? null : this.hereSpot();
    if (!p.perch && !p.hop && !p.climb) {
      this.orientMarker(this.hoverMarker, [p.pos.x, p.pos.y, p.pos.z], [0, 1, 0], 0.03, 0.55);
      m.color.setHex(here ? 0xffd166 : 0x9aa39d);
      m.opacity = here ? 0.9 : 0.45;
      this.hoverMarker.visible = true;
    } else this.hoverMarker.visible = false;
    this.status(false, null, here ? here.region : null);
  }

  private walk(dt: number) {
    const p = this.play!;
    const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const mv = new THREE.Vector3();
    if (has("w", "arrowup")) mv.add(fwd);
    if (has("s", "arrowdown")) mv.sub(fwd);
    if (has("d", "arrowright")) mv.add(right);
    if (has("a", "arrowleft")) mv.sub(right);
    mv.addScaledVector(fwd, this.stick.y).addScaledVector(right, this.stick.x);
    const speed = (has("shift") ? RUN : WALK) * Math.min(1, mv.length());
    if (mv.lengthSq() > 1e-4) mv.normalize().multiplyScalar(speed * dt);
    const pos = p.pos;
    // holding Space against a wall grabs it (also in mid-jump)
    if (has(" ")) {
      const w = wallAhead(pos, fwd);
      if (w) return this.grab(w);
    }
    // small substeps, so fast running climbs every stair instead of bumping into the next one
    const n = Math.max(1, Math.ceil(Math.hypot(mv.x, mv.z) / 0.06));
    for (let i = 0; i < n; i++) {
      const sx = mv.x / n;
      const sz = mv.z / n;
      if (!blockedAt(pos.x + sx, pos.z, pos.y)) pos.x += sx;
      if (!blockedAt(pos.x, pos.z + sz, pos.y)) pos.z += sz;
      if (p.vy <= 0) {
        const g = groundAt(pos.x, pos.z, pos.y);
        if (g > pos.y && g - pos.y <= STEP) pos.y = g;
      }
    }
    // gravity and a low hop (never high enough to land on furniture); walking down stairs keeps your feet on them
    const ground = groundAt(pos.x, pos.z, pos.y);
    if (p.vy <= 0 && p.grounded && pos.y - ground > 0 && pos.y - ground <= STEP + 0.02) pos.y = ground;
    p.vy -= 9.8 * dt;
    pos.y += p.vy * dt;
    p.grounded = pos.y <= ground;
    if (p.grounded) {
      pos.y = ground;
      p.vy = 0;
    }
    const a = p.avatar;
    // the body glides over small steps instead of popping up and down them
    const dy = pos.y - a.root.position.y;
    a.root.position.set(pos.x, Math.abs(dy) < 0.3 ? a.root.position.y + dy * (1 - Math.exp(-dt * 22)) : pos.y, pos.z);
    a.root.quaternion.setFromAxisAngle(UP, p.yaw + Math.PI);
    a.setMoving(pos.y - ground < 0.02 ? speed : 0);
  }

  private placeCamera(dt: number) {
    const p = this.play!;
    const a = p.avatar.root;
    const cam = this.camera;
    const look = new THREE.Vector3(-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch));
    if (p.perch && !p.hop && p.view === "third") {
      // orbit around yourself to check your paint against the room
      const c = a.position.clone().add(new THREE.Vector3(0, BODY_H * 0.5, 0));
      const o = p.orbit;
      const want = c.clone().add(new THREE.Vector3(Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist));
      cam.position.lerp(clipCamera(c, want), Math.min(1, dt * 10));
      cam.lookAt(c);
      return;
    }
    if (p.view === "first") {
      const eye = p.perch && !p.hop ? this.perchEye() : (p.climb ? p.pos : a.position).clone().add(new THREE.Vector3(0, EYE, 0));
      cam.position.copy(eye);
      cam.quaternion.setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, "YXZ"));
      return;
    }
    // over the shoulder: turning follows the mouse at once; following your body is smoothed; something coming
    // between you and the camera pulls it in at once, and it eases back out afterwards
    const target = a.position.clone().add(new THREE.Vector3(0, BODY_H * 0.95, 0));
    const f = this.camFollow;
    if (!this.camFollowSet || f.distanceTo(target) > 2) f.copy(target);
    else f.lerp(target, 1 - Math.exp(-dt * 20));
    this.camFollowSet = true;
    const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const want = f.clone().addScaledVector(look, -1.4).addScaledVector(right, 0.26).add(new THREE.Vector3(0, 0.22, 0));
    const clipped = clipCamera(f, want);
    const full = want.distanceTo(f);
    const d = clipped.distanceTo(f);
    this.camDist = d < this.camDist ? d : this.camDist + (d - this.camDist) * (1 - Math.exp(-dt * 6));
    cam.position.copy(f).addScaledVector(clipped.sub(f).normalize(), Math.min(this.camDist, full));
    cam.lookAt(f.clone().addScaledVector(look, 3).addScaledVector(right, 0.26));
  }

  private camFollow = new THREE.Vector3();
  private camFollowSet = false;
  private camDist = 1.4;

  private perchEye() {
    return this.play!.avatar.root.position.clone().add(new THREE.Vector3(0, EYE, 0));
  }

  private status(force: boolean, aim: Aim | null = null, here: number | null = null) {
    const p = this.play;
    if (!p) return;
    const drag = this.noLock || !this.renderer.domElement.requestPointerLock;
    const s: PlayStatus = { view: p.view, locked: this.isLocked(), drag, perched: !!p.perch, hopping: !!p.hop, climbing: !!p.climb, aim, here };
    const key = `${s.view}|${s.locked}|${s.drag}|${s.perched}|${s.hopping}|${s.climbing}|${aim ? aim.dist <= REACH : "-"}|${here}`;
    if (!force && key === this.lastStatus) return;
    this.lastStatus = key;
    this.onPlayStatus?.(s);
  }

  /** Swaps in the Blender-made room, the Blendling model and surface maps. Falls back silently to built-in shapes. */
  async loadAssets(base: string): Promise<boolean> {
    const loader = new GLTFLoader();
    const url = (f: string) => new URL(f, base).href;
    const surfaces = loadSurfaceMaps(base).catch((e) => console.warn("Blendlings: surface maps failed to load", e));
    const model = loadAvatarModel(url("models/blendling.glb")).catch((e) => (console.warn("Blendlings: character failed to load", e), false));
    try {
      if (!IS_ATELIER) throw "skip";
      const room = await loader.loadAsync(url("models/room.glb"));
      for (const m of this.fallback) m.removeFromParent();
      this.fallback = [];
      room.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        let decor = false;
        for (let x: THREE.Object3D | null = m; x; x = x.parent) if (x.name.startsWith("decor_")) decor = true;
        const matName = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? "";
        m.userData.decor = decor;
        // Big shell surfaces must not shade the room; everything else casts soft shadows.
        m.castShadow = !/^Plaster|^WindowView/.test(matName);
        m.receiveShadow = !/^WindowView|^FairyLight|^Bulb/.test(matName);
      });
      this.scene.add(room.scene);
    } catch (e) {
      if (e !== "skip") console.warn("Blendlings: room model failed to load, using built-in shapes", e);
    }
    await surfaces;
    const ok = await model;
    if (ok && this.play) {
      // swap the stand-in for the real model
      const old = this.play.avatar;
      const fresh = this.makeAvatar(old.look);
      fresh.setPose(old.look.pose);
      fresh.setMini(old.isMini);
      if (this.play.perch) fresh.setCamouflage(this.play.perch.surface);
      fresh.root.position.copy(old.root.position);
      fresh.root.quaternion.copy(old.root.quaternion);
      this.scene.add(fresh.root);
      old.dispose();
      this.avatars.delete(old);
      this.play.avatar = fresh;
    }
    return !!ok;
  }

  private makeAvatar(look: Look) {
    const a = new Avatar(look);
    this.avatars.add(a);
    return a;
  }

  private pick(e: PointerEvent): Hit | null {
    if (this.isLocked()) return this.pickAt(0, 0);
    const r = this.renderer.domElement.getBoundingClientRect();
    return this.pickAt(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  /** The first thing under the screen point: a floor, a rug, a wall, a piece of furniture. Null for the sky. */
  private pickAt(nx: number, ny: number): Hit | null {
    this.pointer.set(nx, ny);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const own = this.play?.avatar.root;
    const hits = this.blockers ? this.raycaster.intersectObjects([...this.patchMeshes, this.blockers], false) : this.raycaster.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      const o = h.object;
      if (o.userData.decor || o === this.hoverMarker || o === this.catchBox || isDescendant(o, this.markers) || isDescendant(o, this.actors) || isDescendant(o, this.notes)) continue;
      if (own && isDescendant(o, own)) continue;
      if (h.distance < 0.05) continue;
      const normal = h.face ? h.face.normal.clone().transformDirection(o.matrixWorld) : UP.clone();
      if (normal.dot(this.raycaster.ray.direction) > 0) normal.negate();
      return { point: h.point.clone(), normal };
    }
    return null;
  }

  /** Eyedropper: the colour on screen under a point, as seen (in sun or in shade), with your own Blendling and every
   *  marker out of the way. The average of a 5 x 5 pixel patch, sRGB 0..255. */
  sampleColor(clientX: number, clientY: number): [number, number, number] | null {
    const el = this.renderer.domElement;
    const box = el.getBoundingClientRect();
    if (!box.width || clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) return null;
    const pr = el.width / box.width;
    const n = 2;
    const x = THREE.MathUtils.clamp(Math.round((clientX - box.left) * pr), n, el.width - 1 - n);
    const y = THREE.MathUtils.clamp(Math.round((box.bottom - clientY) * pr), n, el.height - 1 - n);
    const away = [this.play?.avatar.root, this.hoverMarker, this.catchBox, this.markers, this.actors, this.notes, ...this.reach].filter((o): o is THREE.Object3D => !!o);
    const was = away.map((o) => o.visible);
    away.forEach((o) => (o.visible = false));
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
    const gl = this.renderer.getContext();
    const w = 2 * n + 1;
    const buf = new Uint8Array(w * w * 4);
    gl.readPixels(x - n, y - n, w, w, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    away.forEach((o, i) => (o.visible = was[i]));
    const sum = [0, 0, 0];
    for (let i = 0; i < w * w; i++) for (let k = 0; k < 3; k++) sum[k] += buf[i * 4 + k];
    return sum.map((v) => Math.round(v / (w * w))) as [number, number, number];
  }

  /** Lays a flat marker on a face: a ring, a splat. size is its width in metres. */
  private orientMarker(m: THREE.Object3D, at: V3, normal: V3, lift: number, size: number) {
    const n = v3(normal);
    m.position.copy(v3(at)).addScaledVector(n, lift);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    m.scale.setScalar(size);
  }

  // ------------------------------------------------------------ public API

  /** Screen position (CSS px, relative to the canvas) of a point. Used by tests. */
  project(at: V3) {
    const v = v3(at).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
  }

  /** Test hook: put your Blendling somewhere and look somewhere (yaw/pitch in radians). */
  teleport(x: number, z: number, yaw: number, pitch = 0, y = 0.3) {
    const p = this.play;
    if (!p) return;
    p.perch = null;
    p.hop = null;
    p.climb = null;
    p.pos.set(x, groundAt(x, z, y), z);
    p.vy = 0;
    p.yaw = yaw;
    p.pitch = pitch;
  }
  /** Test hook: aim the crosshair at a point from where you stand. */
  lookAtPoint(at: V3) {
    const p = this.play;
    if (!p) return;
    const eye = p.view === "first" ? p.pos.clone().add(new THREE.Vector3(0, EYE, 0)) : this.camera.position.clone();
    const d = v3(at).sub(eye);
    p.yaw = Math.atan2(-d.x, -d.z);
    p.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  stopIdle() {
    this.idleSpin = false;
  }
  startIdle() {
    this.idleSpin = true;
  }

  clearActors() {
    for (const c of [...this.actors.children]) {
      const a = c.userData.avatar as Avatar | undefined;
      if (a) {
        a.dispose();
        this.avatars.delete(a);
      } else c.removeFromParent();
    }
    this.actors.clear();
  }

  /** A Blendling where it hides: yours in the lobby, revealed catches, or bots in x-ray. */
  addActor(
    look: Look,
    at: V3,
    surface: Patch,
    opts: { pop?: boolean; glow?: boolean; wave?: boolean; yaw?: number; mini?: boolean; brush?: Uint8Array | null; id?: number; found?: boolean; tag?: string } = {},
  ) {
    const a = this.makeAvatar(look);
    a.root.position.set(...at);
    a.root.quaternion.setFromAxisAngle(UP, opts.yaw ?? 0);
    a.setPose(look.pose);
    a.setMini(!!opts.mini);
    // someone found no longer blends in
    a.setCamouflage(opts.found ? null : surface);
    if (opts.brush) void a.skin?.unpack(opts.brush);
    a.root.userData.avatar = a;
    a.root.userData.hider = opts.id;
    a.root.userData.found = opts.found;
    if (opts.glow) a.root.add(glowRing());
    if (opts.tag) {
      // a child of the scaled body: undo the scale so the tag reads the same on a mini
      const tag = nameTag(opts.tag);
      const k = a.root.scale.x || 1;
      tag.position.y = (a.height + 0.14) / k;
      tag.scale.multiplyScalar(1 / k);
      a.root.add(tag);
    }
    if (opts.pop) this.popIn(a, 600);
    if (opts.wave) setTimeout(() => a.wave(), opts.pop ? 500 : 0);
    this.actors.add(a.root);
    return a;
  }

  clearMarkers() {
    this.markers.clear();
    for (const id of this.throws) this.dropped.add(id); // a ball still in flight lands nowhere
    this.throws = [];
  }

  /** Tints the hideable surfaces of zones (zone -> colour), e.g. scan selection and scan results. */
  setZones(tints: Record<number, number | null>) {
    for (const m of this.patchMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      const c = tints[m.userData.zone as number];
      if (c == null) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else {
        mat.emissive.setHex(c);
        mat.emissiveIntensity = 0.28;
      }
    }
  }

  /** The seeker's private memory: earlier misses and rustles, drawn only on their own screen. A rustle outlines the
   *  8 m square the ball landed in: somebody hides in that square. */
  setNotes(notes: { gx: number; gz: number; y: number; kind: "miss" | "rustle" }[]) {
    this.notes.clear();
    const tiles = new Set<string>();
    for (const n of notes) {
      if (n.kind === "rustle") {
        const t = tileRect(n.gx, n.gz);
        const key = t.join(",");
        if (!tiles.has(key)) {
          tiles.add(key);
          this.notes.add(dashedRect(t[0], t[1], t[2], t[3], n.y + 0.05, 0x9be7ff));
        }
      }
      const mark = labelSprite(n.kind === "rustle" ? "?" : "×", n.kind === "rustle" ? "#9be7ff" : "#bbbbbb");
      mark.position.set(worldX(GRID_MAP, n.gx), n.y + 0.3, worldZ(GRID_MAP, n.gz));
      mark.scale.setScalar(0.3);
      (mark.material as THREE.SpriteMaterial).opacity = n.kind === "rustle" ? 0.95 : 0.6;
      this.notes.add(mark);
    }
  }

  /** Turns the pending splats into results: gold = caught, blue = rustle (someone hides in that 8 m square), red = miss. */
  settleShots(shots: { at: V3; normal: V3 }[], kinds: ("hit" | "rustle" | "miss")[]) {
    this.clearMarkers();
    shots.forEach((s, k) => {
      const color = kinds[k] === "hit" ? 0xffd166 : kinds[k] === "rustle" ? 0x9be7ff : 0xff5d73;
      const blob = new THREE.Mesh(splatGeometry(), new THREE.MeshStandardMaterial({ color, roughness: 0.4, transparent: true, opacity: 0.95, depthWrite: false }));
      this.orientMarker(blob, s.at, s.normal, 0.02 + k * 0.001, SPLAT);
      const full = blob.scale.x * (kinds[k] === "miss" ? 1 : 1.3);
      blob.scale.setScalar(0.001);
      this.markers.add(blob);
      const start = performance.now() + k * 350;
      this.animations.push(() => {
        const t = (performance.now() - start) / 300;
        if (t < 0) return true;
        const e = Math.min(1, t);
        blob.scale.setScalar(Math.max(0.001, full * (e + Math.sin(e * Math.PI) * 0.3)));
        if (e >= 1 && kinds[k] === "rustle") {
          const spark = labelSprite("?", "#9be7ff");
          spark.position.copy(v3(s.at).addScaledVector(v3(s.normal), 0.35));
          this.markers.add(spark);
        }
        return e < 1;
      });
    });
  }

  /** Paint splat, animated in from the camera. kind: hit, rustle or miss. */
  splat(at: V3, kind: "hit" | "rustle" | "miss", delayMs = 0) {
    const color = kind === "hit" ? 0xffd166 : kind === "rustle" ? 0x9be7ff : 0xff5d73;
    const target = v3(at).add(new THREE.Vector3(0, 0.03, 0));
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 }));
    const from = this.camera.position.clone().add(new THREE.Vector3(0, -0.3, 0));
    ball.position.copy(from);
    ball.visible = false;
    this.markers.add(ball);
    const start = performance.now() + delayMs;
    let landed = false;
    this.animations.push(() => {
      const now = performance.now();
      if (now < start) return true;
      ball.visible = true;
      const k = Math.min(1, (now - start) / 450);
      ball.position.lerpVectors(from, target, k);
      ball.position.y += Math.sin(k * Math.PI) * 0.6;
      if (k >= 1 && !landed) {
        landed = true;
        ball.visible = false;
        const blob = new THREE.Mesh(
          splatGeometry(),
          new THREE.MeshStandardMaterial({ color, roughness: 0.4, transparent: true, opacity: kind === "miss" ? 0.75 : 0.95, depthWrite: false }),
        );
        this.orientMarker(blob, at, [0, 1, 0], 0.02, SPLAT * (kind === "miss" ? 1 : 1.3));
        this.markers.add(blob);
        if (kind === "rustle") {
          const spark = labelSprite("?", "#9be7ff");
          spark.position.copy(target).add(new THREE.Vector3(0, 0.35, 0));
          this.markers.add(spark);
        }
      }
      return k < 1;
    });
  }

  /** Replay: the camera circles each point in turn (caught hiders, in the paint they hid in), once round each.
   *  Any drag on the view, or another camera move, stops it. */
  private showToken = 0;
  showcase(points: V3[], seconds = 4.5) {
    if (!points.length) return;
    this.idleSpin = false;
    const token = ++this.showToken;
    let i = -1;
    let start = 0;
    let base = 0;
    const next = () => {
      i++;
      start = performance.now();
      const p = v3(points[i]);
      const away = this.camera.position.clone().sub(p);
      base = Math.atan2(away.x, away.z);
    };
    next();
    this.animations.push(() => {
      if (token !== this.showToken) return false;
      let k = (performance.now() - start) / (seconds * 1000);
      if (k >= 1) {
        if (i + 1 >= points.length) return false;
        next();
        k = 0;
      }
      const target = v3(points[i]).add(new THREE.Vector3(0, 0.35, 0));
      const a = base + k * Math.PI * 2;
      const want = target.clone().add(new THREE.Vector3(Math.sin(a) * 2.3, 1.05, Math.cos(a) * 2.3));
      this.camera.position.copy(IS_ATELIER ? want : clipCamera(target, want));
      this.controls.target.copy(target);
      return true;
    });
  }
  stopShowcase() {
    this.showToken++;
  }

  /** Smoothly frame a point on the floor (a hider), from the side the camera is already on. */
  focus(at: V3, distance = 2.2) {
    this.idleSpin = false;
    this.showToken++;
    const target = v3(at).add(new THREE.Vector3(0, 0.25, 0));
    const away = this.camera.position.clone().sub(target).setY(0);
    if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
    away.normalize();
    const want = target.clone().addScaledVector(away, distance * 0.95).add(new THREE.Vector3(0, distance * 0.6, 0));
    const eye = IS_ATELIER ? want : clipCamera(target, want);
    this.focusPoint(eye, target);
  }

  overview() {
    this.showToken++;
    this.focusPoint(new THREE.Vector3(...LEVEL.overview.eye), new THREE.Vector3(...LEVEL.overview.target));
  }

  private focusPoint(eye: THREE.Vector3, target: THREE.Vector3) {
    const fromEye = this.camera.position.clone();
    const fromTarget = this.controls.target.clone();
    const start = performance.now();
    this.animations.push(() => {
      const k = Math.min(1, (performance.now() - start) / 900);
      const e = 1 - Math.pow(1 - k, 3);
      this.camera.position.lerpVectors(fromEye, eye, e);
      this.controls.target.lerpVectors(fromTarget, target, e);
      return k < 1;
    });
  }

  /** Grey, encrypted-looking room for the "what the chain sees" view. */
  setCipher(on: boolean) {
    this.renderer.domElement.style.filter = on ? "grayscale(1) brightness(0.65) contrast(1.1)" : "";
    this.actors.visible = !on;
    this.markers.visible = !on;
    this.notes.visible = !on;
  }
}

function glowRing(color = 0xffd166) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.52, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  ring.renderOrder = 9;
  return ring;
}

/** The square of a catch box with this radius (in grid steps), flat and centred on its own origin, seen through
 *  everything: a band round the edge and a faint fill. See placeReach. */
function reachSquare(radius: number, color: number, opacity: number, fill = 0.08) {
  const h = (radius + 0.5) * GRID;
  const band = 0.07;
  const outer = new THREE.Shape([new THREE.Vector2(-h, -h), new THREE.Vector2(h, -h), new THREE.Vector2(h, h), new THREE.Vector2(-h, h)]);
  outer.holes.push(new THREE.Path([new THREE.Vector2(-h + band, -h + band), new THREE.Vector2(-h + band, h - band), new THREE.Vector2(h - band, h - band), new THREE.Vector2(h - band, -h + band)]));
  const flat = (geo: THREE.BufferGeometry, o: number) => {
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 8;
    return m;
  };
  const g = new THREE.Group();
  g.add(flat(new THREE.ShapeGeometry(outer), opacity));
  if (fill > 0) g.add(flat(new THREE.PlaneGeometry(2 * h - 2 * band, 2 * h - 2 * band), fill));
  return g;
}

/** Centres reach squares on the grid step a ball landing at this point counts as. */
function placeReach(squares: THREE.Object3D[], at: V3) {
  const s = shotPosAt(at[0], at[1], at[2]);
  for (const q of squares) q.position.set(worldX(GRID_MAP, s.gx), at[1] + 0.05, worldZ(GRID_MAP, s.gz));
}

/** A dashed outline on the floor, seen through everything (catch boxes, rustle squares). */
function dashedRect(x0: number, x1: number, z0: number, z1: number, y: number, color: number) {
  const line = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x0, y, z0), new THREE.Vector3(x1, y, z0), new THREE.Vector3(x1, y, z1), new THREE.Vector3(x0, y, z1)]),
    new THREE.LineDashedMaterial({ color, dashSize: 0.25, gapSize: 0.15, depthTest: false, transparent: true }),
  );
  line.computeLineDistances();
  line.renderOrder = 8;
  return line;
}

function isDescendant(o: THREE.Object3D, root: THREE.Object3D) {
  for (let x: THREE.Object3D | null = o; x; x = x.parent) if (x === root) return true;
  return false;
}

let splatGeo: THREE.BufferGeometry | null = null;
function splatGeometry() {
  if (splatGeo) return splatGeo;
  const shape = new THREE.Shape();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 0.35 + (i % 2 ? 0.12 : 0) + Math.sin(i * 2.3) * 0.05;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  splatGeo = new THREE.ShapeGeometry(shape);
  return splatGeo;
}

/** A name on a pill, facing the camera: over the head of a Blendling you found. */
function nameTag(text: string) {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const font = "800 40px Nunito, sans-serif";
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + 56;
  c.height = 72;
  g.font = font;
  g.fillStyle = "rgba(255,93,115,0.96)";
  g.beginPath();
  g.roundRect(0, 0, c.width, c.height, 36);
  g.fill();
  g.fillStyle = "#ffffff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, c.width / 2, 39);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
  s.renderOrder = 12;
  s.scale.set((0.13 * c.width) / c.height, 0.13, 1);
  return s;
}

function labelSprite(text: string, color = "#ffffff", bg = "rgba(0,0,0,0.55)") {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = color;
  g.font = "bold 34px sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 32, 34);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
  s.renderOrder = 12;
  s.scale.setScalar(0.35);
  s.position.z = 0.25;
  return s;
}
