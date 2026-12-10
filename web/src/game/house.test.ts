// The House, in either version: level sanity (spots, areas, backdrops), every area and spot reachable from the spawn,
// and bot balance. `house` is the practice map (the whole neighbourhood); `home` is the Sepolia map (the house, its
// basement and garden), which must also match the constants compiled into the contract.
// Run: node --experimental-strip-types src/game/house.test.ts [house|home]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const WHICH = process.argv[2] === "home" ? "home" : "house";
process.env.BLENDLINGS_LEVEL = WHICH;
const R = await import("./room.ts");
const E = await import("./engine.ts");
const { LEVEL, PATCHES, BLOCKED, ZONE_OF, ZONE_NAMES, camoError, catchRadius, perfectLook } = R;

let passed = 0;
const it = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};

const AREAS = WHICH === "home" ? { all: 14, under: 2, min: 128, max: 128 } : { all: 22, under: 3, min: 300, max: 420 };
it(`the ${WHICH} level has ${AREAS.all} areas (${AREAS.under} underground) and ${AREAS.max} spots at most`, () => {
  assert.equal(LEVEL.id, WHICH);
  assert.equal(ZONE_NAMES.length, AREAS.all);
  assert.equal(LEVEL.zones.filter((z) => z.under).length, AREAS.under);
  assert.ok(PATCHES.length >= AREAS.min && PATCHES.length <= AREAS.max, `${PATCHES.length} spots`);
  PATCHES.forEach((p, i) => assert.equal(p.id, i));
  for (let i = 1; i < PATCHES.length; i++) assert.ok(ZONE_OF[i] >= ZONE_OF[i - 1], "spots are numbered area by area");
  for (let z = 0; z < ZONE_NAMES.length; z++) assert.ok(ZONE_OF.filter((x) => x === z).length >= 8, `${ZONE_NAMES[z]} has enough spots`);
});

it("colours, patterns and sizes are valid; furniture hardly covers any cell", () => {
  for (const p of PATCHES) {
    assert.ok(p.color >= 0 && p.color < 256 && p.back >= 0 && p.back < 256);
    assert.ok([0, 1, 2].includes(p.pattern) && [0, 1, 2].includes(p.backPattern));
    assert.ok(p.hu > 0.15 && p.hv > 0.15, `${p.name} is big enough`);
  }
  const covered = BLOCKED.reduce((n, m) => n + (m ? 1 : 0), 0);
  // the contract has no lookup of covered cells, so the Sepolia map has none
  assert.ok(covered <= (WHICH === "home" ? 0 : 4), `${covered} spots have covered cells`);
});

if (WHICH === "home")
  it("the Sepolia map matches the constants compiled into the contract", () => {
    const sol = readFileSync(new URL("../../../contracts/contracts/Blendlings.sol", import.meta.url), "utf8");
    const num = (name: string) => Number(sol.match(new RegExp(`uint8 public constant ${name} = (\\d+);`))![1]);
    assert.equal(num("PATCHES"), PATCHES.length);
    assert.equal(num("ZONES"), ZONE_NAMES.length);
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    const spots = sol.match(/SPOTS =\s*hex"([0-9a-f]+)"/)![1];
    assert.equal(spots, PATCHES.map((p) => hex(p.color) + hex(p.back) + hex(p.pattern) + hex(p.backPattern)).join(""));
    const ranges = sol.match(/ZONE_RANGE = \[([^\]]+)\]/)![1].split(",").map((x) => Number(x.trim()));
    assert.deepEqual(ranges.slice(0, ZONE_NAMES.length), R.ZONE_RANGES.map(([a, b]) => a | (b << 8)));
    assert.ok(ranges.slice(ZONE_NAMES.length).every((x) => x === 0));
    // areas are back-to-back ranges covering every spot
    R.ZONE_RANGES.forEach(([a, b], z) => assert.equal(a, z ? R.ZONE_RANGES[z - 1][1] : 0));
    assert.equal(R.ZONE_RANGES.at(-1)![1], PATCHES.length);
  });

it("a perfect paint job is perfect camouflage everywhere", () => {
  for (const p of PATCHES) assert.equal(catchRadius(camoError(p, perfectLook(p))), 1);
});

