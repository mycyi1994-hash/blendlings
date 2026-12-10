// Builds The House from level data: walls, floors, furniture and decoration, merged into one mesh per material
// (colour per vertex, textures tiled in world units) so the whole property draws in a couple of dozen calls.
// Hideable patches are drawn by the scene, like in The Atelier.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Decor, Level, Prop } from "../game/kit.ts";

type MatSpec = { tile: number; rough: number; metal?: number; cast?: boolean; draw?: (g: CanvasRenderingContext2D, n: number, r: () => number) => void };

const rngOf = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const shade = (g: CanvasRenderingContext2D, v: number) => (g.fillStyle = `rgb(${v},${v},${v})`);
function noise(g: CanvasRenderingContext2D, n: number, r: () => number, count: number, size: number, lo: number, hi: number) {
  for (let i = 0; i < count; i++) {
    shade(g, Math.round(lo + (hi - lo) * r()));
    const s = size * (0.4 + r());
    g.fillRect(r() * n, r() * n, s, s);
  }
}
function boards(g: CanvasRenderingContext2D, n: number, r: () => number, rows: number, vertical: boolean, stagger: boolean) {
  const w = n / rows;
  for (let i = 0; i < rows; i++) {
    const segs = stagger ? 2 : 1;
    for (let k = 0; k < segs; k++) {
      shade(g, Math.round(205 + r() * 45));
      const off = stagger ? ((i % 2) * n) / 4 + (k * n) / 2 : 0;
      const len = n / segs;
      if (vertical) g.fillRect(i * w, off, w, len);
      else g.fillRect(off, i * w, len, w);
      if (stagger) {
        if (vertical) g.fillRect(i * w, off - n, w, len);
        else g.fillRect(off - n, i * w, len, w);
      }
    }
    // grain
    for (let k = 0; k < 14; k++) {
      shade(g, Math.round(180 + r() * 40));
      const p = i * w + r() * w;
      if (vertical) g.fillRect(p, 0, 1.2, n);
      else g.fillRect(0, p, n, 1.2);
    }
    shade(g, 140);
    if (vertical) g.fillRect(i * w, 0, 2, n);
    else g.fillRect(0, i * w, n, 2);
  }
}

