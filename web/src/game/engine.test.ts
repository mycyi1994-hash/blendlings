// Run with: npm test   (plain Node, no test framework)
import assert from "node:assert/strict";
import { ME, hatch, hide, mulberry32, newWorld, probe, slipAway, tick, type World } from "./engine.ts";
import { HIDE_STAKE, PEEK_COST, POUNCE_COST, START_SEEDS, isBlended, splitFee, terrainAt, tilesOf } from "./rules.ts";

let passed = 0;
const it = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};

const total = (w: World) =>
  Object.values(w.players).reduce((a, p) => a + p.seeds, 0) + w.slots.reduce((a, s) => a + (s?.bounty ?? 0), 0);

it("layout matches the contract: 49 tiles, four terrains", () => {
  assert.equal([0, 1, 2, 3].reduce((a, t) => a + tilesOf(t as 0).length, 0), 49);
  assert.deepEqual([0, 1, 2, 3].map((t) => tilesOf(t as 0).length), [22, 11, 10, 6]);
});

it("fee split matches the contract (dust to the first hider)", () => {
  assert.deepEqual(splitFee(10, 3), [4, 3, 3]);
  assert.deepEqual(splitFee(30, 8), [9, 3, 3, 3, 3, 3, 3, 3]);
});

it("peek rustles a camouflaged Blendling and pounce catches it", () => {
  const rng = mulberry32(1);
  const w = newWorld(rng, 0);
  const skin = hatch(w, rng);
  const tile = tilesOf(skin as 0)[0];
  hide(w, tile);
  assert.ok(isBlended(tile, skin));
  const peek = probe(w, "Pip", tile, false);
  assert.equal(peek.rustle, true);
  assert.equal(peek.caught.length, 0);
  const pounce = probe(w, "Pip", tile, true);
  assert.equal(pounce.caught.length, 1);
  assert.equal(pounce.caught[0].bounty, HIDE_STAKE + PEEK_COST + POUNCE_COST);
});

it("peek catches an exposed Blendling", () => {
  const rng = mulberry32(2);
  const w = newWorld(rng, 0);
  const skin = hatch(w, rng);
  const tile = [...Array(49).keys()].find((t) => terrainAt(t) !== skin)!;
  hide(w, tile);
  assert.equal(probe(w, "Pip", tile, false).caught.length, 1);
});

it("slipping away pays the bounty", () => {
  const rng = mulberry32(3);
  const w = newWorld(rng, 0);
  hatch(w, rng);
  hide(w, 5);
  probe(w, "Pip", 6, false);
  assert.equal(slipAway(w), HIDE_STAKE + PEEK_COST);
  assert.equal(w.players[ME].seeds, START_SEEDS + PEEK_COST);
});

it("seeds are conserved over a long simulated game (except refills)", () => {
  const rng = mulberry32(42);
  const w = newWorld(rng, 5);
  let expected = total(w);
  for (let i = 0; i < 2000; i++) {
    const before = Object.values(w.players).reduce((a, p) => a + p.seeds, 0);
    const beforeTotal = total(w);
    tick(w, rng);
    const after = total(w);
    const refills = after - beforeTotal;
    assert.ok(refills === 0 || refills % 150 === 0, `unexpected seed delta ${refills} (${before})`);
    expected += refills;
    assert.equal(after, expected);
    assert.ok(w.slots.every((s) => !s || s.bounty >= HIDE_STAKE));
  }
});

console.log(`\n${passed} passing`);
