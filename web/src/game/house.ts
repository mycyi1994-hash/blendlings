// The House: a family house with its garden, about 48 x 44 m (some 20 times The Atelier). Practice mode only for
// now; the deployed contract still knows The Atelier.
//
// Twelve areas (the seeker's scan zones): six rooms indoors, six parts of the garden. Every hideable surface is a
// patch on a wall, a floor or a piece of furniture, as in The Atelier. Tall furniture, hedges, a car, hanging
// sheets and walls break the line of sight, so where you hide matters as much as how you paint.
import { NX, NZ, X, Y, Z, col, paintCss, surfacePaint, type Coarse, type Decor, type Level, type Patch, type Pattern, type Prop, type V3 } from "./kit.ts";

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
function wall(axis: "x" | "z", line: number, a0: number, a1: number, h: number, thick: number, openings: Opening[], color = WALL_IN, mat = "plaster", offset = 0) {
  const piece = (b0: number, b1: number, y0: number, y1: number) => {
    if (b1 - b0 < 0.01 || y1 - y0 < 0.01) return;
    const c = (b0 + b1) / 2;
    const center: V3 = axis === "x" ? [c, (y0 + y1) / 2, line + offset] : [line + offset, (y0 + y1) / 2, c];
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
      const gc: V3 = axis === "x" ? [o.c, (o.y0 + o.y1) / 2, line] : [line, (o.y0 + o.y1) / 2, o.c];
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
const floor = (x0: number, z0: number, x1: number, z1: number, mat: string, color: string, y = 0) =>
  wallBox([(x0 + x1) / 2, y - 0.05, (z0 + z1) / 2], [x1 - x0, 0.1, z1 - z0], color, mat);
const ceiling = (x0: number, z0: number, x1: number, z1: number, h: number) => wallBox([(x0 + x1) / 2, h + 0.05, (z0 + z1) / 2], [x1 - x0, 0.1, z1 - z0], "#f4ede2", "ceiling");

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
floor(-14, -11, 14, -8, "wood-floor", "#a87b4f"); // hallway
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
rug("Hall runner", -12, -10, -8, -9, col(0, 1), 1);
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
  for (const [x, z] of [[-21.45, -13.9], [-19.55, -13.9], [-21.45, -11.1], [-19.55, -11.1]] as const)
    d("cyl", [x, 0.35, z], [0.7, 0.25, 0.7], "#222", "metal", "x");
  d("box", [-20.5, 1.27, -12.3], [1.72, 0.4, 2.0], "#9fc3d6", "glass");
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

// ================================================================ ground and fence
wallBox([0, -0.07, 2], [49, 0.1, 45], "#6f9e4a", "grass");
const FENCE = "#c79b6a";
wallBox([0, 0.75, 24.05], [48.2, 1.5, 0.1], FENCE, "planks");
wallBox([-24.05, 0.75, 2], [0.1, 1.5, 44.2], FENCE, "planks");
wallBox([24.05, 0.75, 2], [0.1, 1.5, 44.2], FENCE, "planks");
wallBox([-19, 0.75, -20.05], [10.1, 1.5, 0.1], FENCE, "planks");
wallBox([19, 0.75, -20.05], [10.1, 1.5, 0.1], FENCE, "planks");
for (let x = -14; x <= 14; x += 4) d("box", [x, 0.03, 6.2], [1.0, 0.06, 0.7], "#c9c1b3", "stone"); // stepping stones

// ================================================================ areas, backdrops, order

const ZONES: { name: string; rects: [number, number, number, number][] }[] = [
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
];
function zoneAt(x: number, z: number) {
  const k = ZONES.findIndex((zn) => zn.rects.some(([x0, z0, x1, z1]) => x >= x0 && x < x1 && z >= z0 && z < z1));
  if (k < 0) throw new Error(`no area at ${x}, ${z}`);
  return k;
}

// Backdrops: a flat spot in front of an upright one (a wall panel, a sofa back, a headboard, a hedge) is judged
// against it for head, torso and arms, and faces away from it.
for (const p of patches) {
  if (!p.flat) continue;
  let best: Patch | null = null;
  let bestD = 1.2;
  for (const q of patches) {
    if (q.flat) continue;
    const off = [0, 1, 2].map((k) => p.center[k] - q.center[k]);
    const dist = off[0] * q.normal[0] + off[2] * q.normal[2];
    const lateral = Math.abs(off[0] * q.u[0] + off[2] * q.u[2]);
    const top = q.center[1] + q.hv;
    const bottom = q.center[1] - q.hv;
    if (dist < -0.05 || dist > bestD || lateral > q.hu + 0.2 || top < p.center[1] + 0.25 || bottom > p.center[1] + 0.6) continue;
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
    const [x0, z0, x1, z1] = ZONES[zoneAt(p.center[0], p.center[2])].rects[0];
    const dx = (x0 + x1) / 2 - p.center[0];
    const dz = (z0 + z1) / 2 - p.center[2];
    const l = Math.hypot(dx, dz);
    p.facing = l < 0.5 ? Z : [dx / l, 0, dz / l];
  }
}

// Spots are numbered area by area (handy for a contract later: an area is a range of ids).
const zoned = patches.map((p) => ({ p, z: zoneAt(p.center[0], p.center[2]) }));
zoned.sort((a, b) => a.z - b.z || a.p.id - b.p.id);
zoned.forEach((x, i) => (x.p.id = i));
const ordered = zoned.map((x) => x.p);

if (ordered.length > 250) throw new Error(`the house has ${ordered.length} spots; keep it at 250 or fewer`);

export const HOUSE: Level = {
  id: "house",
  title: "The House",
  patches: ordered,
  props,
  walls,
  decor,
  bounds: { x0: -23.8, x1: 23.8, z0: -19.8, z1: 23.8 },
  ceilings: [
    { x0: -14.2, x1: 14.2, z0: -20.2, z1: 0.2, h: H },
    { x0: -23.6, x1: -15.4, z0: -18.6, z1: -5.9, h: 3.0 },
    { x0: 17.4, x1: 23.6, z0: -17.6, z1: -11.4, h: 2.6 },
    { x0: -22.6, x1: -19.4, z0: 8.9, z1: 12.1, h: 2.0 },
    { x0: 15.9, x1: 22.1, z0: 15.9, z1: 22.1, h: 2.6 },
  ],
  zones: ZONES,
  zoneOf: zoned.map((x) => x.z),
  spawn: { x: -6, z: 3.6, yaw: 0 },
  overview: { eye: [16, 22, 34], target: [0, 0, 0] },
};
