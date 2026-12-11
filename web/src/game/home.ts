// The House on Sepolia: the house, its basement and its garden, with at most 128 regions, as many as the contract can
// look up in one transaction. The street, the park and the neighbours stay as scenery behind the fences.
import { HOUSE } from "./house.ts";
import { type Level, type Patch } from "./kit.ts";

/** The areas played onchain, in contract order (an area is a range of spot ids). */
const AREAS = [
  "Living room",
  "Kitchen",
  "Hallway",
  "Bedroom",
  "Bathroom",
  "Kids' room",
  "Garage & drive",
  "Shed & woodpile",
  "Patio",
  "Lawn & playhouse",
  "Pond & orchard",
  "Veg garden",
  "Basement",
  "Wine cellar",
];
export const HOME_REGIONS = 128;

const S = HOUSE.scale ?? 1;
const from = AREAS.map((name) => HOUSE.zones.findIndex((z) => z.name === name));
if (from.some((k) => k < 0)) throw new Error("an onchain area is missing from The House");

// Every floor and lawn is a region (you can hide anywhere you can stand); the rest of the budget goes to rugs and
// mats, shared out by how many each area has. Furniture is never a region.
const pools = from.map((z) => HOUSE.patches.filter((p) => HOUSE.zoneOf[p.id] === z));
const floors = pools.map((pool) => pool.filter((p) => p.ground));
const tops = pools.map((pool) => pool.filter((p) => !p.ground).sort((a, b) => b.hu * b.hv - a.hu * a.hv || a.id - b.id));
const quota = tops.map(() => 0);
for (let left = HOME_REGIONS - floors.flat().length; left > 0; left--) {
  let best = -1;
  for (let k = 0; k < tops.length; k++) if (quota[k] < tops[k].length && (best < 0 || tops[k].length / (quota[k] + 1) > tops[best].length / (quota[best] + 1))) best = k;
  if (best < 0) break;
  quota[best]++;
}
const chosen: Patch[][] = pools.map((_, k) => [...floors[k], ...tops[k].slice(0, quota[k])].sort((a, b) => a.id - b.id));
if (chosen.flat().length > HOME_REGIONS) throw new Error(`The House on Sepolia has ${chosen.flat().length} floors; the contract takes ${HOME_REGIONS} regions`);

const patches: Patch[] = chosen.flat().map((p, i) => ({ ...p, id: i }));
const zoneOf = chosen.flatMap((list, z) => list.map(() => z));

export const HOME: Level = {
  ...HOUSE,
  id: "home",
  title: "The House",
  patches,
  zones: from.map((z) => HOUSE.zones[z]),
  zoneOf,
  // the garden fences
  bounds: { x0: -23.8 * S, x1: 24.0 * S, z0: -19.8 * S, z1: 24.0 * S },
  overview: { eye: [14 * S, 26 * S, 40 * S], target: [0, 0, 2 * S] },
  scenery: [...(HOUSE.scenery ?? []), ...HOUSE.patches.filter((p) => !chosen.some((list) => list.includes(p)))],
};
