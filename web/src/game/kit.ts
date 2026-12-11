// Shared vocabulary of every level: hideable patches, paint, cells and the camouflage rules.
// The rules mirror contracts/Blendlings.sol.

export type V3 = [number, number, number];
export type Pattern = 0 | 1 | 2; // plain, stripes, dots
export const PATTERNS = ["Plain", "Stripes", "Dots"] as const;

export type Patch = {
  id: number;
  name: string;
  center: V3;
  u: V3; // unit axis, cells run along it
  v: V3; // unit axis
  hu: number; // half size along u
  hv: number; // half size along v
  normal: V3;
  color: number; // paint byte of the surface: hue * 8 + shade
  pattern: Pattern;
  /** What is right behind a Blendling on this spot. Head, torso and arms are judged against it; legs against the
   *  surface. Walls, fronts and open spots are their own backdrop. */
  back: number;
  backPattern: Pattern;
  backName: string;
  /** Direction a Blendling on this spot faces (horizontal, away from the backdrop). */
  facing: V3;
  /** Horizontal surface (stand on it) or vertical (cling to it). */
  flat: boolean;
  /** On a piece of furniture or another object: scenery only, never a region. */
  furniture: boolean;
  /** A floor, a lawn or a path: drawn under rugs and furniture. */
  ground?: boolean;
};

/** The four paintable body parts, in the order the contract takes them. */
export const PARTS = ["Head", "Torso", "Arms", "Legs"] as const;
/** 1 = judged against the backdrop, 0 = against the surface. */
export const PART_ON_BACK = [1, 1, 1, 0] as const;
/** Cosmetic poses. They never change how well you are hidden. */
export const POSES = ["Stand", "Crouch", "Sit", "Star", "Curl", "Lie"] as const;

/** Everything a hider chooses about how they look: one paint byte and one pattern per part, and a pose. */
export type Look = { paints: number[]; patterns: number[]; pose: number };
/** Everything about a hider that is only for the eye: which way they face, where exactly they stand inside their
 *  grid step (metres from its centre), their size, and the free-hand brush paint on their body (packed, see
 *  three/skin.ts). The contract never judges any of it; seekers see it. */
export type Extra = { yaw: number; ox: number; oz: number; mini: boolean; brush: Uint8Array | null };
export const NO_EXTRA: Extra = { yaw: 0, ox: 0, oz: 0, mini: false, brush: null };
/** How much smaller a mini Blendling is. */
export const MINI_SCALE = 0.62;
export const packPatterns = (ps: number[]) => ps.reduce((m, p, k) => m | ((p & 3) << (2 * k)), 0);
export const unpackPatterns = (b: number) => [0, 1, 2, 3].map((k) => (b >> (2 * k)) & 3);

/** A solid box: furniture, walls. Blocks walking, paint shots and the camera. mat picks the look (wood, fabric…). */
export type Prop = { center: V3; size: V3; color: string; mat?: string };
/** Shapes that are only for looks (legs, leaves, books…): no collision, never block shots. */
/** A cylinder runs along axis (y by default; its size is [diameter, length, diameter] before turning). A roof is a
 *  gable along x whose base sits at center.y: size [length, height, depth]. */
/** rot: a tilt in radians about x, y and z, applied before moving the shape to its centre (looks only). */
export type Decor = { shape: "box" | "cyl" | "sphere" | "cone" | "roof"; center: V3; size: V3; color: string; mat?: string; axis?: "x" | "y" | "z"; rot?: V3 };

export type Zone = { name: string; /** [x0, z0, x1, z1] areas, for the map */ rects: [number, number, number, number][]; /** below ground */ under?: boolean };