const MATS: Record<string, MatSpec> = {
  paint: { tile: 1, rough: 0.8, draw: (g, n, r) => noise(g, n, r, 900, 6, 228, 255) },
  plaster: { tile: 2, rough: 0.95, draw: (g, n, r) => noise(g, n, r, 1400, 10, 226, 255) },
  ceiling: { tile: 2, rough: 0.95, cast: false, draw: (g, n, r) => noise(g, n, r, 1000, 10, 232, 255) },
  siding: { tile: 2, rough: 0.85, draw: (g, n, r) => boards(g, n, r, 10, false, false) },
  planks: { tile: 1.6, rough: 0.85, draw: (g, n, r) => boards(g, n, r, 8, true, false) },
  "wood-floor": { tile: 2.4, rough: 0.7, cast: false, draw: (g, n, r) => boards(g, n, r, 12, false, true) },
  deck: { tile: 2.4, rough: 0.8, cast: false, draw: (g, n, r) => boards(g, n, r, 8, false, true) },
  "tile-floor": {
    tile: 1.2,
    rough: 0.45,
    cast: false,
    draw: (g, n, r) => {
      const k = 4;
      for (let i = 0; i < k; i++)
        for (let j = 0; j < k; j++) {
          shade(g, Math.round(232 + r() * 23));
          g.fillRect((i * n) / k, (j * n) / k, n / k, n / k);
        }
      shade(g, 170);
      for (let i = 0; i <= k; i++) {
        g.fillRect((i * n) / k - 2, 0, 4, n);
        g.fillRect(0, (i * n) / k - 2, n, 4);
      }
    },
  },
  carpet: { tile: 1, rough: 1, cast: false, draw: (g, n, r) => noise(g, n, r, 6000, 2, 200, 255) },
  concrete: { tile: 3, rough: 0.9, cast: false, draw: (g, n, r) => noise(g, n, r, 2500, 9, 200, 250) },
  grass: {
    tile: 3,
    rough: 1,
    cast: false,
    draw: (g, n, r) => {
      noise(g, n, r, 2200, 14, 170, 235);
      for (let i = 0; i < 3500; i++) {
        shade(g, Math.round(150 + r() * 105));
        const x = r() * n;
        const y = r() * n;
        g.fillRect(x, y, 1.5, 5 + r() * 7);
      }
    },
  },
  roof: {
    tile: 1.2,
    rough: 0.75,
    cast: false,
    draw: (g, n, r) => {
      const rows = 6;
      for (let i = 0; i < rows; i++)
        for (let k = 0; k < 6; k++) {
          shade(g, Math.round(200 + r() * 50));
          const x = (k + (i % 2) * 0.5) * (n / 6);
          g.beginPath();
          g.ellipse(x, (i + 0.6) * (n / rows), n / 12, n / rows / 1.4, 0, 0, Math.PI * 2);
          g.fill();
          g.beginPath();
          g.ellipse(x - n, (i + 0.6) * (n / rows), n / 12, n / rows / 1.4, 0, 0, Math.PI * 2);
          g.fill();
        }
    },
  },
  wood: { tile: 0.8, rough: 0.6, draw: (g, n, r) => boards(g, n, r, 3, false, false) },
  bark: { tile: 0.8, rough: 1, draw: (g, n, r) => boards(g, n, r, 9, true, false) },
  fabric: {
    tile: 0.25,
    rough: 1,
    draw: (g, n, r) => {
      noise(g, n, r, 300, 8, 225, 255);
      for (let i = 0; i < n; i += 4) {
        shade(g, 214 + Math.round(r() * 14));
        g.fillRect(i, 0, 1.5, n);
        g.fillRect(0, i, n, 1.5);
      }
    },
  },
  foliage: {
    tile: 0.9,
    rough: 0.9,
    draw: (g, n, r) => {
      for (let i = 0; i < 700; i++) {
        shade(g, Math.round(140 + r() * 115));
        g.beginPath();
        g.ellipse(r() * n, r() * n, 6 + r() * 12, 3 + r() * 6, r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    },
  },
  soil: { tile: 1, rough: 1, draw: (g, n, r) => noise(g, n, r, 3000, 5, 150, 230) },
  stone: { tile: 1.2, rough: 0.9, draw: (g, n, r) => noise(g, n, r, 1500, 14, 190, 250) },
  ceramic: { tile: 1, rough: 0.35, draw: (g, n, r) => noise(g, n, r, 300, 8, 238, 255) },
  lacquer: { tile: 1, rough: 0.25, draw: (g, n, r) => noise(g, n, r, 200, 8, 240, 255) },
  metal: { tile: 1, rough: 0.35, metal: 0.6, draw: (g, n, r) => noise(g, n, r, 400, 4, 220, 255) },
  glass: { tile: 1, rough: 0.05, cast: false },
  asphalt: {
    tile: 2.5,
    rough: 0.95,
    cast: false,
    draw: (g, n, r) => {
      noise(g, n, r, 5000, 3, 150, 235);
      noise(g, n, r, 60, 18, 175, 215);
    },
  },
};

const texCache = new Map<string, THREE.Texture>();
function texture(mat: string): THREE.Texture | null {
  const spec = MATS[mat];
  if (!spec?.draw) return null;
  let t = texCache.get(mat);
  if (t) return t;
  const n = 256;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  shade(g, 245);
  g.fillRect(0, 0, n, n);
  spec.draw(g, n, rngOf(mat.length * 977 + mat.charCodeAt(0)));
  t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(mat, t);
  return t;
}

/** World-planar UVs (metres / tile) and a flat colour per vertex, after the geometry is in place. */
function finish(geo: THREE.BufferGeometry, color: THREE.Color, tile: number) {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u = x;
    let v = y;
    if (ay >= ax && ay >= az) {
      u = x;
      v = z;
    } else if (ax >= az) {
      u = z;
      v = y;
    }
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** A gable roof along x: base at y = 0, ridge at y = h, overall length l and depth d. */
function roofGeometry(l: number, h: number, d: number) {
  const x = l / 2;
  const z = d / 2;
  const v = [
    // south slope
    [-x, 0, z], [x, 0, z], [x, h, 0], [-x, 0, z], [x, h, 0], [-x, h, 0],
    // north slope
    [x, 0, -z], [-x, 0, -z], [-x, h, 0], [x, 0, -z], [-x, h, 0], [x, h, 0],
    // gable ends
    [x, 0, z], [x, 0, -z], [x, h, 0],
    [-x, 0, -z], [-x, 0, z], [-x, h, 0],
  ].flat();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  geo.computeVertexNormals();
  return geo;
}

const ROUNDED = new Set(["fabric", "paint", "wood", "lacquer", "ceramic", "foliage"]);

function propGeometry(p: Prop, s: number) {
  const [sx, sy, sz] = p.size;
  const m = Math.min(sx, sy, sz);
  const rounded = ROUNDED.has(p.mat ?? "paint") && m > 0.08 * s;
  const geo = rounded ? new RoundedBoxGeometry(sx, sy, sz, 2, Math.min((p.mat === "fabric" ? 0.08 : 0.03) * s, m / 3)) : new THREE.BoxGeometry(sx, sy, sz);
  geo.translate(p.center[0], p.center[1], p.center[2]);
  return geo;
}

function decorGeometry(d: Decor) {
  const [sx, sy, sz] = d.size;
  let geo: THREE.BufferGeometry;
  switch (d.shape) {
    case "box":
      geo = new THREE.BoxGeometry(sx, sy, sz);
      break;
    case "cyl":
      geo = new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 18);
      if (d.axis === "x") geo.rotateZ(Math.PI / 2);
      if (d.axis === "z") geo.rotateX(Math.PI / 2);
      break;
    case "cone":
      geo = new THREE.CylinderGeometry(0.02, sx / 2, sy, 20);
      break;
    case "sphere":
      geo = new THREE.SphereGeometry(0.5, 18, 12);
      geo.scale(sx, sy, sz);
      break;
    case "roof":
      geo = roofGeometry(sx, sy, sz);
      break;
  }
  geo = geo.index ? geo.toNonIndexed() : geo;
  if (d.rot) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(d.rot[0], d.rot[1], d.rot[2])));
  geo.translate(d.center[0], d.center[1], d.center[2]);
  return geo;
}

