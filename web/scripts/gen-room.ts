// Prints the Solidity constants for the room. Run: node --experimental-strip-types scripts/gen-room.ts
import { BLOCKED, PATCHES, ZONE_MASKS } from "../src/game/room.ts";

const colors = "0x" + PATCHES.map((p) => p.color.toString(16).padStart(2, "0")).join("");
const masks = [0, 1, 2].map((pat) => PATCHES.reduce((m, p) => (p.pattern === pat ? m | (1n << BigInt(p.id)) : m), 0n));
const band = (r: number) =>
  [...Array(16).keys()].map((idx) => {
    const center = idx >> 2;
    const rad = idx & 3;
    let m = 0;
    for (let cell = 0; cell < 16; cell++) if (Math.abs((cell >> (r ? 2 : 0) & 3) - center) <= rad) m |= 1 << cell;
    return m;
  });
console.log(`bytes public constant PATCH_COLORS = hex"${colors.slice(2)}";`);
console.log(`uint64 private constant PATTERN_PLAIN = ${masks[0]};`);
console.log(`uint64 private constant PATTERN_STRIPES = ${masks[1]};`);
console.log(`uint64 private constant PATTERN_DOTS = ${masks[2]};`);
console.log("// band index = centre * 4 + radius; bit = cell (u * 4 + v)");
console.log(`ROW_BAND = [${band(1).join(", ")}]`);
console.log(`COL_BAND = [${band(0).join(", ")}]`);
console.log(`BLOCKED = [${BLOCKED.join(", ")}]`);
console.log(`blocked cells: ${BLOCKED.reduce((a, m) => a + m.toString(2).split("1").length - 1, 0)}, fully blocked patches: ${BLOCKED.filter((m) => m === 65535).length}`);
console.log(`ZONE_MASK = [${ZONE_MASKS.join(", ")}]`);
