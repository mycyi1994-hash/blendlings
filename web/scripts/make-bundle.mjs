// Packs dist/ + serve.mjs into ../blendlings-local/ (zip it to share a no-install build).
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("..", import.meta.url));
const out = join(web, "..", "build-local", "blendlings-local");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(web, "dist"), join(out, "dist"), { recursive: true });
cpSync(join(web, "scripts", "serve.mjs"), join(out, "serve.mjs"));
cpSync(join(web, "..", "LOCAL_KR.md"), join(out, "README_KR.md"));
writeFileSync(join(out, "start.bat"), "@echo off\r\ncd /d \"%~dp0\"\r\nstart http://localhost:8080\r\nnode serve.mjs\r\n");
writeFileSync(join(out, "start.command"), "#!/bin/bash\ncd \"$(dirname \"$0\")\"\n(sleep 1; open http://localhost:8080 || xdg-open http://localhost:8080) &\nnode serve.mjs\n", { mode: 0o755 });
console.log("bundle ready:", out);
