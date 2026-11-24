# Blendlings

**A 3D paint-yourself hide-and-seek where your hiding spot is encrypted onchain.**

You get 120 seconds to stick your Blendling to any surface of a 3D artist's studio and paint its body to match:
colour, brightness and pattern. Seekers get 120 seconds and five paint shots. The contract checks every encrypted shot
against every encrypted hider. How well you painted yourself is computed under encryption and decides how close a
shot must land. Only a catch is ever revealed, with a KMS decryption proof.

Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5, Confidential Gaming. Runs on Ethereum Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

| | |
|---|---|
| Live demo | `TODO: Vercel URL` |
| Contract (Sepolia) | `TODO: address` |
| Video | `TODO: 3-minute pitch` |
| X post | `TODO` |

![Key art: seven Blendlings hide in plain sight, an eighth just got splattered](docs/keyart.jpg)

*Key art rendered in Blender Cycles from the game's own room data, furniture and characters. Can you spot all eight?*

![Painting yourself to match the armchair with two sliders](docs/screenshots/hide-paint.jpg)

## Why this game can't exist without FHE

Hide-and-seek on a public chain is over the moment someone opens a block explorer. A game server doesn't fix it either:
whoever runs the server knows where everyone is. Commit-reveal fails too, because a seeker needs an answer *now* while
the hider may be offline and has every reason never to reveal.

With FHE the contract computes on ciphertexts:

