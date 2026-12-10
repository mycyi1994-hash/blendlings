// The House: level sanity (spots, areas, backdrops), every area and spot reachable on foot from the spawn, and bot
// balance. Run with the house selected (the module reads BLENDLINGS_LEVEL when it loads).
import assert from "node:assert/strict";

process.env.BLENDLINGS_LEVEL = "house";
const R = await import("./room.ts");
const E = await import("./engine.ts");
const { LEVEL, PATCHES, BLOCKED, ZONE_OF, ZONE_NAMES, camoError, catchRadius, perfectLook } = R;

let passed = 0;
const it = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};

it("the house is the level, with 12 areas and at most 250 spots", () => {
  assert.equal(LEVEL.id, "house");
  assert.equal(ZONE_NAMES.length, 12);
  assert.ok(PATCHES.length >= 150 && PATCHES.length <= 250, `${PATCHES.length} spots`);
  PATCHES.forEach((p, i) => assert.equal(p.id, i));
  for (let i = 1; i < PATCHES.length; i++) assert.ok(ZONE_OF[i] >= ZONE_OF[i - 1], "spots are numbered area by area");
  for (let z = 0; z < 12; z++) assert.ok(ZONE_OF.filter((x) => x === z).length >= 8, `${ZONE_NAMES[z]} has enough spots`);
});

it("colours, patterns and sizes are valid; furniture hardly covers any cell", () => {
  for (const p of PATCHES) {
    assert.ok(p.color >= 0 && p.color < 256 && p.back >= 0 && p.back < 256);
    assert.ok([0, 1, 2].includes(p.pattern) && [0, 1, 2].includes(p.backPattern));
    assert.ok(p.hu > 0.1 && p.hv > 0.1, `${p.name} is big enough`);
  }
  const covered = BLOCKED.reduce((n, m) => n + (m ? 1 : 0), 0);
  assert.ok(covered <= 4, `${covered} spots have covered cells`);
});

it("a perfect paint job is perfect camouflage everywhere", () => {
  for (const p of PATCHES) assert.equal(catchRadius(camoError(p, perfectLook(p))), 1);
});

// Walk the map on a 0.2 m grid from the spawn with the game's collision rule (no jumping).
const RADIUS = 0.18;
const BODY_H = 0.9;
const STEP = 0.12;
const solids = [...LEVEL.walls, ...LEVEL.props].map((b) => ({
  x0: b.center[0] - b.size[0] / 2,
  x1: b.center[0] + b.size[0] / 2,
  y0: b.center[1] - b.size[1] / 2,
  y1: b.center[1] + b.size[1] / 2,
  z0: b.center[2] - b.size[2] / 2,
  z1: b.center[2] + b.size[2] / 2,
}));
const B = LEVEL.bounds;
const free = (x: number, z: number) =>
  x > B.x0 + 0.25 && x < B.x1 - 0.25 && z > B.z0 + 0.25 && z < B.z1 - 0.25 &&
  !solids.some((b) => x > b.x0 - RADIUS && x < b.x1 + RADIUS && z > b.z0 - RADIUS && z < b.z1 + RADIUS && b.y1 > STEP && b.y0 < BODY_H);
const G = 0.2;
const key = (i: number, j: number) => `${i},${j}`;
const seen = new Set<string>();
const reach: [number, number][] = [];
{
  const i0 = Math.round(LEVEL.spawn.x / G);
  const j0 = Math.round(LEVEL.spawn.z / G);
  assert.ok(free(i0 * G, j0 * G), "the spawn is free");
  const q: [number, number][] = [[i0, j0]];
  seen.add(key(i0, j0));
  while (q.length) {
    const [i, j] = q.pop()!;
    reach.push([i * G, j * G]);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(i + di, j + dj);
      if (seen.has(k) || !free((i + di) * G, (j + dj) * G)) continue;
      seen.add(k);
      q.push([i + di, j + dj]);
    }
  }
}

it("every area can be walked into from the spawn (doors are wide enough)", () => {
  for (const [z, zn] of LEVEL.zones.entries()) {
    const inside = reach.filter(([x, zz]) => zn.rects.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && zz > z0 && zz < z1));
    assert.ok(inside.length > 40, `${ZONE_NAMES[z]} reachable (${inside.length} grid points)`);
  }
});

it("every spot is within hopping reach of somewhere you can stand", () => {
  const REACH = 3.2;
  const far: string[] = [];
  for (const p of PATCHES) {
    const ok = reach.some(([x, z]) => Math.hypot(p.center[0] - x, p.center[1] - 0.5, p.center[2] - z) < REACH);
    if (!ok) far.push(p.name);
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
  assert.ok(good > bad * 2);
});

console.log(`\n${passed} passing (the house)`);