export type Level = {
  id: "atelier" | "house" | "home";
  title: string;
  /** Hiding regions: the floors you walk on (floors, lawns, paths, rugs, mats). You hide wherever you stand; the
   *  region under your feet sets the colours you paint against. */
  patches: Patch[];
  props: Prop[];
  /** Walls, fences and other big solids (house). */
  walls: Prop[];
  decor: Decor[];
  /** Walkable area. */
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** Ceilings (keep the camera and climbers inside): the lowest one above you counts, so a basement ceiling and the
   *  storey above can share a spot on the map. */
  ceilings: { x0: number; x1: number; z0: number; z1: number; h: number }[];
  /** World units per design unit (The House is built 1.5x the size it was drawn at). Textures follow it. */
  scale?: number;
  /** Painted surfaces drawn in the world that are not regions on this level: walls, panels, fronts (backdrops), and on
   *  Sepolia the parts of The House the contract does not list. */
  scenery?: Patch[];
  zones: Zone[];
  zoneOf: number[];
  spawn: { x: number; z: number; yaw: number };
  overview: { eye: V3; target: V3 };
};

/** Paint is one byte: hue (0..31) * 8 + shade (0..7). 256 colours, picked with two sliders. */
export const HUES = 32;
export const SHADES = 8;

export const paintOf = (hue: number, shade: number) => (hue & 31) * 8 + (shade & 7);

/** HSL for a paint/patch colour. Same function renders both, so matching is fair. */
export function paintHsl(c: number): [number, number, number] {
  return [((c >> 3) * 360) / HUES, 0.55, 0.22 + (c & 7) * 0.075];
}
/** sRGB (0..255) of a paint byte, as the paint bars show it. */
export function paintRgb(c: number): [number, number, number] {
  const [h, s, l] = paintHsl(c);
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}
/** The eyedropper: the paint closest to a colour on screen. */
export function nearestPaint(rgb: [number, number, number]): number {
  let best = 0;
  let bestD = Infinity;
  for (let c = 0; c < HUES * SHADES; c++) {
    const q = paintRgb(c);
    const d = (q[0] - rgb[0]) ** 2 + (q[1] - rgb[1]) ** 2 + (q[2] - rgb[2]) ** 2;
    if (d < bestD) [best, bestD] = [c, d];
  }
  return best;
}
/** CSS colour of a paint byte (for furniture bodies that carry a hideable face). */
export function paintCss(c: number, darken = 0) {
  const [h, s, l] = paintHsl(c);
  return `hsl(${h.toFixed(1)}, ${(s * 100).toFixed(0)}%, ${Math.max(4, (l - darken) * 100).toFixed(1)}%)`;
}

/** Surfaces are authored on a coarse 16 x 4 grid, then nudged per material so they never sit on an obvious
 *  slider stop: matching them is a matter of eye, not of clicking the same swatch. */
