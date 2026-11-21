// Copies the relayer SDK WebAssembly files into public/fhe so the browser can load them.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const lib = join(root, "node_modules", "@zama-fhe", "relayer-sdk", "lib");
const out = join(root, "public", "fhe");
if (!existsSync(lib)) process.exit(0);
mkdirSync(out, { recursive: true });
for (const f of ["tfhe_bg.wasm", "kms_lib_bg.wasm"]) copyFileSync(join(lib, f), join(out, f));
console.log("copied relayer SDK wasm to public/fhe");
