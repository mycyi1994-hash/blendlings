// Copies the compiled contract's creation bytecode next to the ABI for the in-browser deploy page.
// Run after compiling the contracts: node scripts/export-bytecode.mjs
import { readFileSync, writeFileSync } from "node:fs";

const art = JSON.parse(readFileSync(new URL("../../contracts/artifacts/contracts/Blendlings.sol/Blendlings.json", import.meta.url)));
writeFileSync(new URL("../src/chain/bytecode.json", import.meta.url), JSON.stringify({ bytecode: art.bytecode }) + "\n");
writeFileSync(new URL("../src/chain/abi.json", import.meta.url), JSON.stringify(art.abi, null, 2) + "\n");
console.log("bytecode bytes:", (art.bytecode.length - 2) / 2);
