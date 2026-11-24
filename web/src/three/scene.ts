// The 3D room: Three.js scene, camera, picking, Blendling models, shot markers and reveals.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CELLS, PATCHES, PROPS, ROOM, UPPER_WALLS, ZONE_OF, cellAt, cellPoint, paintHsl, type Patch, type V3 } from "../game/room.ts";

export type Pick = { patch: number; cell: number };

const v3 = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

// ---------------------------------------------------------------- textures

const PAINT_PX = 512;
type PaintEntry = { canvas: HTMLCanvasElement; color: number; pattern: number; texture: THREE.Texture };
const texCache = new Map<string, PaintEntry>();
// Detail (multiply) and normal maps per pattern, made in Blender (art/surfaces.py). Shared by surfaces and skins.
const detailImages: (HTMLImageElement | null)[] = [null, null, null];
const normalBase: (THREE.Texture | null)[] = [null, null, null];
const normalCache = new Map<string, THREE.Texture>();
const PATTERN_FILES = ["plain", "stripes", "dots"];

function drawPaint(e: PaintEntry) {
  const g = e.canvas.getContext("2d")!;
  const [h, s, l] = paintHsl(e.color);
  g.globalCompositeOperation = "source-over";
  g.fillStyle = `hsl(${h} ${s * 100}% ${l * 100}%)`;
  g.fillRect(0, 0, PAINT_PX, PAINT_PX);
  g.fillStyle = `hsl(${h} ${s * 100}% ${Math.max(0, l - 0.09) * 100}%)`;
  if (e.pattern === 1) for (let x = 0; x < PAINT_PX; x += 128) g.fillRect(x, 0, 56, PAINT_PX);
  if (e.pattern === 2)
    for (let y = 64; y < PAINT_PX + 128; y += 128)
      for (let x = 64; x < PAINT_PX + 128; x += 128)
        for (const [sx, sy] of [[0, 0], [-PAINT_PX, 0], [0, -PAINT_PX], [-PAINT_PX, -PAINT_PX]]) {
          g.beginPath();
          g.arc(x + ((y - 64) / 128) % 2 * 32 + sx, y + sy, 28, 0, Math.PI * 2);
          g.fill();
        }
  const detail = detailImages[e.pattern];
  if (detail) {
    g.globalCompositeOperation = "multiply";
    g.drawImage(detail, 0, 0, PAINT_PX, PAINT_PX);
    g.globalCompositeOperation = "source-over";
  }
  e.texture.needsUpdate = true;
}

/** Paint colour + pattern texture. Patches and Blendlings use the same function, so a match looks like a match. */
export function paintTexture(color: number, pattern: number, repeat = 1): THREE.Texture {
  const key = `${color}:${pattern}:${repeat}`;
  const hit = texCache.get(key);
  if (hit) return hit.texture;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PAINT_PX;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 8;
  const e = { canvas, color, pattern, texture };
  drawPaint(e);
  texCache.set(key, e);
  return texture;
}

function normalFor(pattern: number, repeat: number): THREE.Texture | null {
  const base = normalBase[pattern];
  if (!base) return null;
  const key = `${pattern}:${repeat}`;
  let t = normalCache.get(key);
  if (!t) {
    t = base.clone();
    t.repeat.set(repeat, repeat);
    t.needsUpdate = true;
    normalCache.set(key, t);
  }
  return t;
}

const surfaceMats = new Set<{ m: THREE.MeshStandardMaterial; pattern: number; repeat: number }>();

function surfaceMaterial(map: THREE.Texture, pattern = 0, repeat = 1) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 });
  const n = normalFor(pattern, repeat);
  if (n) {
    m.normalMap = n;
    m.normalScale.set(0.6, 0.6);
  }
  surfaceMats.add({ m, pattern, repeat });
  return m;
}

