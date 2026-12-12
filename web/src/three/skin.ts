// Free-hand brush paint on a Blendling. The body's meshes are split once into small triangles; every vertex then carries
// either nothing (the part's base coat shows) or one paint byte; what is drawn is each point's paint mixed with its
// neighbours', so a stroke has a soft edge instead of the mesh's steps. Painting is a
// round brush in space: every vertex near the point you touch, on the side you touch, takes the colour.
// A paint job packs into a few kilobytes (pack / unpack), small enough to travel with an onchain hide.
import * as THREE from "three";
import { paintRgb } from "../game/room.ts";

/** Brush radii in model metres (the model is 0.87 m tall): fine, medium, broad. */
export const BRUSH_SIZES = [0.014, 0.034, 0.075] as const;
/** Packed paint never exceeds this (the contract's MAX_SKIN leaves room for the header and the cipher's tag). */
export const MAX_BRUSH_BYTES = 12_000;
const NONE = 0;
const FULL = 1;
const BASE_ONLY = 2;

// ---------------------------------------------------------------- finer mesh

/** Splits every triangle in four (edge midpoints), keeping groups, skin weights and UVs. The shape stays the same;
 *  there are just more vertices to carry paint. The original vertices keep their numbers; `edges` lists, for each new
 *  vertex, the two it sits between. */
export function subdivide(geo: THREE.BufferGeometry): { geo: THREE.BufferGeometry; base: number; edges: Uint32Array } {
  const index = geo.index!;
  const pos = geo.getAttribute("position");
  const n0 = pos.count;
  const names = Object.keys(geo.attributes);
  const src = names.map((k) => geo.getAttribute(k) as THREE.BufferAttribute);
  const mids = new Map<number, number>();
  const pairs: number[] = [];
  const mid = (a: number, b: number) => {
    const key = a < b ? a * n0 + b : b * n0 + a;
    let m = mids.get(key);
    if (m === undefined) {
      m = n0 + pairs.length / 2;
      pairs.push(a, b);
      mids.set(key, m);
    }
    return m;
  };
  const out = new Uint32Array(index.count * 4);
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    const ab = mid(a, b);
    const bc = mid(b, c);
    const ca = mid(c, a);
    out.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], t * 4);
  }
  const n1 = n0 + pairs.length / 2;
  const fine = new THREE.BufferGeometry();
  src.forEach((s, i) => {
    const size = s.itemSize;
    const Arr = s.array.constructor as { new (n: number): THREE.TypedArray };
    const arr = new Arr(n1 * size);
    arr.set(s.array as ArrayLike<number> as never);
    const name = names[i];
    for (let m = n0; m < n1; m++) {
      const a = pairs[(m - n0) * 2];
      const b = pairs[(m - n0) * 2 + 1];
      if (name === "skinIndex" || name === "skinWeight") continue; // below, together
      for (let k = 0; k < size; k++) arr[m * size + k] = ((s.array[a * size + k] as number) + (s.array[b * size + k] as number)) / 2;
      if (name === "normal") {
        const l = Math.hypot(arr[m * 3] as number, arr[m * 3 + 1] as number, arr[m * 3 + 2] as number) || 1;
        for (let k = 0; k < 3; k++) (arr[m * 3 + k] as number) /= l;
      }
    }
    const attr = new THREE.BufferAttribute(arr, size, s.normalized);
    fine.setAttribute(name, attr);
  });
  // skin: the four strongest bones of the two ends, half each
  const si = geo.getAttribute("skinIndex") as THREE.BufferAttribute | undefined;
  const sw = geo.getAttribute("skinWeight") as THREE.BufferAttribute | undefined;
  if (si && sw) {
    const fi = fine.getAttribute("skinIndex") as THREE.BufferAttribute;
    const fw = fine.getAttribute("skinWeight") as THREE.BufferAttribute;
    for (let m = n0; m < n1; m++) {
      const acc = new Map<number, number>();
      for (const v of [pairs[(m - n0) * 2], pairs[(m - n0) * 2 + 1]])
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(v, k);
          if (w > 0) acc.set(si.getComponent(v, k), (acc.get(si.getComponent(v, k)) ?? 0) + w / 2);
        }
      const top = [...acc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
      const sum = top.reduce((s, e) => s + e[1], 0) || 1;
      for (let k = 0; k < 4; k++) {
        fi.setComponent(m, k, top[k]?.[0] ?? 0);
        fw.setComponent(m, k, (top[k]?.[1] ?? 0) / sum);
      }
    }
  }
  fine.setIndex(new THREE.BufferAttribute(out, 1));
  for (const g of geo.groups) fine.addGroup(g.start * 4, g.count * 4, g.materialIndex);
  return { geo: fine, base: n0, edges: Uint32Array.from(pairs) };
}

