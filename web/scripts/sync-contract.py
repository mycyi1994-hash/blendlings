#!/usr/bin/env python3
"""Rewrites the level constants in contracts/contracts/Blendlings.sol from web/src/game/room.ts (the onchain level).
Run from web/: python3 scripts/sync-contract.py"""
import re
import subprocess
from pathlib import Path

out = subprocess.run(
    ["node", "--experimental-strip-types", "--no-warnings", "scripts/gen-room.ts"], capture_output=True, text=True, check=True
).stdout
sol_path = Path("../contracts/contracts/Blendlings.sol")
sol = sol_path.read_text()

patches = re.search(r"PATCHES = (\d+)", out).group(1)
sol = re.sub(r"(uint8 public constant PATCHES = )\d+;", rf"\g<1>{patches};", sol)
zones = re.search(r"ZONES = (\d+)", out).group(1)
sol = re.sub(r"(uint8 public constant ZONES = )\d+;", rf"\g<1>{zones};", sol)
spots = re.search(r'SPOTS = hex"([0-9a-f]+)"', out).group(1)
sol = re.sub(r'(SPOTS =\s*hex")[0-9a-f]+(")', rf"\g<1>{spots}\g<2>", sol)
ranges = re.search(r"ZONE_RANGE = \[(.*?)\]", out).group(1)
sol = re.sub(r"(uint16\[16\] private ZONE_RANGE = \[)[^\]]*(\];)", rf"\g<1>{ranges}\g<2>", sol, flags=re.S)
sol_path.write_text(sol)
print("synced", sol_path)
