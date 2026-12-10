// The House: a family house and garden, the neighbours' bungalow and pool, the street with an underpass, a park and
// a corner shop, and a basement under the house. About 100 x 95 m, built 1.5 times the size it is drawn at below
// (design units; S scales everything at the end), so a small Blendling hides among big furniture. Practice mode
// only for now; the deployed contract still knows The Atelier.
//
// The areas are the seeker's scan zones; three of them are underground. Every hideable surface is a patch on a
// wall, a floor or a piece of furniture, as in The Atelier. Tall furniture, hedges, cars, hanging sheets and walls
// break the line of sight, so where you hide matters as much as how you paint.
import { NX, NZ, X, Y, Z, col, paintCss, paintHsl, surfacePaint, type Coarse, type Decor, type Level, type Patch, type Pattern, type Prop, type V3, type Zone } from "./kit.ts";

const H = 3.4; // ceiling height of the house
const E = 0.006; // lift patches off their faces
const patches: Patch[] = [];
const props: Prop[] = [];
const walls: Prop[] = [];
const decor: Decor[] = [];

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function addPatch(name: string, center: V3, u: V3, normal: V3, hu: number, hv: number, paint: Coarse, pattern: Pattern, furniture: boolean) {
  const flat = normal[1] > 0.5;
  const color = surfacePaint(paint, name);
  const p: Patch = {
    id: patches.length,
    name,
    center,
    u,
    v: cross(normal, u),
    hu,
    hv,
    normal,
    color,
    pattern,
    back: color,
    backPattern: pattern,
    backName: name,
    facing: flat ? Z : normal,
    flat,
    furniture,
  };
  patches.push(p);
  return p;
}
/** Body colour for furniture that carries a patch: the same paint, a touch darker. */
const css = (paint: Coarse, name: string) => paintCss(surfacePaint(paint, name), 0.03);

// ---------------------------------------------------------------- boxes and their faces

type Side = "top" | "px" | "nx" | "pz" | "nz";
type Dir = Exclude<Side, "top">;
const NORMAL: Record<Side, V3> = { top: Y, px: X, nx: NX, pz: Z, nz: NZ };
// u runs so that normal x u points up on walls (the paint pattern stands upright)
const UAXIS: Record<Side, V3> = { top: X, px: NZ, nx: Z, pz: X, nz: NX };

function solid(center: V3, size: V3, color: string, mat = "paint"): Prop {
  const p = { center, size, color, mat };
  props.push(p);
  return p;
}
function wallBox(center: V3, size: V3, color: string, mat: string): Prop {
  const p = { center, size, color, mat };
  walls.push(p);
  return p;
}
function d(shape: Decor["shape"], center: V3, size: V3, color: string, mat = "paint", axis: Decor["axis"] = "y") {
  decor.push({ shape, center, size, color, mat, axis });
}
/** A tilted decor shape (looks only). */
function dt(shape: Decor["shape"], center: V3, size: V3, rot: V3, color: string, mat = "paint") {
  decor.push({ shape, center, size, color, mat, rot });
}
/** Windows, bumpers, lights and hubcaps for a car whose body is 4.2 long and 1.9 wide (looks only). along: the long
 *  axis; front: which end the headlights are on; cab: the cab's centre offset along the long axis; wheels: hub centres. */
function carTrim(cx: number, cz: number, along: "x" | "z", front: 1 | -1, cab: number, wheels: readonly (readonly [number, number])[]) {
  const at = (l: number, y: number, w: number): V3 => (along === "x" ? [cx + l, y, cz + w] : [cx + w, y, cz + l]);
  const sz = (l: number, y: number, w: number): V3 => (along === "x" ? [l, y, w] : [w, y, l]);
  d("box", at(cab, 1.29, 0), sz(2.26, 0.34, 1.5), "#9fc3d6", "glass"); // windscreen and rear window
  d("box", at(cab, 1.29, 0), sz(1.9, 0.34, 1.74), "#9fc3d6", "glass"); // side windows
  for (const e of [1, -1]) {
    d("box", at(e * 2.13, 0.38, 0), sz(0.12, 0.22, 1.95), "#3a3d42", "metal"); // bumpers
    for (const w of [-0.62, 0.62]) d("box", at(e * 2.11, 0.72, w), sz(0.06, 0.16, 0.34), e === front ? "#fff4c8" : "#d63a3a", "ceramic");
  }
  d("box", at(front * 2.11, 0.68, 0), sz(0.05, 0.14, 0.7), "#2b2e33", "metal"); // grille
  for (const [x, z] of wheels) d("cyl", [x, 0.35, z], [0.36, 0.27, 0.36], "#c9cdd2", "metal", along === "x" ? "z" : "x");
}

/** Patches on one face of a box, split along u. v: the part of the face to use (0 bottom .. 1 top on walls). */
function face(b: Prop, side: Side, name: string, paint: Coarse, pattern: Pattern, o: { split?: number; v?: [number, number]; u?: [number, number]; furniture?: boolean } = {}) {
  const n = NORMAL[side];
  const u = side === "top" && b.size[2] > b.size[0] ? Z : UAXIS[side];
  const v = cross(n, u);
  const ext = (a: V3) => Math.abs(a[0]) * b.size[0] / 2 + Math.abs(a[1]) * b.size[1] / 2 + Math.abs(a[2]) * b.size[2] / 2;
  const hu = ext(u);
  const hv = ext(v);
  const hn = ext(n);
  const [v0, v1] = o.v ?? [0, 1];
  const [u0, u1] = o.u ?? [0, 1];
  const split = o.split ?? 1;
  const vc = -hv + hv * (v0 + v1);
  const sub = (2 * hu * (u1 - u0)) / split;
  const out: Patch[] = [];
  for (let k = 0; k < split; k++) {
    const uc = -hu + 2 * hu * u0 + sub * (k + 0.5);
    const c: V3 = [0, 1, 2].map((i) => b.center[i] + n[i] * (hn + E) + u[i] * uc + v[i] * vc) as V3;
    out.push(addPatch(name, c, u, n, sub / 2, hv * (v1 - v0), paint, pattern, o.furniture ?? true));
  }
  return out;
}

/** A local frame for furniture: a runs along the piece, d toward its front. */
function frame(cx: number, cz: number, front: Dir) {
  const n = NORMAL[front];
  const a: [number, number] = [-n[2], n[0]];
  const at = (al: number, y: number, dp: number): V3 => [cx + a[0] * al + n[0] * dp, y, cz + a[1] * al + n[2] * dp];
  const size = (sa: number, sy: number, sd: number): V3 => (n[0] !== 0 ? [sd, sy, sa] : [sa, sy, sd]);
  const back: Dir = ({ px: "nx", nx: "px", pz: "nz", nz: "pz" } as const)[front];
  return {
    front,
    back,
    at,
    size,
    box: (a0: number, a1: number, y0: number, y1: number, d0: number, d1: number) => ({ center: at((a0 + a1) / 2, (y0 + y1) / 2, (d0 + d1) / 2), size: size(a1 - a0, y1 - y0, d1 - d0) }),
  };
}
type Frame = ReturnType<typeof frame>;
const solidF = (f: Frame, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, color: string, mat = "paint") => {
  const b = f.box(a0, a1, y0, y1, d0, d1);
  return solid(b.center, b.size, color, mat);
};
const decorF = (f: Frame, shape: Decor["shape"], a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, color: string, mat = "paint") => {
  const b = f.box(a0, a1, y0, y1, d0, d1);
  d(shape, b.center, b.size, color, mat);
};

// ---------------------------------------------------------------- walls with doors and windows

type Opening = { c: number; w: number; y0: number; y1: number };
const door = (c: number, w = 1.4, y1 = 2.3): Opening => ({ c, w, y0: 0, y1 });
const win = (c: number, w = 2.4, y0 = 0.9, y1 = 2.4): Opening => ({ c, w, y0, y1 });
const WALL_IN = "#efe5d3";
const WALL_OUT = "#e7c9a3";

/** A straight wall along x (at z) or along z (at x), with openings. Windows get glass. */
function wall(axis: "x" | "z", line: number, a0: number, a1: number, h: number, thick: number, openings: Opening[], color = WALL_IN, mat = "plaster", offset = 0, base = 0) {
  const piece = (b0: number, b1: number, y0: number, y1: number) => {
    if (b1 - b0 < 0.01 || y1 - y0 < 0.01) return;
    const c = (b0 + b1) / 2;
    const center: V3 = axis === "x" ? [c, base + (y0 + y1) / 2, line + offset] : [line + offset, base + (y0 + y1) / 2, c];
    const size: V3 = axis === "x" ? [b1 - b0, y1 - y0, thick] : [thick, y1 - y0, b1 - b0];
    wallBox(center, size, color, mat);
  };
  const os = [...openings].sort((p, q) => p.c - q.c);
  let at = a0;
  for (const o of os) {
    const o0 = o.c - o.w / 2;
    const o1 = o.c + o.w / 2;
    piece(at, o0, 0, h);
    piece(o0, o1, o.y1, h);
    piece(o0, o1, 0, o.y0);
    if (o.y0 > 0 && offset === 0) {
      const gc: V3 = axis === "x" ? [o.c, base + (o.y0 + o.y1) / 2, line] : [line, base + (o.y0 + o.y1) / 2, o.c];
      const gs: V3 = axis === "x" ? [o.w, o.y1 - o.y0, 0.03] : [0.03, o.y1 - o.y0, o.w];
      wallBox(gc, gs, "#bfe3f2", "glass");
    }
    at = o1;
  }
  piece(at, a1, 0, h);
}
/** An outside wall: siding outside, plaster inside. inside = +1 if the room is on the + side of the line. */
function outerWall(axis: "x" | "z", line: number, a0: number, a1: number, h: number, inside: 1 | -1, openings: Opening[]) {
  wall(axis, line, a0, a1, h, 0.13, openings, WALL_OUT, "siding", -inside * 0.06);
  wall(axis, line, a0, a1, h, 0.12, openings, WALL_IN, "plaster", inside * 0.065);
}

/** A hideable panel on a wall face. axis: the wall runs along x (at z = line) or along z (at x = line). */
function panel(name: string, axis: "x" | "z", line: number, side: 1 | -1, a0: number, a1: number, y0: number, y1: number, paint: Coarse, pattern: Pattern, thick = 0.15, split = 1) {
  const n: V3 = axis === "x" ? [0, 0, side] : [side, 0, 0];
  const u: V3 = axis === "x" ? (side > 0 ? X : NX) : side > 0 ? NZ : Z;
  const w = (a1 - a0) / split;
  for (let k = 0; k < split; k++) {
    const c = a0 + w * (k + 0.5);
    const off = line + side * (thick / 2 + E);
    const center: V3 = axis === "x" ? [c, (y0 + y1) / 2, off] : [off, (y0 + y1) / 2, c];
    addPatch(name, center, u, n, w / 2, (y1 - y0) / 2, paint, pattern, false);
  }
}
/** A hideable rug, mat or patch of ground. */
function rug(name: string, x0: number, z0: number, x1: number, z1: number, paint: Coarse, pattern: Pattern, split = 1, y = 0) {
  const along = x1 - x0 >= z1 - z0;
  for (let k = 0; k < split; k++) {
    const cx = along ? x0 + ((x1 - x0) / split) * (k + 0.5) : (x0 + x1) / 2;
    const cz = along ? (z0 + z1) / 2 : z0 + ((z1 - z0) / split) * (k + 0.5);
    const hu = along ? (x1 - x0) / split / 2 : (x1 - x0) / 2;
    const hv = along ? (z1 - z0) / 2 : (z1 - z0) / split / 2;
    addPatch(name, [cx, y + E * 2, cz], X, Y, hu, hv, paint, pattern, false);
  }
}
/** Floors and lawns are hiding regions too: they are drawn as painted patches over the slab (see floorRegions). */
type FloorRect = { r: Rect; y: number; color: string; mat: string; ground: boolean };
const floorRects: FloorRect[] = [];
function floor(x0: number, z0: number, x1: number, z1: number, mat: string, color: string, y = 0) {
  floorRects.push({ r: [x0, z0, x1, z1], y, color, mat, ground: false });
  return wallBox([(x0 + x1) / 2, y - 0.05, (z0 + z1) / 2], [x1 - x0, 0.1, z1 - z0], color, mat);
}
const ceiling = (x0: number, z0: number, x1: number, z1: number, h: number) => wallBox([(x0 + x1) / 2, h + 0.05, (z0 + z1) / 2], [x1 - x0, 0.1, z1 - z0], "#f4ede2", "ceiling");

type Rect = [number, number, number, number]; // x0, z0, x1, z1
/** A rectangle minus holes, as rectangles (bands along z, cut along x). */
function cut(r: Rect, holes: Rect[]): Rect[] {
  const [x0, z0, x1, z1] = r;
  const hs = holes.map(([a, b, c, d]) => [Math.max(a, x0), Math.max(b, z0), Math.min(c, x1), Math.min(d, z1)] as Rect).filter(([a, b, c, d]) => c > a && d > b);
  if (!hs.length) return [r];
  // Cut into bands along z, or along x, whichever leaves less floor in thin strips (thin pieces are dropped as places
  // to hide, so a full-width strip above a stairwell would cost a whole street).
  const flip = ([a, b, c, d]: Rect): Rect => [b, a, d, c];
  const byZ = bands(r, hs);
  const byX = bands(flip(r), hs.map(flip)).map(flip);
  const thin = (rs: Rect[]) => rs.reduce((m, [a, b, c, d]) => m + (Math.min(c - a, d - b) < 0.5 ? (c - a) * (d - b) : 0), 0);
  const [tz, tx] = [thin(byZ), thin(byX)];
  return tz < tx - 1e-9 || (Math.abs(tz - tx) <= 1e-9 && byZ.length <= byX.length) ? byZ : byX;
}
/** Bands along z between the holes' edges, with pieces of the same width in neighbouring bands joined. */
function bands(r: Rect, hs: Rect[]): Rect[] {
  const [x0, z0, x1, z1] = r;
  const zs = [...new Set([z0, z1, ...hs.flatMap(([, b, , d]) => [b, d])])].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i + 1 < zs.length; i++) {
    const [b0, b1] = [zs[i], zs[i + 1]];
    const cuts = hs.filter(([, b, , d]) => b < b1 && d > b0).map(([a, , c]) => [a, c]).sort((p, q) => p[0] - q[0]);
    const row: Rect[] = [];
    let at = x0;
    for (const [a, c] of cuts) {
      if (a > at) row.push([at, b0, a, b1]);
      at = Math.max(at, c);
    }
    if (at < x1) row.push([at, b0, x1, b1]);
    for (const q of row) {
      const up = out.find((o) => o[0] === q[0] && o[2] === q[2] && o[3] === q[1]);
      if (up) up[3] = q[3];
      else out.push(q);
    }
  }
  return out;
}
/** Ground (grass, pavement, road) with holes for stairwells and the pool; its underside is the ceiling below. */
function ground(r: Rect, holes: Rect[], mat: string, color: string, y = 0) {
  for (const [x0, z0, x1, z1] of cut(r, holes)) {
    floorRects.push({ r: [x0, z0, x1, z1], y, color, mat, ground: true });
    wallBox([(x0 + x1) / 2, y - 0.07, (z0 + z1) / 2], [x1 - x0, 0.1, z1 - z0], color, mat);
  }
}
/** A straight flight of stairs inside [x0, z0, x1, z1], going down toward dir from yTop to yBottom. Each step is low
 *  enough to walk up, and you can walk under the high end. */
function stairs(x0: number, z0: number, x1: number, z1: number, dir: Dir, yTop: number, yBottom: number, color = "#b9b2a6", mat = "concrete") {
  const along = dir === "px" || dir === "nx";
  const len = along ? x1 - x0 : z1 - z0;
  const rise = 0.07; // design units: 0.105 m, under the 0.12 m a Blendling steps up
  const n = Math.ceil((yTop - yBottom) / rise);
  const tread = len / n;
  for (let k = 0; k < n; k++) {
    const top = yTop - ((k + 1) * (yTop - yBottom)) / n;
    const a = k * tread;
    // position along the flight, from its top end
    const s0 = dir === "px" || dir === "pz" ? (along ? x0 : z0) + a : (along ? x1 : z1) - a - tread;
    const s1 = s0 + tread;
    const center: V3 = along ? [(s0 + s1) / 2, top - 0.15, (z0 + z1) / 2] : [(x0 + x1) / 2, top - 0.15, (s0 + s1) / 2];
    const size: V3 = along ? [tread + 0.01, 0.3, z1 - z0] : [x1 - x0, 0.3, tread + 0.01];
    wallBox(center, size, color, mat);
  }
}
/** A railing: solid, so nobody walks into a stairwell by accident (you can still climb over it). */
function railing(axis: "x" | "z", line: number, a0: number, a1: number, y = 0, h = 0.75) {
  const c = (a0 + a1) / 2;
  solid(axis === "x" ? [c, y + h / 2, line] : [line, y + h / 2, c], axis === "x" ? [a1 - a0, h, 0.06] : [0.06, h, a1 - a0], "#3c4148", "metal");
}
/** Four walls round a room at floor height y (no doors in this helper: pass openings per side). */
function room(x0: number, z0: number, x1: number, z1: number, h: number, y: number, color: string, mat: string, doors: { n?: Opening[]; s?: Opening[]; w?: Opening[]; e?: Opening[] } = {}, thick = 0.15) {
  wall("x", z0, x0 - thick / 2, x1 + thick / 2, h, thick, doors.n ?? [], color, mat, 0, y);
  wall("x", z1, x0 - thick / 2, x1 + thick / 2, h, thick, doors.s ?? [], color, mat, 0, y);
  wall("z", x0, z0 + thick / 2, z1 - thick / 2, h, thick, doors.w ?? [], color, mat, 0, y);
  wall("z", x1, z0 + thick / 2, z1 - thick / 2, h, thick, doors.e ?? [], color, mat, 0, y);
}

