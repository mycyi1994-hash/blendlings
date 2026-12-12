// Run with: npm test   (plain Node, no test framework)
// The game rules, on the practice map (The House and its neighbourhood): where you stand, how paint sets the catch
// box, rustles, scans, bounties. The onchain map and its contract constants are checked in house.test.ts.
import assert from "node:assert/strict";
import type { World } from "./engine.ts";
import type { Look } from "./room.ts";

process.env.BLENDLINGS_LEVEL = "house";
const E = await import("./engine.ts");
const { CLOSE_BONUS, HIDE_STAKE, ME, SCAN_COST, SEEK_COST, START_SEEDS, hide, look, mulberry32, newWorld, scan, slipAway, tick } = E;
/** A whole seek the way a player does it: pay to look, then fire. */
const seek = (w: World, who: string, shots: Parameters<typeof E.seek>[2]) => (look(w, who, 0), E.seek(w, who, shots));
const R = await import("./room.ts");
const { GRID_MAP, PATCHES, ZONE_OF, camoError, catchRadius, gridX, gridZ, hidePosAt, inRegion, isCaught, perfectLook, regionBox, tileOf, wasHit, worldX, worldZ } = R;

const plain = (paint = 0, pattern = 0): Look => ({ paints: [paint, paint, paint, paint], patterns: [pattern, pattern, pattern, pattern], pose: 0 });
const named = (name: string) => PATCHES.find((p) => p.name === name)!;
/** A grid step well inside a region. */
const middle = (id: number) => {
  const [x0, x1, z0, z1] = regionBox(GRID_MAP, PATCHES[id]);
  return { region: id, gx: (x0 + x1) >> 1, gz: (z0 + z1) >> 1 };
};

let passed = 0;
const it = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
};
const total = (w: World) =>
  Object.values(w.players).reduce((a, p) => a + p.seeds, 0) + w.slots.reduce((a, s) => a + (s?.bounty ?? 0), 0);

it("regions are flat rectangles with valid colours and patterns", () => {
  for (const p of PATCHES) {
    assert.ok(p.flat && p.normal[1] === 1, `${p.name} is flat`);
    assert.ok(p.color >= 0 && p.color < 256 && p.back >= 0 && p.back < 256);
    assert.ok([0, 1, 2].includes(p.pattern) && [0, 1, 2].includes(p.backPattern));
    const [x0, x1, z0, z1] = regionBox(GRID_MAP, p);
    assert.ok(x0 <= x1 && z0 <= z1, `${p.name} covers a grid step`);
  }
});

it("the eyedropper: every paint maps back to itself, and a slightly lit colour to the paint next to it", () => {
  for (let c = 0; c < 256; c++) assert.equal(R.nearestPaint(R.paintRgb(c)), c);
  const c = R.paintOf(5, 3);
  const lit = R.paintRgb(c).map((v) => Math.min(255, v + 12)) as [number, number, number];
  const got = R.nearestPaint(lit);
  assert.equal(got >> 3, 5);
  assert.ok((got & 7) - 3 <= 1 && (got & 7) >= 3);
});

it("the grid: 0.5 m steps, world and grid convert both ways, underground gets its own rows", () => {
  for (const x of [-30, -0.26, 0, 12.3, 60]) assert.ok(Math.abs(worldX(GRID_MAP, gridX(GRID_MAP, x)) - x) <= 0.25);
  for (const z of [-20, 0.1, 30]) {
    assert.ok(Math.abs(worldZ(GRID_MAP, gridZ(GRID_MAP, z, 0)) - z) <= 0.25);
    const under = gridZ(GRID_MAP, z, -3);
    assert.ok(under >= GRID_MAP.underDz, "a basement step is in the underground rows");
    assert.ok(Math.abs(worldZ(GRID_MAP, under) - z) <= 0.25);
  }
});

