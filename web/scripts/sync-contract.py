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

zones = re.search(r"ZONES = (\d+)", out).group(1)
sol = re.sub(r"(uint8 public constant ZONES = )\d+;", rf"\g<1>{zones};", sol)
table = re.search(r'REGION_TABLE = hex"([0-9a-f]+)"', out).group(1)
sol = re.sub(r'(REGION_TABLE = hex")[0-9a-f]*(")', rf"\g<1>{table}\g<2>", sol)
sol_path.write_text(sol)
print("synced", sol_path)
