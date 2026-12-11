// The House, in either version: level sanity (regions, areas, backdrops), every area reachable from the spawn, every
// place you can walk to has a floor region to hide on, and bot balance. `house` is the practice map (the whole neighbourhood); `home` is the Sepolia map (the house, its
// basement and garden), which must also match the constants compiled into the contract.
// Run: node --experimental-strip-types src/game/house.test.ts [house|home]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const WHICH = process.argv[2] === "home" ? "home" : "house";
process.env.BLENDLINGS_LEVEL = WHICH;
const R = await import("./room.ts");
const E = await import("./engine.ts");
const { LEVEL, PATCHES, ZONE_OF, ZONE_NAMES, GRID_MAP, camoError, catchRadius, hidePosAt, perfectLook, regionBox } = R;

let passed = 0;
const it = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};

const AREAS = WHICH === "home" ? { all: 14, under: 2, min: 60, max: 128 } : { all: 22, under: 3, min: 120, max: 420 };
it(`the ${WHICH} level has ${AREAS.all} areas (${AREAS.under} underground) and ${AREAS.max} regions at most`, () => {
  assert.equal(LEVEL.id, WHICH);
  assert.equal(ZONE_NAMES.length, AREAS.all);
  assert.equal(LEVEL.zones.filter((z) => z.under).length, AREAS.under);
  assert.ok(PATCHES.length >= AREAS.min && PATCHES.length <= AREAS.max, `${PATCHES.length} regions`);
  PATCHES.forEach((p, i) => assert.equal(p.id, i));
  for (let i = 1; i < PATCHES.length; i++) assert.ok(ZONE_OF[i] >= ZONE_OF[i - 1], "regions are numbered area by area");
  for (let z = 0; z < ZONE_NAMES.length; z++) assert.ok(ZONE_OF.filter((x) => x === z).length >= 2, `${ZONE_NAMES[z]} has a floor and a rug or mat at least`);
});

it("colours, patterns and sizes are valid", () => {
  for (const p of PATCHES) {
    assert.ok(p.color >= 0 && p.color < 256 && p.back >= 0 && p.back < 256);
    assert.ok([0, 1, 2].includes(p.pattern) && [0, 1, 2].includes(p.backPattern));
    assert.ok(p.flat && p.hu > 0.1 && p.hv > 0.1, `${p.name} is a flat region`);
  }
});

if (WHICH === "home")
  it("the Sepolia map matches the constants compiled into the contract", () => {
    const sol = readFileSync(new URL("../../../contracts/contracts/Blendlings.sol", import.meta.url), "utf8");
    const num = (name: string) => Number(sol.match(new RegExp(`uint8 public constant ${name} = (\\d+);`))![1]);
    assert.equal(num("REGIONS"), R.REGIONS);
    assert.equal(num("ZONES"), ZONE_NAMES.length);
    assert.equal(sol.match(/REGION_TABLE = hex"([0-9a-f]+)"/)![1], R.regionTable());
    // every region, and every catch box round it, fits the contract's byte grid
    for (const p of PATCHES) {
      const [x0, x1, z0, z1] = regionBox(GRID_MAP, p);
      assert.ok(x0 >= 8 && z0 >= 8 && x1 <= 247 && z1 <= 247, p.name);
    }
  });

it("a perfect paint job is perfect camouflage everywhere", () => {
  for (const p of PATCHES) assert.equal(catchRadius(camoError(p, perfectLook(p))), 3);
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
type Pt = [number, number, number]; // x, y, z
// Breadth-first over a G grid from the spawn with the game's walking: step up at most STEP, drop down any height,
// take steps in halves like the game's substeps. No hopping onto furniture, no climbing.
function explore() {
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
    }
  }
  return out;
}
const reach = explore();

it("every area can be walked into from the spawn, the underground ones down the stairs", () => {
  const fell = reach.filter(([, y]) => y < -10);
  assert.equal(fell.length, 0, `a hole in the ground at ${fell[0]?.map((v) => v.toFixed(2))}`);
  for (const [z, zn] of LEVEL.zones.entries()) {
    const inside = reach.filter(([x, y, zz]) => (zn.under ? y < -1 : y > -1) && zn.rects.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && zz > z0 && zz < z1));
    assert.ok(inside.length > 40, `${ZONE_NAMES[z]} reachable on foot (${inside.length} grid points)`);
  }
});

it("wherever you can walk, there is a floor region under you to hide on (stairs aside)", () => {
  const bare = reach.filter(([x, y, z]) => !hidePosAt(x, y, z));
  // stairs and ramps are the only places with nothing to hide on
  const share = bare.length / reach.length;
  console.log(`      ${reach.length} walkable grid points, ${bare.length} (${(share * 100).toFixed(1)}%) with no region (stairs, ramps)`);
  assert.ok(share < 0.01, `too much of the map has nothing to hide on: ${bare.slice(0, 5).map((p) => p.map((v) => v.toFixed(2)).join(","))}`);
});

it("furniture is out of reach: the game's jump (0.22 m, plus the 0.12 m step) lands on no piece of it", () => {
  const JUMP_TOP = 2.1 ** 2 / (2 * 9.8) + STEP;
  const low: string[] = [];
  for (const b of LEVEL.props) {
    const top = b.center[1] + b.size[1] / 2;
    const under = groundAt(b.center[0], b.center[2], b.center[1] - b.size[1] / 2 + 0.01);
    const h = top - (under < -30 ? 0 : under);
    if (h > STEP && h <= JUMP_TOP) low.push(`${b.mat ?? "prop"} ${h.toFixed(2)} m @ ${b.center[0].toFixed(1)},${b.center[2].toFixed(1)}`);
  }
  assert.deepEqual(low, []);
});

it("every region is a floor you walk onto: no furniture, no hopping or climbing to reach it", () => {
  assert.deepEqual(PATCHES.filter((p) => p.furniture).map((p) => p.name), []);
  const away: string[] = [];
  for (const p of PATCHES) {
    const [x0, x1, z0, z1] = R.patchRect(p);
    const ok = reach.some(([x, y, z]) => x >= x0 - 0.15 && x <= x1 + 0.15 && z >= z0 - 0.15 && z <= z1 + 0.15 && Math.abs(y - p.center[1]) < 0.2);
    if (!ok) away.push(`${p.name} @ ${p.center.map((v) => v.toFixed(1)).join(",")}`);
  }
  assert.deepEqual(away, []);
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
      const [x0, x1, z0, z1] = regionBox(GRID_MAP, p);
      E.hide(ww, E.ME, { region: p.id, gx: (x0 + x1) >> 1, gz: (z0 + z1) >> 1, ...look });
      let beats = 0;
      while (beats < 400 && !E.tick(ww, r).youWereCaught) beats++;
      total += beats;
    }
    return total / 40;
  };
  const good = survive(false);
  const bad = survive(true);
  console.log(`      you stay hidden ${good.toFixed(0)} beats with perfect paint, ${bad.toFixed(0)} with sloppy paint`);
  // a perfect paint job has a 1.5 m box and bots rarely spot it; a sloppy one has a 3.5 m box and is easy to spot
  assert.ok(good > bad * 1.5);
});

console.log(`\n${passed} passing (the ${WHICH})`);