/** Runs a builder that works at floor level and lifts everything it made to height y (basement, underpass). */
function atY(y: number, build: () => void) {
  const [n, p, w, k] = [patches.length, props.length, walls.length, decor.length];
  build();
  for (const x of [...patches.slice(n), ...props.slice(p), ...walls.slice(w), ...decor.slice(k)]) x.center[1] += y;
}

// ---------------------------------------------------------------- furniture

function sofa(f: Frame, len: number, paint: Coarse, name: string, arms = true) {
  const c = css(paint, `${name} seat`);
  const arm = arms ? 0.24 : 0;
  const back = solidF(f, -len / 2, len / 2, 0.08, 0.95, -0.475, -0.2, c, "fabric");
  const seat = solidF(f, -len / 2 + arm, len / 2 - arm, 0.08, 0.45, -0.2, 0.475, c, "fabric");
  face(seat, "top", `${name} seat`, paint, 0, { split: len > 2 ? 2 : 1 });
  face(back, f.front, `${name} back`, paint, 0, { v: [0.43, 1], u: [arm / len, 1 - arm / len], split: len > 2.4 ? 2 : 1 });
  if (arms) for (const s of [-1, 1]) solidF(f, s < 0 ? -len / 2 : len / 2 - arm, s < 0 ? -len / 2 + arm : len / 2, 0.08, 0.65, -0.2, 0.475, c, "fabric");
  for (const s of [-1, 1]) for (const t of [-1, 1]) decorF(f, "cyl", s * (len / 2 - 0.12) - 0.03, s * (len / 2 - 0.12) + 0.03, 0, 0.08, t * 0.38 - 0.03, t * 0.38 + 0.03, "#3a2618", "wood");
  // cushions
  for (let k = 0; k < (len > 2 ? 3 : 1); k++) {
    const al = len > 2 ? (k - 1) * (len - 0.6) / 2.4 : 0;
    decorF(f, "sphere", al - 0.28, al + 0.28, 0.48, 0.86, -0.2, 0.0, paintCss(surfacePaint(paint, name), -0.12), "fabric");
  }
}

function table(f: Frame, w: number, dp: number, h: number, paint: Coarse, name: string, pattern: Pattern = 0, legs = "#5b3a22") {
  const top = solidF(f, -w / 2, w / 2, h - 0.05, h, -dp / 2, dp / 2, css(paint, name), "wood");
  face(top, "top", name, paint, pattern);
  for (const s of [-1, 1]) for (const t of [-1, 1]) decorF(f, "box", s * (w / 2 - 0.08) - 0.03, s * (w / 2 - 0.08) + 0.03, 0, h - 0.05, t * (dp / 2 - 0.08) - 0.03, t * (dp / 2 - 0.08) + 0.03, legs, "wood");
  return top;
}

function cabinet(f: Frame, w: number, dp: number, h: number, paint: Coarse, pattern: Pattern, name: string, o: { split?: number; top?: [Coarse, Pattern, string]; mat?: string } = {}) {
  const b = solidF(f, -w / 2, w / 2, 0, h, -dp / 2, dp / 2, css(paint, name), o.mat ?? "paint");
  face(b, f.front, name, paint, pattern, { split: o.split ?? 1 });
  if (o.top) face(b, "top", o.top[2], o.top[0], o.top[1]);
  return b;
}

function bed(f: Frame, w: number, len: number, duvet: Coarse, head: Coarse) {
  solidF(f, -w / 2, w / 2, 0, 0.35, -len / 2, len / 2, "#6b4a30", "wood");
  const m = solidF(f, -w / 2 + 0.04, w / 2 - 0.04, 0.35, 0.6, -len / 2 + 0.1, len / 2 - 0.02, css(duvet, "Duvet"), "fabric");
  face(m, "top", "Duvet", duvet, 2, { split: 2 });
  const hb = solidF(f, -w / 2 - 0.05, w / 2 + 0.05, 0, 1.3, -len / 2 - 0.08, -len / 2 + 0.06, css(head, "Headboard"), "fabric");
  face(hb, f.front, "Headboard", head, 1, { v: [0.5, 1] });
  for (const s of [-1, 1]) decorF(f, "sphere", s * w / 4 - w / 5, s * w / 4 + w / 5, 0.58, 0.78, -len / 2 + 0.1, -len / 2 + 0.5, "#fbf6ec", "fabric");
}

function plant(cx: number, cz: number, s: number, leaves: Coarse, name: string, side: Dir) {
  solid([cx, 0.3 * s, cz], [0.55 * s, 0.6 * s, 0.55 * s], "#b5653a", "ceramic");
  const fol = solid([cx, 0.6 * s + 0.55 * s, cz], [0.95 * s, 1.1 * s, 0.95 * s], css(leaves, name), "foliage");
  face(fol, side, name, leaves, 2, { furniture: true });
  d("sphere", [cx, 0.6 * s + 0.6 * s, cz], [1.15 * s, 1.25 * s, 1.15 * s], css(leaves, name), "foliage");
}

function hedge(x0: number, z0: number, x1: number, z1: number, h: number, sides: Dir[], name = "Hedge", paint = col(6, 1), split = 1) {
  const b = solid([(x0 + x1) / 2, h / 2, (z0 + z1) / 2], [x1 - x0, h, z1 - z0], css(paint, name), "foliage");
  for (const s of sides) face(b, s, name, paint, 2, { split, furniture: false });
  return b;
}

function tree(cx: number, cz: number, r: number, side: Dir, fruit = "#e8553f") {
  const trunk = solid([cx, 1.25, cz], [0.45, 2.5, 0.45], "#6e4a2e", "bark");
  face(trunk, side, "Tree bark", col(2, 0), 1, { v: [0.05, 0.75], furniture: false });
  d("sphere", [cx, 3.3, cz], [r * 2, r * 1.6, r * 2], "#4f8a3c", "foliage");
  d("sphere", [cx + r * 0.45, 3.9, cz - r * 0.3], [r * 1.3, r * 1.1, r * 1.3], "#5c9a44", "foliage");
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4;
    d("sphere", [cx + Math.cos(a) * r * 0.85, 2.9 + (k % 3) * 0.35, cz + Math.sin(a) * r * 0.85], [0.16, 0.16, 0.16], fruit, "ceramic");
  }
}

/** A thin hanging thing (curtain, sheet, towel) with patches on both faces. */
function hanging(axis: "x" | "z", line: number, a0: number, a1: number, y0: number, y1: number, paint: Coarse, pattern: Pattern, name: string, sides: Dir[]) {
  const c = (a0 + a1) / 2;
  const b = solid(axis === "x" ? [c, (y0 + y1) / 2, line] : [line, (y0 + y1) / 2, c], axis === "x" ? [a1 - a0, y1 - y0, 0.04] : [0.04, y1 - y0, a1 - a0], css(paint, name), "fabric");
  for (const s of sides) face(b, s, name, paint, pattern, { furniture: true });
  return b;
}

// ================================================================ the house  (x -14..14, z -20..0)

// floors
floor(-14, -8, 2, 0, "wood-floor", "#b98a5a"); // living room
floor(2, -8, 14, 0, "tile-floor", "#e9dfcf"); // kitchen
// hallway, with the stairwell down to the basement
const STAIRWELL: Rect = [-13.6, -10.6, -8.6, -9.2];
for (const [x0, z0, x1, z1] of cut([-14, -11, 14, -8], [STAIRWELL])) floor(x0, z0, x1, z1, "wood-floor", "#a87b4f");
floor(-14, -20, -4, -11, "carpet", "#cdb8d6"); // bedroom
floor(-4, -20, 2, -11, "tile-floor", "#d7ecef"); // bathroom
floor(2, -20, 14, -11, "wood-floor", "#c9a06d"); // kids' room
ceiling(-14.13, -20.13, 14.13, 0.13, H);
d("roof", [0, H + 0.1, -10], [29.2, 2.6, 21.4], "#b5523b", "roof");

// outside walls
outerWall("x", 0, -14.13, 14.13, H, -1, [win(-11), door(-6), win(-1), win(5, 2), door(10)]);
outerWall("x", -20, -14.13, 14.13, H, 1, [win(-9, 2.4, 1.4), win(-1, 1.2, 1.5), win(8, 3)]);
outerWall("z", -14, -19.87, -0.13, H, 1, [win(-15.5, 2), door(-9.5)]);
outerWall("z", 14, -19.87, -0.13, H, -1, [win(-15.5, 2), door(-9.5), win(-4, 2)]);
// inside walls
wall("x", -11, -13.87, 13.87, H, 0.15, [door(-6), door(-1, 1.2), door(5)]);
wall("x", -8, -13.87, 13.87, H, 0.15, [door(-11), door(-2, 1.6), door(8)]);
wall("z", -4, -19.87, -11.08, H, 0.15, []);
wall("z", 2, -19.87, -11.08, H, 0.15, []);
wall("z", 2, -7.92, -0.13, H, 0.15, [door(-4, 3, 2.6)]);
// door frames and ceiling lamps
for (const [x, z] of [[-6, -10.4], [-1, -16], [8, -15.5], [-9, -15.5], [-6, -4], [8, -4], [0, -9.5], [-9, -9.5], [9, -9.5]] as const) {
  d("cyl", [x, H - 0.25, z], [0.02, 0.5, 0.02], "#333", "metal");
  d("cone", [x, H - 0.55, z], [0.5, 0.3, 0.5], "#f3d9a4", "ceramic");
}

// ---------------------------------------------------------------- living room (x -14..2, z -8..0)
rug("Living room rug", -12.9, -6, -9.2, -2, col(12, 1), 2, 2);
rug("Reading rug", -2.9, -6.4, -0.3, -3.6, col(3, 2), 0);
{
  const f = frame(-13.5, -4, "px");
  cabinet(f, 2.4, 0.7, 0.6, col(2, 0), 1, "TV cabinet", { top: [col(2, 1), 0, "TV cabinet top"], mat: "wood" });
  decorF(f, "box", -0.75, 0.75, 0.62, 1.42, -0.1, -0.04, "#1b1d22", "metal");
}
sofa(frame(-8.6, -4, "nx"), 3.0, col(10, 1), "Sofa");
table(frame(-11.2, -4, "px"), 1.6, 0.9, 0.42, col(2, 2), "Coffee table");
{
  const f = frame(-12.4, -7.4, "pz");
  sofa(f, 1.1, col(1, 2), "Armchair");
}
{
  const f = frame(-8.5, -7.7, "pz");
  cabinet(f, 2.2, 0.4, 2.3, col(1, 0), 1, "Bookshelf", { split: 2, mat: "wood" });
}
{
  const f = frame(-5.4, -7.6, "pz");
  cabinet(f, 1.6, 0.6, 1.25, col(11, 0), 0, "Piano", { top: [col(11, 0), 0, "Piano top"], mat: "lacquer" });
  solidF(f, -0.4, 0.4, 0, 0.5, 0.55, 0.95, "#2a2230", "lacquer");
}
plant(-13.3, -0.75, 1.2, col(5, 1), "Monstera", "px");
plant(1.25, -7.25, 1.1, col(6, 1), "Rubber plant", "nx");
hanging("z", -3.2, -5.2, -2.8, 0.05, 1.85, col(7, 1), 1, "Folding screen", ["px", "nx"]);
panel("Living room panelling", "x", 0, -1, -9.6, -6.9, 0, 1.4, col(5, 2), 1, 0.25);
panel("Living room panelling", "x", 0, -1, -5.1, -2.4, 0, 1.4, col(5, 2), 1, 0.25);
panel("Living room panelling", "z", 2, -1, -2.3, -0.3, 0, 1.4, col(5, 2), 1);
d("cyl", [-9.6, 0.8, -1.2], [0.04, 1.6, 0.04], "#222", "metal");
d("cone", [-9.6, 1.65, -1.2], [0.5, 0.35, 0.5], "#f0d28c", "fabric");

// ---------------------------------------------------------------- kitchen (x 2..14, z -8..0)
{
  // counters along the north wall, either side of the hall door
  for (const [x0, x1, split] of [[2.9, 7.1, 2], [8.9, 12.3, 1]] as const) {
    const f = frame((x0 + x1) / 2, -7.6, "pz");
    cabinet(f, x1 - x0, 0.65, 0.9, col(7, 1), 1, "Kitchen cupboards", { split, top: undefined });
    const top = solidF(f, -(x1 - x0) / 2, (x1 - x0) / 2, 0.9, 0.95, -0.34, 0.36, css(col(2, 3), "Worktop"), "ceramic");
    face(top, "top", "Worktop", col(2, 3), 0, { split });
    panel("Kitchen tiles", "x", -8, 1, x0, x1, 0.95, 1.65, col(8, 2), 2, 0.15, split);
    decorF(f, "box", -(x1 - x0) / 2, (x1 - x0) / 2, 1.85, 2.55, -0.33, 0.02, css(col(7, 1), "Kitchen cupboards"), "paint");
  }
  d("box", [4.6, 0.97, -7.55], [0.6, 0.02, 0.5], "#2b2b2b", "metal"); // hob
  d("box", [10.6, 0.96, -7.5], [0.7, 0.03, 0.45], "#cfd6dc", "metal"); // sink
  cabinet(frame(13.1, -7.5, "pz"), 1.0, 0.8, 2.0, col(9, 3), 0, "Fridge", { mat: "ceramic" });
  const isl = frame(8, -4.3, "pz");
  const ib = solidF(isl, -1.5, 1.5, 0, 0.9, -0.5, 0.5, css(col(13, 1), "Island cupboards"), "paint");
  face(ib, "pz", "Island cupboards", col(13, 1), 1, { split: 2 });
  const it = solidF(isl, -1.6, 1.6, 0.9, 0.95, -0.55, 0.55, css(col(2, 3), "Island worktop"), "ceramic");
  face(it, "top", "Island worktop", col(2, 3), 0, { split: 2 });
  for (const x of [7, 8, 9]) {
    d("cyl", [x, 0.33, -3.45], [0.06, 0.66, 0.06], "#3a3a3a", "metal");
    d("cyl", [x, 0.68, -3.45], [0.4, 0.06, 0.4], "#c0583d", "wood");
  }
  table(frame(5, -1.8, "pz"), 2.0, 1.0, 0.76, col(2, 1), "Dining table");
  for (const [x, z] of [[4.4, -2.75], [5.6, -2.75], [4.4, -0.85], [5.6, -0.85]] as const) {
    solid([x, 0.24, z], [0.45, 0.48, 0.45], "#8b5a33", "wood");
    d("box", [x, 0.75, z + (z < -1.8 ? -0.2 : 0.2)], [0.45, 0.55, 0.05], "#8b5a33", "wood");
  }
  cabinet(frame(2.45, -7.2, "px"), 1.4, 0.7, 2.2, col(4, 1), 1, "Pantry door");
  rug("Kitchen rug", 11, -3.4, 13.6, -0.6, col(0, 2), 2);
  rug("Doormat", 9.4, -1.3, 10.6, -0.3, col(1, 1), 1);
  panel("Kitchen panelling", "z", 14, -1, -2.8, -0.3, 0, 1.4, col(7, 2), 0, 0.25);
  panel("Kitchen panelling", "z", 14, -1, -6.9, -5.2, 0, 1.4, col(7, 2), 0, 0.25);
}

