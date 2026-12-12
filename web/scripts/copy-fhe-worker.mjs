// Copies the Zama SDK's encryption worker into public/fhe, so the browser can run encryption off the main thread.
// (The worker file is self-contained: it carries the FHE WebAssembly inside it.)
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const worker = join(root, "node_modules", "@zama-fhe", "sdk", "dist", "esm", "encrypt.worker.js");
const out = join(root, "public", "fhe");
if (!existsSync(worker)) process.exit(0);
mkdirSync(out, { recursive: true });
for (const old of ["tfhe_bg.wasm", "kms_lib_bg.wasm"]) rmSync(join(out, old), { force: true });
copyFileSync(worker, join(out, "encrypt.worker.js"));
console.log("copied the Zama SDK encrypt worker to public/fhe");