// ---------------------------------------------------------------- one body's paint

/** Where a ray met a body: the point and the way the surface faces there (world space), and how far along the ray. */
export type BodyHit = { point: THREE.Vector3; normal: THREE.Vector3; dist: number };

const _inv = new THREE.Matrix4();
const _ray = new THREE.Ray();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();
const _v = new THREE.Vector3();

/** Who touches whom in a mesh: the neighbours of vertex i are to[start[i] .. start[i + 1]]. One table per mesh,
 *  shared by every Blendling (they share the index it is read from). */
type Links = { start: Uint32Array; to: Uint32Array; twin: Int32Array };
const linksOf = new WeakMap<THREE.BufferAttribute, Links>();
function links(index: THREE.BufferAttribute, n: number, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Links {
  let l = linksOf.get(index);
  if (l) return l;
  const idx = index.array;
  const start = new Uint32Array(n + 1);
  for (let k = 0; k < idx.length; k++) start[idx[k] + 1] += 2;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const to = new Uint32Array(start[n]);
  const fill = start.slice(0, n);
  for (let k = 0; k < idx.length; k += 3)
    for (let c = 0; c < 3; c++) {
      const a = idx[k + c];
      to[fill[a]++] = idx[k + ((c + 1) % 3)];
      to[fill[a]++] = idx[k + ((c + 2) % 3)];
    }
  // points that sit in the same place (the mesh is cut along its seams) form a ring: twin[i] is the next one
  const twin = new Int32Array(n);
  const first = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    twin[i] = i;
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const a = first.get(key);
    if (a === undefined) first.set(key, i);
    else {
      twin[i] = twin[a];
      twin[a] = i;
    }
  }
  linksOf.set(index, (l = { start, to, twin }));
  return l;
}

/** Paint byte -> its colour, looked up once. */
const RGB = new Uint8Array(256 * 3);
let rgbReady = false;
function rgbTable() {
  if (!rgbReady) {
    for (let c = 0; c < 256; c++) RGB.set(paintRgb(c), c * 3);
    rgbReady = true;
  }
  return RGB;
}

/** One mesh of the body (the model has one per part: head, torso, arms, legs) and where its vertices sit in the
 *  body's single list of paintable points. */
type Part = {
  mesh: THREE.SkinnedMesh;
  geometry: THREE.BufferGeometry;
  attr: THREE.BufferAttribute;
  off: number;
  n: number;
  base: number;
  edges: Uint32Array;
  links: Links;
  posed: Float32Array | null;
  normals: Float32Array | null;
};
/** What subdivide() told us about a mesh: how many vertices it had before, and the two parents of each new one. */
export type Fine = { base: number; edges: Uint32Array };

export class Skin {
  private parts: Part[] = [];
  /** All paintable points of the body, part after part. */
  private n = 0;
  private color: Uint8Array;
  private on: Uint8Array;
  private posedAt = 0;
  painted = 0;

