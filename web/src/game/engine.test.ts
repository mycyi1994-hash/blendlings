// Run with: npm test   (plain Node, no test framework)
import assert from "node:assert/strict";
import { HIDE_STAKE, ME, SCAN_COST, SEEK_COST, START_SEEDS, hide, mulberry32, newWorld, scan, seek, slipAway, tick, type World } from "./engine.ts";
import { readFileSync } from "node:fs";
import { BLOCKED, FURNITURE_FROM, PATCHES, ZONE_MASKS, ZONE_OF, camoError, catchRadius, cellAt, cellPoint, isCaught } from "./room.ts";

// Patches with no furniture over them, so the plain radius rules apply.
const CLEAR = PATCHES.filter((p) => BLOCKED[p.id] === 0).map((p) => p.id);
const CLEAR_FURNITURE = CLEAR.filter((id) => id >= FURNITURE_FROM);

let passed = 0;
const it = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};
const total = (w: World) =>
  Object.values(w.players).reduce((a, p) => a + p.seeds, 0) + w.slots.reduce((a, s) => a + (s?.bounty ?? 0), 0);

it("the room has 64 patches with valid colours and patterns", () => {
  assert.equal(PATCHES.length, 64);
  for (const p of PATCHES) {
    assert.ok(p.color >= 0 && p.color < 256);
    assert.ok([0, 1, 2].includes(p.pattern));
  }
});

it("room data matches the constants compiled into the contract", () => {
  const sol = readFileSync(new URL("../../../contracts/contracts/Blendlings.sol", import.meta.url), "utf8");
  const colors = sol.match(/PATCH_COLORS =\s*hex"([0-9a-f]+)"/)![1];
  assert.equal(colors, PATCHES.map((p) => p.color.toString(16).padStart(2, "0")).join(""));
  const blocked = sol.match(/BLOCKED = \[([^\]]+)\]/)![1].split(",").map((x) => Number(x.trim()));
  assert.deepEqual(blocked, BLOCKED);
  const zones = sol.match(/ZONE_MASK = \[([^\]]+)\]/)![1].split(",").map((x) => BigInt(x.trim()));
  assert.deepEqual(zones, ZONE_MASKS);
  for (const [name, pat] of [["PATTERN_PLAIN", 0], ["PATTERN_STRIPES", 1], ["PATTERN_DOTS", 2]] as const) {
    const m = BigInt(sol.match(new RegExp(`${name} = (\\d+)`))![1]);
    for (const p of PATCHES) assert.equal(((m >> BigInt(p.id)) & 1n) === 1n, p.pattern === pat, `${name} ${p.id}`);
  }
});

it("a hider under furniture is caught anywhere on that patch", () => {
  const patch = BLOCKED.findIndex((m) => m !== 0);
  const cell = [...Array(16).keys()].find((c) => (BLOCKED[patch] >> c) & 1)!;
  const far = cell < 8 ? 15 : 0;
  assert.equal(isCaught({ patch, cell, radius: 1 }, { patch, cell: far }), true);
});

it("the new furniture adds hideable surfaces: 28 room surfaces + 36 on furniture", () => {
  assert.equal(PATCHES.filter((p) => p.id >= FURNITURE_FROM).length, 36);
  assert.ok(CLEAR_FURNITURE.length >= 30);
});

it("cellAt inverts cellPoint on every patch", () => {
  for (const p of PATCHES) for (let c = 0; c < 16; c++) assert.equal(cellAt(p, cellPoint(p, c)), c, `${p.id}/${c}`);
});

it("camouflage: perfect paint gives radius 1, sloppy gives 3", () => {
  const p = PATCHES[20];
  assert.equal(catchRadius(camoError(p, p.color, p.pattern)), 1);
  const opposite = ((((p.color >> 3) + 16) % 32) << 3) | (p.color & 7);
  assert.equal(catchRadius(camoError(p, opposite, (p.pattern + 1) % 3)), 3);
  // hue wraps around the wheel
  const q = { ...p, color: 0 };
  assert.equal(camoError(q, 31 << 3, q.pattern), 1); // hue wraps around the wheel
  assert.equal(catchRadius(camoError(q, (2 << 3) | 1, q.pattern)), 2); // three steps off
  assert.equal(catchRadius(camoError(q, 0, (q.pattern + 1) % 3)), 2); // right colour, wrong pattern
});

