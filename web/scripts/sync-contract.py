#!/usr/bin/env python3
"""Rewrites the level constants in contracts/contracts/Blendlings.sol and BlendlingsSolo.sol from web/src/game/room.ts
(the onchain level), and the house's spots in BlendlingsSolo.sol from web/src/game/spots.ts.
Run from web/: python3 scripts/sync-contract.py"""
import os
import re
import subprocess
from pathlib import Path

out = subprocess.run(
    ["node", "--experimental-strip-types", "--no-warnings", "scripts/gen-room.ts"], capture_output=True, text=True, check=True
).stdout
zones = re.search(r"ZONES = (\d+)", out).group(1)
table = re.search(r'REGION_TABLE = hex"([0-9a-f]+)"', out).group(1)
spots = subprocess.run(
    ["node", "--experimental-strip-types", "--no-warnings", "scripts/gen-spots.ts"],
    capture_output=True, text=True, check=True, env={**os.environ, "BLENDLINGS_LEVEL": "home"},
).stdout
spot_table = re.search(r'SPOT_TABLE = hex"([0-9a-f]+)"', spots).group(1)

for name in ["Blendlings.sol", "BlendlingsSolo.sol"]:
    sol_path = Path("../contracts/contracts") / name
    sol = sol_path.read_text()
    sol = re.sub(r"(uint8 public constant ZONES = )\d+;", rf"\g<1>{zones};", sol)
    sol = re.sub(r'(REGION_TABLE = hex")[0-9a-f]*(")', rf"\g<1>{table}\g<2>", sol)
    if name == "BlendlingsSolo.sol":
        sol = re.sub(r'(SPOT_TABLE = hex")[0-9a-f]*(")', rf"\g<1>{spot_table}\g<2>", sol)
    sol_path.write_text(sol)
    print("synced", sol_path)
