// Prints the Solidity constants for the onchain level. Run from web/: node --experimental-strip-types scripts/gen-room.ts
import { ZONE_NAMES, regionTable } from "../src/game/room.ts";

console.log(`ZONES = ${ZONE_NAMES.length}`);
console.log(`bytes public constant REGION_TABLE = hex"${regionTable()}";`);
