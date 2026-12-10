// Prints the Solidity constants for the onchain level. Run from web/: node --experimental-strip-types scripts/gen-room.ts
import { BLOCKED, PATCHES, ZONE_RANGES } from "../src/game/room.ts";

if (BLOCKED.some((m) => m !== 0)) throw new Error("the onchain level must not have spots under furniture");
const hex = (n: number) => n.toString(16).padStart(2, "0");
// 4 bytes per spot: surface colour, backdrop colour, surface pattern, backdrop pattern
const spots = PATCHES.map((p) => hex(p.color) + hex(p.back) + hex(p.pattern) + hex(p.backPattern)).join("");
const band = (r: number) =>
  [...Array(16).keys()].map((idx) => {
    const center = idx >> 2;
    const rad = idx & 3;
    let m = 0;
    for (let cell = 0; cell < 16; cell++) if (Math.abs((cell >> (r ? 2 : 0) & 3) - center) <= rad) m |= 1 << cell;
    return m;
  });
// an area is a range of spot ids: first | one past the last << 8; unused entries are empty
const ranges = [...Array(16).keys()].map((z) => (ZONE_RANGES[z] ? ZONE_RANGES[z][0] | (ZONE_RANGES[z][1] << 8) : 0));
console.log(`PATCHES = ${PATCHES.length}`);
console.log(`ZONES = ${ZONE_RANGES.length}`);
console.log(`bytes public constant SPOTS = hex"${spots}";`);
console.log("// band index = centre * 4 + radius; bit = cell (u * 4 + v)");
console.log(`ROW_BAND = [${band(1).join(", ")}]`);
console.log(`COL_BAND = [${band(0).join(", ")}]`);
console.log(`ZONE_RANGE = [${ranges.join(", ")}]`);
