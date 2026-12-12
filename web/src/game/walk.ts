// Walking the map with the game's own movement rules, without a browser: the level tests use it to check that every
// area can be reached, and scripts/gen-spots.ts to pick the spots where the house hides (solo mode).
import type { Level } from "./kit.ts";

/** The player's collision radius, body height and the highest step walked up without a jump (as in the game). */
export const RADIUS = 0.13;
export const BODY_H = 0.63;
export const STEP = 0.12;
/** The exploration grid, in metres. */
export const G = 0.25;

type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
export type Pt = [number, number, number]; // x, y, z

export function walker(level: Level) {
  const solids: Box[] = [...level.walls, ...level.props].map((b) => ({
    x0: b.center[0] - b.size[0] / 2,
    x1: b.center[0] + b.size[0] / 2,
    y0: b.center[1] - b.size[1] / 2,
    y1: b.center[1] + b.size[1] / 2,
    z0: b.center[2] - b.size[2] / 2,
    z1: b.center[2] + b.size[2] / 2,
  }));
  // bucket the boxes on a 2 m grid so each check looks at a handful
  const CELL = 2;
  const buckets = new Map<string, Box[]>();
  for (const b of solids)
    for (let i = Math.floor((b.x0 - 0.5) / CELL); i <= Math.floor((b.x1 + 0.5) / CELL); i++)
      for (let j = Math.floor((b.z0 - 0.5) / CELL); j <= Math.floor((b.z1 + 0.5) / CELL); j++) {
        const k = `${i},${j}`;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k)!.push(b);
      }
  const near = (x: number, z: number) => buckets.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
  const B = level.bounds;

  /** The highest thing under (x, z) that someone at height y can stand on. */
  const groundAt = (x: number, z: number, y: number) => {
    let g = -40;
    for (const b of near(x, z)) if (x > b.x0 - 0.05 && x < b.x1 + 0.05 && z > b.z0 - 0.05 && z < b.z1 + 0.05 && b.y1 <= y + STEP) g = Math.max(g, b.y1);
    return g;
  };
  /** Whether a body of radius r standing at (x, y, z) runs into a wall or a piece of furniture. */
  const blocked = (x: number, z: number, y: number, r = RADIUS) =>
    x < B.x0 + 0.25 || x > B.x1 - 0.25 || z < B.z0 + 0.25 || z > B.z1 - 0.25 ||
    near(x, z).some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r && b.y1 > y + STEP && b.y0 < y + BODY_H);

  /** Breadth-first over a G grid from the spawn: step up at most STEP, drop down any height, take steps in halves
   *  like the game's substeps. No hopping onto furniture, no climbing. Every point someone can walk to. */
  function explore(): Pt[] {
    const seen = new Set<string>();
    const out: Pt[] = [];
    const x0 = +(Math.round(level.spawn.x / G) * G).toFixed(3);
    const z0 = +(Math.round(level.spawn.z / G) * G).toFixed(3);
    const q: Pt[] = [[x0, groundAt(x0, z0, 0.3), z0]];
    if (blocked(x0, z0, q[0][1])) throw new Error("the spawn is blocked");
    const add = ([x, y, z]: Pt) => {
      const k = `${x.toFixed(3)},${z.toFixed(3)},${Math.round(y * 50)}`;
      if (seen.has(k)) return;
      seen.add(k);
      q.push([x, y, z]);
    };
    add(q.pop()!);
    while (q.length) {
      const [x, y, z] = q.pop()!;
      out.push([x, y, z]);
      for (const [dx, dz] of [[G, 0], [-G, 0], [0, G], [0, -G]]) {
        let yy = y;
        let ok = true;
        for (const f of [0.5, 1]) {
          if (blocked(x + dx * f, z + dz * f, yy)) {
            ok = false;
            break;
          }
          yy = groundAt(x + dx * f, z + dz * f, yy);
        }
        if (ok) add([+(x + dx).toFixed(3), yy, +(z + dz).toFixed(3)]);
      }
    }
    return out;
  }

  return { groundAt, blocked, explore };
}