it("you hide on whatever region you stand on: a rug over the floor, the floor next to it", () => {
  const rug = named("Living room rug");
  const [x, y, z] = rug.center;
  assert.equal(hidePosAt(x, y, z)!.region, rug.id);
  // a little off the rug: the floorboards under it
  const [rx0, , rz0] = R.patchRect(rug);
  const off = hidePosAt(rx0 - 0.4, y - 0.02, rz0 + 0.5)!;
  assert.equal(PATCHES[off.region].ground, true);
  assert.notEqual(off.region, rug.id);
  // furniture is scenery: the sofa seat is no region, and up on it (if you got there) you can't hide
  assert.equal(PATCHES.some((p) => p.name === "Sofa seat"), false);
  const seat = R.LEVEL.scenery!.find((p) => p.name === "Sofa seat")!;
  assert.equal(hidePosAt(seat.center[0], seat.center[1], seat.center[2]), null);
  // nothing under you (out of the map): you can't hide
  assert.equal(hidePosAt(-500, 0, -500), null);
});

it("camouflage: perfect paint gives a one-step box, sloppy three steps; the worst part counts; poses never matter", () => {
  const p = named("Kitchen rug");
  assert.equal(catchRadius(camoError(p, perfectLook(p))), 1);
  const opposite = ((((p.color >> 3) + 16) % 32) << 3) | (p.color & 7);
  assert.equal(catchRadius(camoError(p, plain(opposite, (p.pattern + 1) % 3))), 3);
  const q = { ...p, color: 0, back: 0, backPattern: p.pattern };
  assert.equal(camoError(q, plain(31 << 3, q.pattern)), 1); // hue wraps around the wheel
  assert.equal(catchRadius(camoError(q, plain((2 << 3) | 1, q.pattern))), 2); // three steps off
  assert.equal(catchRadius(camoError(q, plain(0, (q.pattern + 1) % 3))), 2); // right colour, wrong pattern
  const look = perfectLook(p);
  look.paints[0] = ((((p.back >> 3) + 8) % 32) << 3) | (p.back & 7);
  assert.equal(catchRadius(camoError(p, look)), 3);
  assert.equal(camoError(p, { ...perfectLook(p), pose: 5 }), 0);
});

it("per-part paint: legs match the floor, the rest the backdrop behind you", () => {
  const p = PATCHES.find((x) => x.back !== x.color && x.backName !== x.name)!;
  assert.equal(catchRadius(camoError(p, perfectLook(p))), 1);
  assert.ok(camoError(p, plain(p.color, p.pattern)) >= 2, "painting everything like the floor gives the upper body away");
});

it("a ball catches inside the square box of the radius; outside its region a hider is caught by any ball", () => {
  const h = { gx: 100, gz: 100, radius: 3, inside: true };
  assert.equal(isCaught(h, { gx: 103, gz: 97 }), true);
  assert.equal(isCaught(h, { gx: 104, gz: 100 }), false);
  assert.equal(isCaught({ ...h, radius: 7 }, { gx: 107, gz: 93 }), true);
  assert.equal(isCaught({ ...h, inside: false }, { gx: 255, gz: 255 }), true);
  // the engine works it out the same way: claiming a region you are not in is a giveaway
  const w = newWorld(mulberry32(5), 0);
  const rug = named("Living room rug");
  const at = middle(rug.id);
  const s = hide(w, ME, { ...at, gx: at.gx + 200, ...perfectLook(rug) });
  assert.equal(s.inside, false);
  assert.equal(seek(w, "Pip", [{ gx: 0, gz: 0 }]).caught.length, 1);
});

it("a full round: hide, a rustle in the same 8 m square, get found; bounty and fees add up", () => {
  const w = newWorld(mulberry32(1), 0);
  const rug = named("Kitchen rug");
  const at = middle(rug.id);
  const look = perfectLook(rug);
  hide(w, ME, { ...at, ...look });
  // 4 steps away (2 m): a miss, but the same 8 m square rustles... unless the square ends in between
  const near = { gx: at.gx + 4, gz: at.gz };
  const miss = seek(w, "Pip", [near]);
  assert.equal(miss.caught.length, 0);
  assert.equal(miss.rustles, tileOf(near.gx, near.gz) === tileOf(at.gx, at.gz) ? 1 : 0);
  const hit = seek(w, "Pip", [{ gx: at.gx + 40, gz: at.gz }, { gx: at.gx - 1, gz: at.gz + 1 }]);
  assert.equal(hit.caught.length, 1);
  // the test seeker looks into area 0 before each round: a close call pays when that is the rug's area
  assert.equal(hit.caught[0].bounty, HIDE_STAKE + 2 * SEEK_COST + (ZONE_OF[rug.id] === 0 ? 2 * CLOSE_BONUS : 0));
  assert.equal(hit.rustles & 0b10, 0b10);
  // the reveal says which ball found you
  assert.equal(wasHit(hit.caught[0], { gx: at.gx - 1, gz: at.gz + 1 }), true);
  assert.equal(wasHit(hit.caught[0], { gx: at.gx + 40, gz: at.gz }), false);
});