// ---------------------------------------------------------------- hallway (x -14..14, z -11..-8)
railing("x", STAIRWELL[1] - 0.04, STAIRWELL[0], STAIRWELL[2]);
railing("x", STAIRWELL[3] + 0.04, STAIRWELL[0], STAIRWELL[2]);
railing("z", STAIRWELL[0] - 0.04, STAIRWELL[1], STAIRWELL[3]);
rug("Hall runner", -4.2, -10, 0, -9, col(0, 1), 1);
rug("Hall runner", 2.6, -10, 6.8, -9, col(0, 1), 1);
table(frame(-3.5, -10.7, "pz"), 2.2, 0.4, 0.85, col(2, 2), "Console table");
d("cyl", [-3.9, 1.05, -10.7], [0.22, 0.4, 0.22], "#5f8fb0", "ceramic");
{
  const f = frame(10.1, -10.65, "pz");
  cabinet(f, 1.2, 0.5, 1.8, col(10, 0), 2, "Coats", { mat: "fabric" });
  decorF(f, "cyl", -0.03, 0.03, 0, 1.95, -0.03, 0.03, "#3a2618", "wood");
}
cabinet(frame(12.1, -10.75, "pz"), 2.2, 0.35, 0.6, col(5, 0), 1, "Shoe cabinet", { top: [col(5, 0), 0, "Shoe cabinet top"] });
plant(-7.5, -8.5, 0.9, col(6, 1), "Fern", "nz");
panel("Hall panelling", "x", -8, -1, -9.9, -8.1, 0, 1.4, col(2, 1), 0);
panel("Hall panelling", "x", -8, -1, -6.9, -3.2, 0, 1.4, col(2, 1), 0);
panel("Hall panelling", "x", -8, -1, -0.8, 6.9, 0, 1.4, col(2, 1), 0, 0.15, 2);
panel("Hall panelling", "x", -8, -1, 9.1, 13.8, 0, 1.4, col(2, 1), 0);
panel("Hall panelling", "x", -11, 1, -13.8, -7.1, 0, 1.4, col(2, 1), 0, 0.15, 2);
panel("Hall panelling", "x", -11, 1, 0, 4.1, 0, 1.4, col(2, 1), 0);
panel("Hall panelling", "x", -11, 1, 5.9, 9.3, 0, 1.4, col(2, 1), 0);
for (const x of [-12.5, -9.6, 1.4, 3.4]) {
  d("box", [x, 1.95, -10.9], [0.7, 0.55, 0.04], "#3a2618", "wood");
  d("box", [x, 1.95, -10.87], [0.58, 0.43, 0.02], ["#e3b46b", "#7fb7c9", "#d77a6a", "#9bc48a"][Math.abs(Math.round(x)) % 4], "paint");
}

// ---------------------------------------------------------------- bedroom (x -14..-4, z -20..-11)
bed(frame(-9, -18.6, "pz"), 2.0, 2.4, col(14, 2), col(13, 1));
table(frame(-10.45, -19.55, "pz"), 0.55, 0.5, 0.55, col(2, 1), "Bedside table");
table(frame(-7.55, -19.55, "pz"), 0.55, 0.5, 0.55, col(2, 1), "Bedside table");
for (const x of [-10.45, -7.55]) d("cone", [x, 0.8, -19.55], [0.3, 0.3, 0.3], "#f3d9a4", "fabric");
cabinet(frame(-4.42, -17.5, "nx"), 2.4, 0.6, 2.3, col(8, 1), 0, "Wardrobe", { split: 2, mat: "wood" });
cabinet(frame(-13.55, -12.8, "px"), 1.6, 0.6, 0.85, col(1, 1), 1, "Dresser drawers", { top: [col(2, 2), 0, "Dresser top"], mat: "wood" });
d("box", [-13.82, 1.6, -12.8], [0.04, 0.9, 0.7], "#cfe3ea", "glass");
rug("Bedroom rug", -10.6, -17.2, -7.4, -15.4, col(12, 2), 0);
sofa(frame(-13.4, -18.7, "px"), 1.1, col(5, 1), "Reading chair");
hanging("z", -13.8, -17.3, -16.6, 0.15, 2.6, col(15, 2), 1, "Curtains", ["px"]);
hanging("z", -13.8, -14.4, -13.7, 0.15, 2.6, col(15, 2), 1, "Curtains", ["px"]);
panel("Bedroom panelling", "z", -4, -1, -15.9, -13.4, 0, 1.4, col(12, 1), 0);
panel("Bedroom panelling", "x", -11, -1, -13.8, -7.0, 0, 1.4, col(12, 1), 0, 0.15, 2);
d("cyl", [-5, 0.25, -12.2], [0.5, 0.5, 0.5], "#c9b28a", "fabric"); // laundry basket

// ---------------------------------------------------------------- bathroom (x -4..2, z -20..-11)
{
  const tub = cabinet(frame(-2.9, -19.35, "pz"), 2.0, 1.0, 0.6, col(9, 3), 0, "Bathtub", { mat: "ceramic" });
  void tub;
  hanging("x", -18.83, -3.9, -2.2, 0.6, 2.2, col(7, 2), 2, "Shower curtain", ["pz"]);
  d("cyl", [-2.9, 2.25, -18.83], [2.0, 0.03, 0.03], "#cfd6dc", "metal");
  solid([1.4, 0.22, -19.5], [0.42, 0.45, 0.66], "#f4f4f2", "ceramic"); // toilet
  d("box", [1.4, 0.7, -19.78], [0.42, 0.5, 0.18], "#f4f4f2", "ceramic");
  cabinet(frame(1.6, -16.5, "nx"), 1.4, 0.6, 0.85, col(0, 2), 1, "Vanity", { top: [col(9, 3), 0, "Vanity top"] });
  d("box", [1.9, 1.6, -16.5], [0.04, 0.8, 1.0], "#cfe3ea", "glass");
  cabinet(frame(1.55, -14.2, "nx"), 0.8, 0.7, 0.9, col(10, 3), 0, "Washing machine", { mat: "ceramic" });
  d("cyl", [1.18, 0.5, -14.2], [0.45, 0.03, 0.45], "#3d4a56", "glass", "x");
  hanging("z", -3.85, -15.5, -14.3, 0.45, 1.45, col(14, 2), 1, "Towels", ["px"]);
  rug("Bath mat", -3.6, -18.6, -2.2, -17.8, col(6, 3), 0);
  panel("Bathroom tiles", "z", -4, 1, -18.6, -15.7, 0, 1.4, col(9, 2), 2);
  panel("Bathroom tiles", "x", -11, -1, -3.8, -1.8, 0, 1.4, col(9, 2), 2);
  panel("Bathroom tiles", "x", -11, -1, -0.2, 1.8, 0, 1.4, col(9, 2), 2);
}

// ---------------------------------------------------------------- kids' room (x 2..14, z -20..-11)
{
  // bunk bed against the west wall
  const f = frame(2.65, -18.7, "px");
  const low = solidF(f, -1.1, 1.1, 0, 0.45, -0.55, 0.55, css(col(9, 1), "Bunk mattress"), "fabric");
  face(low, "top", "Bunk mattress", col(9, 1), 1);
  const up = solidF(f, -1.1, 1.1, 1.2, 1.45, -0.55, 0.55, css(col(15, 2), "Top bunk"), "fabric");
  face(up, "top", "Top bunk", col(15, 2), 2);
  for (const s of [-1, 1]) for (const t of [-1, 1]) decorF(f, "box", s * 1.12 - 0.04, s * 1.12 + 0.04, 0, 1.9, t * 0.57 - 0.04, t * 0.57 + 0.04, "#e8d6b0", "wood");
  decorF(f, "box", -1.12, 1.12, 1.45, 1.7, 0.53, 0.57, "#e8d6b0", "wood");
  for (let k = 0; k < 4; k++) decorF(f, "box", 0.7, 1.0, 0.3 + k * 0.32, 0.34 + k * 0.32, 0.56, 0.6, "#e8d6b0", "wood");
}
{
  const t = solid([11.2, 0.8, -14.0], [1.6, 1.6, 1.6], css(col(1, 2), "Play tent"), "fabric");
  face(t, "pz", "Play tent", col(1, 2), 1);
  face(t, "nx", "Play tent", col(1, 2), 1);
  d("roof", [11.2, 1.6, -14.0], [1.7, 0.9, 1.7], css(col(15, 2), "Play tent"), "fabric");
}
cabinet(frame(6.9, -11.4, "nz"), 1.4, 0.6, 0.6, col(3, 2), 2, "Toy chest", { top: [col(2, 2), 0, "Toy chest lid"], mat: "wood" });
table(frame(13.5, -12.6, "nx"), 1.6, 0.7, 0.75, col(4, 2), "Kids' desk");
solid([12.6, 0.25, -12.6], [0.45, 0.5, 0.45], "#6fb3a6", "paint");
cabinet(frame(8, -19.65, "pz"), 2.8, 0.35, 0.8, col(14, 1), 1, "Picture books", { top: [col(2, 2), 0, "Low bookcase top"], mat: "wood" });
rug("Puzzle mat", 6.4, -17, 10.2, -13.6, col(12, 2), 2, 2);
solid([9.6, 0.3, -12.4], [0.9, 0.6, 0.9], "#e0765a", "fabric"); // beanbag
d("sphere", [9.6, 0.32, -12.4], [1.0, 0.65, 1.0], "#e0765a", "fabric");
cabinet(frame(12.9, -19.5, "pz"), 1.2, 0.6, 1.2, col(15, 1), 1, "Dollhouse");
d("roof", [12.9, 1.2, -19.5], [1.25, 0.5, 0.65], "#b5523b", "roof");
panel("Kids' mural", "x", -11, -1, 8.0, 13.0, 0, 1.4, col(13, 2), 1, 0.15, 2);
panel("Kids' wall", "z", 14, -1, -19.5, -17, 0, 1.4, col(3, 3), 2, 0.25);
for (let k = 0; k < 6; k++) d("sphere", [5 + k * 0.35, 0.12, -17.6 + (k % 2) * 0.3], [0.22, 0.22, 0.22], ["#e85d5d", "#f2c14e", "#5da9e8", "#7bc96f"][k % 4], "ceramic");

// ================================================================ garage and drive (x -24..-14)
{
  const GH = 3.0;
  floor(-23.5, -18.5, -15.5, -6, "concrete", "#bdb6aa");
  ceiling(-23.6, -18.6, -15.4, -5.9, GH);
  d("roof", [-19.5, GH + 0.1, -12.25], [8.6, 1.4, 13.0], "#7a6f66", "roof");
  wall("x", -18.5, -23.6, -15.4, GH, 0.2, [], "#d9cbb6", "siding");
  wall("z", -23.5, -18.4, -6, GH, 0.2, [], "#d9cbb6", "siding");
  wall("z", -15.5, -18.4, -6, GH, 0.2, [door(-9.5)], "#d9cbb6", "siding");
  wall("x", -6, -23.6, -15.4, GH, 0.2, [{ c: -19.5, w: 6, y0: 0, y1: 2.6 }], "#d9cbb6", "siding");
  d("box", [-19.5, 2.75, -6.2], [6, 0.3, 0.3], "#e9e2d6", "paint"); // rolled-up door
  // the car
  const car = solid([-20.5, 0.6, -12.5], [1.9, 0.8, 4.2], css(col(0, 1), "Red car"), "lacquer");
  const cab = solid([-20.5, 1.27, -12.3], [1.7, 0.55, 2.2], css(col(0, 1), "Red car"), "lacquer");
  face(car, "px", "Red car", col(0, 1), 0, { split: 2 });
  face(car, "nx", "Red car", col(0, 1), 0);
  face(cab, "top", "Red car", col(0, 1), 0);
  const garageWheels = [[-21.45, -13.9], [-19.55, -13.9], [-21.45, -11.1], [-19.55, -11.1]] as const;
  for (const [x, z] of garageWheels) d("cyl", [x, 0.35, z], [0.7, 0.25, 0.7], "#222", "metal", "x");
  carTrim(-20.5, -12.5, "z", 1, 0.2, garageWheels);
  table(frame(-21.6, -18.0, "pz"), 2.4, 0.7, 0.9, col(2, 1), "Workbench");
  panel("Pegboard", "x", -18.5, 1, -22.8, -20.4, 1.0, 2.0, col(2, 3), 2, 0.2);
  cabinet(frame(-15.9, -15, "nx"), 2.6, 0.5, 2.0, col(3, 1), 1, "Storage boxes", { split: 2, mat: "wood" });
  for (let k = 0; k < 3; k++) d("cyl", [-22.9, 0.15 + k * 0.3, -8 + (k % 2) * 0.1], [0.3, 0.3, 0.3], ["#d9534f", "#4f8fd9", "#f0c04f"][k], "metal");
  // driveway and bins
  rug("Driveway", -22.5, -5, -16.5, 3, col(2, 2), 0, 2);
  const g = cabinet(frame(-22.95, 1.4, "px"), 0.7, 0.7, 1.1, col(6, 1), 0, "Green bin");
  const bl = cabinet(frame(-22.95, 2.3, "px"), 0.7, 0.7, 1.1, col(10, 1), 0, "Blue bin");
  void g;
  void bl;
  d("cyl", [-16, 1.6, 6], [0.1, 3.2, 0.1], "#444", "metal");
  d("box", [-16, 3.1, 5.6], [1.1, 0.75, 0.06], "#f3f3f3", "paint");
}

// ================================================================ shed yard (x 14..24)
{
  const SH = 2.6;
  floor(17.5, -17.5, 23.5, -11.5, "wood-floor", "#9c7a52");
  ceiling(17.4, -17.6, 23.6, -11.4, SH);
  d("roof", [20.5, SH + 0.1, -14.5], [6.6, 1.2, 6.6], "#4b6b4a", "roof");
  wall("x", -17.5, 17.42, 23.58, SH, 0.15, [], "#3f6b48", "planks");
  wall("x", -11.5, 17.42, 23.58, SH, 0.15, [win(20.5, 1.4, 1.0, 1.9)], "#3f6b48", "planks");
  wall("z", 17.5, -17.42, -11.58, SH, 0.15, [door(-14.5, 1.4, 2.1)], "#3f6b48", "planks");
  wall("z", 23.5, -17.42, -11.58, SH, 0.15, [], "#3f6b48", "planks");
  panel("Shed planks", "z", 17.5, -1, -17.3, -15.4, 0, 1.6, col(5, 0), 1);
  panel("Shed planks", "z", 17.5, -1, -13.6, -11.7, 0, 1.6, col(5, 0), 1);
  panel("Shed planks", "x", -11.5, 1, 17.7, 19.6, 0, 1.6, col(5, 0), 1);
  panel("Shed planks", "x", -11.5, 1, 21.4, 23.3, 0, 1.6, col(5, 0), 1);
  table(frame(20, -17.05, "pz"), 2.5, 0.6, 0.9, col(2, 1), "Potting bench", 1);
  for (let k = 0; k < 5; k++) d("cyl", [19 + k * 0.45, 1.0, -17.1], [0.2, 0.2, 0.2], "#b5653a", "ceramic");
  const sacks = solid([22.7, 0.25, -12.4], [1.2, 0.5, 1.0], css(col(3, 1), "Compost sacks"), "fabric");
  face(sacks, "top", "Compost sacks", col(3, 1), 0);
  cabinet(frame(23.1, -15, "nx"), 2.0, 0.5, 1.8, col(2, 0), 1, "Shed shelves", { mat: "wood" });
  const wood = solid([23.15, 0.65, -6.5], [1.1, 1.3, 5.0], "#8a5a34", "bark");
  face(wood, "nx", "Woodpile", col(2, 0), 2, { split: 2, furniture: false });
  for (const x of [19, 20.5]) {
    const b = solid([x, 0.5, -3.5], [1.2, 1.0, 1.2], css(col(5, 1), "Compost bin"), "planks");
    face(b, "pz", "Compost bin", col(5, 1), 1);
  }
  solid([16, 0.55, -18.6], [0.9, 1.1, 0.9], "#3f5c7a", "metal"); // water butt
  d("cyl", [16, 0.55, -18.6], [0.95, 1.1, 0.95], "#3f5c7a", "metal");
  hedge(23, -1, 23.8, 7.5, 1.6, ["nx"], "Hedge", col(6, 1), 3);
}

