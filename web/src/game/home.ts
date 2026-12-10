// The House on Sepolia: the house, its basement and its garden, with at most 128 spots, as many as the contract can
// look up in one transaction. The street, the park and the neighbours stay as scenery behind the fences.
import { HOUSE } from "./house.ts";
import { computeBlocked, type Level, type Patch } from "./kit.ts";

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
export const HOME_SPOTS = 128;
const MIN_PER_AREA = 8;

const S = HOUSE.scale ?? 1;
const blocked = computeBlocked(HOUSE.patches, HOUSE.props);
const from = AREAS.map((name) => HOUSE.zones.findIndex((z) => z.name === name));
if (from.some((k) => k < 0)) throw new Error("an onchain area is missing from The House");

// Spots under furniture are left out, so no lookup of covered cells is needed onchain.
const pools = from.map((z) => HOUSE.patches.filter((p) => HOUSE.zoneOf[p.id] === z && blocked[p.id] === 0));
// Share the spots out by how many each area has (at least MIN_PER_AREA each).
const quota = pools.map(() => MIN_PER_AREA);
for (let left = HOME_SPOTS - quota.reduce((a, b) => a + b, 0); left > 0; left--) {
  let best = -1;
  for (let k = 0; k < pools.length; k++) if (quota[k] < pools[k].length && (best < 0 || pools[k].length / (quota[k] + 1) > pools[best].length / (quota[best] + 1))) best = k;
  if (best < 0) break;
  quota[best]++;
}
// In each area the biggest surfaces first, one per look (surface and backdrop), then the rest by size.
const chosen: Patch[][] = pools.map((pool, k) => {
  const bySize = [...pool].sort((a, b) => b.hu * b.hv - a.hu * a.hv || a.id - b.id);
  const seen = new Set<string>();
  const first = bySize.filter((p) => {
    const key = `${p.color}|${p.back}|${p.pattern}|${p.backPattern}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const pick = [...first, ...bySize.filter((p) => !first.includes(p))].slice(0, quota[k]);
  return pick.sort((a, b) => a.id - b.id);
});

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
  scenery: HOUSE.patches.filter((p) => !chosen.some((list) => list.includes(p))),
};

/** First spot id of each area, and one past the last (the contract's ZONE_RANGE). */
export const AREA_RANGES = AREAS.map((_, z) => {
  const ids = zoneOf.flatMap((x, i) => (x === z ? [i] : []));
  return [ids[0], ids[ids.length - 1] + 1];
});