- the hiding spot, the paint job and the shots are encrypted in the browser;
- the **camouflage score** (how far your paint is from the surface's real colour and pattern) is computed onchain without
  decrypting either side, and turned into an encrypted **catch region**;
- each shot is tested against each region under encryption;
- only the bitmask of caught hiders is decrypted, with a proof the contract verifies.

Nobody, including the deployer, ever sees where an uncaught Blendling is. Hiders who slip away keep their secret forever.

## How to play

**Hide (120 s): spot → paint → hide.** Tap any of 64 surfaces (1,024 spots): floor, wainscot, bookshelf, couch,
armchair, canvas, crates, pouf and more. Then paint your body **by eye** with two sliders, colour (32 hues) and light
(8 levels), plus a pattern (plain, stripes, dots). Your Blendling previews live on the real surface, under the room's
light. There is no swatch that equals the wall: surfaces sit between slider stops, so matching is a skill. Stake 40 seeds.

**Seek (120 s): scan → aim → fire.**
1. **Scan** two of six areas (10 seeds). The contract counts, under encryption, how many Blendlings hide in each, and
   only you can decrypt the numbers. Nobody learns which areas you scanned.
2. **Aim** up to five paint shots. Scanned areas stay tinted, warm for occupied and cool for empty.
3. **Fire** (25 seeds). A hider is caught when a shot lands on its surface within its catch radius:
   - near-perfect paint (0–1 steps off) → radius 1 (a 3 × 3 cell area),
   - 2–3 steps off → radius 2,
   - sloppy or wrong pattern → radius 3 (anywhere on that surface).

Catches take the whole bounty and reveal the hider's spot and paint job. A shot that lands on the right surface but
misses gives you a private **rustle**. Your rustles and misses stay marked in the room, on your screen only.

**Earn.** Every scan and seek pays its fee to everyone hiding. Slip away whenever you like with your bounty, and your
spot is never revealed.

The timer pauses while the chain is working, so waiting for a block never costs you time.

**Also in the box:** four body shapes, first-person walk mode (desktop), synthesized sound, a leaderboard from public
events, and adaptive render quality.

### Decisions that make it a game

- **Hiders:** a perfect paint job shrinks your hitbox, but only your eye tells you how close you are. Busy areas get
  scanned and shot at; quiet corners pay less but last longer. The longer you stay, the bigger your bounty.
- **Seekers:** spend seeds on information or on shots. Scan two areas, then commit five shots where the numbers say,
  or skip the scan and gamble. Every miss pays your rivals.

## What stays secret

| Data | Who can read it |
|---|---|
| Hiding surface and cell | The hider. Public only if caught. Never revealed if they slip away |
| Paint (hue, brightness, pattern) | The hider. Public only if caught |
| Camouflage score / catch radius | The hider |
| Where a seeker shot | Nobody. Encrypted inputs |
| Which areas a seeker scanned, and the counts | Only that seeker |
| Rustles | The seeker who fired |
| Which hiders a seek caught | Everyone, after a KMS decryption proof |
| Seeds, bounties, who hid, who sought | Everyone (plaintext game points) |

## Judging criteria, and where to check them

| Criterion | Evidence |
|---|---|
| Gameplay and UX | Three-step flows (spot → paint → hide, scan → aim → fire), painting by eye with two sliders, a private scanner that turns guessing into deduction, splat reveals. Practice mode with bots that also scan. No wallet needed to try it; works on phones |
| Confidentiality design | The table above. "Show what the chain sees" turns the room into what an observer gets. Make the state public and the game is over |
| Fairness | Every catch settles through `FHE.checkSignatures` on the KMS proof; forged results revert (tested). Camouflage is computed onchain from public room data, so nobody can claim a better paint job than they have. Spots under furniture are caught by any shot on that surface, so nobody can become unreachable |
| Functionality | `contracts/test/BlendlingsSepolia.ts` plays one real round on Sepolia (hide, 5-shot seek, public decrypt, settle) |
| Code quality | 23 contract tests on the FHEVM mock including HCU budgets and the scanner; 3 tests that drive the website's own Sepolia-mode class (`web/src/chain/live.ts`) through full rounds against the mock; 12 engine tests including room-contract parity; typed frontend |

## Architecture

```
blendlings/
├── contracts/            Hardhat + FHEVM
│   ├── contracts/Blendlings.sol
│   └── test/             mock tests and a Sepolia end-to-end test
└── web/                  Vite + React + Three.js + ethers + @zama-fhe/relayer-sdk
    ├── scripts/gen-room.ts   generates the contract's room constants from room.ts
    └── src/
        ├── game/room.ts      the 3D room: 64 surfaces, colours, patterns, covered cells
        ├── game/engine.ts    practice mode: same rules as the contract, with bots
        ├── three/scene.ts    rendering, picking, Blendling models, splats
        ├── chain/            wallet, encrypted inputs, user and public decryption
        └── ui/               screens and panels
```

### Encrypted computation

**hide(patch, cell, paint, pattern)**

1. Clamp inputs (`and`, `select`).
2. Look up the surface colour with an encrypted index: a 6-level binary tree of `FHE.select` over the 64 public colours.
3. Camouflage error = circular hue distance (of 32) + brightness distance (of 8), capped, + 2 for a pattern mismatch
   (bitmask lookup with `shr`). Radius = 1 + min(error / 2, 2).
4. Catch region = row band ∩ column band around the cell (two 16-entry encrypted lookups), or the whole surface if the
   cell is under furniture.
5. Store all of it encrypted. The hider can decrypt their own values.

**seek(5 × (patch, cell))**: for each hider and shot, `hit = eq(patch) AND bit(region, cell)`; caught bits are OR-ed
into one `euint8` made publicly decryptable, rustle bits into one `euint8` shared with the seeker only.

**resolveSeek(id, cleartexts, proof)**: anyone settles with the KMS proof. Bounties move and the caught hiders' spots
and paint become publicly decryptable for the reveal.

**scan(2 encrypted zones)**: each zone number selects a public zone bitmask under encryption; for each hider
`inZone = bit(mask, patch)` adds to a per-zone count. The counts are shared with the seeker only.

**Measured on the FHEVM mock:** `hide` 12.9 M HCU, `seek` with 6 hiders × 5 shots 11.2 M HCU (depth 0.6 M), `scan`
2.3 M HCU. All under the 20 M per-transaction limit.

## Art pipeline (Blender)

Every 3D asset is generated by a script, so it always matches the room data compiled into the contract.

```bash
cd web && node --experimental-strip-types scripts/export-room-json.ts > ../art/room.json
python3 scripts/sync-contract.py                     # room constants -> Blendlings.sol (tests check parity)
cd ..
blender -b --python art/backdrop.py -- art/build/backdrop.png 96                       # view through the window
blender -b --python art/room_assets.py -- art/room.json art/build/backdrop.png web/public/models/room.glb
blender -b --python art/characters.py -- web/public/models web/public/img docs/keyart-cast.jpg
blender -b --python art/surfaces.py -- web/public/textures                              # pattern detail + normal maps
blender -b --python art/keyart.py -- art/room.json web/public/models docs/keyart.jpg 128 wide
blender -b --python art/keyart.py -- art/room.json web/public/models docs/keyart-closeup.jpg 128 closeup
```

| Asset | First Blender pass | Now |
|---|---|---|
| Objects modelled in the room | 93 | **694** (merged into 63 meshes, 81k triangles) |
| Materials / textures | 8 / 8 | **64 / 48** (woods, velvet, knit, lacquer, ceramic, brass, plaster, linen, cork, rope, 6 paintings, 8 book cloths, clock face, sketches, outdoor view) |
| Furniture pieces | 8 | **14** (adds armchair, sideboard, stool, pouf, fiddle-leaf fig, side table) |
| Hideable surfaces on furniture | 24 | **36** (upper walls became decorated, off-limits space) |
| Decoration | baseboards | upper walls, crown moulding, chair rail, window with curtains and a rendered landscape, panelled door, cork board with sketches, pegboard of tools, apron, 3 shelves of books, jars, succulents and vases, gallery of 6 paintings, clock, big canvas, 3 pendant lamps, 2 hanging planters with vines, 2 strings of fairy lights, throw blanket, clutter under the table, paint drips |
| Characters | 1, static | **4 body shapes** (Classic, Puff, Noodle, Crest), each with Breathe, Tail-curl and Look animations |
| Surface detail | flat colour | plaster, plank and knit **detail + normal maps**, shared by surfaces and skins so camouflage stays fair |
| Rendered images | 1 key art | **3 key arts** (wide, close-up, cast), **4 portraits**, window landscape |

Rules the scripts follow:

- **Furniture** is built inside the exact volumes the contract uses for covered cells. A face that carries a hideable
  surface stays flat and is never covered. `prop_*` objects block shots; `decor_*` objects never do.
- **Characters** are metaballs plus a curve-built tail, voxel-remeshed, smoothed and decimated to about 5k triangles.
  Their `Skin` material is repainted live with the player's colour and pattern. Body shape is cosmetic only.
- If any model fails to load, the game falls back to built-in shapes.

![Close-up: two Blendlings, one on the armchair, one on the wall](docs/keyart-closeup.jpg)
![The cast](docs/keyart-cast.jpg)

## Threat model and limits

- **The 120-second timers are client-side.** The contract enforces the rules, the costs and the five-shot limit, not
  the clock.
- **Visual detection is not the seeker's tool.** Rendering hidden Blendlings on a seeker's screen would leak their
  positions to the client, so seekers never see them. The camouflage score decides instead. That is the honest version
  of "spot the chameleon".
- **Seeks block slip-away until settled.** Otherwise a hider could leave between a catching seek and its settlement.
  Anyone can settle; a seek unsettled for 15 minutes can be cancelled by anyone.
- **Sybil seekers** learn as much as several players. Fees make that costly, not impossible.
- **Not audited.** Points only, no real value.

## Run it

```bash
cd contracts && npm ci && npm test          # SOLCJS=1 npm test if binaries.soliditylang.org is blocked
cd web && npm install && npm test && npm run dev
```

Practice mode works offline. For Sepolia, deploy (`contracts/README.md`), then set `VITE_CONTRACT_ADDRESS` and
`VITE_DEPLOY_BLOCK` in `web/.env`.

`?seed=N` makes the practice room reproducible. `?xray` is a practice-only spectator view that shows where the bots
hide, which is useful for recording demos.

## Screenshots

| | |
|---|---|
| ![Lobby](docs/screenshots/lobby.jpg) | ![Scan two areas](docs/screenshots/scan.jpg) |
| ![Scan result, then aim](docs/screenshots/aim.jpg) | ![Caught](docs/screenshots/caught.jpg) |

## License

The contracts folder keeps the BSD-3-Clause-Clear license of the Zama template. Zama's libraries are patented and
commercial use of Zama technology requires a license from Zama.