// ================================================================ patio (x -14..14, z 0..8)
{
  const deck = wallBox([-6, 0.05, 2.6], [16, 0.1, 4.8], "#a8794c", "deck");
  void deck;
  rug("Deck boards", -14, 0.2, 2, 5, col(2, 2), 1, 4, 0.1);
  table(frame(-9, 2.8, "pz"), 2.0, 1.0, 0.85, col(7, 3), "Garden table");
  for (const [x, z] of [[-9.6, 1.95], [-8.4, 1.95], [-9.6, 3.65], [-8.4, 3.65]] as const) solid([x, 0.33, z], [0.45, 0.46, 0.45], "#e8e4da", "paint");
  d("cyl", [-9, 1.3, 2.8], [0.06, 2.6, 0.06], "#ddd", "metal");
  d("cone", [-9, 2.5, 2.8], [3.2, 0.7, 3.2], "#e9604f", "fabric");
  for (const x of [4.9, 6.4]) {
    const l = solid([x, 0.2, 2.5], [0.8, 0.4, 2.0], css(col(1, 2), "Sun lounger"), "fabric");
    face(l, "top", "Sun lounger", col(1, 2), 1);
    d("box", [x, 0.55, 1.45], [0.8, 0.7, 0.12], css(col(1, 2), "Sun lounger"), "fabric");
  }
  cabinet(frame(0.6, 1.0, "pz"), 0.9, 0.6, 0.9, col(0, 0), 0, "Barbecue", { mat: "metal" });
  d("cyl", [0.6, 1.55, 1.0], [0.05, 1.1, 0.05], "#555", "metal");
  // washing line with three sheets: walls of cloth to hide behind
  for (const x of [8.3, 13.6]) d("cyl", [x, 1.05, 5.5], [0.08, 2.1, 0.08], "#ddd", "metal");
  d("box", [10.95, 2.0, 5.5], [5.3, 0.02, 0.02], "#eee", "metal");
  hanging("x", 5.5, 8.6, 10.1, 0.3, 1.95, col(10, 3), 0, "White sheet", ["pz", "nz"]);
  hanging("x", 5.5, 10.25, 11.75, 0.3, 1.95, col(1, 3), 1, "Striped sheet", ["pz", "nz"]);
  hanging("x", 5.5, 11.9, 13.4, 0.3, 1.95, col(13, 3), 2, "Spotty sheet", ["pz", "nz"]);
  const planter = solid([12.4, 0.3, 0.75], [2.4, 0.6, 0.7], css(col(1, 1), "Planter"), "ceramic");
  face(planter, "pz", "Planter", col(1, 1), 0);
  const herbs = solid([12.4, 0.62, 0.75], [2.3, 0.04, 0.6], css(col(5, 1), "Herbs"), "foliage");
  face(herbs, "top", "Herbs", col(5, 1), 2);
  for (let k = 0; k < 6; k++) d("sphere", [11.5 + k * 0.36, 0.78, 0.75], [0.3, 0.3, 0.3], "#5c9a44", "foliage");
  sofa(frame(7.5, 0.65, "pz"), 1.8, col(7, 1), "Garden bench", false);
}

// ================================================================ lawn and play (x -24..-6, z 8..24)
{
  rug("Lawn", -21.5, 13, -17.5, 17, col(5, 1), 0);
  rug("Lawn", -14, 9, -10, 13, col(5, 1), 0);
  rug("Lawn", -11, 14.5, -7, 18.5, col(5, 1), 0);
  const tr = solid([-16.5, 0.4, 20], [3.2, 0.8, 3.2], "#2f3a66", "paint");
  void tr;
  addPatch("Trampoline", [-16.5, 0.8 + E, 20], X, Y, 1.4, 1.4, col(11, 0), 0, true);
  const sb = solid([-10.75, 0.15, 20.75], [2.5, 0.3, 2.5], css(col(2, 1), "Sandbox boards"), "wood");
  face(sb, "pz", "Sandbox boards", col(2, 1), 1);
  face(sb, "top", "Sand", col(3, 3), 2);
  // playhouse
  floor(-22.5, 9, -19.5, 12, "wood-floor", "#b08860");
  wall("x", 9, -22.55, -19.45, 2.0, 0.1, [], css(col(15, 2), "Playhouse wall"), "planks");
  wall("z", -22.5, 9.05, 11.95, 2.0, 0.1, [], css(col(15, 2), "Playhouse wall"), "planks");
  wall("z", -19.5, 9.05, 11.95, 2.0, 0.1, [win(10.5, 1.0, 0.8, 1.5)], css(col(15, 2), "Playhouse wall"), "planks");
  wall("x", 12, -22.55, -19.45, 2.0, 0.1, [door(-21, 0.9, 1.5)], css(col(15, 2), "Playhouse wall"), "planks");
  ceiling(-22.6, 8.9, -19.4, 12.1, 2.0);
  d("roof", [-21, 2.1, 10.5], [3.4, 1.2, 3.4], "#e4a33b", "roof");
  panel("Playhouse wall", "z", -19.5, 1, 9.1, 9.9, 0, 1.6, col(15, 2), 1, 0.1);
  panel("Playhouse wall", "z", -19.5, 1, 11.1, 11.9, 0, 1.6, col(15, 2), 1, 0.1);
  rug("Playhouse floor", -22.4, 9.1, -19.6, 11.9, col(2, 2), 0);
  hedge(-23.8, 13, -23, 23, 1.6, ["px"], "Hedge", col(6, 1), 3);
  const tulips = solid([-16, 0.15, 23.2], [8, 0.3, 0.8], css(col(15, 1), "Tulips"), "soil");
  face(tulips, "top", "Tulips", col(15, 1), 2, { split: 2, furniture: false });
  for (let k = 0; k < 18; k++) d("sphere", [-19.7 + k * 0.43, 0.45, 23.2 + ((k % 3) - 1) * 0.2], [0.16, 0.2, 0.16], ["#e8486b", "#f2c14e", "#e86b3a"][k % 3], "ceramic");
  // swing and goal (looks only)
  for (const x of [-13, -10.5]) for (const z of [9.2, 10.8]) d("cyl", [x, 1.2, z], [0.08, 2.4, 0.08], "#c0583d", "metal");
  d("box", [-11.75, 2.4, 10], [2.7, 0.1, 0.1], "#c0583d", "metal");
  d("box", [-11.75, 0.5, 10], [0.6, 0.06, 0.3], "#3a2618", "wood");
  for (const x of [-21, -18]) d("cyl", [x, 0.75, 8.5], [0.08, 1.5, 0.08], "#f3f3f3", "metal");
  d("box", [-19.5, 1.5, 8.5], [3, 0.08, 0.08], "#f3f3f3", "metal");
}

// ================================================================ pond and orchard (x -6..8, z 8..24)
{
  const pond = solid([0, 0.12, 15.5], [6, 0.24, 5], "#7d8a8f", "stone");
  void pond;
  addPatch("Lily pond", [-1.5, 0.24 + E, 15.5], X, Y, 1.45, 2.3, col(8, 1), 2, false);
  addPatch("Lily pond", [1.5, 0.24 + E, 15.5], X, Y, 1.45, 2.3, col(8, 1), 2, false);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    d("sphere", [Math.cos(a) * 3.1, 0.2, 15.5 + Math.sin(a) * 2.6], [0.6, 0.35, 0.5], "#9aa3a6", "stone");
  }
  tree(-4.5, 10.5, 1.6, "pz");
  tree(5.5, 10.5, 1.7, "pz", "#f2c14e");
  tree(-4, 21.5, 1.5, "nz");
  tree(6, 21.5, 1.6, "nz", "#f2c14e");
  sofa(frame(0, 20.4, "nz"), 1.8, col(2, 1), "Park bench", false);
  for (const x of [-1.5, 1.5]) {
    const r = solid([x, 0.5, 9.6], [1.2, 1.0, 1.2], css(col(0, 1), "Rose bush"), "foliage");
    face(r, "pz", "Rose bush", col(0, 1), 2, { furniture: false });
    for (let k = 0; k < 6; k++) d("sphere", [x - 0.4 + (k % 3) * 0.4, 1.05, 9.3 + Math.floor(k / 3) * 0.6], [0.18, 0.16, 0.18], "#e8486b", "ceramic");
  }
  hedge(4, 15.5, 7.5, 16.3, 1.5, ["pz", "nz"], "Box hedge", col(5, 0));
  hedge(-5.6, 13.5, -4.8, 17.5, 1.5, ["px", "nx"], "Box hedge", col(5, 0));
  rug("Garden path", -0.6, 8.4, 0.6, 12.4, col(3, 1), 0);
  d("cyl", [3.5, 0.45, 19.5], [0.25, 0.9, 0.25], "#c9c1b3", "stone");
  d("cyl", [3.5, 0.95, 19.5], [0.8, 0.12, 0.8], "#c9c1b3", "stone");
}

// ================================================================ vegetable garden and greenhouse (x 8..24, z 8..24)
{
  for (const [x, z] of [[10.5, 11], [14.5, 11], [10.5, 14.5], [14.5, 14.5]] as const) {
    const bed = solid([x, 0.25, z], [3.0, 0.5, 1.2], css(col(2, 1), "Bed boards"), "wood");
    face(bed, "top", "Vegetable bed", col(2, 0), 2, { furniture: false });
    face(bed, "pz", "Bed boards", col(2, 1), 1);
    for (let k = 0; k < 5; k++) d("sphere", [x - 1.1 + k * 0.55, 0.62, z + ((k % 2) - 0.5) * 0.4], [0.32, 0.26, 0.32], "#6fae4f", "foliage");
  }
  // greenhouse
  floor(16, 16, 22, 22, "concrete", "#a9a294");
  wall("x", 16, 15.97, 22.03, 2.6, 0.06, [], "#d8eef5", "glass");
  wall("x", 22, 15.97, 22.03, 2.6, 0.06, [], "#d8eef5", "glass");
  wall("z", 16, 16.03, 21.97, 2.6, 0.06, [door(19, 1.4, 2.2)], "#d8eef5", "glass");
  wall("z", 22, 16.03, 21.97, 2.6, 0.06, [], "#d8eef5", "glass");
  d("roof", [19, 2.6, 19], [6.2, 1.2, 6.2], "#d8eef5", "glass");
  for (const z of [16.6, 21.4]) {
    const t = solid([19.6, 0.85, z], [4.4, 0.06, 0.8], css(col(2, 2), "Seedling table"), "wood");
    face(t, "top", "Seedling table", col(2, 2), 0);
    for (let k = 0; k < 6; k++) d("cyl", [17.9 + k * 0.68, 1.0, z], [0.22, 0.2, 0.22], "#b5653a", "ceramic");
  }
  const tom = solid([21.3, 0.8, 19], [0.7, 1.6, 2.4], css(col(5, 1), "Tomato plants"), "foliage");
  face(tom, "nx", "Tomato plants", col(5, 1), 2);
  for (let k = 0; k < 8; k++) d("sphere", [20.9, 0.5 + (k % 4) * 0.3, 18.1 + Math.floor(k / 2) * 0.5], [0.14, 0.14, 0.14], "#e04a3a", "ceramic");
  rug("Greenhouse gravel", 16.6, 17.3, 20.6, 20.7, col(3, 1), 2);
  rug("Pumpkin patch", 9.5, 19.5, 13.5, 22.5, col(1, 2), 2);
  for (let k = 0; k < 5; k++) d("sphere", [10.2 + k * 0.7, 0.2, 20.2 + (k % 2) * 1.3], [0.5, 0.36, 0.5], "#e8892f", "ceramic");
  hedge(16, 23, 23.8, 23.8, 1.4, ["nz"], "Hedge", col(6, 1), 2);
  d("cyl", [18, 0.9, 11], [0.08, 1.8, 0.08], "#6e4a2e", "wood");
  d("box", [18, 1.4, 11], [1.2, 0.08, 0.08], "#6e4a2e", "wood");
  d("sphere", [18, 1.95, 11], [0.35, 0.35, 0.35], "#e8d6a0", "fabric");
  d("cone", [18, 2.25, 11], [0.6, 0.3, 0.6], "#c9a24a", "fabric");
  d("box", [18, 1.3, 11], [0.5, 0.6, 0.3], "#5f7fb0", "fabric");
}

// ================================================================ basement (under the west of the house, floor at -3)
const BY = -3; // basement floor
const BH = 2.9; // up to the underside of the house floor
{
  floor(-14, -20, 2, -8, "concrete", "#a9a49a", BY);
  // outer walls and the rooms south of the corridor under the hall
  room(-14, -20, 2, -8, BH, BY, "#c9c3b8", "concrete", {}, 0.2);
  wall("x", -11, -13.9, 1.9, BH, 0.15, [door(-11, 1.4), door(-5.5, 1.4), door(-0.5, 1.2)], "#c9c3b8", "concrete", 0, BY);
  wall("z", -8, -19.9, -11.08, BH, 0.15, [], "#c9c3b8", "concrete", 0, BY);
  wall("z", -3, -19.9, -11.08, BH, 0.15, [], "#8a5a3c", "planks", 0, BY);
  stairs(STAIRWELL[0], STAIRWELL[1], STAIRWELL[2], STAIRWELL[3], "nx", 0, BY);
  for (const x of [-12, -6, 0]) {
    d("cyl", [x, BY + BH - 0.2, -9.5], [0.02, 0.4, 0.02], "#333", "metal");
    d("sphere", [x, BY + BH - 0.45, -9.5], [0.22, 0.26, 0.22], "#ffe9b0", "ceramic");
  }
  // corridor: pipes along the ceiling, a chest freezer and boxes
  d("cyl", [-6, BY + BH - 0.15, -8.25], [0.14, 15.6, 0.14], "#8d9aa3", "metal", "x");
  d("cyl", [-6, BY + BH - 0.35, -8.25], [0.1, 15.6, 0.1], "#b46a42", "metal", "x");
  atY(BY, () => {
    cabinet(frame(-4.6, -8.45, "nz"), 1.6, 0.7, 0.9, col(9, 3), 0, "Chest freezer", { top: [col(9, 3), 0, "Freezer lid"], mat: "ceramic" });
    panel("Basement wall", "x", -11, 1, -7.6, -6.3, 0, 1.4, col(3, 1), 0, 0.15);
    panel("Basement wall", "x", -11, 1, -4.7, -1.2, 0, 1.4, col(3, 1), 0, 0.15);
  });
  // boiler room and laundry (x -14..-8)
  {
    const b = solid([-13.2, BY + 1.1, -18.8], [1.3, 2.2, 1.3], css(col(0, 1), "Boiler"), "metal");
    face(b, "px", "Boiler", col(0, 1), 0);
    face(b, "pz", "Boiler", col(0, 1), 0);
    d("cyl", [-13.2, BY + 2.5, -18.8], [0.3, 0.8, 0.3], "#7d8890", "metal");
    const tank = solid([-10.9, BY + 0.9, -19.3], [1.6, 1.8, 0.9], css(col(9, 1), "Water tank"), "metal");
    face(tank, "pz", "Water tank", col(9, 1), 1);
    const dr = solid([-9, BY + 0.45, -19.4], [0.9, 0.9, 0.8], css(col(10, 3), "Tumble dryer"), "ceramic");
    face(dr, "pz", "Tumble dryer", col(10, 3), 0);
    d("cyl", [-9, BY + 0.5, -18.98], [0.5, 0.03, 0.5], "#3d4a56", "glass", "z");
    const shelf = solid([-13.6, BY + 1.0, -13.6], [0.6, 2.0, 2.6], css(col(2, 1), "Tool rack"), "wood");
    face(shelf, "px", "Tool rack", col(2, 1), 1, { split: 2 });
    atY(BY, () => hanging("x", -15.2, -12.6, -9.4, 0.6, 1.9, col(12, 3), 1, "Drying sheets", ["pz", "nz"]));
    d("box", [-11, BY + 1.95, -15.2], [3.4, 0.02, 0.02], "#ddd", "metal");
    rug("Boiler room floor", -12.6, -17.6, -9.6, -16.2, col(3, 2), 2, 1, BY);
  }
  // storage room (x -8..-3): boxes stacked high, an old sofa, a bike
  {
    atY(BY, () => cabinet(frame(-5.5, -19.55, "pz"), 4.6, 0.7, 2.4, col(2, 2), 1, "Storage shelves", { split: 2, mat: "wood" }));
    for (const [x, z, w, h] of [[-7.3, -14, 1.1, 1.0], [-7.3, -15.3, 1.1, 1.6], [-6.1, -12, 1.2, 0.8], [-4.1, -12.2, 1.3, 1.3]] as const) {
      const bx = solid([x, BY + h / 2, z], [w, h, w], css(col(3, 2), "Cardboard boxes"), "paint");
      face(bx, x < -6 ? "px" : "nz", "Cardboard boxes", col(3, 2), 0);
      face(bx, "top", "Cardboard boxes", col(3, 2), 0);
    }
    atY(BY, () => sofa(frame(-4.6, -16.6, "nx"), 2.0, col(13, 0), "Old sofa"));
    d("cyl", [-6.4, BY + 0.35, -17.6], [0.7, 0.06, 0.7], "#222", "metal", "z");
    d("cyl", [-5.4, BY + 0.35, -17.6], [0.7, 0.06, 0.7], "#222", "metal", "z");
    d("box", [-5.9, BY + 0.6, -17.6], [1.0, 0.06, 0.06], "#2f7fd0", "metal");
  }
  // wine cellar (x -3..2): racks of bottles, barrels, a tasting table
  {
    for (const z of [-19.6, -17.4, -15.2]) {
      const r = solid([1.6, BY + 1.1, z + 0.9], [0.6, 2.2, 1.8], css(col(1, 0), "Wine rack"), "wood");
      face(r, "nx", "Wine rack", col(1, 0), 1);
      for (let k = 0; k < 6; k++) d("cyl", [1.25, BY + 0.35 + k * 0.32, z + 0.9], [0.1, 0.5, 0.1], "#2f4a2a", "glass", "x");
    }
    for (const [x, z] of [[-2.3, -19.2], [-1.1, -19.2], [-2.3, -12.2]] as const) {
      const br = solid([x, BY + 0.55, z], [1.0, 1.1, 1.0], css(col(2, 0), "Barrel"), "wood");
      face(br, "top", "Barrel", col(2, 0), 1);
      face(br, z < -15 ? "pz" : "nz", "Barrel", col(2, 0), 1);
      d("cyl", [x, BY + 0.55, z], [1.1, 1.0, 1.1], css(col(2, 0), "Barrel"), "wood");
    }
    atY(BY, () => table(frame(-0.9, -15.4, "px"), 1.6, 0.9, 0.8, col(2, 1), "Tasting table"));
    rug("Cellar flagstones", -2.6, -17.6, 0.6, -16.4, col(2, 1), 0, 1, BY);
  }
}