function nameHash(name: string) {
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
export type Coarse = { hue16: number; shade4: number };
export const col = (hue16: number, shade4: number): Coarse => ({ hue16, shade4 });
export function surfacePaint(c: Coarse, name: string) {
  const h = nameHash(name);
  const hue = (c.hue16 * 2 + [-1, 0, 1][h % 3] + 32) % 32;
  const shade = Math.max(0, Math.min(7, c.shade4 * 2 + 1 + [-1, 0][(h >> 3) % 2]));
  return paintOf(hue, shade);
}

export const X: V3 = [1, 0, 0];
export const Y: V3 = [0, 1, 0];
export const Z: V3 = [0, 0, 1];
export const NX: V3 = [-1, 0, 0];
export const NZ: V3 = [0, 0, -1];

// ---------------------------------------------------------------- positions (mirror the contract)

/** Hiding positions and paint balls live on a grid of 0.5 m steps (one byte per axis onchain). */
export const GRID = 0.5;
/** Empty steps round the map, so a catch box never runs off the grid. */
export const GRID_PAD = 12;
/** Feet below this height are underground (basement, cellar, underpass): those positions get their own rows. */
export const UNDER_Y = -1;
export type Grid = { x0: number; z0: number; underDz: number };
export function makeGrid(b: Level["bounds"]): Grid {
  const rows = Math.ceil((b.z1 - b.z0) / GRID);
  return { x0: b.x0 - GRID_PAD * GRID, z0: b.z0 - GRID_PAD * GRID, underDz: rows + 2 * GRID_PAD };
}
export const gridX = (g: Grid, x: number) => Math.floor((x - g.x0) / GRID);
export const gridZ = (g: Grid, z: number, y: number) => Math.floor((z - g.z0) / GRID) + (y < UNDER_Y ? g.underDz : 0);
/** Centre of a grid step, in metres. */
export const worldX = (g: Grid, gx: number) => g.x0 + (gx + 0.5) * GRID;
export const worldZ = (g: Grid, gz: number) => g.z0 + ((gz >= g.underDz ? gz - g.underDz : gz) + 0.5) * GRID;

/** Rectangle of a flat patch in metres: x0, x1, z0, z1. */
export function patchRect(p: Patch): [number, number, number, number] {
  const ex = Math.abs(p.u[0]) * p.hu + Math.abs(p.v[0]) * p.hv;
  const ez = Math.abs(p.u[2]) * p.hu + Math.abs(p.v[2]) * p.hv;
  return [p.center[0] - ex, p.center[0] + ex, p.center[2] - ez, p.center[2] + ez];
}
/** A region in grid steps, inclusive: x0, x1, z0, z1. */
export function regionBox(g: Grid, p: Patch): [number, number, number, number] {
  const [x0, x1, z0, z1] = patchRect(p);
  const e = 1e-6;
  return [gridX(g, x0 + e), gridX(g, x1 - e), gridZ(g, z0 + e, p.center[1]), gridZ(g, z1 - e, p.center[1])];
}
export function inRegion(g: Grid, p: Patch, gx: number, gz: number) {
  const [x0, x1, z0, z1] = regionBox(g, p);
  return gx >= x0 && gx <= x1 && gz >= z0 && gz <= z1;
}
/** Rustle tiles: 16 x 16 steps (8 m). Onchain (gx & 0xf0) | gz >> 4. */
export const tileOf = (gx: number, gz: number) => (gx >> 4) * 4096 + (gz >> 4);

// ---------------------------------------------------------------- rules (mirror the contract)

/** Colour error: circular hue distance (of 32) + shade distance (of 8). */
export function colorError(target: number, paint: number) {
  let dh = Math.abs((paint >> 3) - (target >> 3));
  if (dh > 16) dh = 32 - dh;
  return dh + Math.abs((paint & 7) - (target & 7));
}

/** What a part is judged against on a spot. */
export const partTarget = (p: Patch, part: number) =>
  PART_ON_BACK[part] ? { color: p.back, pattern: p.backPattern, name: p.backName } : { color: p.color, pattern: p.pattern, name: p.name };

/** One part's error: colour error (capped at 8) + 2 if its pattern is wrong. */
export function partError(p: Patch, part: number, paint: number, pattern: number) {
  const t = partTarget(p, part);
  return Math.min(colorError(t.color, paint), 8) + (pattern === t.pattern ? 0 : 2);
}

/** Camouflage error of a whole Blendling: its worst-painted part. */
export function camoError(p: Patch, look: { paints: number[]; patterns: number[]; pose?: number }) {
  return Math.max(...PARTS.map((_, k) => partError(p, k, look.paints[k], look.patterns[k])));
}

/** The paint job that matches a spot exactly. */
export function perfectLook(p: Patch, pose = 0): Look {
  const t = PARTS.map((_, k) => partTarget(p, k));
  return { paints: t.map((x) => x.color), patterns: t.map((x) => x.pattern), pose };
}

/** Part error of a Blendling that is not inside the region it claims. */
export const WORST = 10;
export const BASE_RADIUS = 1;
/** Catch box half-size in grid steps. Seekers see hiders and aim at them, so the box is a splash zone: a ball on your
 *  own step or the next one always finds you; error 0-1 -> 1, 2-3 -> 2, 4+ -> 3 steps (a near miss still splashes a
 *  sloppy painter). */
export const catchRadius = (err: number) => BASE_RADIUS + Math.min(err >> 1, 2);

/** Where a hider is, as the contract sees it. */
export type HidePos = { region: number; gx: number; gz: number };
/** Where a paint ball lands. */
export type ShotPos = { gx: number; gz: number };
/** A ball inside the box catches. Outside its region a hider's box is the whole map. */
export function isCaught(h: { gx: number; gz: number; radius: number; inside: boolean }, s: ShotPos) {
  if (!h.inside) return true;
  return Math.abs(s.gx - h.gx) <= h.radius && Math.abs(s.gz - h.gz) <= h.radius;
}