it("a look shows one area: who hides there, as painted; the rest of the house stays dark; every look costs the fee", () => {
  const w = newWorld(mulberry32(2), 0);
  const zoneOf = (region: number) => R.ZONE_OF[region];
  const a = PATCHES[0];
  const b = PATCHES.find((p) => zoneOf(p.id) !== zoneOf(a.id))!;
  const empty = [...Array(R.ZONE_NAMES.length).keys()].find((z) => z !== zoneOf(a.id) && z !== zoneOf(b.id))!;
  hide(w, "Pip", { ...middle(a.id), ...plain() });
  hide(w, "Fern", { ...middle(b.id), ...plain(), extra: { yaw: 1, ox: 0, oz: 0, mini: true, brush: null } });
  assert.throws(() => E.seek(w, ME, [{ gx: 0, gz: 0 }]), /Look/);
  assert.deepEqual(E.targetsOf(w, ME), []);

  look(w, ME, zoneOf(a.id));
  assert.deepEqual(E.targetsOf(w, ME).map((t) => t.name), ["Pip"]);
  assert.equal(w.players[ME].seeds, START_SEEDS - SEEK_COST);
  look(w, ME, empty);
  assert.deepEqual(E.targetsOf(w, ME).map((t) => t.name), ["Pip"], "an empty area costs the fee and shows nobody new");
  look(w, ME, zoneOf(b.id));
  const seen = E.targetsOf(w, ME);
  assert.deepEqual(seen.map((t) => t.name), ["Pip", "Fern"], "what an earlier look showed stays shown");
  assert.equal(seen[1].extra?.mini, true);
  assert.equal(w.players[ME].seeds, START_SEEDS - 3 * SEEK_COST);
  assert.equal(w.slots[0]!.bounty + w.slots[1]!.bounty, 2 * HIDE_STAKE + 3 * SEEK_COST + 2 * CLOSE_BONUS, "the fees went to the hiders, and a close call to each");

  // several areas in one look: the fee for each, and never more than three
  const w2 = newWorld(mulberry32(2), 0);
  hide(w2, "Pip", { ...middle(a.id), ...plain() });
  hide(w2, "Fern", { ...middle(b.id), ...plain() });
  look(w2, ME, [zoneOf(a.id), zoneOf(b.id)]);
  assert.deepEqual(E.targetsOf(w2, ME).map((t) => t.name), ["Pip", "Fern"]);
  assert.equal(w2.players[ME].seeds, START_SEEDS - 2 * SEEK_COST);
  assert.throws(() => look(w2, ME, [0, 1, 2, 3]), /1 to 3/);
  assert.throws(() => look(w2, ME, []), /1 to 3/);

  // one ticket, one seek
  E.seek(w, ME, [{ gx: 0, gz: 0 }]);
  assert.throws(() => E.seek(w, ME, [{ gx: 0, gz: 0 }]), /Look/);
  // someone else in the slot is not who you saw there
  w.now += 500;
  slipAway(w, "Pip");
  hide(w, "Clover", { ...middle(a.id), ...plain() });
  assert.deepEqual(E.targetsOf(w, ME).map((t) => t.name), ["Fern"]);
});

