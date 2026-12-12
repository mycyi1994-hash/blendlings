// Copies the compiled contracts' creation bytecode and ABI for the website and its in-browser deploy page:
// Blendlings (abi.json, bytecode.json) and BlendlingsSolo, the room where the house hides (solo-abi.json, solo-bytecode.json).
// Run after compiling the contracts: node scripts/export-bytecode.mjs
import { readFileSync, writeFileSync } from "node:fs";

for (const [name, prefix] of [["Blendlings", ""], ["BlendlingsSolo", "solo-"]]) {
  const art = JSON.parse(readFileSync(new URL(`../../contracts/artifacts/contracts/${name}.sol/${name}.json`, import.meta.url)));
  writeFileSync(new URL(`../src/chain/${prefix}bytecode.json`, import.meta.url), JSON.stringify({ bytecode: art.bytecode }) + "\n");
  writeFileSync(new URL(`../src/chain/${prefix}abi.json`, import.meta.url), JSON.stringify(art.abi, null, 2) + "\n");
  console.log(name, "bytecode bytes:", (art.bytecode.length - 2) / 2);
}