it("catch region is a Chebyshev square of the radius", () => {
  const [a, b] = CLEAR;
  const h = { patch: a, cell: 5, radius: 1 }; // row 1, col 1
  assert.equal(isCaught(h, { patch: a, cell: 10 }), true);
  assert.equal(isCaught(h, { patch: a, cell: 15 }), false);
  assert.equal(isCaught(h, { patch: b, cell: 5 }), false);
  assert.equal(isCaught({ ...h, radius: 3 }, { patch: a, cell: 15 }), true);
});

it("a full round: hide, get found, bounty and fees add up", () => {
  const rng = mulberry32(1);
  const w = newWorld(rng, 0);
  const p = PATCHES[CLEAR_FURNITURE[0]];
  hide(w, ME, { patch: p.id, cell: 5, paint: p.color, pattern: p.pattern });
  const miss = seek(w, "Pip", [{ patch: p.id, cell: 15 }]);
  assert.equal(miss.caught.length, 0);
  assert.equal(miss.rustles, 1);
  const hit = seek(w, "Pip", [{ patch: CLEAR[0], cell: 0 }, { patch: p.id, cell: 6 }]);
  assert.equal(hit.caught.length, 1);
  assert.equal(hit.caught[0].bounty, HIDE_STAKE + 2 * SEEK_COST);
  assert.equal(hit.rustles, 0b10);
});

it("a scan counts other hiders per zone and pays the hiders", () => {
  const rng = mulberry32(9);
  const w = newWorld(rng, 0);
  const couch = PATCHES.find((p) => p.name === "Couch seat")!;
  const arm = PATCHES.find((p) => p.name === "Armchair seat")!;
  hide(w, "Pip", { patch: couch.id, cell: 0, paint: 0, pattern: 0 });
  hide(w, "Fern", { patch: arm.id, cell: 0, paint: 0, pattern: 0 });
  hide(w, ME, { patch: couch.id, cell: 3, paint: 0, pattern: 0 });
  const counts = scan(w, "Mossy", [ZONE_OF[couch.id], ZONE_OF[arm.id]]);
  assert.deepEqual(counts, [2, 1]);
  assert.deepEqual(scan(w, ME, [ZONE_OF[couch.id]]), [1]); // never counts yourself
  assert.equal(w.players[ME].seeds, START_SEEDS - HIDE_STAKE - SCAN_COST);
});

it("slipping away pays the bounty", () => {
  const rng = mulberry32(3);
  const w = newWorld(rng, 0);
  hide(w, ME, { patch: CLEAR[0], cell: 0, paint: 0, pattern: 0 });
  seek(w, "Pip", [{ patch: CLEAR[1], cell: 0 }]);
  assert.equal(slipAway(w, ME), HIDE_STAKE + SEEK_COST);
  assert.equal(w.players[ME].seeds, START_SEEDS + SEEK_COST);
});

it("seeds are conserved over a long simulated game (except refills)", () => {
  const rng = mulberry32(42);
  const w = newWorld(rng, 4);
  let expected = total(w);
  for (let i = 0; i < 3000; i++) {
    const before = total(w);
    tick(w, rng);
    const delta = total(w) - before;
    assert.ok(delta % 150 === 0, `unexpected seed delta ${delta}`);
    expected += delta;
    assert.equal(total(w), expected);
  }
});

it("balance: in bot play, hiders get found sometimes but not always", () => {
  const rng = mulberry32(7);
  const w = newWorld(rng, 4);
  let catches = 0;
  let escapes = 0;
  for (let i = 0; i < 5000; i++) {
    const before = w.feed[0]?.id;
    tick(w, rng);
    for (const f of w.feed) {
      if (f.id === before) break;
      if (f.kind === "catch") catches++;
      if (f.kind === "escape") escapes++;
    }
  }
  console.log(`      bot play over 5000 beats: ${catches} catches, ${escapes} escapes`);
  assert.ok(catches > 20 && escapes > 20);
});

console.log(`\n${passed} passing`);