it("extras ride along with a hide and come back with a catch, and never move a hider off their grid step", () => {
  const w = newWorld(mulberry32(4), 0);
  const at = middle(0);
  const extra = { yaw: 1.2, ox: 0.2, oz: -0.2, mini: true, brush: new Uint8Array([1, 2, 3]) };
  hide(w, "Pip", { ...at, ...plain(), extra });
  const got = seek(w, ME, [{ gx: at.gx, gz: at.gz }]).caught[0];
  assert.deepEqual(got.extra, extra);
  const [x, , z] = R.hideWorld({ ...at, extra: { ...extra, ox: 9, oz: -9 } });
  assert.ok(Math.abs(x - worldX(GRID_MAP, at.gx)) <= 0.25 && Math.abs(z - worldZ(GRID_MAP, at.gz)) <= 0.25);
  const e = R.extraAt(x, z, 0, 0.5);
  assert.ok(Math.abs(e.ox) <= 0.25 && Math.abs(e.oz) <= 0.25 && e.yaw === 0.5 && !e.mini);
});

it("a scan counts other hiders per area and pays the hiders", () => {
  const w = newWorld(mulberry32(9), 0);
  const sofa = named("Living room rug");
  const bed = named("Bedroom rug");
  hide(w, "Pip", { ...middle(sofa.id), ...plain() });
  hide(w, "Fern", { ...middle(bed.id), ...plain() });
  hide(w, ME, { ...middle(sofa.id), ...plain() });
  const counts = scan(w, "Mossy", [ZONE_OF[sofa.id], ZONE_OF[bed.id]]);
  assert.deepEqual(counts, [2, 1]);
  assert.deepEqual(scan(w, ME, [ZONE_OF[sofa.id]]), [1]); // never counts yourself
  assert.equal(w.players[ME].seeds, START_SEEDS - HIDE_STAKE - SCAN_COST);
});

it("slipping away pays the bounty", () => {
  const w = newWorld(mulberry32(3), 0);
  const at = middle(0);
  hide(w, ME, { ...at, ...plain() });
  seek(w, "Pip", [{ gx: at.gx + 60, gz: at.gz + 60 }]);
  const close = ZONE_OF[at.region] === 0 ? CLOSE_BONUS : 0;
  assert.equal(slipAway(w, ME), HIDE_STAKE + SEEK_COST + close);
  assert.equal(w.players[ME].seeds, START_SEEDS + SEEK_COST + close);
});

it("a close call pays, and you hear about it; so does a round of balls that missed you", () => {
  const w = newWorld(mulberry32(4), 0);
  const a = PATCHES[0];
  const other = [...Array(R.ZONE_NAMES.length).keys()].find((z) => z !== ZONE_OF[a.id])!;
  hide(w, ME, { ...middle(a.id), ...plain() });
  look(w, "Pip", other);
  assert.equal(w.slots[0]!.bounty, HIDE_STAKE + SEEK_COST, "a look elsewhere: the fee share only");
  assert.equal(w.mine.length, 0);
  look(w, "Pip", ZONE_OF[a.id]);
  assert.equal(w.slots[0]!.bounty, HIDE_STAKE + 2 * SEEK_COST + CLOSE_BONUS, "a look into your room: the share and the bonus");
  assert.deepEqual(w.mine.map((m) => m.kind), ["close"]);
  E.seek(w, "Pip", [{ gx: 0, gz: 0 }]);
  assert.deepEqual(w.mine.map((m) => m.kind), ["close", "survived"]);
});

it("bots hide inside their region", () => {
  const w = newWorld(mulberry32(11), 6);
  for (const s of w.slots) if (s) assert.ok(inRegion(GRID_MAP, PATCHES[s.region], s.gx, s.gz) && s.inside);
});

it("seeds are conserved over a long simulated game (except refills)", () => {
  const rng = mulberry32(42);
  const w = newWorld(rng, 4);
  let expected = total(w);
  for (let i = 0; i < 3000; i++) {
    const before = total(w) - w.bonus;
    tick(w, rng);
    const delta = total(w) - w.bonus - before;
    assert.ok(delta % 150 === 0, `unexpected seed delta ${delta}`);
    expected += delta;
    assert.equal(total(w) - w.bonus, expected);
  }
});

console.log(`\n${passed} passing (the rules)`);
