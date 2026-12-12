// Prints SPOT_TABLE for contracts/BlendlingsSolo.sol (the spots where the house hides, solo mode).
// Run from web/: BLENDLINGS_LEVEL=home node --experimental-strip-types --no-warnings scripts/gen-spots.ts
import { houseSpots, spotTable, standable } from "../src/game/spots.ts";
import { ZONE_NAMES } from "../src/game/room.ts";

const all = standable();
const spots = houseSpots(all);
console.error(`${all.length} standable steps; per area: ${ZONE_NAMES.map((n, z) => `${n} ${spots.filter((s) => s.zone === z).length}`).join(", ")}`);
console.log(`bytes public constant SPOT_TABLE = hex"${spotTable(spots)}";`);
