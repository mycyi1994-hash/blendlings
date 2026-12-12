// Solo mode: the spots where the house can hide a Blendling, compiled into contracts/BlendlingsSolo.sol as SPOT_TABLE.
// The contract draws one of them with onchain FHE randomness; nobody (the deployer included) learns which.
// Every spot is a grid step someone can walk to, with room around it, on the Sepolia map; the house paints itself
// perfectly for the region it stands on. Run scripts/gen-spots.ts (from web/) to print the table.
import { GRID_MAP, LEVEL, PATCHES, ZONE_OF, hidePosAt, packPatterns, perfectLook, worldX, worldZ } from "./room.ts";
import { walker, type Pt } from "./walk.ts";

export const SPOTS = 128;
/** A house Blendling needs this much free floor round it (metres), so it never stands inside furniture. */
const ROOM_AROUND = 0.3;

export type Spot = { gx: number; gz: number; region: number; upper: number; legs: number; patterns: number; zone: number };

/** All the grid steps the house could stand on: reachable on foot, on a region, with room around the step's centre. */
export function standable(reach: Pt[] = walker(LEVEL).explore()): Spot[] {
  const { blocked } = walker(LEVEL);
  const out = new Map<string, Spot>();
  for (const [x, y, z] of reach) {
    const h = hidePosAt(x, y, z);
    if (!h) continue;
    const key = `${h.gx},${h.gz}`;
    if (out.has(key)) continue;
    const cx = worldX(GRID_MAP, h.gx);
    const cz = worldZ(GRID_MAP, h.gz);
    const back = hidePosAt(cx, h.y, cz);
    // the step's centre must be on the same region, and clear
    if (!back || back.region !== h.region || back.gx !== h.gx || back.gz !== h.gz || blocked(cx, cz, h.y, ROOM_AROUND)) continue;
    const p = PATCHES[h.region];
    const look = perfectLook(p);
    if (look.paints[0] !== look.paints[1] || look.paints[1] !== look.paints[2]) throw new Error(`${p.name}: the upper body has several targets`);
    out.set(key, { gx: h.gx, gz: h.gz, region: h.region, upper: look.paints[0], legs: look.paints[3], patterns: packPatterns(look.patterns), zone: ZONE_OF[h.region] });
  }
  return [...out.values()].sort((a, b) => a.zone - b.zone || a.gx - b.gx || a.gz - b.gz);
}

/** SPOTS spots spread over the map: every area gets its share (by size), and inside an area each next spot is the
 *  one farthest from those already taken. Deterministic. */
export function houseSpots(all: Spot[] = standable()): Spot[] {
  const zones = [...new Set(all.map((s) => s.zone))].sort((a, b) => a - b);
  const counts = zones.map((z) => all.filter((s) => s.zone === z).length);
  // at least 4 per area, the rest by floor size (largest remainder)
  const base = 4;
  const left = SPOTS - base * zones.length;
  const total = counts.reduce((a, b) => a + b, 0);
  const exact = counts.map((c) => (c / total) * left);
  const quota = exact.map((e) => base + Math.floor(e));
  const order = exact.map((e, i) => [e - Math.floor(e), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0, extra = SPOTS - quota.reduce((a, b) => a + b, 0); k < extra; k++) quota[order[k][1]]++;
  const out: Spot[] = [];
  zones.forEach((z, i) => {
    const pool = all.filter((s) => s.zone === z);
    if (pool.length < quota[i]) throw new Error(`area ${z} has only ${pool.length} spots`);
    const cx = pool.reduce((a, s) => a + s.gx, 0) / pool.length;
    const cz = pool.reduce((a, s) => a + s.gz, 0) / pool.length;
    const d2 = (a: Spot, x: number, z: number) => (a.gx - x) ** 2 + (a.gz - z) ** 2;
    // start nearest the middle of the area, then farthest-first
    const taken = [pool.reduce((b, s) => (d2(s, cx, cz) < d2(b, cx, cz) ? s : b))];
    while (taken.length < quota[i]) {
      let best = pool[0];
      let bestD = -1;
      for (const s of pool) {
        const d = Math.min(...taken.map((t) => d2(s, t.gx, t.gz)));
        if (d > bestD) (best = s), (bestD = d);
      }
      taken.push(best);
    }
    out.push(...taken);
  });
  return out;
}

/** SPOT_TABLE for the contract: 8 bytes per spot: x, z, region, upper-body paint, leg paint, patterns (2 bits per
 *  part, head in the low bits), area, 0. */
export function spotTable(spots: Spot[] = houseSpots()): string {
  if (spots.length !== SPOTS) throw new Error(`${spots.length} spots; the contract takes ${SPOTS}`);
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return spots.map((s) => [s.gx, s.gz, s.region, s.upper, s.legs, s.patterns, s.zone, 0].map(hex).join("")).join("");
}