// ================================================================ the neighbours' bungalow (x 27..41, z -18..-6)
{
  const NH = 3.2;
  floor(27, -18, 35, -6, "wood-floor", "#c49a6c");
  floor(35, -18, 41, -6, "concrete", "#cfc8bb");
  ceiling(26.87, -18.13, 41.13, -5.87, NH);
  d("roof", [34, NH + 0.1, -12], [14.8, 2.2, 12.8], "#5d6b7a", "roof");
  outerWall("x", -6, 26.87, 41.13, NH, -1, [win(29), door(31.5, 1.4), win(37, 2), door(39.5, 1.2)]);
  outerWall("x", -18, 26.87, 41.13, NH, 1, [win(30, 2.4, 1.2), win(38, 2.4, 1.2)]);
  outerWall("z", 27, -17.87, -6.13, NH, 1, [win(-12, 2)]);
  outerWall("z", 41, -17.87, -6.13, NH, -1, [win(-12, 2)]);
  wall("z", 35, -17.87, -6.13, NH, 0.15, [door(-9, 1.4)]);
  // lounge
  sofa(frame(31, -16.9, "pz"), 3.0, col(14, 1), "Velvet sofa");
  table(frame(31, -15.1, "pz"), 1.4, 0.8, 0.42, col(11, 2), "Glass table");
  cabinet(frame(27.45, -12, "px"), 1.8, 0.6, 1.2, col(0, 0), 0, "Fireplace", { top: [col(3, 3), 0, "Mantelpiece"], mat: "stone" });
  cabinet(frame(34.6, -15.2, "nx"), 2.0, 0.45, 2.3, col(4, 1), 1, "Record shelf", { split: 2, mat: "wood" });
  rug("Shaggy rug", 29, -14, 33, -11, col(13, 2), 2, 2);
  sofa(frame(33.6, -8.2, "nx"), 1.1, col(8, 1), "Wing chair");
  plant(27.8, -17.2, 1.1, col(6, 1), "Palm", "pz");
  panel("Lounge wallpaper", "x", -6, -1, 27.2, 27.75, 0, 1.4, col(13, 1), 2, 0.25);
  panel("Lounge wallpaper", "x", -18, 1, 32.7, 34.8, 0, 1.4, col(13, 1), 2, 0.25);
  // studio: easels, a long table, paint everywhere
  table(frame(38, -15.8, "pz"), 3.2, 1.2, 0.9, col(3, 2), "Work table", 1);
  for (const [x, z, c] of [[36.4, -9.8, col(9, 2)], [39.4, -10.6, col(1, 2)]] as const) {
    hanging("x", z, x - 0.7, x + 0.7, 0.9, 2.3, c, 0, "Canvas", ["pz", "nz"]);
    d("box", [x, 1.2, z - 0.15], [0.08, 2.4, 0.08], "#6e4a2e", "wood");
  }
  cabinet(frame(40.6, -14.4, "nx"), 2.4, 0.5, 1.8, col(2, 2), 1, "Paint shelves", { mat: "wood" });
  for (let k = 0; k < 8; k++) d("cyl", [40.45, 1.0 + (k % 2) * 0.6, -15.4 + Math.floor(k / 2) * 0.6], [0.22, 0.25, 0.22], ["#e85d5d", "#f2c14e", "#5da9e8", "#7bc96f"][k % 4], "metal");
  rug("Drop cloth", 35.6, -13.4, 39.4, -11.4, col(3, 3), 2, 2);
  solid([36.4, 0.5, -16.9], [0.9, 1.0, 0.9], "#e9e4da", "stone");
  d("sphere", [36.4, 1.35, -16.9], [0.6, 0.8, 0.5], "#f1ede4", "stone");
}

// ================================================================ the neighbours' garden and pool (x 24..43, z -6..24)
{
  // pool: sunk 1.6 into the ground, drained, with a ladder you can climb out on
  const PY = -1.6;
  floor(29, 2, 37, 14, "tile-floor", "#7fc4d6", PY);
  wallBox([33, PY / 2, 1.9], [8.2, -PY, 0.2], "#cfe6ec", "tile-floor");
  wallBox([33, PY / 2, 14.1], [8.2, -PY, 0.2], "#cfe6ec", "tile-floor");
  wallBox([28.9, PY / 2, 8], [0.2, -PY, 12], "#cfe6ec", "tile-floor");
  wallBox([37.1, PY / 2, 8], [0.2, -PY, 12], "#cfe6ec", "tile-floor");
  panel("Pool tiles", "x", 1.9, 1, 29.2, 36.8, PY, 0, col(9, 2), 2, 0.2, 2);
  panel("Pool tiles", "z", 37.1, -1, 2.2, 13.8, PY, 0, col(9, 2), 2, 0.2, 2);
  // the pool's tiles sit below ground level but are no underground area, so these mats are where you hide: wall to wall
  rug("Pool floor", 29, 2, 33, 14, col(9, 1), 2, 2, PY);
  rug("Pool floor", 33, 2, 37, 14, col(9, 1), 2, 2, PY);
  for (const x of [35.6, 36.1]) d("cyl", [x, PY / 2 + 0.4, 2.15], [0.06, -PY + 0.8, 0.06], "#cfd6dc", "metal");
  for (let k = 0; k < 4; k++) d("box", [35.85, PY + 0.35 + k * 0.4, 2.15], [0.5, 0.04, 0.04], "#cfd6dc", "metal");
  // deck round the pool
  rug("Pool deck", 27.5, 0.2, 38.5, 1.7, col(2, 2), 1, 3);
  for (const x of [30, 32.4]) {
    const l = solid([x, 0.2, 16.2], [0.8, 0.4, 2.0], css(col(8, 2), "Pool lounger"), "fabric");
    face(l, "top", "Pool lounger", col(8, 2), 1);
    d("box", [x, 0.55, 15.15], [0.8, 0.7, 0.12], css(col(8, 2), "Pool lounger"), "fabric");
  }
  d("cyl", [34.8, 1.3, 16.4], [0.06, 2.6, 0.06], "#ddd", "metal");
  d("cone", [34.8, 2.5, 16.4], [3.0, 0.7, 3.0], "#3fa7c9", "fabric");
  // changing hut with a striped curtain
  floor(39, 3, 42.5, 7, "wood-floor", "#b08860");
  wall("x", 3, 38.95, 42.55, 2.4, 0.1, [], "#e9e4da", "planks");
  wall("x", 7, 38.95, 42.55, 2.4, 0.1, [], "#e9e4da", "planks");
  wall("z", 42.5, 3.05, 6.95, 2.4, 0.1, [], "#e9e4da", "planks");
  ceiling(38.9, 2.9, 42.6, 7.1, 2.4);
  d("roof", [40.75, 2.5, 5], [4.0, 1.0, 4.4], "#3fa7c9", "roof");
  hanging("z", 39.05, 3.1, 5.0, 0.2, 2.2, col(1, 3), 1, "Hut curtain", ["nx"]);
  rug("Hut floor", 39.4, 3.4, 42.1, 6.6, col(2, 2), 0);
  // tree house: a platform on posts, reached by climbing
  for (const [x, z] of [[38.6, 18.6], [41.6, 18.6], [38.6, 21.6], [41.6, 21.6]] as const) d("box", [x, 1.3, z], [0.2, 2.6, 0.2], "#6e4a2e", "wood");
  const plat = solid([40.1, 2.65, 20.1], [3.4, 0.1, 3.4], "#8a5a34", "planks");
  face(plat, "top", "Tree house floor", col(2, 1), 1);
  const tw = solid([40.1, 3.25, 21.75], [3.4, 1.1, 0.1], css(col(5, 1), "Tree house wall"), "planks");
  face(tw, "nz", "Tree house wall", col(5, 1), 1);
  d("roof", [40.1, 3.8, 20.1], [3.6, 1.2, 3.6], "#c0583d", "roof");
  solid([38.3, 1.35, 19.4], [0.1, 2.7, 0.6], "#8a5a34", "wood"); // ladder: climb it
  for (let k = 0; k < 8; k++) d("box", [38.22, 0.3 + k * 0.3, 19.4], [0.06, 0.05, 0.6], "#6e4a2e", "wood");
  tree(26.6, 21.4, 1.6, "nz");
  tree(36.2, 21.6, 1.4, "nz", "#f2c14e");
  // hammock between two trees
  tree(26.5, 9.5, 1.3, "px");
  hanging("z", 26.5, 11.2, 13.8, 0.6, 1.0, col(4, 2), 1, "Hammock", ["px", "nx"]);
  d("box", [26.5, 1.1, 12.5], [0.02, 0.02, 2.8], "#c9b27a", "fabric");
  hedge(24.4, -5.6, 25.2, 8, 1.6, ["px"], "Laurel hedge", col(6, 0), 3);
  hedge(42.2, 8.5, 43, 17, 1.6, ["nx"], "Laurel hedge", col(6, 0), 2);
  rug("Lawn", 37.5, 9.5, 41.5, 13.5, col(5, 1), 0);
  rug("Lawn", 28, 18, 32, 22, col(5, 1), 0);
  for (let k = 0; k < 4; k++) d("sphere", [30 + k * 2.2, 0.35, -2.4], [0.35, 0.6, 0.35], "#d9534f", "ceramic"); // gnomes
  const sh = solid([41.6, 0.9, -3.2], [2.2, 1.8, 2.4], css(col(4, 0), "Bike shed"), "planks");
  face(sh, "nx", "Bike shed", col(4, 0), 1);
  d("roof", [41.6, 1.8, -3.2], [2.4, 0.6, 2.6], "#5d6b7a", "roof");
}

