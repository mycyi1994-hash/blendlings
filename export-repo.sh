#!/usr/bin/env bash
# Copies this folder into a fresh git repository, ready to push to a new public GitHub repo.
# Usage: ./export-repo.sh ../blendlings-game   (the name must not contain "Zama")
set -euo pipefail
dest="${1:?usage: ./export-repo.sh <new-folder>}"
src="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$dest"
rsync -a --exclude node_modules --exclude dist --exclude artifacts --exclude cache --exclude types \
  --exclude fhevmTemp --exclude deployments --exclude 'public/fhe/*.wasm' "$src/" "$dest/"
rm -f "$dest/export-repo.sh"
cd "$dest"
git init -q
git add -A
git commit -qm "Blendlings: 3D paint-yourself hide-and-seek on the Zama Protocol"
echo "Ready in $dest. Next: create an empty GitHub repo, then:"
echo "  git remote add origin https://github.com/<you>/<repo>.git && git push -u origin HEAD:main"
