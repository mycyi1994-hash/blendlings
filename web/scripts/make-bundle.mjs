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
// Node if installed, else Python's built-in server; MetaMask needs an http:// page, not a double-clicked file.
writeFileSync(
  join(out, "start.bat"),
  [
    "@echo off",
    'cd /d "%~dp0"',
    "start http://localhost:8080",
    "where node >nul 2>nul && (node serve.mjs & goto :eof)",
    "where py >nul 2>nul && (py -m http.server 8080 --directory dist & goto :eof)",
    "where python >nul 2>nul && (python -m http.server 8080 --directory dist & goto :eof)",
    "echo Node.js(https://nodejs.org) 또는 Python이 필요해요. 설치한 뒤 다시 실행하세요.",
    "pause",
    "",
  ].join("\r\n"),
);
writeFileSync(
  join(out, "start.command"),
  [
    "#!/bin/bash",
    'cd "$(dirname "$0")"',
    "(sleep 1; open http://localhost:8080 || xdg-open http://localhost:8080) &",
    "if command -v node >/dev/null; then node serve.mjs; else python3 -m http.server 8080 --directory dist; fi",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
console.log("bundle ready:", out);
