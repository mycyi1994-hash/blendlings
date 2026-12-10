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
  /** Part of a piece of furniture (bots like those a little more). */
  furniture: boolean;
};

/** The four paintable body parts, in the order the contract takes them. */
export const PARTS = ["Head", "Torso", "Arms", "Legs"] as const;
/** 1 = judged against the backdrop, 0 = against the surface. */
export const PART_ON_BACK = [1, 1, 1, 0] as const;
/** Cosmetic poses. They never change how well you are hidden. */
export const POSES = ["Stand", "Crouch", "Sit", "Star", "Curl", "Lie"] as const;

/** Everything a hider chooses about how they look: one paint byte and one pattern per part, and a pose. */
export type Look = { paints: number[]; patterns: number[]; pose: number };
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
  /** Surfaces drawn in the world that are not spots on this level (The House on Sepolia draws all of The House). */
  scenery?: Patch[];
  zones: Zone[];
  zoneOf: number[];
  spawn: { x: number; z: number; yaw: number };
  overview: { eye: V3; target: V3 };
};

export const CELLS = 4; // 4 x 4 cells per patch
/** Paint is one byte: hue (0..31) * 8 + shade (0..7). 256 colours, picked with two sliders. */
export const HUES = 32;
export const SHADES = 8;

export const paintOf = (hue: number, shade: number) => (hue & 31) * 8 + (shade & 7);

/** HSL for a paint/patch colour. Same function renders both, so matching is fair. */
export function paintHsl(c: number): [number, number, number] {
  return [((c >> 3) * 360) / HUES, 0.55, 0.22 + (c & 7) * 0.075];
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

/** World position of a cell centre on a patch. */
export function cellPoint(p: Patch, cell: number, lift = 0): V3 {
  const ui = cell >> 2;
  const vi = cell & 3;
  const fu = ((ui + 0.5) / CELLS) * 2 - 1;
  const fv = ((vi + 0.5) / CELLS) * 2 - 1;
  return [0, 1, 2].map((k) => p.center[k] + p.u[k] * fu * p.hu + p.v[k] * fv * p.hv + p.normal[k] * lift) as V3;
}

/** Cell index of a world point lying on a patch. */
export function cellAt(p: Patch, point: V3): number {
  const d = [0, 1, 2].map((k) => point[k] - p.center[k]);
  const du = d[0] * p.u[0] + d[1] * p.u[1] + d[2] * p.u[2];
  const dv = d[0] * p.v[0] + d[1] * p.v[1] + d[2] * p.v[2];
  const ui = Math.min(CELLS - 1, Math.max(0, Math.floor(((du / p.hu + 1) / 2) * CELLS)));
  const vi = Math.min(CELLS - 1, Math.max(0, Math.floor(((dv / p.hv + 1) / 2) * CELLS)));
  return ui * 4 + vi;
}

/** Cells covered by furniture (their centre sits inside a prop). Hiding there is legal but is caught by any shot on
 *  the patch, so nobody can become unreachable. Mirrored in the contract as BLOCKED. */
export function computeBlocked(patches: Patch[], props: Prop[]): number[] {
  return patches.map((p) => {
    let m = 0;
    for (let c = 0; c < 16; c++) {
      const q = cellPoint(p, c, 0.05);
      const inside = props.some((b) => [0, 1, 2].every((k) => Math.abs(q[k] - b.center[k]) < b.size[k] / 2 + 0.02));
      if (inside) m |= 1 << c;
    }
    return m;
  });
}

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

/** Catch radius in cells (Chebyshev): error 0-1 -> 1 (3x3), 2-3 -> 2, 4+ -> 3 (the whole patch). */
export const catchRadius = (err: number) => 1 + Math.min(err >> 1, 2);
