#!/usr/bin/env python3
"""Rewrites the room constants in contracts/contracts/Blendlings.sol from web/src/game/room.ts.
Run from web/: python3 scripts/sync-contract.py"""
import re
import subprocess
from pathlib import Path

out = subprocess.run(
    ["node", "--experimental-strip-types", "--no-warnings", "scripts/gen-room.ts"], capture_output=True, text=True, check=True
).stdout
sol_path = Path("../contracts/contracts/Blendlings.sol")
sol = sol_path.read_text()

colors = re.search(r'PATCH_COLORS = hex"([0-9a-f]+)"', out).group(1)
sol = re.sub(r'(PATCH_COLORS =\s*hex")[0-9a-f]+(")', rf"\g<1>{colors}\g<2>", sol)
for name in ("PATTERN_PLAIN", "PATTERN_STRIPES", "PATTERN_DOTS"):
    v = re.search(rf"{name} = (\d+)", out).group(1)
    sol = re.sub(rf"({name} = )\d+", rf"\g<1>{v}", sol)
blocked = re.search(r"BLOCKED = \[(.*?)\]", out).group(1)
sol = re.sub(r"(uint16\[64\] private BLOCKED = \[\s*)[^\]]*?(\s*\];)", rf"\g<1>{blocked}\g<2>", sol, flags=re.S)
zones = re.search(r"ZONE_MASK = \[(.*?)\]", out).group(1)
sol = re.sub(r"(uint64\[6\] private ZONE_MASK = \[)[^\]]*(\];)", rf"\g<1>{zones}\g<2>", sol)
sol_path.write_text(sol)
print("synced", sol_path)