// Explore the map from the spawn with the game's own movement rules. Every area must be reachable on foot (stairs, the
// pool and the underground included); every spot must be in reach of somewhere you can stand or climb to.
const RADIUS = 0.13;
const BODY_H = 0.63;
const STEP = 0.12;
type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
const solids: Box[] = [...LEVEL.walls, ...LEVEL.props].map((b) => ({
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
const B = LEVEL.bounds;
const groundAt = (x: number, z: number, y: number) => {
  let g = -40;
  for (const b of near(x, z)) if (x > b.x0 - 0.05 && x < b.x1 + 0.05 && z > b.z0 - 0.05 && z < b.z1 + 0.05 && b.y1 <= y + STEP) g = Math.max(g, b.y1);
  return g;
};
const blocked = (x: number, z: number, y: number) =>
  x < B.x0 + 0.25 || x > B.x1 - 0.25 || z < B.z0 + 0.25 || z > B.z1 - 0.25 ||
  near(x, z).some((b) => x > b.x0 - RADIUS && x < b.x1 + RADIUS && z > b.z0 - RADIUS && z < b.z1 + RADIUS && b.y1 > y + STEP && b.y0 < y + BODY_H);
const G = 0.25;
const ceilingAt = (x: number, z: number, y: number) => {
  let h = 200;
  for (const c of LEVEL.ceilings) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && c.h > y + 0.3 && c.h < h) h = c.h;
  return h;
};
const solidAt = (x: number, y: number, z: number) => {
  let top: Box | null = null;
  for (const b of near(x, z)) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && y > b.y0 && y < b.y1 && (!top || b.y1 > top.y1)) top = b;
  return top;
};
type Pt = [number, number, number]; // x, y, z
// The game's climb (scene.ts climbTick): grab the wall ahead, go up while there is wall above you and room under the
// ceiling, then climb onto the top (deep enough) or over it (thin) if there is room. Returns where you hung on the
// way up, and where you land if you get over.
function climb(x: number, z: number, y: number, ux: number, uz: number): { hang: Pt[]; land?: Pt } | null {
  let b: Box | null = null;
  for (const ahead of [0.06, 0.14, 0.22])
    for (const f of [0.2, 0.5, 0.85]) b ??= solidAt(x + ux * (RADIUS + ahead), y + f * BODY_H, z + uz * (RADIUS + ahead));
  if (!b || b.y1 <= y + STEP) return null;
  const face = ux > 0 ? b.x0 : ux < 0 ? b.x1 : uz > 0 ? b.z0 : b.z1;
  const px = ux ? face - ux * (RADIUS + 0.02) : x;
  const pz = uz ? face - uz * (RADIUS + 0.02) : z;
  const cx = px + ux * (RADIUS + 0.06);
  const cz = pz + uz * (RADIUS + 0.06);
  const top = ceilingAt(px, pz, y) - BODY_H - 0.03;
  const hang: Pt[] = [];
  for (let yy = y; ; ) {
    const ny = Math.min(yy + 0.1, top);
    const low = solidAt(cx, ny + 0.15 * BODY_H, cz);
    const upper = solidAt(cx, ny + 0.6 * BODY_H, cz) || solidAt(cx, ny + 0.95 * BODY_H, cz);
    if (upper) {
      if (ny <= yy) return { hang };
      yy = ny;
      hang.push([px, yy, pz]);
      continue;
    }
    if (!low) return { hang };
    const depth = ux ? low.x1 - low.x0 : low.z1 - low.z0;
    const d = depth >= 2 * RADIUS ? Math.min(RADIUS + 0.12, depth / 2) : depth + RADIUS + 0.06;
    const tx = ux ? face + ux * d : px;
    const tz = uz ? face + uz * d : pz;
    if (blocked(tx, tz, low.y1) || ceilingAt(tx, tz, low.y1) - low.y1 <= BODY_H + 0.05) return { hang };
    return { hang, land: [tx, groundAt(tx, tz, low.y1), tz] };
  }
}
// Breadth-first over a G grid from the spawn: walk (step up at most STEP, drop down any height, take steps in halves
// like the game's substeps), and with `climbs`, also climb any wall you bump into.
function explore(climbs: boolean) {
  const seen = new Set<string>();
  const out: Pt[] = [];
  const x0 = +(Math.round(LEVEL.spawn.x / G) * G).toFixed(3);
  const z0 = +(Math.round(LEVEL.spawn.z / G) * G).toFixed(3);
  const q: Pt[] = [[x0, groundAt(x0, z0, 0.3), z0]];
  assert.ok(!blocked(x0, z0, q[0][1]), "the spawn is free");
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
      else if (climbs) {
        const c = climb(x, z, y, Math.sign(dx), Math.sign(dz));
        if (!c) continue;
        for (const h of c.hang) hangs.push(h);
        if (c.land) {
          // carry on from the nearest free grid point at the same height, so landings don't each start a new lattice
          const [lx, ly, lz] = c.land;
          out.push(c.land);
          const fx = Math.floor(lx / G) * G;
          const fz = Math.floor(lz / G) * G;
          const snap = [[fx, fz], [fx + G, fz], [fx, fz + G], [fx + G, fz + G]]
            .map(([sx, sz]) => [+sx.toFixed(3), +sz.toFixed(3)])
            .filter(([sx, sz]) => !blocked(sx, sz, ly) && Math.abs(groundAt(sx, sz, ly + 0.01) - ly) < 0.01)
            .sort((a, b) => Math.hypot(a[0] - lx, a[1] - lz) - Math.hypot(b[0] - lx, b[1] - lz))[0];
          if (snap) add([snap[0], ly, snap[1]]);
        }
      }
    }
  }
  return out;
}
const hangs: Pt[] = [];
const reach = explore(false);
const climbReach = [...explore(true), ...hangs];

