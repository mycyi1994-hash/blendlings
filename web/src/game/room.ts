// The level being played, plus everything shared by all levels (re-exported from kit.ts).
//   - Sepolia (?live): The House with its basement and garden, 128 spots, the level the contract is compiled for.
//   - Practice: The House and the whole neighbourhood (street, underpass, park), simulated in the browser.
//   - ?atelier: the first level, a single room (practice only).
// Node scripts and tests get the Sepolia level unless BLENDLINGS_LEVEL says otherwise (house, atelier).
import { ATELIER, ATELIER_ROOM, FURNITURE_FROM as ATELIER_FURNITURE_FROM, UPPER_WALLS as ATELIER_UPPER_WALLS } from "./atelier.ts";
import { HOME } from "./home.ts";
import { HOUSE } from "./house.ts";
import { GRID, camoError, catchRadius, gridX, gridZ, inRegion, isCaught, makeGrid, patchRect, regionBox, worldX, worldZ, type Extra, type HidePos, type Level, type Look, type Patch, type ShotPos, type V3 } from "./kit.ts";

export * from "./kit.ts";

function pickLevel(): Level {
  const env = (globalThis as any).process?.env?.BLENDLINGS_LEVEL;
  const byName: Record<string, Level> = { home: HOME, house: HOUSE, atelier: ATELIER };
  if (typeof location === "undefined") return byName[env] ?? HOME;
  const q = new URLSearchParams(location.search);
  return q.has("live") ? HOME : q.has("atelier") ? ATELIER : HOUSE;
}

export const LEVEL = pickLevel();
export const IS_ATELIER = LEVEL.id === "atelier";
export const PATCHES = LEVEL.patches;
export const PROPS = LEVEL.props;
export const ROOM = ATELIER_ROOM;
export const UPPER_WALLS = IS_ATELIER ? ATELIER_UPPER_WALLS : [];
/** Patches from this id on belong to furniture (The Atelier; the contract scripts use it). */
export const FURNITURE_FROM = ATELIER_FURNITURE_FROM;

// ---------------------------------------------------------------- where you are, as the contract sees it

/** The level's position grid (0.5 m steps). */
export const GRID_MAP = makeGrid(LEVEL.bounds);
const area = (p: Patch) => p.hu * p.hv;

/** The region you stand in: the highest one under your feet (a rug over a floor, a sofa seat over the rug),
 *  or the floor below you when you stand on something that is not a region. Null where there is none (stairs). */
export function regionAt(x: number, y: number, z: number): Patch | null {
  let best: Patch | null = null;
  for (const p of PATCHES) {
    if (!p.flat) continue;
    const [x0, x1, z0, z1] = patchRect(p);
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    const top = p.center[1];
    if (top > y + 0.25 || y - top > 6) continue;
    if (!best || top > best.center[1] + 1e-3 || (Math.abs(top - best.center[1]) <= 1e-3 && area(p) < area(best))) best = p;
  }
  return best;
}
/** Hiding where you stand: the region and the grid step under your feet. */
export function hidePosAt(x: number, y: number, z: number): (HidePos & { y: number }) | null {
  const r = regionAt(x, y, z);
  // only on the floor itself: up on a piece of furniture you are not on any region
  if (!r || y - r.center[1] > 0.3) return null;
  const gx = gridX(GRID_MAP, x);
  const gz = gridZ(GRID_MAP, z, r.center[1]);
  return inRegion(GRID_MAP, r, gx, gz) ? { region: r.id, gx, gz, y: r.center[1] } : null;
}
/** Where a paint ball that hit this point lands on the grid. */
export const shotPosAt = (x: number, y: number, z: number): ShotPos => ({ gx: gridX(GRID_MAP, x), gz: gridZ(GRID_MAP, z, y) });
/** Where a hider stands in the world (on top of its region). */
export const hideWorld = (h: HidePos & { extra?: Extra }): V3 => [
  worldX(GRID_MAP, h.gx) + clampOff(h.extra?.ox),
  PATCHES[h.region]?.center[1] ?? 0,
  worldZ(GRID_MAP, h.gz) + clampOff(h.extra?.oz),
];
/** A hider never draws outside the grid step the contract has them on, whatever their extras claim. */
const clampOff = (v: number | undefined) => (Number.isFinite(v) ? Math.max(-GRID / 2, Math.min(GRID / 2, v!)) : 0);
/** The extras of someone settling at this exact point, facing yaw. */
export function extraAt(x: number, z: number, y: number, yaw: number, mini = false, brush: Uint8Array | null = null): Extra {
  const gx = gridX(GRID_MAP, x);
  const gz = gridZ(GRID_MAP, z, y);
  return { yaw, ox: x - worldX(GRID_MAP, gx), oz: z - worldZ(GRID_MAP, gz), mini, brush };
}
/** Would this ball have caught this (revealed) hider? Same rule as the contract. */
export function wasHit(h: HidePos & Look, s: ShotPos) {
  const region = PATCHES[h.region];
  const inside = !!region && inRegion(GRID_MAP, region, h.gx, h.gz);
  return isCaught({ gx: h.gx, gz: h.gz, inside, radius: inside ? catchRadius(camoError(region, h)) : 0 }, s);
}
/** A rustle square (16 x 16 grid steps, 8 m) in metres: x0, x1, z0, z1. */
export function tileRect(gx: number, gz: number): [number, number, number, number] {
  const g = GRID_MAP;
  const tx = gx & ~15;
  const tz = gz & ~15;
  const row = (r: number) => g.z0 + (gz >= g.underDz ? r - g.underDz : r) * GRID;
  return [g.x0 + tx * GRID, g.x0 + (tx + 16) * GRID, row(tz), row(tz + 16)];
}

// ---------------------------------------------------------------- zones (for the seeker's scanner)

/** Areas of the level. A scan privately counts the Blendlings hiding in an area. */
export const ZONE_NAMES = LEVEL.zones.map((z) => z.name);
export const ZONE_OF = LEVEL.zoneOf;
/** The level the contract plays (Sepolia). */
export const ONCHAIN = LEVEL.id === "home";
export const SCAN_ZONES = 2;

// ---------------------------------------------------------------- the contract's copy of the level

/** Regions the contract holds (a 7-bit encrypted index). */
export const REGIONS = 128;
/** REGION_TABLE for the contract: 8 bytes per region: x0, x1, z0, z1 (grid steps, inclusive), surface colour,
 *  backdrop colour, patterns (surface | backdrop << 2), area. Unused rows are empty boxes (x0 > x1) in no area. */
export function regionTable(): string {
  if (PATCHES.length > REGIONS) throw new Error(`${PATCHES.length} regions; the contract takes ${REGIONS}`);
  const hex = (n: number) => {
    if (!Number.isInteger(n) || n < 0 || n > 255) throw new Error(`not a byte: ${n}`);
    return n.toString(16).padStart(2, "0");
  };
  return [...Array(REGIONS).keys()]
    .map((i) => {
      const p = PATCHES[i];
      if (!p) return "ff00ff00" + "000000ff";
      const [x0, x1, z0, z1] = regionBox(GRID_MAP, p);
      // padding keeps every catch box (up to 7 steps out) on the byte grid
      if (x0 < 8 || z0 < 8 || x1 > 247 || z1 > 247) throw new Error(`${p.name} (${p.id}) runs off the grid: ${[x0, x1, z0, z1]}`);
      return hex(x0) + hex(x1) + hex(z0) + hex(z1) + hex(p.color) + hex(p.back) + hex(p.pattern | (p.backPattern << 2)) + hex(ZONE_OF[p.id]);
    })
    .join("");
}