/** Loads the pattern detail/normal maps and refreshes every surface painted so far. */
async function loadSurfaceMaps(base: string) {
  const loader = new THREE.TextureLoader();
  await Promise.all(
    PATTERN_FILES.map(async (name, i) => {
      const img = new Image();
      img.src = new URL(`textures/detail-${name}.png`, base).href;
      await img.decode();
      detailImages[i] = img;
      const n = await loader.loadAsync(new URL(`textures/normal-${name}.png`, base).href);
      n.wrapS = n.wrapT = THREE.RepeatWrapping;
      normalBase[i] = n;
    }),
  );
  for (const e of texCache.values()) drawPaint(e);
  for (const s of surfaceMats) {
    const n = normalFor(s.pattern, s.repeat);
    if (n && !s.m.normalMap) {
      s.m.normalMap = n;
      s.m.normalScale.set(0.6, 0.6);
      s.m.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------- Blendling models

/** Cosmetic body shapes made in Blender (art/characters.py). */
export const VARIANTS = ["classic", "puff", "noodle", "crest"] as const;
export type Variant = (typeof VARIANTS)[number];
export const VARIANT_NAMES: Record<Variant, string> = { classic: "Classic", puff: "Puff", noodle: "Noodle", crest: "Crest" };

/** Stable cosmetic variant for a player or address. */
export function variantOf(id: string): number {
  let h = 2166136261;
  for (const ch of id.toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % VARIANTS.length;
}

type Template = { scene: THREE.Object3D; clips: THREE.AnimationClip[] };
const templates: (Template | null)[] = [null, null, null, null];

function makeBlendlingFromModel(t: Template, color: number, pattern: number): THREE.Group {
  const g = new THREE.Group();
  const model = t.scene.clone(true);
  const skin = surfaceMaterial(paintTexture(color, pattern, 3), pattern, 3);
  skin.roughness = 0.55;
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name;
    if (name === "Skin") m.material = skin;
  });
  model.scale.setScalar(0.85);
  g.add(model);
  if (t.clips.length) {
    const mixer = new THREE.AnimationMixer(model);
    for (const clip of t.clips) {
      const a = mixer.clipAction(clip);
      a.time = Math.random() * clip.duration;
      a.play();
    }
    g.userData.mixer = mixer;
  }
  g.userData.skin = skin;
  return g;
}

/** A round little chameleon. Local frame: up = +Y, forward = +X. About 1 unit long. */
export function makeBlendling(color: number, pattern: number, variant = 0): THREE.Group {
  const t = templates[variant % VARIANTS.length] ?? templates.find(Boolean);
  if (t) return makeBlendlingFromModel(t, color, pattern);
  const g = new THREE.Group();
  const skin = surfaceMaterial(paintTexture(color, pattern, 2), pattern, 2);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.4 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), skin);
  body.scale.set(0.95, 0.42, 0.6);
  body.position.y = 0.2;
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 20, 14), skin);
  head.position.set(0.5, 0.3, 0);
  g.add(head);

  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 10), skin);
  crest.position.set(0.42, 0.52, 0);
  crest.rotation.z = 0.5;
  g.add(crest);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), skin);
    eye.position.set(0.6, 0.38, 0.14 * side);
    g.add(eye);
    const white1 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), white);
    white1.position.set(0.66, 0.4, 0.17 * side);
    g.add(white1);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), dark);
    pupil.position.set(0.71, 0.41, 0.19 * side);
    g.add(pupil);
    for (const front of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.12, 4, 8), skin);
      leg.position.set(0.25 * front, 0.06, 0.26 * side);
      leg.rotation.x = (Math.PI / 2.8) * side;
      g.add(leg);
    }
  }

  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.06, 10, 24, Math.PI * 1.6), skin);
  tail.position.set(-0.55, 0.25, 0);
  tail.rotation.z = Math.PI * 0.35;
  g.add(tail);

  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  g.userData.skin = skin;
  return g;
}

export function repaint(g: THREE.Group, color: number, pattern: number) {
  const m = g.userData.skin as THREE.MeshStandardMaterial;
  m.map = paintTexture(color, pattern, 2);
  m.needsUpdate = true;
}

/** Puts a Blendling flat on a patch cell: up = surface normal, forward = patch u axis. */
export function placeOn(g: THREE.Object3D, patch: Patch, cell: number) {
  const cellSize = Math.min(patch.hu, patch.hv) * (2 / CELLS);
  const scale = THREE.MathUtils.clamp(cellSize * 1.25, 0.28, 0.75);
  const n = v3(patch.normal);
  const fwd = v3(patch.u);
  const z = new THREE.Vector3().crossVectors(fwd, n).normalize();
  const m = new THREE.Matrix4().makeBasis(fwd, n, z);
  g.quaternion.setFromRotationMatrix(m);
  g.position.copy(v3(cellPoint(patch, cell, 0.01)));
  g.scale.setScalar(scale);
}

// ---------------------------------------------------------------- the scene