it("every area can be walked into from the spawn, the underground ones down the stairs", () => {
  const fell = reach.filter(([, y]) => y < -10);
  assert.equal(fell.length, 0, `a hole in the ground at ${fell[0]?.map((v) => v.toFixed(2))}`);
  for (const [z, zn] of LEVEL.zones.entries()) {
    const inside = reach.filter(([x, y, zz]) => (zn.under ? y < -1 : y > -1) && zn.rects.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && zz > z0 && zz < z1));
    assert.ok(inside.length > 40, `${ZONE_NAMES[z]} reachable on foot (${inside.length} grid points)`);
  }
});

it("every spot is within hopping reach of somewhere you can stand or hang", () => {
  const REACH = 3.2;
  const far: string[] = [];
  for (const p of PATCHES) {
    const ok = climbReach.some(([x, y, z]) => Math.hypot(p.center[0] - x, p.center[1] - (y + 0.35), p.center[2] - z) < REACH);
    if (!ok) far.push(`${p.name} @ ${p.center.map((v) => v.toFixed(1)).join(",")}`);
  }
  assert.deepEqual(far, []);
});

it("balance: bots catch and escape; good paint keeps you hidden longer", () => {
  const rng = E.mulberry32(7);
  const w = E.newWorld(rng, 4);
  for (let i = 0; i < 5000; i++) E.tick(w, rng);
  const catches = Object.values(w.players).reduce((n, p) => n + p.catches, 0);
  const escapes = Object.values(w.players).reduce((n, p) => n + p.escapes, 0);
  console.log(`      bot play over 5000 beats: ${catches} catches, ${escapes} escapes`);
  assert.ok(catches > 50 && escapes > 50);
  const survive = (sloppy: boolean) => {
    let total = 0;
    for (let trial = 0; trial < 40; trial++) {
      const r = E.mulberry32(100 + trial);
      const ww = E.newWorld(r, 4);
      const p = PATCHES[Math.floor(r() * PATCHES.length)];
      const look = perfectLook(p);
      if (sloppy) look.paints = look.paints.map((c) => (c + 40) % 256);
      E.hide(ww, E.ME, { patch: p.id, cell: 5, ...look });
      let beats = 0;
      while (beats < 400 && !E.tick(ww, r).youWereCaught) beats++;
      total += beats;
    }
    return total / 40;
  };
  const good = survive(false);
  const bad = survive(true);
  console.log(`      you stay hidden ${good.toFixed(0)} beats with perfect paint, ${bad.toFixed(0)} with sloppy paint`);
  // at cell 5 a perfect paint job is caught from 9 of 16 cells, a sloppy one from all 16
  assert.ok(good > bad * 1.5);
});

console.log(`\n${passed} passing (the ${WHICH})`);