/** Merged meshes are cut into tiles this wide, so whatever is behind the camera or outside the sun's shadow box is
 *  skipped instead of drawn. */
const TILE = 24;

/** Adds The House to the scene. Returns the invisible boxes that block shots and the camera. */
export function buildHouse(scene: THREE.Scene, level: Level) {
  const buckets = new Map<string, { mat: string; geos: THREE.BufferGeometry[] }>();
  const S = level.scale ?? 1;
  const centre = new THREE.Vector3();
  const push = (mat: string, geo: THREE.BufferGeometry, color: string) => {
    const spec = MATS[mat] ?? MATS.paint;
    const g = finish(geo.index ? geo.toNonIndexed() : geo, new THREE.Color(color), spec.tile * S);
    g.deleteAttribute("uv1");
    const m = MATS[mat] ? mat : "paint";
    g.computeBoundingBox();
    g.boundingBox!.getCenter(centre);
    const key = `${m}|${Math.floor(centre.x / TILE)}|${Math.floor(centre.z / TILE)}`;
    const b = buckets.get(key);
    if (b) b.geos.push(g);
    else buckets.set(key, { mat: m, geos: [g] });
  };
  for (const p of [...level.walls, ...level.props]) push(p.mat ?? "paint", propGeometry(p, S), p.color);
  for (const d of level.decor) push(d.mat ?? "paint", decorGeometry(d), d.color);

  const group = new THREE.Group();
  group.name = "house";
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  for (const [key, { mat, geos }] of buckets) {
    const spec = MATS[mat];
    const geo = mergeGeometries(geos, false);
    if (!geo) continue;
    geo.computeBoundingSphere();
    const glass = mat === "glass";
    const material = materials.get(mat) ?? new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: texture(mat),
      roughness: spec.rough,
      metalness: spec.metal ?? 0,
      transparent: glass,
      opacity: glass ? 0.22 : 1,
      depthWrite: !glass,
      side: glass || mat === "roof" ? THREE.DoubleSide : THREE.FrontSide,
    });
    materials.set(mat, material);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = spec.cast !== false;
    mesh.receiveShadow = !glass;
    mesh.userData.decor = true;
    mesh.name = `house_${key}`;
    group.add(mesh);
  }
  scene.add(group);

  // What blocks paint shots and the camera: plain boxes (cheap to ray-test), never drawn.
  const boxes = [...level.walls, ...level.props].map((p) => new THREE.BoxGeometry(...p.size).translate(...p.center));
  const blockers = new THREE.Mesh(mergeGeometries(boxes, false)!, new THREE.MeshBasicMaterial());
  blockers.visible = false;
  blockers.name = "house_blockers";
  scene.add(blockers);
  return { group, blockers };
}
