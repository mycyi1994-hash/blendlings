// The 3D room: Three.js scene, camera, picking, Blendling models, shot markers and reveals.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CELLS, PATCHES, PROPS, ROOM, cellAt, cellPoint, paintHsl, type Patch, type V3 } from "../game/room.ts";

export type Pick = { patch: number; cell: number };

const v3 = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

// ---------------------------------------------------------------- textures

const texCache = new Map<string, THREE.Texture>();

/** Paint colour + pattern texture. Patches and Blendlings use the same function, so a match looks like a match. */
export function paintTexture(color: number, pattern: number, repeat = 1): THREE.Texture {
  const key = `${color}:${pattern}:${repeat}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const [h, s, l] = paintHsl(color);
  g.fillStyle = `hsl(${h} ${s * 100}% ${l * 100}%)`;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = `hsl(${h} ${s * 100}% ${Math.max(0, l - 0.09) * 100}%)`;
  if (pattern === 1) for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 14, 128);
  if (pattern === 2)
    for (let y = 16; y < 128; y += 32)
      for (let x = 16; x < 128; x += 32) {
        g.beginPath();
        g.arc(x + ((y / 32) % 2) * 8, y, 7, 0, Math.PI * 2);
        g.fill();
      }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

const surfaceMaterial = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 });

// ---------------------------------------------------------------- Blendling model

/** A round little chameleon. Local frame: up = +Y, forward = +X. About 1 unit long. */
export function makeBlendling(color: number, pattern: number): THREE.Group {
  const g = new THREE.Group();
  const skin = surfaceMaterial(paintTexture(color, pattern, 2));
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
  onPick?: (p: Pick, point: THREE.Vector3) => void;
  onHover?: (p: Pick | null) => void;
  hoverEnabled = false;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
    this.camera.position.set(3.2, 2.6, 4.2);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.1, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 6.2;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.addEventListener("start", () => (this.idleSpin = false));

    this.build();
    this.scene.add(this.markers, this.actors);

    this.hoverMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }),
    );
    this.hoverMarker.renderOrder = 10;
    this.hoverMarker.visible = false;
    this.scene.add(this.hoverMarker);

    const el = this.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) this.handlePick(e);
      down = null;
    });
    el.addEventListener("pointermove", (e) => this.handleHover(e));
    el.addEventListener("pointerleave", () => {
      this.hoverMarker.visible = false;
      this.onHover?.(null);
    });

    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (!["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "q", "e"].includes(k)) return;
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
    s.background = new THREE.Color(0x15241c);
    s.fog = new THREE.Fog(0x15241c, 12, 22);

    s.add(new THREE.HemisphereLight(0xfff4e0, 0x3a2a1a, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
    sun.position.set(-3, 7, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -7;
    sun.shadow.camera.right = sun.shadow.camera.top = 7;
    sun.shadow.bias = -0.0005;
    s.add(sun);
    const lamp = new THREE.PointLight(0xffc977, 6, 6, 1.6);
    lamp.position.set(-4.2, 2.1, -1.2);
    s.add(lamp);

    // Shell: ceiling and front wall (not hideable)
    const neutral = new THREE.MeshStandardMaterial({ color: 0xe9e1d3, roughness: 0.95 });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d), neutral);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = ROOM.h;
    s.add(ceiling);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.h), new THREE.MeshStandardMaterial({ color: 0xcdbfa8, roughness: 0.95 }));
    front.position.set(0, ROOM.h / 2, ROOM.d / 2);
    front.rotation.y = Math.PI;
    s.add(front);
    // a window on the front wall
    const win = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4), new THREE.MeshBasicMaterial({ color: 0xbfe3ff }));
    win.position.set(1.5, 2.4, ROOM.d / 2 - 0.01);
    win.rotation.y = Math.PI;
    s.add(win);

    for (const p of PROPS) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...p.size), new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.8 }));
      m.position.set(...p.center);
      m.castShadow = true;
      m.receiveShadow = true;
      s.add(m);
    }

    for (const p of PATCHES) {
      const geo = new THREE.PlaneGeometry(p.hu * 2, p.hv * 2);
      const repeat = Math.max(1, Math.round(Math.max(p.hu, p.hv)));
      const mesh = new THREE.Mesh(geo, surfaceMaterial(paintTexture(p.color, p.pattern, repeat)));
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

  private tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    if (this.idleSpin) {
      const a = t * 0.06;
      this.camera.position.set(Math.sin(a) * 4.2, 2.6, Math.cos(a) * 4.2);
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
    this.renderer.render(this.scene, this.camera);
  }

  private pick(e: PointerEvent): (Pick & { point: THREE.Vector3; normal: THREE.Vector3 }) | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      if (h.object === this.hoverMarker || this.markers.children.includes(h.object) || isDescendant(h.object, this.actors)) continue;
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
    if (!this.hoverEnabled) return;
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
  }

  addActor(color: number, pattern: number, patch: number, cell: number, opts: { pop?: boolean; glow?: boolean } = {}) {
    const g = makeBlendling(color, pattern);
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
    this.actors.add(g);
    return g;
  }

  clearMarkers() {
    this.markers.clear();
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
    this.focusPoint(new THREE.Vector3(3.2, 2.6, 4.2), new THREE.Vector3(0, 1.1, 0));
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