  /** meshes: the body's meshes in the model's own order, each already subdivided (fine[i] describes meshes[i]). */
  constructor(meshes: THREE.SkinnedMesh[], private root: THREE.Object3D, fine: Fine[]) {
    meshes.forEach((mesh, i) => {
      // this body's own copy of the paint; everything else stays shared between all Blendlings
      const shared = mesh.geometry;
      const g = new THREE.BufferGeometry();
      for (const k of Object.keys(shared.attributes)) g.setAttribute(k, shared.getAttribute(k));
      g.setIndex(shared.index);
      for (const gr of shared.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.45, 0), 1.2);
      const n = shared.getAttribute("position").count;
      const attr = new THREE.BufferAttribute(new Uint8Array(n * 4), 4, true);
      g.setAttribute("brush", attr);
      mesh.geometry = g;
      this.parts.push({ mesh, geometry: g, attr, off: this.n, n, base: fine[i].base, edges: fine[i].edges, links: links(shared.index as THREE.BufferAttribute, n, shared.getAttribute("position")), posed: null, normals: null });
      this.n += n;
    });
    this.color = new Uint8Array(this.n);
    this.on = new Uint8Array(this.n);
  }

  /** The body as it is posed right now (each mesh in its own space), worked out on the CPU and cached for a moment. */
  private pose(maxAgeMs: number) {
    const now = performance.now();
    if (this.parts[0]?.posed && now - this.posedAt < maxAgeMs) return;
    this.posedAt = now;
    // bones and the meshes' bind matrices as they are this instant
    this.root.updateWorldMatrix(true, false);
    this.root.updateMatrixWorld(true);
    for (const part of this.parts) {
      const m = part.mesh;
      if (!part.posed) {
        part.posed = new Float32Array(part.n * 3);
        part.normals = new Float32Array(part.n * 3);
      }
      const P = part.posed;
      for (let i = 0; i < part.n; i++) {
        m.getVertexPosition(i, _v);
        P[i * 3] = _v.x;
        P[i * 3 + 1] = _v.y;
        P[i * 3 + 2] = _v.z;
      }
      const N = part.normals!;
      N.fill(0);
      const idx = part.geometry.index!.array;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] * 3;
        const b = idx[t + 1] * 3;
        const c = idx[t + 2] * 3;
        _e1.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
        _e2.set(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]);
        _t.crossVectors(_e1, _e2);
        for (const v of [a, b, c]) {
          N[v] += _t.x;
          N[v + 1] += _t.y;
          N[v + 2] += _t.z;
        }
      }
    }
  }

  /** Forget the cached pose (after the pose or the size changed). */
  moved() {
    this.posedAt = 0;
  }

  /** Where a ray (world space) first meets the body as posed. maxAgeMs: how stale the cached pose may be. */
  raycast(ray: THREE.Ray, maxAgeMs = 250): BodyHit | null {
    this.pose(maxAgeMs);
    let best: BodyHit | null = null;
    for (const part of this.parts) {
      const m = part.mesh;
      _inv.copy(m.matrixWorld).invert();
      _ray.copy(ray).applyMatrix4(_inv);
      const P = part.posed!;
      const idx = part.geometry.index!.array;
      const o = _ray.origin;
      const d = _ray.direction;
      let near = Infinity;
      let hit = -1;
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] * 3;
        const b = idx[t + 1] * 3;
        const c = idx[t + 2] * 3;
        _e1.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
        _e2.set(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]);
        _p.crossVectors(d, _e2);
        const det = _e1.dot(_p);
        if (det < 1e-12) continue; // back faces and edge-on
        _t.set(o.x - P[a], o.y - P[a + 1], o.z - P[a + 2]);
        const u = _t.dot(_p);
        if (u < 0 || u > det) continue;
        _q.crossVectors(_t, _e1);
        const v = d.dot(_q);
        if (v < 0 || u + v > det) continue;
        const k = _e2.dot(_q) / det;
        if (k > 1e-5 && k < near) {
          near = k;
          hit = t;
        }
      }
      if (hit < 0) continue;
      const local = o.clone().addScaledVector(d, near);
      const point = local.clone().applyMatrix4(m.matrixWorld);
      const dist = point.distanceTo(ray.origin);
      if (best && best.dist <= dist) continue;
      const a = idx[hit] * 3;
      const b = idx[hit + 1] * 3;
      const c = idx[hit + 2] * 3;
      _a.set(P[a], P[a + 1], P[a + 2]);
      _b.set(P[b], P[b + 1], P[b + 2]);
      _c.set(P[c], P[c + 1], P[c + 2]);
      const normal = new THREE.Vector3().crossVectors(_b.sub(_a), _c.sub(_a)).normalize().transformDirection(m.matrixWorld);
      best = { point, normal, dist };
    }
    return best;
  }

  /** One touch of the brush: every point of the body within `radius` (model metres) of the hit, facing the same
   *  way, takes the paint (or loses it: paint null). Returns how many changed. */
  dab(h: BodyHit, radius: number, paint: number | null, density = 1) {
    this.pose(60_000);
    let changed = 0;
    for (const part of this.parts) {
      const P = part.posed!;
      const N = part.normals!;
      // the hit, seen from this mesh; the radius is in model metres, so undo the world scale (mini, pop-in)
      _inv.copy(part.mesh.matrixWorld).invert();
      _a.copy(h.point).applyMatrix4(_inv);
      _b.copy(h.normal).transformDirection(_inv);
      const r2 = radius * radius;
      const touched: number[] = [];
      for (let i = 0; i < part.n; i++) {
        const dx = P[i * 3] - _a.x;
        const dy = P[i * 3 + 1] - _a.y;
        const dz = P[i * 3 + 2] - _a.z;
        if (dx * dx + dy * dy + dz * dz > r2) continue;
        if (N[i * 3] * _b.x + N[i * 3 + 1] * _b.y + N[i * 3 + 2] * _b.z <= 0) continue; // the far side of a limb
        if (density < 1 && Math.random() > density) continue; // a spray: specks, denser with every pass
        const g = part.off + i;
        if (paint !== null) {
          if (this.on[g] && this.color[g] === paint) continue;
          if (!this.on[g]) this.painted++;
          this.on[g] = 1;
          this.color[g] = paint;
        } else {
          if (!this.on[g]) continue;
          this.on[g] = 0;
          this.painted--;
        }
        touched.push(i);
      }
      if (!touched.length) continue;
      changed += touched.length;
      // what a point shows depends on its neighbours too
      const { start, to } = part.links;
      for (const i of touched) {
        this.show(part, i);
        for (let k = start[i]; k < start[i + 1]; k++) this.show(part, to[k]);
      }
      part.attr.needsUpdate = true;
    }
    return changed;
  }

  /** The paint bucket: from the point you touch, the paint spreads over everything joined to it that looks the same
   *  (bare skin up to the next stroke, or one patch of one colour). paint null empties the patch. Stays on the body
   *  part (mesh) you touch. Returns how many points changed. */
  fill(h: BodyHit, paint: number | null) {
    this.pose(60_000);
    // the nearest point of the body that faces the touch
    let best: Part | null = null;
    let seed = -1;
    let bestD = Infinity;
    for (const part of this.parts) {
      const P = part.posed!;
      const N = part.normals!;
      _inv.copy(part.mesh.matrixWorld).invert();
      _a.copy(h.point).applyMatrix4(_inv);
      _b.copy(h.normal).transformDirection(_inv);
      for (let i = 0; i < part.n; i++) {
        const dx = P[i * 3] - _a.x;
        const dy = P[i * 3 + 1] - _a.y;
        const dz = P[i * 3 + 2] - _a.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d >= bestD || N[i * 3] * _b.x + N[i * 3 + 1] * _b.y + N[i * 3 + 2] * _b.z <= 0) continue;
        bestD = d;
        best = part;
        seed = i;
      }
    }
    if (!best) return 0;
    const part = best;
    const g0 = part.off + seed;
    const wasOn = this.on[g0];
    const wasColor = this.color[g0];
    if (paint === null ? !wasOn : wasOn && wasColor === paint) return 0;
    const { start, to, twin } = part.links;
    const same = (i: number) => this.on[part.off + i] === wasOn && (!wasOn || this.color[part.off + i] === wasColor);
    const take = (i: number) => {
      const g = part.off + i;
      if (paint === null) this.on[g] = 0;
      else {
        this.on[g] = 1;
        this.color[g] = paint;
      }
    };
    const queue = new Uint32Array(part.n);
    let head = 0;
    let tail = 0;
    take(seed);
    queue[tail++] = seed;
    while (head < tail) {
      const i = queue[head++];
      for (let k = start[i]; k < start[i + 1]; k++) {
        const j = to[k];
        if (!same(j)) continue;
        take(j);
        queue[tail++] = j;
      }
      for (let j = twin[i]; j !== i; j = twin[j]) {
        if (!same(j)) continue;
        take(j);
        queue[tail++] = j;
      }
    }
    this.painted += paint === null ? -tail : wasOn ? 0 : tail;
    for (let i = 0; i < part.n; i++) this.show(part, i);
    part.attr.needsUpdate = true;
    return tail;
  }

  /** What point i of a part shows: half its own paint, half its neighbours'. That softens the edge of a stroke
   *  (which would otherwise follow the mesh in steps) and closes pinholes. Colour is stored times alpha: the shader
   *  divides, so a bare point next to paint carries the paint's colour, not black. */
  private show(part: Part, i: number) {
    const T = rgbTable();
    const { start, to } = part.links;
    const A = part.attr.array as Uint8Array;
    let n = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let k = start[i]; k < start[i + 1]; k++) {
      const j = part.off + to[k];
      if (!this.on[j]) continue;
      const c = this.color[j] * 3;
      n++;
      r += T[c];
      g += T[c + 1];
      b += T[c + 2];
    }
    const deg = start[i + 1] - start[i];
    const mine = this.on[part.off + i];
    const w = deg ? 0.5 / deg : 0; // each neighbour's share
    const own = deg ? 0.5 * mine : mine;
    const c = this.color[part.off + i] * 3;
    A[i * 4] = Math.round(own * T[c] + w * r);
    A[i * 4 + 1] = Math.round(own * T[c + 1] + w * g);
    A[i * 4 + 2] = Math.round(own * T[c + 2] + w * b);
    A[i * 4 + 3] = Math.round(255 * (own + w * n));
  }

  /** Frees this body's own paint buffers. Everything else in its geometries is shared by all Blendlings, so it is
   *  taken out first: disposing a geometry frees every attribute still on it. */
  dispose() {
    for (const part of this.parts) {
      const g = part.geometry;
      for (const k of Object.keys(g.attributes)) if (k !== "brush") g.deleteAttribute(k);
      g.setIndex(null);
      g.dispose();
    }
  }

  /** All brush paint wiped. */
  clear() {
    this.on.fill(0);
    this.color.fill(0);
    this.refresh();
  }

  private refresh() {
    this.painted = 0;
    for (let g = 0; g < this.n; g++) this.painted += this.on[g];
    for (const part of this.parts) {
      for (let i = 0; i < part.n; i++) this.show(part, i);
      part.attr.needsUpdate = true;
    }
  }

  /** The paint as it is now, to come back to (undo). */
  snapshot() {
    const s = new Uint8Array(this.n * 2);
    s.set(this.on);
    s.set(this.color, this.n);
    return s;
  }
  restore(s: Uint8Array) {
    if (s.length !== this.n * 2) return;
    this.on.set(s.subarray(0, this.n));
    this.color.set(s.subarray(this.n));
    this.refresh();
  }

  // ------------------------------------------------------------ wire format
  //   byte 0: 1 = every point, 2 = the original vertices only (the ones in between take after their neighbours)
  //   then deflate( count as u32 LE, a bit per point (painted or not), a paint byte per painted point )

  /** The points a packed form of this kind lists, in order. */
  private listed(kind: number) {
    const ids: number[] = [];
    for (const part of this.parts) for (let i = 0, m = kind === FULL ? part.n : part.base; i < m; i++) ids.push(part.off + i);
    return ids;
  }

  /** The paint as bytes, null when the body is bare. Falls back to the coarser form if the fine one is too big. */
  async pack(maxBytes = MAX_BRUSH_BYTES): Promise<Uint8Array | null> {
    if (!this.painted) return null;
    const fine = await this.packed(FULL);
    if (fine.length <= maxBytes) return fine;
    const coarse = await this.packed(BASE_ONLY);
    return coarse.length <= maxBytes ? coarse : null;
  }

  private async packed(kind: number) {
    const ids = this.listed(kind);
    const bits = new Uint8Array(Math.ceil(ids.length / 8));
    const paints: number[] = [];
    ids.forEach((g, i) => {
      if (!this.on[g]) return;
      bits[i >> 3] |= 1 << (i & 7);
      paints.push(this.color[g]);
    });
    const raw = new Uint8Array(4 + bits.length + paints.length);
    new DataView(raw.buffer).setUint32(0, ids.length, true);
    raw.set(bits, 4);
    raw.set(paints, 4 + bits.length);
    const z = await squeeze(raw, "deflate-raw", 1 << 20);
    const out = new Uint8Array(1 + z.length);
    out[0] = kind;
    out.set(z, 1);
    return out;
  }

  /** Puts packed paint on this body. Anything malformed (or made for another mesh) leaves the body bare. */
  async unpack(data: Uint8Array | null) {
    this.on.fill(0);
    this.color.fill(0);
    try {
      const kind = data && data.length > 1 ? data[0] : NONE;
      if (kind === FULL || kind === BASE_ONLY) {
        const ids = this.listed(kind);
        const bitsLen = Math.ceil(ids.length / 8);
        const raw = await squeeze(data!.subarray(1), "inflate-raw", 4 + bitsLen + ids.length);
        if (raw.length >= 4 + bitsLen && new DataView(raw.buffer, raw.byteOffset).getUint32(0, true) === ids.length) {
          let k = 4 + bitsLen;
          for (let i = 0; i < ids.length && k < raw.length; i++)
            if (raw[4 + (i >> 3)] & (1 << (i & 7))) {
              this.on[ids[i]] = 1;
              this.color[ids[i]] = raw[k++];
            }
          if (kind === BASE_ONLY)
            for (const part of this.parts)
              for (let m = part.base; m < part.n; m++) {
                // a point between two others (its parents come first): painted when both are, like the first
                const a = part.off + part.edges[(m - part.base) * 2];
                const b = part.off + part.edges[(m - part.base) * 2 + 1];
                if (this.on[a] && this.on[b]) {
                  this.on[part.off + m] = 1;
                  this.color[part.off + m] = this.color[a];
                }
              }
        }
      }
    } catch {
      this.on.fill(0);
    }
    this.refresh();
  }
}

/** deflate / inflate with the browser's (and Node's) built-in streams; refuses to grow past `limit` bytes. */
async function squeeze(data: Uint8Array, how: "deflate-raw" | "inflate-raw", limit: number): Promise<Uint8Array> {
  const S = how === "deflate-raw" ? CompressionStream : DecompressionStream;
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new S("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("too big");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