export class Room {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private patchMeshes: THREE.Mesh[] = [];
  /** Built-in stand-ins (shell and furniture) replaced once the Blender models load. */
  private fallback: THREE.Object3D[] = [];
  private mixers = new Set<THREE.AnimationMixer>();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private frame = 0;
  private clock = new THREE.Clock();
  private animations: ((t: number, dt: number) => boolean)[] = [];
  private hoverMarker: THREE.Mesh;
  private markers = new THREE.Group();
  private actors = new THREE.Group();
  private idleSpin = true;
  private keys = new Set<string>();
  private notes = new THREE.Group();
  private walk = false;
  private yaw = 0;
  private pitch = 0;
  private eye = 1.55;
  onWalkChange?: (on: boolean, locked: boolean) => void;
  onPick?: (p: Pick, point: THREE.Vector3) => void;
  onHover?: (p: Pick | null) => void;
  hoverEnabled = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
    this.camera.position.set(1.2, 2.8, 4.3);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.1, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 6.2;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.addEventListener("start", () => (this.idleSpin = false));

    this.build();
    this.scene.add(this.markers, this.actors, this.notes);

    this.hoverMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }),
    );
    this.hoverMarker.renderOrder = 10;
    this.hoverMarker.visible = false;
    this.scene.add(this.hoverMarker);

    const el = this.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (this.walk && document.pointerLockElement !== el) {
        el.requestPointerLock?.();
        down = null;
        return;
      }
      down = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener("pointerup", (e) => {
      if (down && (this.isLocked() || Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6)) this.handlePick(e);
      down = null;
    });
    document.addEventListener("pointerlockchange", () => this.onWalkChange?.(this.walk, this.isLocked()));
    el.addEventListener("mousemove", (e) => {
      if (!this.isLocked()) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.35, 1.35);
    });
    el.addEventListener("pointermove", (e) => this.handleHover(e));
    el.addEventListener("pointerleave", () => {
      this.hoverMarker.visible = false;
      this.onHover?.(null);
    });

    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (!["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "q", "e", "shift"].includes(k)) return;
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (down) {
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

    for (const p of PATCHES) {
      const geo = new THREE.PlaneGeometry(p.hu * 2, p.hv * 2);
      const repeat = Math.max(1, Math.round(Math.max(p.hu, p.hv)));
      const mesh = new THREE.Mesh(geo, surfaceMaterial(paintTexture(p.color, p.pattern, repeat), p.pattern, repeat));
      const u = v3(p.u);
      const n = v3(p.normal);
      // PlaneGeometry spans x/y with normal +z; map x -> u, z -> n, y -> n x u (right-handed)
      const vv = new THREE.Vector3().crossVectors(n, u);
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, vv, n));
      mesh.position.copy(v3(p.center));
      mesh.receiveShadow = true;
      mesh.userData.patch = p.id;
      this.patchMeshes.push(mesh);
      s.add(mesh);
    }
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Adaptive quality: if frames are slow, drop resolution, then shadows.
  private slowFrames = 0;
  private quality = 2;
  private adapt(raw: number) {
    if (this.quality === 0) return;
    this.slowFrames = raw > 0.045 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 1);
    if (this.slowFrames < 45) return;
    this.slowFrames = 0;
    this.quality--;
    if (this.quality === 1) this.renderer.setPixelRatio(1);
    if (this.quality === 0) {
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    }
    this.resize();
  }

  private tick() {
    const raw = this.clock.getDelta();
    this.adapt(raw);
    const dt = Math.min(raw, 0.05);
    const t = this.clock.elapsedTime;
    if (this.idleSpin && !this.walk) {
      const a = t * 0.06;
      this.camera.position.set(Math.sin(a) * 3.0, 2.5, Math.cos(a) * 3.0);
    }
    if (this.walk) {
      this.tickWalk(dt);
      this.animations = this.animations.filter((a) => a(t, dt));
      for (const m of this.mixers) m.update(dt);
      if (this.hoverEnabled && this.isLocked()) this.hoverAt(0, 0);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (this.keys.size) {
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
      const mv = new THREE.Vector3();
      const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
      if (has("w", "arrowup")) mv.add(fwd);
      if (has("s", "arrowdown")) mv.sub(fwd);
      if (has("d", "arrowright")) mv.add(right);
      if (has("a", "arrowleft")) mv.sub(right);
      if (has("e")) mv.y += 1;
      if (has("q")) mv.y -= 1;
      mv.multiplyScalar(2.6 * dt);
      const t2 = this.controls.target.clone().add(mv);
      t2.x = THREE.MathUtils.clamp(t2.x, -4.5, 4.5);
      t2.z = THREE.MathUtils.clamp(t2.z, -4.5, 4.5);
      t2.y = THREE.MathUtils.clamp(t2.y, 0.2, 3.6);
      const applied = t2.sub(this.controls.target);
      this.controls.target.add(applied);
      this.camera.position.add(applied);
    }
    this.controls.update();
    // keep the camera inside the room
    const c = this.camera.position;
    c.x = THREE.MathUtils.clamp(c.x, -ROOM.w / 2 + 0.25, ROOM.w / 2 - 0.25);
    c.z = THREE.MathUtils.clamp(c.z, -ROOM.d / 2 + 0.25, ROOM.d / 2 - 0.25);
    c.y = THREE.MathUtils.clamp(c.y, 0.25, ROOM.h - 0.2);
    this.animations = this.animations.filter((a) => a(t, dt));
    for (const m of this.mixers) m.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private isLocked() {
    return document.pointerLockElement === this.renderer.domElement;
  }

  private tickWalk(dt: number) {
    const has = (...ks: string[]) => ks.some((k) => this.keys.has(k));
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const mv = new THREE.Vector3();
    if (has("w", "arrowup")) mv.add(fwd);
    if (has("s", "arrowdown")) mv.sub(fwd);
    if (has("d", "arrowright")) mv.add(right);
    if (has("a", "arrowleft")) mv.sub(right);
    if (mv.lengthSq()) mv.normalize().multiplyScalar((has("shift") ? 4 : 2.3) * dt);
    if (has("q")) this.eye = Math.max(0.45, this.eye - 1.8 * dt);
    if (has("e")) this.eye = Math.min(2.4, this.eye + 1.8 * dt);
    const pos = this.camera.position;
    const blocked = (x: number, z: number) =>
      Math.abs(x) > ROOM.w / 2 - 0.3 ||
      Math.abs(z) > ROOM.d / 2 - 0.3 ||
      PROPS.some(
        (b) =>
          b.center[1] - b.size[1] / 2 < this.eye &&
          b.center[1] + b.size[1] / 2 > this.eye - 1.4 &&
          Math.abs(x - b.center[0]) < b.size[0] / 2 + 0.22 &&
          Math.abs(z - b.center[2]) < b.size[2] / 2 + 0.22 &&
          Math.min(b.size[0], b.size[2]) > 0.2,
      );
    if (!blocked(pos.x + mv.x, pos.z)) pos.x += mv.x;
    if (!blocked(pos.x, pos.z + mv.z)) pos.z += mv.z;
    pos.y += (this.eye - pos.y) * Math.min(1, dt * 10);
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, "YXZ"));
  }

  /** Swaps in the Blender-made room, furniture, characters and surface maps. Falls back silently to the built-in shapes. */
  async loadAssets(base: string): Promise<boolean> {
    const loader = new GLTFLoader();
    const url = (f: string) => new URL(f, base).href;
    const surfaces = loadSurfaceMaps(base).catch((e) => console.warn("Blendlings: surface maps failed to load", e));
    const characters = Promise.all(
      VARIANTS.map((v, i) =>
        loader
          .loadAsync(url(`models/blendling-${v}.glb`))
          .then((g) => (templates[i] = { scene: g.scene, clips: g.animations }))
          .catch((e) => console.warn(`Blendlings: ${v} failed to load`, e)),
      ),
    );
    try {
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
      console.warn("Blendlings: room model failed to load, using built-in shapes", e);
    }
    await Promise.all([surfaces, characters]);
    return templates.some(Boolean);
  }

  /** First-person walking (desktop). Click the view to look around; Esc releases the mouse. */
  setWalk(on: boolean) {
    if (on === this.walk) return;
    this.walk = on;
    this.idleSpin = false;
    this.controls.enabled = !on;
    if (on) {
      const p = this.camera.position;
      p.set(THREE.MathUtils.clamp(p.x, -3.5, 3.5), this.eye, THREE.MathUtils.clamp(p.z, -3.5, 3.5));
      const dir = this.controls.target.clone().sub(p);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = 0;
    } else {
      if (this.isLocked()) document.exitPointerLock();
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.controls.target.copy(this.camera.position).add(dir.multiplyScalar(1.5));
    }
    this.onWalkChange?.(on, this.isLocked());
  }

  get walking() {
    return this.walk;
  }

  private hoverAt(nx: number, ny: number) {
    const p = this.pickAt(nx, ny);
    if (!p) {
      this.hoverMarker.visible = false;
      this.onHover?.(null);
      return;
    }
    this.orientMarker(this.hoverMarker, PATCHES[p.patch], p.cell, 0.02);
    this.hoverMarker.visible = true;
    this.onHover?.({ patch: p.patch, cell: p.cell });
  }

  private pick(e: PointerEvent): (Pick & { point: THREE.Vector3; normal: THREE.Vector3 }) | null {
    if (this.isLocked()) return this.pickAt(0, 0);
    const r = this.renderer.domElement.getBoundingClientRect();
    return this.pickAt(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private pickAt(nx: number, ny: number): (Pick & { point: THREE.Vector3; normal: THREE.Vector3 }) | null {
    this.pointer.set(nx, ny);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      if (h.object.userData.decor || h.object === this.hoverMarker || isDescendant(h.object, this.markers) || isDescendant(h.object, this.actors) || isDescendant(h.object, this.notes)) continue;
      const id = h.object.userData.patch;
      if (id === undefined) return null; // a prop body or the shell blocks the view
      const patch = PATCHES[id];
      return { patch: id, cell: cellAt(patch, [h.point.x, h.point.y, h.point.z]), point: h.point, normal: v3(patch.normal) };
    }
    return null;
  }

  private handlePick(e: PointerEvent) {
    this.idleSpin = false;
    const p = this.pick(e);
    if (p) this.onPick?.({ patch: p.patch, cell: p.cell }, p.point);
  }

  private handleHover(e: PointerEvent) {
    if (!this.hoverEnabled || this.isLocked()) return;
    const p = this.pick(e);
    if (!p) {
      this.hoverMarker.visible = false;
      this.onHover?.(null);
      return;
    }
    const patch = PATCHES[p.patch];
    this.orientMarker(this.hoverMarker, patch, p.cell, 0.02);
    this.hoverMarker.visible = true;
    this.onHover?.({ patch: p.patch, cell: p.cell });
  }

  private orientMarker(m: THREE.Object3D, patch: Patch, cell: number, lift: number) {
    const size = Math.min(patch.hu, patch.hv) * (2 / CELLS);
    m.position.copy(v3(cellPoint(patch, cell, lift)));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v3(patch.normal));
    m.scale.setScalar(Math.max(size * 1.1, 0.25));
  }

  // ------------------------------------------------------------ public API

  /** Screen position (CSS px, relative to the canvas) of a patch cell. Used by tests and the x-ray view. */
  project(patch: number, cell: number) {
    const v = v3(cellPoint(PATCHES[patch], cell, 0.02)).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
  }

  stopIdle() {
    this.idleSpin = false;
  }
  startIdle() {
    this.idleSpin = true;
  }

  clearActors() {
    this.actors.clear();
    this.mixers.clear();
  }

  addActor(color: number, pattern: number, patch: number, cell: number, opts: { pop?: boolean; glow?: boolean; variant?: number } = {}) {
    const g = makeBlendling(color, pattern, opts.variant ?? 0);
    if (g.userData.mixer) this.mixers.add(g.userData.mixer);
    placeOn(g, PATCHES[patch], cell);
    if (opts.glow) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.75, 0.9, 40),
        new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      ring.renderOrder = 9;
      g.add(ring);
    }
    if (opts.pop) {
      const target = g.scale.x;
      g.scale.setScalar(0.001);
      const start = performance.now();
      this.animations.push(() => {
        const k = Math.min(1, (performance.now() - start) / 600);
        const s = target * (1 + Math.sin(k * Math.PI) * 0.35) * k;
        g.scale.setScalar(Math.max(0.001, s));
        return k < 1;
      });
    }
    const phase = Math.random() * 6;
    const born = performance.now();
    this.animations.push((t) => {
      if (!g.parent && performance.now() - born > 50) return false;
      if (!opts.pop || performance.now() - born > 700) g.scale.y = g.scale.x * (1 + Math.sin(t * 2.2 + phase) * 0.03);
      return true;
    });
    this.actors.add(g);
    return g;
  }

  clearMarkers() {
    this.markers.clear();
  }

  /** Tints the hideable surfaces of zones (zone -> colour), e.g. scan selection and scan results. */
  setZones(tints: Record<number, number | null>) {
    for (const m of this.patchMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      const c = tints[ZONE_OF[m.userData.patch as number]];
      if (c == null) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else {
        mat.emissive.setHex(c);
        mat.emissiveIntensity = 0.28;
      }
    }
  }

  /** The seeker's private memory: earlier misses and rustles, drawn only on their own screen. */
  setNotes(notes: { patch: number; cell: number; kind: "miss" | "rustle" }[]) {
    this.notes.clear();
    const rustled = new Set<number>();
    for (const n of notes) {
      const p = PATCHES[n.patch];
      if (n.kind === "rustle" && !rustled.has(n.patch)) {
        rustled.add(n.patch);
        const outline = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(
            [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
              v3(p.center).add(v3(p.u).multiplyScalar(a * p.hu * 0.97)).add(v3(p.v).multiplyScalar(b * p.hv * 0.97)).add(v3(p.normal).multiplyScalar(0.015)),
            ),
          ),
          new THREE.LineDashedMaterial({ color: 0x9be7ff, dashSize: 0.12, gapSize: 0.08, depthTest: false, transparent: true }),
        );
        outline.computeLineDistances();
        outline.renderOrder = 8;
        this.notes.add(outline);
      }
      const mark = labelSprite(n.kind === "rustle" ? "?" : "×", n.kind === "rustle" ? "#9be7ff" : "#bbbbbb");
      mark.position.copy(v3(cellPoint(p, n.cell, 0.12)));
      mark.scale.setScalar(0.22);
      (mark.material as THREE.SpriteMaterial).opacity = n.kind === "rustle" ? 0.95 : 0.6;
      this.notes.add(mark);
    }
  }

  /** A target ring where a shot will land. */
  addTarget(patch: number, cell: number, label: number) {
    const m = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.5, 32),
      new THREE.MeshBasicMaterial({ color: 0xff5d73, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }),
    );
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), new THREE.MeshBasicMaterial({ color: 0xff5d73, depthTest: false, side: THREE.DoubleSide }));
    ring.renderOrder = dot.renderOrder = 11;
    m.add(ring, dot);
    m.add(labelSprite(String(label)));
    this.orientMarker(m, PATCHES[patch], cell, 0.03);
    this.markers.add(m);
  }

  /** Paint splat, animated in from the camera. kind: hit, rustle or miss. */
  splat(patch: number, cell: number, kind: "hit" | "rustle" | "miss", delayMs = 0) {
    const color = kind === "hit" ? 0xffd166 : kind === "rustle" ? 0x9be7ff : 0xff5d73;
    const p = PATCHES[patch];
    const target = v3(cellPoint(p, cell, 0.03));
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
        this.orientMarker(blob, p, cell, 0.02);
        blob.scale.multiplyScalar(kind === "miss" ? 1 : 1.3);
        this.markers.add(blob);
        if (kind === "rustle") {
          const spark = labelSprite("?", "#9be7ff");
          spark.position.copy(v3(cellPoint(p, cell, 0.35)));
          this.markers.add(spark);
        }
      }
      return k < 1;
    });
  }

  /** Smoothly frame a patch cell. */
  focus(patch: number, cell: number, distance = 2.2) {
    this.idleSpin = false;
    const p = PATCHES[patch];
    const target = v3(cellPoint(p, cell));
    const n = v3(p.normal);
    const toCenter = new THREE.Vector3(-target.x, 0, -target.z).normalize().multiplyScalar(distance * 0.6);
    const eye = target.clone().add(n.clone().multiplyScalar(distance * 0.8)).add(toCenter).add(new THREE.Vector3(0, distance * 0.5, 0));
    eye.x = THREE.MathUtils.clamp(eye.x, -4.6, 4.6);
    eye.z = THREE.MathUtils.clamp(eye.z, -4.6, 4.6);
    for (const b of PROPS) {
      const inside = [0, 2].every((k) => Math.abs(eye.getComponent(k) - b.center[k]) < b.size[k] / 2 + 0.2);
      if (inside) eye.y = Math.max(eye.y, b.center[1] + b.size[1] / 2 + 0.6);
    }
    eye.y = THREE.MathUtils.clamp(eye.y, 0.4, 3.6);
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

  overview() {
    this.focusPoint(new THREE.Vector3(1.2, 2.8, 4.3), new THREE.Vector3(-0.6, 1.0, -1.2));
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

function labelSprite(text: string, color = "#ffffff") {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(0,0,0,0.55)";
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
