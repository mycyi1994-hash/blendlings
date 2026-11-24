// Prints the Solidity constants for the room. Run: node --experimental-strip-types scripts/gen-room.ts
import { BLOCKED, PATCHES, ZONE_MASKS } from "../src/game/room.ts";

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
console.log(`bytes public constant SPOTS = hex"${spots}";`);
console.log("// band index = centre * 4 + radius; bit = cell (u * 4 + v)");
console.log(`ROW_BAND = [${band(1).join(", ")}]`);
console.log(`COL_BAND = [${band(0).join(", ")}]`);
console.log(`BLOCKED = [${BLOCKED.join(", ")}]`);
console.log(`blocked cells: ${BLOCKED.reduce((a, m) => a + m.toString(2).split("1").length - 1, 0)}, fully blocked patches: ${BLOCKED.filter((m) => m === 65535).length}`);
console.log(`ZONE_MASK = [${ZONE_MASKS.join(", ")}]`);
