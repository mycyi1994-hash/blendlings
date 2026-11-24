#!/usr/bin/env bash
# Blendlings: run the game locally (macOS / Linux). Needs Node.js 20 or newer.
set -e
cd "$(dirname "$0")/web"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js가 필요해요: https://nodejs.org (LTS 버전) 설치 후 다시 실행하세요."
  exit 1
fi
major=$(node -p "process.versions.node.split('.')[0]")
if [ "$major" -lt 20 ]; then
  echo "Node.js 20 이상이 필요해요 (지금: $(node -v))."
  exit 1
fi
[ -d node_modules ] || npm install --no-audit --no-fund
echo "브라우저가 자동으로 열려요. 안 열리면 http://localhost:5173 로 들어가세요. 끄려면 Ctrl+C."
npm run dev -- --open