// ================================================================ the street (z 24..36): pavements, road, underpass
const ROAD: Rect = [-24, 27, 43, 33];
const FLIGHT_N: Rect = [2, 25.2, 7, 26.6];
const FLIGHT_S: Rect = [2, 33.4, 7, 34.8];
const UY = -2.6; // underpass floor
{
  // underpass: a corridor under the road and a small hall with a kiosk
  const tunnel: Rect = [7, 25.2, 10, 34.8];
  const hall: Rect = [10, 27.5, 17, 32.5];
  for (const [x0, z0, x1, z1] of [FLIGHT_N, FLIGHT_S, tunnel, hall]) floor(x0, z0, x1, z1, "tile-floor", "#d8d2c4", UY);
  stairs(...FLIGHT_N, "px", 0, UY, "#bdb7ab", "stone");
  stairs(...FLIGHT_S, "px", 0, UY, "#bdb7ab", "stone");
  const T = "#e3dccd";
  const UH = -UY - 0.12;
  // walls round the outline (flights, tunnel and hall)
  wall("x", 25.1, 1.9, 10.1, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("x", 34.9, 1.9, 10.1, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("x", 26.7, 1.9, 7, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("x", 33.3, 1.9, 7, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("z", 1.9, 25.1, 26.7, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("z", 1.9, 33.3, 34.9, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("z", 6.9, 26.7, 33.3, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("z", 10.1, 25.1, 27.4, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("z", 10.1, 32.6, 34.9, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("x", 27.4, 10, 17.1, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("x", 32.6, 10, 17.1, UH, 0.2, [], T, "tile-floor", 0, UY);
  wall("z", 17.1, 27.4, 32.6, UH, 0.2, [], T, "tile-floor", 0, UY);
  for (const [x0, z0, x1, z1] of [FLIGHT_N, FLIGHT_S]) {
    railing("x", z0 - 0.04, x0 + 0.3, x1);
    railing("x", z1 + 0.04, x0 + 0.3, x1);
    railing("z", x1 + 0.04, z0, z1);
  }
  panel("Underpass tiles", "z", 6.9, 1, 27.6, 32.4, 0, 1.6, col(10, 2), 2, 0.2, 2);
  panel("Underpass tiles", "z", 10.1, -1, 25.4, 27.2, 0, 1.6, col(10, 2), 2, 0.2);
  panel("Underpass tiles", "z", 10.1, -1, 32.8, 34.6, 0, 1.6, col(10, 2), 2, 0.2);
  panel("Gig posters", "x", 27.4, 1, 10.6, 13.4, 0.3, 1.9, col(1, 2), 1, 0.2);
  panel("Gig posters", "x", 32.6, -1, 14.8, 16.8, 0.3, 1.9, col(13, 2), 1, 0.2);
  for (const p of patches.slice(-6)) p.center[1] += UY;
  atY(UY, () => {
    cabinet(frame(16.5, 30, "nx"), 2.2, 0.9, 1.4, col(4, 2), 1, "Kiosk counter", { top: [col(4, 3), 0, "Kiosk counter top"] });
    cabinet(frame(14, 32.1, "nz"), 1.0, 0.7, 1.9, col(0, 1), 0, "Vending machine", { mat: "lacquer" });
    cabinet(frame(12.6, 32.1, "nz"), 1.0, 0.7, 1.9, col(10, 1), 0, "Vending machine", { mat: "lacquer" });
    sofa(frame(13, 28.05, "pz"), 2.4, col(7, 0), "Underpass bench", false);
    rug("Busker's mat", 10.6, 28.9, 12, 31.4, col(15, 1), 1);
  });
  for (const z of [26, 30, 34]) d("box", [8.5, -0.25, z], [1.2, 0.06, 0.25], "#fff6d8", "ceramic");
  for (const x of [11.5, 15]) d("box", [x, -0.25, 30], [1.2, 0.06, 0.25], "#fff6d8", "ceramic");
}
{
  // pavements and road (the road and the pavement above the underpass are its ceiling)
  ground([-24, 24.2, 43, 27], [FLIGHT_N], "concrete", "#c9c3b6");
  ground(ROAD, [], "asphalt", "#55585e");
  ground([-24, 33, 43, 35.8], [FLIGHT_S], "concrete", "#c9c3b6");
  for (let x = -22; x < 43; x += 4) d("box", [x, 0.005, 30], [2, 0.01, 0.15], "#f2f0e8", "paint"); // centre line
  for (const x of [-10.5, 21]) for (let k = 0; k < 6; k++) addPatch("Zebra crossing", [x, E * 2, 27.5 + k + 0.5], X, Y, 1.4, 0.42, col(k % 2 ? 10 : 0, k % 2 ? 0 : 3), 1, false);
  // parked cars along the kerbs
  const car = (cx: number, cz: number, paint: Coarse, name: string) => {
    const body = solid([cx, 0.6, cz], [4.2, 0.8, 1.9], css(paint, name), "lacquer");
    const cab = solid([cx - 0.2, 1.27, cz], [2.2, 0.55, 1.7], css(paint, name), "lacquer");
    face(body, cz < 30 ? "pz" : "nz", name, paint, 0, { split: 2 });
    face(body, cz < 30 ? "nz" : "pz", name, paint, 0);
    face(cab, "top", name, paint, 0);
    const wheels = ([[-1.4, -0.95], [1.4, -0.95], [-1.4, 0.95], [1.4, 0.95]] as const).map(([dx, dz]) => [cx + dx, cz + dz] as const);
    for (const [x, z] of wheels) d("cyl", [x, 0.35, z], [0.7, 0.25, 0.7], "#222", "metal", "z");
    carTrim(cx, cz, "x", cz < 30 ? 1 : -1, -0.2, wheels);
  };
  car(-17, 28, col(3, 1), "Yellow car");
  car(13.5, 28, col(10, 1), "Blue car");
  car(31, 32, col(6, 2), "Green car");
  // delivery van
  const van = solid([-1.5, 1.1, 32], [5, 2.2, 2.1], css(col(10, 3), "Delivery van"), "lacquer");
  face(van, "pz", "Delivery van", col(10, 3), 0, { split: 2 });
  face(van, "nz", "Delivery van", col(10, 3), 0, { split: 2 });
  for (const [dx, dz] of [[-1.7, -1.05], [1.7, -1.05], [-1.7, 1.05], [1.7, 1.05]] as const) {
    d("cyl", [-1.5 + dx, 0.38, 32 + dz], [0.76, 0.25, 0.76], "#222", "metal", "z");
    d("cyl", [-1.5 + dx, 0.38, 32 + dz], [0.38, 0.27, 0.38], "#c9cdd2", "metal", "z");
  }
  d("box", [-4.02, 1.55, 32], [0.06, 0.75, 1.8], "#9fc3d6", "glass"); // windscreen (the van faces -x)
  for (const e of [1, -1]) {
    d("box", [-1.5 + e * 2.56, 0.42, 32], [0.12, 0.24, 2.15], "#3a3d42", "metal");
    for (const w of [-0.75, 0.75]) d("box", [-1.5 + e * 2.53, 0.8, 32 + w], [0.06, 0.18, 0.34], e < 0 ? "#fff4c8" : "#d63a3a", "ceramic");
  }
  // bus stop on the far pavement
  {
    solid([-9, 1.2, 35.6], [5, 2.4, 0.06], "#cfe6ef", "glass");
    d("box", [-9, 2.45, 34.6], [5.2, 0.1, 2.2], "#3c4148", "metal");
    for (const x of [-11.5, -6.5]) d("box", [x, 1.2, 35.55], [0.1, 2.4, 0.1], "#3c4148", "metal");
    sofa(frame(-9.5, 35.1, "nz"), 2.6, col(13, 1), "Bus stop bench", false);
    const ad = solid([-6.2, 1.2, 34.6], [0.15, 1.8, 1.2], css(col(1, 2), "Bus stop poster"), "lacquer");
    face(ad, "px", "Bus stop poster", col(1, 2), 1);
    face(ad, "nx", "Bus stop poster", col(1, 2), 1);
    d("cyl", [-12.6, 1.4, 34.4], [0.08, 2.8, 0.08], "#3c4148", "metal");
    d("box", [-12.6, 2.6, 34.4], [0.7, 0.5, 0.06], "#2f6fd0", "paint");
  }
  // things on the pavements
  const pb = solid([-3.5, 0.65, 25.4], [0.55, 1.3, 0.55], css(col(0, 1), "Post box"), "metal");
  face(pb, "pz", "Post box", col(0, 1), 0);
  d("cyl", [-3.5, 1.38, 25.4], [0.58, 0.2, 0.58], css(col(0, 1), "Post box"), "metal");
  const booth = solid([20, 1.25, 34.9], [1.1, 2.5, 1.1], css(col(0, 1), "Phone box"), "lacquer");
  face(booth, "nz", "Phone box", col(0, 1), 1);
  face(booth, "px", "Phone box", col(0, 1), 1);
  for (const x of [-20, -6, 8, 22, 36]) {
    d("cyl", [x, 1.9, 24.6], [0.1, 3.8, 0.1], "#3c4148", "metal");
    d("sphere", [x, 3.85, 24.6], [0.45, 0.3, 0.45], "#fff1c4", "ceramic");
  }
  for (const x of [-15, 27]) {
    const bin = solid([x, 0.5, 35.3], [0.6, 1.0, 0.6], css(col(5, 0), "Litter bin"), "metal");
    face(bin, "nz", "Litter bin", col(5, 0), 0);
  }
  for (let k = 0; k < 4; k++) d("cone", [24.5 + k * 0.9, 0.3, 27.4], [0.35, 0.6, 0.35], "#f28c28", "ceramic");
  rug("Drain cover", 38, 27.3, 39.2, 28.1, col(10, 0), 1);
  const bikes = solid([33, 0.45, 25.2], [3, 0.9, 0.5], "#3c4148", "metal");
  void bikes;
  for (let k = 0; k < 4; k++) d("cyl", [31.8 + k * 0.8, 0.45, 25.2], [0.8, 0.05, 0.8], "#222", "metal", "x");
}

// ================================================================ the park (z 36..43): playground, woods and camp
{
  ground([-24, 35.8, 43, 43.2], [], "grass", "#6f9e4a");
  // playground (x -24..6)
  const slide = solid([-21.5, 1.0, 40.5], [1.2, 2.0, 1.2], css(col(0, 2), "Slide tower"), "paint");
  face(slide, "px", "Slide tower", col(0, 2), 0);
  face(slide, "top", "Slide platform", col(3, 2), 1);
  {
    // the chute runs from the platform's edge down to the ground, with rails; a ladder climbs the back
    const tilt = -Math.atan2(1.85, 3.0);
    const len = Math.hypot(1.85, 3.0);
    dt("box", [-21.5, 1.07, 38.4], [0.7, 0.05, len], [tilt, 0, 0], "#f2c14e", "lacquer");
    for (const x of [-0.37, 0.37]) dt("box", [-21.5 + x, 1.17, 38.4], [0.06, 0.2, len], [tilt, 0, 0], "#e0a92e", "lacquer");
    for (const x of [-21.8, -21.2]) d("cyl", [x, 1.2, 41.25], [0.07, 2.4, 0.07], "#c0583d", "metal");
    for (let y = 0.3; y < 2.2; y += 0.35) d("cyl", [-21.5, y, 41.25], [0.05, 0.6, 0.05], "#c0583d", "metal", "x");
  }
  const frameP = solid([-14, 1.1, 39.8], [3, 0.08, 2], "#5da9e8", "metal");
  face(frameP, "top", "Climbing frame", col(10, 2), 1);
  for (const [x, z] of [[-15.4, 38.9], [-12.6, 38.9], [-15.4, 40.7], [-12.6, 40.7]] as const) d("cyl", [x, 0.55, z], [0.1, 1.1, 0.1], "#5da9e8", "metal");
  for (const y of [0.4, 0.75]) {
    for (const z of [38.9, 40.7]) d("cyl", [-14, y, z], [0.06, 2.8, 0.06], "#f2c14e", "metal", "x");
    for (const x of [-15.4, -12.6]) d("cyl", [x, y, 39.8], [0.06, 1.8, 0.06], "#f2c14e", "metal", "z");
  }
  const see = solid([-8.5, 0.35, 40], [3.6, 0.12, 0.5], css(col(3, 1), "Seesaw"), "wood");
  face(see, "top", "Seesaw", col(3, 1), 0);
  d("box", [-8.5, 0.15, 40], [0.3, 0.3, 0.3], "#3c4148", "metal");
  for (const x of [-10.05, -6.95]) {
    d("cyl", [x, 0.56, 40], [0.05, 0.3, 0.05], "#3c4148", "metal");
    d("cyl", [x, 0.7, 40], [0.05, 0.36, 0.05], "#3c4148", "metal", "z");
  }
  rug("Safety mat", -19.5, 37, -16.5, 42, col(1, 1), 0, 2);
  const roundabout = solid([-3.5, 0.15, 39.8], [2.4, 0.3, 2.4], css(col(13, 2), "Roundabout"), "paint");
  face(roundabout, "top", "Roundabout", col(13, 2), 2);
  d("cyl", [-3.5, 0.62, 39.8], [0.1, 0.64, 0.1], "#3c4148", "metal");
  for (const ax of ["x", "z"] as const) d("cyl", [-3.5, 0.92, 39.8], [0.05, 1.7, 0.05], "#f2c14e", "metal", ax);
  const sandpit = solid([2.5, 0.15, 40.2], [3, 0.3, 3], css(col(2, 1), "Sandpit boards"), "wood");
  face(sandpit, "top", "Sand", col(3, 3), 2);
  face(sandpit, "nz", "Sandpit boards", col(2, 1), 1);
  d("cyl", [3.6, 0.42, 41.3], [0.26, 0.24, 0.26], "#e85d5d", "ceramic"); // bucket
  dt("box", [3.25, 0.34, 41.4], [0.06, 0.04, 0.42], [0, 0.6, 0], "#5da9e8", "ceramic"); // spade
  // woods and campsite (x 6..33)
  for (const [x, z] of [[8, 38], [11.5, 41.5], [15, 37.6], [19.5, 41.6], [25, 38.2], [29.5, 41.4], [31.5, 37.4]] as const) tree(x, z, 1.5, z < 40 ? "nz" : "pz");
  const tent = solid([18, 0.8, 39.4], [3, 1.6, 2.4], css(col(4, 1), "Tent"), "fabric");
  face(tent, "nz", "Tent", col(4, 1), 1);
  face(tent, "px", "Tent", col(4, 1), 1);
  d("roof", [18, 1.6, 39.4], [3.1, 1.0, 2.5], css(col(4, 1), "Tent"), "fabric");
  const tent2 = solid([24, 0.7, 41], [2.4, 1.4, 2.0], css(col(8, 1), "Tent"), "fabric");
  face(tent2, "nz", "Tent", col(8, 1), 1);
  d("roof", [24, 1.4, 41], [2.5, 0.8, 2.1], css(col(8, 1), "Tent"), "fabric");
  for (const [x, z, l] of [[12, 38.6, 2.6], [21.2, 37.4, 2.2]] as const) {
    const lg = solid([x, 0.3, z], [l, 0.6, 0.6], "#7a5233", "bark");
    face(lg, "top", "Log", col(2, 0), 1, { furniture: false });
    face(lg, "nz", "Log", col(2, 0), 1, { furniture: false });
  }
  d("cyl", [21, 0.1, 39.6], [1.0, 0.2, 1.0], "#7d8a8f", "stone");
  d("cone", [21, 0.4, 39.6], [0.6, 0.5, 0.6], "#f28c28", "ceramic");
  rug("Leaf litter", 9, 39, 13, 41, col(3, 1), 2, 1);
  rug("Leaf litter", 26, 39, 30, 41, col(3, 1), 2, 1);
  hedge(-24, 42.6, 33, 43.2, 1.4, ["nz"], "Park hedge", col(6, 1), 4);
  // corner shop (x 33..43, z 36..43)
  floor(33.2, 36.2, 42.8, 42.8, "tile-floor", "#e4ddd0");
  ceiling(33.1, 36.1, 42.9, 42.9, 3.0);
  d("roof", [38, 3.1, 39.5], [10.2, 1.4, 7.2], "#8a3f33", "roof");
  room(33.2, 36.2, 42.8, 42.8, 3.0, 0, "#f0e2c8", "siding", { n: [door(35.4, 1.6, 2.4), win(39.5, 4, 0.8, 2.4)] }, 0.2);
  d("box", [38, 2.9, 35.7], [9.6, 0.5, 1.0], "#2f9e6a", "fabric"); // awning
  cabinet(frame(42.4, 39.5, "nx"), 4.4, 0.6, 2.0, col(5, 2), 1, "Grocery shelves", { split: 2 });
  cabinet(frame(38.6, 42.4, "nz"), 3.0, 0.6, 2.0, col(1, 2), 1, "Snack shelves", { split: 2 });
  cabinet(frame(34.2, 40.5, "px"), 2.4, 0.7, 2.0, col(9, 3), 0, "Drinks fridge", { mat: "lacquer" });
  cabinet(frame(38, 38.2, "nz"), 2.4, 0.8, 1.0, col(7, 1), 0, "Shop counter", { top: [col(2, 3), 0, "Counter top"] });
  for (const [x, z] of [[36.2, 40.6], [36.9, 41.3]] as const) {
    const cr = solid([x, 0.3, z], [0.7, 0.6, 0.7], css(col(3, 1), "Fruit crates"), "wood");
    face(cr, "top", "Fruit crates", col(3, 1), 2);
  }
  rug("Shop mat", 34.6, 36.6, 36.2, 37.4, col(6, 1), 1);
}

// ================================================================ small things lying about
// Looks only: nothing here blocks you, catches a ball or changes where you can hide. You hide by standing on the floor
// (or rug, or top) underneath; these just make the rooms feel lived in and give a seeker more to look past.
{
  const PAL = ["#e85d5d", "#f2c14e", "#5da9e8", "#7bc96f", "#b07cc6", "#f08a4b", "#3f7f8c", "#d9d2c3"];
  const pick = (i: number) => PAL[((Math.round(i) % PAL.length) + PAL.length) % PAL.length];
  /** Offsets turned about y the same way three.js turns a mesh, so parts placed with `at` line up with dt(..., turn). */
  const place = (x: number, z: number, turn: number) => (dx: number, y: number, dz: number): V3 => [
    x + dx * Math.cos(turn) + dz * Math.sin(turn),
    y,
    z - dx * Math.sin(turn) + dz * Math.cos(turn),
  ];
  const books = (x: number, y: number, z: number, n: number, seed = 0) => {
    let h = y;
    for (let k = 0; k < n; k++) {
      const t = 0.05 + (k % 2) * 0.025;
      dt("box", [x, h + t / 2, z], [0.34 - (k % 3) * 0.04, t, 0.25], [0, ((k * 7 + seed) % 5 - 2) * 0.12, 0], pick(k * 3 + seed), "paint");
      h += t;
    }
  };
  const mug = (x: number, y: number, z: number, c: string) => {
    d("cyl", [x, y + 0.06, z], [0.1, 0.12, 0.1], c, "ceramic");
    d("box", [x + 0.065, y + 0.06, z], [0.03, 0.07, 0.02], c, "ceramic");
  };
  const vase = (x: number, y: number, z: number, c: string, flowers: string[] = []) => {
    d("cyl", [x, y + 0.14, z], [0.16, 0.28, 0.16], c, "ceramic");
    flowers.forEach((f, k) => {
      const a = (k / flowers.length) * Math.PI * 2;
      d("cyl", [x + Math.cos(a) * 0.04, y + 0.38, z + Math.sin(a) * 0.04], [0.015, 0.22, 0.015], "#4f8a3c", "foliage");
      d("sphere", [x + Math.cos(a) * 0.07, y + 0.5 + (k % 2) * 0.05, z + Math.sin(a) * 0.07], [0.1, 0.08, 0.1], f, "fabric");
    });
  };
  const potted = (x: number, z: number, s = 1, y = 0, leaves = "#5c9a44", pot = "#b5653a") => {
    d("cyl", [x, y + 0.15 * s, z], [0.3 * s, 0.3 * s, 0.3 * s], pot, "ceramic");
    d("sphere", [x, y + 0.42 * s, z], [0.46 * s, 0.4 * s, 0.46 * s], leaves, "foliage");
  };
  const crate = (x: number, y: number, z: number, s = 0.55, turn = 0, fill?: string) => {
    dt("box", [x, y + s * 0.35, z], [s, s * 0.7, s * 0.75], [0, turn, 0], "#b68a55", "wood");
    const at = place(x, z, turn);
    for (const t of [-1, 1]) dt("box", at(0, y + s * 0.35, t * s * 0.38), [s + 0.02, s * 0.12, 0.02], [0, turn, 0], "#8b6438", "wood");
    if (fill) for (let k = 0; k < 4; k++) d("sphere", at((k % 2 - 0.5) * s * 0.45, y + s * 0.72, (Math.floor(k / 2) - 0.5) * s * 0.35), [s * 0.32, s * 0.28, s * 0.32], fill, "ceramic");
  };
  const ball = (x: number, y: number, z: number, r: number, c: string) => d("sphere", [x, y + r, z], [r * 2, r * 2, r * 2], c, "lacquer");
  const gnome = (x: number, z: number, hat: string, coat: string) => {
    d("cyl", [x, 0.18, z], [0.3, 0.36, 0.3], coat, "ceramic");
    d("sphere", [x, 0.44, z], [0.22, 0.22, 0.22], "#f1c7a5", "ceramic");
    d("sphere", [x, 0.37, z + 0.07], [0.2, 0.18, 0.12], "#f4f4f2", "ceramic");
    d("cone", [x, 0.66, z], [0.24, 0.32, 0.24], hat, "ceramic");
  };
  const tin = (x: number, y: number, z: number, c: string) => {
    d("cyl", [x, y + 0.13, z], [0.24, 0.26, 0.24], "#b8bfc4", "metal");
    d("cyl", [x, y + 0.13, z], [0.245, 0.14, 0.245], c, "paint");
  };
  const tyre = (x: number, y: number, z: number) => {
    d("cyl", [x, y + 0.11, z], [0.66, 0.22, 0.66], "#26282b", "metal");
    d("cyl", [x, y + 0.115, z], [0.34, 0.225, 0.34], "#8d949a", "metal");
  };
  const lantern = (x: number, y: number, z: number) => {
    d("box", [x, y + 0.18, z], [0.2, 0.3, 0.2], "#2b2b2b", "metal");
    d("sphere", [x, y + 0.18, z], [0.15, 0.22, 0.15], "#ffe2a0", "glass");
    d("cone", [x, y + 0.38, z], [0.26, 0.12, 0.26], "#2b2b2b", "metal");
  };
  const cushion = (x: number, y: number, z: number, c: string, s = 0.5) => d("sphere", [x, y + 0.07, z], [s, 0.16, s], c, "fabric");
  const bottle = (x: number, y: number, z: number, c: string) => {
    d("cyl", [x, y + 0.12, z], [0.08, 0.24, 0.08], c, "glass");
    d("cyl", [x, y + 0.29, z], [0.03, 0.1, 0.03], c, "glass");
  };
  const shoes = (x: number, z: number, c: string, turn = 0) => {
    const at = place(x, z, turn);
    for (const s of [-1, 1]) dt("box", at(s * 0.08, 0.04, 0), [0.11, 0.08, 0.28], [0, turn, 0], c, "fabric");
  };
  const duck = (x: number, y: number, z: number, s: number, c: string, turn = 0) => {
    const at = place(x, z, turn);
    d("sphere", [x, y + 0.1 * s, z], [0.3 * s, 0.2 * s, 0.22 * s], c, "lacquer");
    d("sphere", at(0.11 * s, y + 0.24 * s, 0), [0.14 * s, 0.14 * s, 0.14 * s], c, "lacquer");
    dt("box", at(0.2 * s, y + 0.23 * s, 0), [0.08 * s, 0.03 * s, 0.06 * s], [0, turn, 0], "#f08a2b", "lacquer");
  };
  const teddy = (x: number, y: number, z: number, c = "#b9875a") => {
    d("sphere", [x, y + 0.16, z], [0.3, 0.32, 0.26], c, "fabric");
    d("sphere", [x, y + 0.42, z], [0.24, 0.22, 0.22], c, "fabric");
    for (const s of [-1, 1]) {
      d("sphere", [x + s * 0.09, y + 0.53, z], [0.08, 0.08, 0.05], c, "fabric");
      d("sphere", [x + s * 0.12, y + 0.05, z + 0.08], [0.1, 0.1, 0.14], c, "fabric");
    }
    d("sphere", [x, y + 0.39, z + 0.1], [0.09, 0.07, 0.06], "#e8cfa8", "fabric");
  };
  const blocks = (x: number, y: number, z: number, n: number, seed = 0) => {
    for (let k = 0; k < n; k++) dt("box", [x + ((k * 5 + seed) % 3 - 1) * 0.03, y + 0.07 + k * 0.14, z], [0.14, 0.14, 0.14], [0, (k + seed) * 0.4, 0], pick(k + seed), "paint");
  };
  const wateringCan = (x: number, y: number, z: number, c: string, turn = 0) => {
    const at = place(x, z, turn);
    d("cyl", [x, y + 0.14, z], [0.24, 0.28, 0.24], c, "metal");
    dt("cyl", at(0.2, y + 0.22, 0), [0.04, 0.3, 0.04], [0, turn, -0.9], c, "metal");
    dt("box", at(-0.02, y + 0.32, 0), [0.22, 0.03, 0.03], [0, turn, 0], c, "metal");
  };
  const wheelbarrow = (x: number, z: number, turn: number) => {
    const at = place(x, z, turn);
    dt("box", at(0, 0.42, 0), [0.6, 0.28, 0.9], [0.12, turn, 0], "#3f7f8c", "metal");
    d("cyl", at(0, 0.18, 0.55), [0.36, 0.08, 0.36], "#26282b", "metal", turn === 0 ? "x" : "z");
    for (const s of [-1, 1]) dt("cyl", at(s * 0.22, 0.38, -0.65), [0.04, 0.5, 0.04], [Math.PI / 2 - 0.3, turn, 0], "#6e4a2e", "wood");
  };
  const leaning = (x: number, z: number, len: number, lean: V3, c: string, head?: [string, V3]) => {
    dt("cyl", [x, len / 2 * Math.cos(Math.hypot(lean[0], lean[2])), z], [0.05, len, 0.05], lean, c, "wood");
    if (head) dt("box", [x, 0.1, z], head[1], lean, head[0], "metal");
  };
  const cone = (x: number, z: number) => {
    d("box", [x, 0.02, z], [0.4, 0.04, 0.4], "#e2571f", "paint");
    d("cone", [x, 0.32, z], [0.3, 0.6, 0.3], "#f07a2a", "paint");
    d("cyl", [x, 0.32, z], [0.2, 0.08, 0.2], "#f4f4f2", "paint");
  };

  // living room
  books(-11.35, 0.42, -4.35, 3, 1);
  mug(-11.0, 0.42, -3.55, "#5da9e8");
  vase(-11.25, 0.42, -4.75, "#e9e4da", ["#e8486b", "#f2c14e", "#f4f4f2"]);
  vase(-5.9, 1.25, -7.6, "#3f7f8c", ["#f4f4f2", "#b07cc6"]);
  books(-5.0, 1.25, -7.6, 4, 4);
  d("cyl", [-13.5, 0.82, -5.0], [0.22, 0.44, 0.22], "#2b2b2b", "metal"); // speaker
  for (const [x, z, k] of [[-1.7, -4.9, 0], [-1.05, -5.4, 2], [-2.2, -4.2, 4]] as const) cushion(x, 0.006, z, pick(k), 0.55);
  books(-0.6, 0.006, -6.1, 5, 2);
  d("cyl", [-6.4, 0.06, -1.0], [1.1, 0.12, 1.1], "#7a5a8c", "fabric"); // dog bed
  d("cyl", [-6.4, 0.08, -1.0], [0.8, 0.12, 0.8], "#d8c9b0", "fabric");
  ball(-5.8, 0.006, -1.7, 0.1, "#e85d5d");
  d("cyl", [-3.6, 0.2, -1.0], [0.5, 0.4, 0.5], "#c9b28a", "fabric"); // toy basket
  ball(-3.6, 0.36, -1.0, 0.1, "#f2c14e");
  blocks(-3.5, 0.4, -0.95, 1, 3);
  dt("sphere", [-3.75, 0.36, -7.62], [0.5, 0.62, 0.14], [0.22, 0, 0], "#a8642d", "lacquer"); // guitar leaning on the wall
  dt("box", [-3.75, 1.02, -7.78], [0.07, 0.8, 0.04], [0.22, 0, 0], "#3a2618", "wood");
  // kitchen
  d("cyl", [3.6, 1.06, -7.55], [0.2, 0.22, 0.2], "#cfd6dc", "metal"); // kettle
  d("box", [6.4, 1.04, -7.6], [0.34, 0.18, 0.2], "#e85d5d", "lacquer"); // toaster
  for (let k = 0; k < 4; k++) d("cyl", [9.3 + k * 0.22, 1.05, -7.7], [0.14, 0.2 - (k % 2) * 0.05, 0.14], ["#f4f4f2", "#e3b46b", "#7fb7c9", "#f4f4f2"][k], "glass");
  d("box", [11.8, 1.08, -7.7], [0.16, 0.26, 0.12], "#3a2618", "wood"); // knife block
  d("cyl", [8.6, 1.0, -4.3], [0.55, 0.1, 0.55], "#f4f4f2", "ceramic"); // fruit bowl on the island
  for (let k = 0; k < 5; k++) d("sphere", [8.5 + (k % 3) * 0.12, 1.08 + Math.floor(k / 3) * 0.08, -4.35 + (k % 2) * 0.12], [0.14, 0.14, 0.14], ["#e85d5d", "#f2c14e", "#7bc96f"][k % 3], "ceramic");
  books(7.2, 0.95, -4.1, 2, 6);
  for (const x of [4.4, 5.6]) for (const z of [-2.15, -1.45]) d("cyl", [x, 0.77, z], [0.32, 0.02, 0.32], "#f4f4f2", "ceramic"); // plates
  vase(5.0, 0.76, -1.8, "#f2c14e", ["#e8486b", "#f08a4b", "#e8486b"]);
  d("cyl", [13.55, 0.35, -4.2], [0.45, 0.7, 0.45], "#8d949a", "metal"); // bin
  d("cyl", [13.55, 0.71, -4.2], [0.47, 0.04, 0.47], "#5f676e", "metal");
  for (const [x, c] of [[2.6, "#e85d5d"], [2.95, "#5da9e8"]] as const) d("cyl", [x, 0.04, -0.45], [0.26, 0.08, 0.26], c, "ceramic"); // pet bowls
  // hallway
  d("cyl", [-3.0, 0.88, -10.65], [0.24, 0.06, 0.24], "#3f7f8c", "ceramic"); // key bowl
  books(-2.6, 0.85, -10.7, 2, 3);
  d("cyl", [8.8, 0.3, -10.55], [0.32, 0.6, 0.32], "#5f676e", "metal"); // umbrella stand
  dt("cyl", [8.75, 0.62, -10.5], [0.05, 1.0, 0.05], [0.12, 0, 0.1], "#2f6db5", "fabric");
  dt("cyl", [8.86, 0.6, -10.6], [0.05, 0.95, 0.05], [-0.1, 0, -0.12], "#e85d5d", "fabric");
  shoes(11.3, -10.05, "#3a2618", 0.2);
  shoes(12.2, -9.95, "#e85d5d", -0.3);
  shoes(13.1, -10.1, "#5da9e8", 0.1);
  potted(12.8, -10.75, 0.7, 0.6, "#7bc96f", "#f4f4f2");
  dt("box", [0.9, 0.26, -10.65], [0.45, 0.52, 0.25], [0, 0.3, 0], "#3f7f8c", "fabric"); // school bag
  // bedroom
  d("box", [-7.45, 0.6, -19.5], [0.16, 0.12, 0.08], "#e85d5d", "lacquer"); // alarm clock
  books(-10.55, 0.55, -19.5, 2, 5);
  for (const s of [-1, 1]) dt("box", [-8.4 + s * 0.11, 0.04, -16.95], [0.12, 0.08, 0.26], [0, s * 0.2, 0], "#f2b5c4", "fabric"); // slippers
  d("box", [-13.55, 0.92, -12.45], [0.3, 0.14, 0.22], "#7a4a6c", "wood"); // jewellery box
  bottle(-13.55, 0.85, -13.1, "#f2c1d0");
  bottle(-13.5, 0.85, -13.3, "#bfe3ea");
  books(-12.5, 0.006, -19.55, 6, 1);
  teddy(-9.6, 0.6, -18.9);
  // bathroom
  duck(-2.0, 0.6, -18.92, 0.8, "#f2c14e", 0.4);
  d("cyl", [1.75, 0.92, -16.15], [0.1, 0.14, 0.1], "#7fb7c9", "glass"); // tooth mugs
  for (const s of [-1, 1]) dt("cyl", [1.75 + s * 0.02, 1.02, -16.15], [0.015, 0.16, 0.015], [0, 0, s * 0.2], s < 0 ? "#e85d5d" : "#5da9e8", "lacquer");
  d("box", [1.75, 0.88, -16.85], [0.12, 0.05, 0.08], "#f2c1d0", "ceramic"); // soap
  for (let k = 0; k < 3; k++) d("box", [1.5, 0.95 + k * 0.08, -14.2], [0.5, 0.08, 0.36], ["#f4f4f2", "#7fb7c9", "#f2c14e"][k], "fabric"); // folded towels
  d("cyl", [-0.6, 0.15, -11.55], [0.28, 0.3, 0.28], "#cfd6dc", "metal"); // little bin
  d("box", [0.3, 0.03, -17.3], [0.35, 0.05, 0.35], "#f4f4f2", "ceramic"); // scales
  // kids' room
  blocks(7.4, 0.012, -15.4, 4, 0);
  blocks(7.9, 0.012, -15.0, 2, 5);
  blocks(8.6, 0.012, -15.9, 3, 2);
  teddy(9.6, 0.62, -12.45, "#d49a6a");
  teddy(2.75, 1.45, -19.4, "#8fb3d9");
  ball(4.0, 0, -12.6, 0.28, "#e85d5d");
  for (const [x, z] of [[4.6, -16.0], [5.4, -15.2]] as const) {
    d("box", [x, 0.1, z], [0.4, 0.12, 0.22], "#5da9e8", "lacquer"); // toy cars
    for (const s of [-1, 1]) d("cyl", [x + s * 0.13, 0.05, z], [0.1, 0.24, 0.1], "#26282b", "metal", "z");
  }
  for (let k = 0; k < 4; k++) d("cyl", [13.3 + (k % 2) * 0.05, 0.84, -12.3 + k * 0.04], [0.02, 0.16, 0.02], pick(k), "lacquer"); // crayons
  d("box", [13.55, 0.76, -12.85], [0.42, 0.01, 0.3], "#f4f4f2", "paint");
  d("box", [7.0, 0.95, -19.65], [0.2, 0.3, 0.16], "#8d949a", "metal"); // robot
  d("box", [7.0, 1.17, -19.65], [0.16, 0.14, 0.14], "#8d949a", "metal");
  d("sphere", [7.0, 1.26, -19.6], [0.04, 0.04, 0.04], "#e85d5d", "lacquer");
  books(8.6, 0.8, -19.65, 3, 7);
  // garage
  d("box", [-21.0, 1.0, -18.0], [0.6, 0.2, 0.3], "#d9534f", "metal"); // toolbox
  d("box", [-21.0, 1.13, -18.0], [0.3, 0.04, 0.05], "#2b2b2b", "metal");
  d("box", [-22.4, 0.98, -17.9], [0.2, 0.16, 0.3], "#5f676e", "metal"); // vice
  for (let k = 0; k < 3; k++) tyre(-16.4, k * 0.22, -7.0);
  tyre(-17.2, 0, -7.0);
  d("box", [-16.6, 0.3, -10.2], [0.55, 0.35, 0.75], "#2f9e6a", "metal"); // lawn mower
  dt("cyl", [-16.6, 0.65, -9.7], [0.04, 0.8, 0.04], [-0.7, 0, 0], "#2b2b2b", "metal");
  for (const s of [-1, 1]) for (const t of [-1, 1]) d("cyl", [-16.6 + s * 0.3, 0.1, -10.2 + t * 0.28], [0.2, 0.06, 0.2], "#26282b", "metal", "x");
  for (const [x, c] of [[-22.9, "#7bc96f"], [-22.6, "#b07cc6"]] as const) tin(x, 0, -9.0, c);
  dt("box", [-23.3, 1.3, -11.5], [0.06, 2.6, 0.5], [0, 0, 0.18], "#b8bfc4", "metal"); // ladder on the wall
  // shed and yard
  wateringCan(18.2, 0.01, -12.2, "#2f9e6a", 0.5);
  leaning(17.75, -16.6, 1.6, [0.0, 0, -0.2], "#8b6438", ["#5f676e", [0.3, 0.06, 0.04]]); // rake
  leaning(17.75, -16.0, 1.3, [0.0, 0, -0.15], "#8b6438", ["#8d949a", [0.2, 0.25, 0.03]]); // spade
  for (let k = 0; k < 3; k++) d("cyl", [22.7 + (k % 2) * 0.1, 0.5 + k * 0.08, -12.4], [0.3, 0.08, 0.3], "#b5653a", "ceramic"); // pots on the sacks
  wheelbarrow(16.6, -8.0, 0.3);
  d("cyl", [21.0, 0.2, -9.0], [0.7, 0.4, 0.7], "#7a5233", "bark"); // chopping block
  dt("box", [21.05, 0.52, -9.0], [0.04, 0.36, 0.04], [0, 0, 0.3], "#8b6438", "wood");
  dt("box", [20.98, 0.42, -9.0], [0.1, 0.12, 0.03], [0, 0, 0.3], "#8d949a", "metal");
  // patio
  for (const [x, z] of [[-9.4, 2.55], [-8.6, 3.05]] as const) d("cyl", [x, 0.92, z], [0.1, 0.14, 0.1], "#cfe6ef", "glass");
  d("cyl", [-9.0, 0.95, 2.6], [0.16, 0.2, 0.16], "#f2c14e", "glass"); // jug of juice
  for (const [x, z] of [[-1.8, 4.7], [-1.2, 4.6], [-12.6, 0.55]] as const) lantern(x, 0.1, z);
  potted(-13.4, 4.7, 1.1, 0.1, "#4f8a3c");
  potted(2.6, 0.7, 0.9, 0, "#7bc96f", "#c9b8a3");
  potted(3.3, 0.7, 0.7, 0, "#e8486b", "#c9b8a3");
  d("cyl", [8.0, 0.18, 6.7], [0.7, 0.36, 0.5], "#c9b28a", "fabric"); // washing basket
  d("cyl", [13.5, 0.35, 3.0], [0.6, 0.12, 0.6], "#2f9e6a", "metal", "x"); // hose reel
  d("box", [13.5, 0.2, 3.0], [0.2, 0.4, 0.5], "#5f676e", "metal");
  // lawn
  ball(-14.2, 0, 15.6, 0.22, "#f4f4f2");
  for (const [z, hat, coat] of [[14.2, "#e85d5d", "#2f6db5"], [17.5, "#e85d5d", "#2f9e6a"], [20.8, "#2f6db5", "#e85d5d"]] as const) gnome(-22.6, z, hat, coat);
  wheelbarrow(-8.2, 21.6, -0.5);
  d("cyl", [-19.5, 0.1, 15.0], [2.2, 0.2, 2.2], "#5da9e8", "lacquer"); // paddling pool
  d("cyl", [-19.5, 0.11, 15.0], [1.9, 0.2, 1.9], "#bfe3ea", "glass");
  duck(-19.3, 0.2, 14.7, 0.9, "#f2c14e", 1.2);
  d("cyl", [-10.4, 0.42, 21.2], [0.26, 0.24, 0.26], "#5da9e8", "ceramic"); // bucket in the sandbox
  d("cone", [-11.1, 0.42, 20.4], [0.5, 0.28, 0.5], "#e3c98f", "paint"); // sandcastle
  d("box", [-11.1, 0.6, 20.4], [0.12, 0.14, 0.12], "#e3c98f", "paint");
  // pond
  for (const [x, z, s] of [[0.8, 14.8, 1], [-1.3, 16.4, 0.8], [-0.2, 17.2, 0.6]] as const) duck(x, 0.24, z, s, s < 0.7 ? "#f2c14e" : "#f4f4f2", x);
  for (const [x, z] of [[1.9, 16.6], [-2.2, 14.4], [2.3, 14.2], [-0.8, 13.9]] as const) d("cyl", [x, 0.25, z], [0.55, 0.01, 0.55], "#4f8a3c", "foliage"); // lily pads
  gnome(-2.8, 12.6, "#e85d5d", "#3f7f8c");
  dt("cyl", [-2.6, 0.6, 13.0], [0.02, 1.0, 0.02], [0.7, 0, 0], "#6e4a2e", "wood"); // his fishing rod
  // vegetable garden
  crate(9.0, 0, 17.4, 0.6, 0.2, "#e85d5d");
  crate(9.8, 0, 17.6, 0.6, -0.1, "#f08a4b");
  crate(9.4, 0.42, 17.5, 0.6, 0.05);
  wateringCan(12.9, 0, 12.75, "#5da9e8", -0.4);
  leaning(16.2, 14.5, 1.3, [0.15, 0, 0], "#8b6438", ["#8d949a", [0.2, 0.25, 0.03]]); // fork in the bed edge
  for (let k = 0; k < 3; k++) dt("box", [22.8, 0.2 + k * 0.38, 13 + (k % 2) * 0.1], [0.8, 0.36, 0.55], [0, k * 0.15, 0], "#c9b28a", "fabric"); // sacks
  // basement
  {
    tin(-7.6, BY, -18.9, "#e85d5d");
    tin(-7.3, BY, -18.95, "#5da9e8");
    tin(-7.45, BY + 0.26, -18.9, "#f2c14e");
    d("cyl", [-12.6, BY + 0.18, -11.7], [0.4, 0.36, 0.4], "#f2c14e", "lacquer"); // mop bucket
    dt("cyl", [-12.55, BY + 0.75, -11.68], [0.04, 1.2, 0.04], [0.1, 0, -0.15], "#8b6438", "wood");
    d("cyl", [-9.3, BY + 0.22, -12.0], [0.55, 0.44, 0.45], "#c9b28a", "fabric"); // laundry basket
    for (let k = 0; k < 3; k++) bottle(-1.25 + k * 0.2, BY + 0.8, -15.3 + (k % 2) * 0.15, "#2f4a2a");
    for (const z of [-15.75, -15.0]) d("cyl", [-0.6, BY + 0.86, z], [0.08, 0.12, 0.08], "#e9e4da", "glass");
    crate(-2.3, BY, -13.6, 0.6, 0.15, "#2f4a2a");
    crate(-2.4, BY + 0.42, -13.65, 0.6, -0.1);
    crate(-7.0, BY, -9.7, 0.7, 0.3);
    crate(-6.2, BY, -9.6, 0.6, -0.2);
  }
  // the neighbours
  vase(31.2, 0.42, -15.1, "#bfe3ea", ["#e8486b", "#f4f4f2", "#e8486b", "#b07cc6"]);
  books(30.4, 0.42, -15.0, 3, 2);
  for (let k = 0; k < 5; k++) tin(37.0 + k * 0.42, 0.9, -15.9 + (k % 2) * 0.25, pick(k + 2));
  for (const [x, z] of [[38.8, -15.5], [39.2, -15.6]] as const) d("cyl", [x, 1.02, z], [0.12, 0.24, 0.12], "#cfd6dc", "glass"); // brush jars
  ball(34.5, -1.6, 10.2, 0.32, "#f2c14e"); // beach ball left in the drained pool
  d("cyl", [31.0, -1.55, 6.0], [1.0, 0.18, 1.0], "#e85d5d", "lacquer"); // rubber ring
  d("cyl", [31.0, -1.54, 6.0], [0.5, 0.19, 0.5], "#7fc4d6", "tile-floor");
  for (const x of [29.2, 33.2]) d("box", [x, 0.42, 16.2], [0.6, 0.04, 1.2], "#f2c14e", "fabric"); // towels on the loungers
  // street and park
  for (const [x, z] of [[6.5, 27.2], [7.4, 27.2], [8.3, 27.2]] as const) cone(x, z);
  for (const [x, z] of [[-16.2, 37.4], [26.6, 37.0]] as const) d("cyl", [x, 0.05, z], [0.9, 0.1, 0.9], "#c9b28a", "fabric"); // picnic blankets
  crate(37.6, 0, 41.8, 0.6, 0.1, "#7bc96f");
  crate(38.4, 0, 41.85, 0.6, -0.15, "#e85d5d");
  ball(-6.0, 0, 38.4, 0.22, "#5da9e8");
}

// ================================================================ ground, fences and the edge of the map
// grass, with holes for the house (its floors cover it), the pool and nothing else
ground([-24.5, -20.5, 43.5, 24.2], [[-14, -20, 14, 0], [29, 2, 37, 14]], "grass", "#6f9e4a");
const FENCE = "#c79b6a";
// our garden: front fence with a gate onto the pavement, the side fence with a gate to the neighbours
for (const [a0, a1] of [[-24, -1.6], [1.6, 24]] as const) wallBox([(a0 + a1) / 2, 0.75, 24.05], [a1 - a0, 1.5, 0.1], FENCE, "planks");
wallBox([-24.05, 0.75, 2], [0.1, 1.5, 44.2], FENCE, "planks");
for (const [a0, a1] of [[-20.1, 11], [13.4, 24.1]] as const) wallBox([24.05, 0.75, (a0 + a1) / 2], [0.1, 1.5, a1 - a0], FENCE, "planks");
wallBox([-19, 0.75, -20.05], [10.1, 1.5, 0.1], FENCE, "planks");
wallBox([19, 0.75, -20.05], [10.1, 1.5, 0.1], FENCE, "planks");
// the neighbours: low wall onto the pavement with a gate, fence along the back and the side
for (const [a0, a1] of [[24.1, 29.6], [32.4, 43]] as const) wallBox([(a0 + a1) / 2, 0.45, 24.05], [a1 - a0, 0.9, 0.2], "#c9b8a3", "stone");
wallBox([33.5, 0.75, -20.05], [19, 1.5, 0.1], FENCE, "planks");
wallBox([43.05, 0.75, 2], [0.1, 1.5, 44.2], FENCE, "planks");
for (let x = -14; x <= 14; x += 4) d("box", [x, 0.03, 6.2], [1.0, 0.06, 0.7], "#c9c1b3", "stone"); // stepping stones

// ================================================================ areas, backdrops, order

const ZONES: Zone[] = [
  { name: "Living room", rects: [[-14, -8, 2, 0]] },
  { name: "Kitchen", rects: [[2, -8, 14, 0]] },
  { name: "Hallway", rects: [[-14, -11, 14, -8]] },
  { name: "Bedroom", rects: [[-14, -20, -4, -11]] },
  { name: "Bathroom", rects: [[-4, -20, 2, -11]] },
  { name: "Kids' room", rects: [[2, -20, 14, -11]] },
  { name: "Garage & drive", rects: [[-24, -20, -14, 8]] },
  { name: "Shed & woodpile", rects: [[14, -20, 24, 8]] },
  { name: "Patio", rects: [[-14, 0, 14, 8]] },
  { name: "Lawn & playhouse", rects: [[-24, 8, -6, 24]] },
  { name: "Pond & orchard", rects: [[-6, 8, 8, 24]] },
  { name: "Veg garden", rects: [[8, 8, 24, 24]] },
  { name: "Neighbours' house", rects: [[24, -20, 43, -6]] },
  { name: "Pool garden", rects: [[24, -6, 43, 24]] },
  { name: "Street west", rects: [[-24, 24, 10, 35.8]] },
  { name: "Street east", rects: [[10, 24, 43, 35.8]] },
  { name: "Playground", rects: [[-24, 35.8, 6, 43]] },
  { name: "Woods & camp", rects: [[6, 35.8, 33, 43]] },
  { name: "Corner shop", rects: [[33, 35.8, 43, 43]] },
  { name: "Basement", rects: [[-14, -20, -3, -8]], under: true },
  { name: "Wine cellar", rects: [[-3, -20, 2, -8]], under: true },
  { name: "Underpass", rects: [[2, 25, 17, 35]], under: true },
];
/** The area a point is in: below ground, the underground areas first. */
function zoneAt(x: number, y: number, z: number) {
  const inside = (zn: Zone) => zn.rects.some(([x0, z0, x1, z1]) => x >= x0 && x < x1 && z >= z0 && z < z1);
  let k = y < -0.5 ? ZONES.findIndex((zn) => zn.under && inside(zn)) : -1;
  if (k < 0) k = ZONES.findIndex((zn) => !zn.under && inside(zn));
  if (k < 0) throw new Error(`no area at ${x}, ${y}, ${z}`);
  return k;
}

// Floors and lawns as hiding regions: each slab becomes painted patches, one per area it crosses (an area's floor is
// one region), cut round the floors laid on top of it (a garage floor on the lawn), clipped to the walkable map.
// Their paint is the nearest paint byte to the slab's colour, so what you see is what you match.
const BOUNDS_D: Rect = [-23.8, -19.8, 42.8, 42.5];
const FLOOR_NAME: Record<string, string> = { "wood-floor": "Floorboards", "tile-floor": "Floor tiles", carpet: "Carpet", concrete: "Concrete", grass: "Grass", asphalt: "Road", stone: "Paving" };
const FLOOR_PATTERN: Record<string, Pattern> = { "wood-floor": 1, carpet: 2, grass: 2 };
function hexRgb(h: string) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hslRgb(c: number) {
  const [h, s, l] = paintHsl(c);
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}
function coarseOf(hex: string, name: string): Coarse {
  const want = hexRgb(hex);
  let best = col(0, 0);
  let bestD = Infinity;
  for (let h = 0; h < 16; h++)
    for (let sh = 0; sh < 4; sh++) {
      const got = hslRgb(surfacePaint(col(h, sh), name));
      const d = got.reduce((m, v, k) => m + (v - want[k]) ** 2, 0);
      if (d < bestD) [best, bestD] = [col(h, sh), d];
    }
  return best;
}
const clip = (a: Rect, b: Rect): Rect | null => {
  const r: Rect = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] - r[0] > 0.05 && r[3] - r[1] > 0.05 ? r : null;
};
for (const f of floorRects) {
  const name = FLOOR_NAME[f.mat] ?? "Floor";
  const paint = coarseOf(f.color, name);
  // a lawn under a laid floor (garage, shed, terrace) is cut round it
  const above = f.ground ? floorRects.filter((g) => !g.ground && Math.abs(g.y - f.y) < 0.3).map((g) => g.r) : [];
  for (const piece of cut(f.r, above)) {
    const inMap = clip(piece, BOUNDS_D);
    if (!inMap) continue;
    for (const zn of ZONES) {
      if (!!zn.under !== f.y < -0.5) continue;
      for (const zr of zn.rects) {
        const r = clip(inMap, zr);
        // slivers (a strip of lawn behind a fence) are no place to stand
        if (!r || Math.min(r[2] - r[0], r[3] - r[1]) < 0.5) continue;
        const p = addPatch(name, [(r[0] + r[2]) / 2, f.y + E, (r[1] + r[3]) / 2], X, Y, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, paint, FLOOR_PATTERN[f.mat] ?? 0, false);
        p.ground = true;
      }
    }
  }
}

// Backdrops: a flat spot in front of an upright one (a wall panel, a sofa back, a headboard, a hedge) is judged
// against it for head, torso and arms, and faces away from it.
for (const p of patches) {
  if (!p.flat) continue;
  let best: Patch | null = null;
  let bestD = 2.6;
  for (const q of patches) {
    if (q.flat) continue;
    const off = [0, 1, 2].map((k) => p.center[k] - q.center[k]);
    const dist = off[0] * q.normal[0] + off[2] * q.normal[2];
    const lateral = Math.abs(off[0] * q.u[0] + off[2] * q.u[2]);
    const top = q.center[1] + q.hv;
    const bottom = q.center[1] - q.hv;
    if (dist < -0.05 || dist > bestD || lateral > q.hu + 0.4 || top < p.center[1] + 0.25 || bottom > p.center[1] + 0.6) continue;
    best = q;
    bestD = dist;
  }
  if (best) {
    p.back = best.color;
    p.backPattern = best.pattern;
    p.backName = best.name;
    p.facing = [best.normal[0], 0, best.normal[2]];
  } else {
    // open spots face the middle of their area
    const [x0, z0, x1, z1] = ZONES[zoneAt(p.center[0], p.center[1], p.center[2])].rects[0];
    const dx = (x0 + x1) / 2 - p.center[0];
    const dz = (z0 + z1) / 2 - p.center[2];
    const l = Math.hypot(dx, dz);
    p.facing = l < 0.5 ? Z : [dx / l, 0, dz / l];
  }
}

// Spots are numbered area by area (handy for a contract later: an area is a range of ids).
const zoned = patches.map((p) => ({ p, z: zoneAt(p.center[0], p.center[1], p.center[2]) }));
zoned.sort((a, b) => a.z - b.z || a.p.id - b.p.id);
zoned.forEach((x, i) => (x.p.id = i));
// Regions are the flat, axis-aligned surfaces you can stand on; upright ones (walls, panels, fronts) are scenery
// and backdrops.
const axisAligned = (p: Patch) => [p.u, p.v].every((a) => Math.abs(a[1]) < 1e-6 && (Math.abs(a[0]) < 1e-6 || Math.abs(a[2]) < 1e-6));
// Tops too high to hop onto and with nothing to climb up (the playground's slide and climbing frame) are scenery.
const OUT_OF_REACH = new Set(["Slide platform", "Climbing frame"]);
const regionsZoned = zoned.filter((x) => x.p.flat && axisAligned(x.p) && !OUT_OF_REACH.has(x.p.name));
regionsZoned.forEach((x, i) => (x.p.id = i));
const ordered = regionsZoned.map((x) => x.p);
const upright = zoned.filter((x) => !regionsZoned.includes(x)).map((x) => x.p);
upright.forEach((p, i) => (p.id = 100000 + i));

// ---------------------------------------------------------------- built 1.5x the size it is drawn at
const S = 1.5;
const sv = (v: V3): V3 => [v[0] * S, v[1] * S, v[2] * S];
for (const p of [...ordered, ...upright]) {
  p.center = sv(p.center);
  p.hu *= S;
  p.hv *= S;
}
for (const b of [...props, ...walls, ...decor]) {
  b.center = sv(b.center);
  b.size = sv(b.size);
}
const sr = (r: Rect): Rect => [r[0] * S, r[1] * S, r[2] * S, r[3] * S];
const box = (r: Rect, h: number) => ({ x0: r[0] * S, z0: r[1] * S, x1: r[2] * S, z1: r[3] * S, h: h * S });

export const HOUSE: Level = {
  id: "house",
  title: "The House",
  patches: ordered,
  props,
  walls,
  decor,
  bounds: { x0: -23.8 * S, x1: 42.8 * S, z0: -19.8 * S, z1: 42.5 * S },
  ceilings: [
    box([-14.2, -20.2, 14.2, 0.2], H),
    box([-23.6, -18.6, -15.4, -5.9], 3.0),
    box([17.4, -17.6, 23.6, -11.4], 2.6),
    box([-22.6, 8.9, -19.4, 12.1], 2.0),
    box([15.9, 15.9, 22.1, 22.1], 2.6),
    box([26.9, -18.1, 41.1, -5.9], 3.2),
    box([38.9, 2.9, 42.6, 7.1], 2.4),
    box([33.1, 36.1, 42.9, 42.9], 3.0),
    ...cut([-14.2, -20.2, 2.2, -7.8], [STAIRWELL]).map((r) => box(r, -0.1)),
    box([7, 25.1, 10.1, 34.9], -0.12),
    box([10, 27.4, 17.1, 32.6], -0.12),
  ],
  scenery: upright,
  zones: ZONES.map((zn) => ({ ...zn, rects: zn.rects.map(sr) })),
  zoneOf: regionsZoned.map((x) => x.z),
  spawn: { x: -6 * S, z: 3.6 * S, yaw: 0 },
  overview: { eye: sv([30, 34, 60]), target: sv([9, 0, 11]) },
  scale: S,
};
