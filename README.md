# Blendlings

**A 3D paint-yourself hide-and-seek where your hiding spot is encrypted onchain.**

You walk into a house and its garden as a Blendling, a chubby, smooth, faceless little mannequin, in first or third
person. You have 120 seconds to stick yourself to any surface, strike a pose and paint your head, torso, arms and legs
to vanish: legs like what you stand on, the rest like what's behind you. Seekers walk the same house with five paint
balls. The
contract checks every encrypted shot against every encrypted hider. How well you painted yourself is computed under
encryption and decides how close a shot must land. Only a catch is ever revealed, with a KMS decryption proof.

Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5, Confidential Gaming. Runs on Ethereum Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

| | |
|---|---|
| Live demo | `TODO: Vercel URL` |
| Contract (Sepolia) | `TODO: v2 address` (the House, 128 spots). v1 for the old one-room map: [`0x4980…444c`](https://sepolia.etherscan.io/address/0x49807417FcebfB90E59933f0C44e4F1eDf96444c) |
| Video | `TODO: 3-minute pitch` |
| X post | `TODO` |

![The title screen over the house: hide or seek](docs/screenshots/intro.jpg)

![Painted like the sofa, the Blendling melts into it](docs/screenshots/hide-paint.jpg)

*Painted like the sofa (legs like the seat, the rest like the back), the Blendling melts into it.*

## Judge a full round on Sepolia (about 10 minutes)

You can't seek yourself (the contract skips your own Blendling), so a round needs a hider and a seeker. If the room
already has hiders, one wallet is enough to seek. Otherwise use two wallets in two browser profiles (or a normal and a
private window), each with a little Sepolia ETH. No wallet at all? **Practice** plays the same rules against bots.

1. **Hider, wallet A.** Open the live demo, pick your wallet, **Claim 300 seeds**, press **Hide**. Walk in, click a
   surface, paint each body part and pose, then **Hide** (one transaction with encrypted inputs). Click **hiding now**
   at the bottom and switch on **Show what the chain sees**: an observer gets an empty house.
2. **Seeker, wallet B.** Open the same link in the other profile, claim seeds, press **Seek**. Optionally scan two
   areas on the map (one transaction and, once, a signature; the counts are readable only by you). Walk to where you
   think the hider is, throw up to five paint balls and fire.
3. **Settle.** The site fetches the KMS public decryption of the caught-mask and submits it with its proof
   (`resolveSeek`). A catch shows the hider's spot, paint and pose and emits `Caught`; a miss reveals nothing.
4. **Slip away, wallet A.** After two minutes in hiding the hider can leave with their bounty. Earlier reverts with
   `TooSoon`.

Every step is on Etherscan: `Hid`, `Scanned`, `Sought`, `SeekResolved`, `Caught`, `SlippedAway`.

## Why this game can't exist without FHE

Hide-and-seek on a public chain is over the moment someone opens a block explorer. A game server doesn't fix it either:
whoever runs the server knows where everyone is. Commit-reveal fails too, because a seeker needs an answer *now* while
the hider may be offline and has every reason never to reveal.

With FHE the contract computes on ciphertexts:

- the hiding spot, the paint of every body part, the pose and the shots are encrypted in the browser;
- the **camouflage score** (how far each part's paint is from the surface or backdrop it must match) is computed
  onchain without decrypting either side, and turned into an encrypted **catch region**;
- each shot is tested against each region under encryption;
- only the bitmask of caught hiders is decrypted, with a proof the contract verifies.

Nobody, including the deployer, ever sees where an uncaught Blendling is. Hiders who slip away keep their secret forever.

## How to play

**Walk.** Both roles start outside the front door as a Blendling. WASD and the mouse (or the joystick on a phone),
Space to jump, hold Space against a wall to climb it (let go to hang, S to drop), **V** to switch between first and
third person.

**Hide (120 s): find a spot → paint & pose → hide.**
1. Aim at any of 128 surfaces (2,048 spots) in 14 areas: the living room rug, the sofa, kitchen counters, the bed,
   the bathtub, the garage, the patio, the pond, the tree house, the basement, the wine cellar and more.
   Click and your Blendling hops there and sticks to it, standing on flat surfaces and clinging to vertical ones.
2. Click a part of your own body (or the little body diagram) and paint it **by eye** with a colour bar (32 hues) and a light bar (8 levels), plus a pattern (plain,
   stripes, dots). **Legs** must match the surface; **head, torso and arms** must match the **backdrop** behind you:
   standing on the floor by the green wall means wood legs and a green striped body. Orbit around yourself in third
   person to compare (once you sit on a spot, your skin takes that surface's light, so a perfect match vanishes), or
   look out through your own eyes in first person. There is no swatch that equals a surface:
   colours sit between slider stops, so matching is a skill.
3. Strike a pose (stand, crouch, sit, star, curl, lie). Poses are cosmetic: they show at the reveal, never in the maths.
4. Stake 40 seeds and hide. The **worst-painted part** sets how exposed you are.

**Seek (120 s): scan → throw → fire.**
1. **Scan** two of the 14 areas on the top-down map (M, 10 seeds). The contract counts, under encryption, how many Blendlings hide in each, and
   only you can decrypt the numbers. Nobody learns which areas you scanned. Scanned surfaces glow warm or cold.
2. **Throw** up to five paint balls by walking around and clicking surfaces. Climb furniture for a better angle
   (E hops onto the surface you aim at).
3. **Fire** (25 seeds) to send all five, encrypted. A hider is caught when a shot lands on its surface within its catch
   radius:
   - near-perfect paint on every part (0–1 steps off) → radius 1 (a 3 × 3 cell area),
   - a part 2–3 steps off → radius 2,
   - a sloppy part or a wrong pattern → radius 3 (anywhere on that surface).

Catches take the whole bounty and pop the hider out in its paint and pose. A shot that lands on the right surface but
misses gives you a private **rustle**. Your rustles and misses stay marked in the room, on your screen only.

**Earn.** Every scan and seek pays its fee to everyone hiding. After two minutes in hiding you can slip away with
your bounty, and your spot is never revealed.

The timer pauses while the chain is working, so waiting for a block never costs you time.

**Also in the box:** touch controls, synthesized sound, a leaderboard from public events, and adaptive render quality.

### Decisions that make it a game

- **Hiders:** a perfect paint job shrinks your hitbox, but only your eye tells you how close you are, part by part.
  Two-tone spots (floor by a wall, a couch seat in front of its back rest) take more work than a plain wall but are
  where seekers look last. Busy areas get scanned and shot at; quiet corners pay less but last longer. The longer you
  stay, the bigger your bounty.
- **Seekers:** spend seeds on information or on shots. Scan two areas, then commit five shots where the numbers say,
  or skip the scan and gamble. Every miss pays your rivals.

## What stays secret

| Data | Who can read it |
|---|---|
| Hiding surface and cell | The hider. Public only if caught. Never revealed if they slip away |
| Paint of each body part (hue, brightness, pattern) and pose | The hider. Public only if caught |
| Camouflage score / catch radius | The hider |
| Where a seeker shot | Nobody. Encrypted inputs |
| Which areas a seeker scanned, and the counts | Only that seeker |
| Rustles | The seeker who fired |
| Which hiders a seek caught | Everyone, after a KMS decryption proof |
| Seeds, bounties, who hid, who sought | Everyone (plaintext game points) |

## Judging criteria, and where to check them

| Criterion | Evidence |
|---|---|
| Gameplay and UX | A full-screen game: title screen over the live 3D room, first or third person, hop onto any surface, a paint dock where you click your own body to pick a part and mix its colour by eye against the surface and the backdrop, poses, paint balls with a crosshair, a top-down map to scan two areas privately, a catch splash with the hider popping out. Practice mode with bots that also scan; no wallet needed; touch controls on phones. Sepolia plays the house, its basement and its garden (14 areas, 128 surfaces); practice adds the neighbours' bungalow and pool, a street with an underpass and a park with a corner shop (about 100 × 95 m, 22 areas, 372 surfaces). Climb any wall: hold Space to go up, let go to hang, S to drop. A 20-second waiting room loads the map before the round |
| Confidentiality design | The table above. "Show what the chain sees" (room panel) turns the room into what an observer gets. Make the state public and the game is over |
| Fairness | **No chance involved:** there are no dice, draws or shuffles, so there is no randomness to trust. Every outcome follows from what the players chose (spot, paint, pose, shots). Every catch settles through `FHE.checkSignatures` on the KMS proof; forged results revert (tested). Camouflage is computed onchain from public room data, so nobody can claim a better paint job than they have. The Sepolia map has no spot hidden inside furniture, and a test checks that every spot can be reached on foot or by climbing, so nobody can become unreachable |
| Functionality | The deploy page (`/deploy.html`) deploys the contract from your wallet and hands the game its address. `contracts/test/BlendlingsSepolia.ts` plays one real round on Sepolia (hide, 5-shot seek, public decrypt, settle) |
| Code quality | 26 contract tests on the FHEVM mock including per-part camouflage parity, HCU budgets, the scanner, the 7-bit spot lookup and the minimum hiding time; 3 tests that drive the website's own Sepolia-mode class (`web/src/chain/live.ts`) through full rounds against the mock; 12 engine tests; 13 level tests for the Sepolia map and the practice map (map–contract parity, every area walkable from the spawn, stairs and underground included, every spot within reach of somewhere you can stand or climb to, paint quality matters to the bots); typed frontend |

## Architecture

```
blendlings/
├── contracts/            Hardhat + FHEVM
│   ├── contracts/Blendlings.sol
│   └── test/             mock tests and a Sepolia end-to-end test
└── web/                  Vite + React + Three.js + ethers + @zama-fhe/relayer-sdk
    ├── scripts/gen-room.ts   generates the contract's room constants from room.ts
    └── src/
        ├── game/room.ts      picks the level: the Sepolia house (?live) or the full practice map
        ├── game/house.ts     The House: house, garden, street, park and underground, 22 areas, 372 surfaces
        ├── game/home.ts      the Sepolia map: 128 of those surfaces in the house, basement and garden (matches the contract)
        ├── game/atelier.ts   The Atelier, the first one-room map (?atelier, practice only)
        ├── game/engine.ts    practice mode: same rules as the contract, with bots
        ├── three/scene.ts    rendering, first/third-person controller, hopping, picking, splats
        ├── three/house.ts    builds The House from its level data (merged meshes, procedural textures)
        ├── three/avatar.ts   the mannequin: per-part paint, poses, walk cycle
        ├── chain/            wallet, encrypted inputs, user and public decryption
        └── ui/               screens and panels
```

### Encrypted computation

**hide([patch, cell, head, torso, arms, legs, patterns, pose])**, eight encrypted bytes under one proof

1. Wrap the spot (`and`); patterns are two bits per part, and an unknown pattern simply never matches.
2. Look up the spot with an encrypted index: one 7-level binary tree of `FHE.select` over 128 public 32-bit words that
   pack the surface colour, backdrop colour, surface pattern and backdrop pattern, so both targets cost one lookup.
3. For each part: error = circular hue distance (of 32) + brightness distance (of 8), capped at 8, + 2 for a wrong
   pattern. Legs are compared with the surface, the other three with the backdrop. The worst part wins (`FHE.max`).
   Radius = 1 + min(worst / 2, 2).
4. Catch region = row band ∩ column band around the cell (two 16-entry encrypted lookups).
5. Store all of it encrypted. The hider can decrypt their own values. The pose is stored but never used in the maths.

**seek(5 × (patch, cell))**: for each hider and shot, `hit = eq(patch) AND bit(region, cell)`; caught bits are OR-ed
into one `euint8` made publicly decryptable, rustle bits into one `euint8` shared with the seeker only.

**resolveSeek(id, cleartexts, proof)**: anyone settles with the KMS proof. Bounties move and the caught hiders' spots,
paint and pose become publicly decryptable for the reveal.

**scan(2 encrypted zones)**: spots are numbered area by area, so each zone number selects a public `[first, end)`
range under encryption; for each hider `inZone = patch ≥ first AND patch < end` adds to a per-zone count. The counts
are shared with the seeker only.

**Measured on the FHEVM mock:** `hide` 16.0 M HCU (depth 2.0 M) with four parts, `seek` with 6 hiders × 5 shots
11.2 M HCU (depth 0.6 M), `scan` 3.3 M HCU. All under the 20 M per-transaction and 5 M depth limits.

**Why 128 spots on Sepolia.** An encrypted lookup over N public entries costs N − 1 selects at 55 k HCU each, so one
transaction can look up about 128 spots plus the paint maths. The full practice map (372 spots) would need about
20.4 M HCU for the lookup alone, over the 20 M limit, so Sepolia plays the house, its basement and its garden, and the
rest of the neighbourhood is drawn around it as scenery.

## Art pipeline (Blender)

The House is built procedurally in `web/src/three/house.ts` from its level data (merged per material and 24 m tile for
culling). The Blender scripts below made The Atelier, the first one-room map, and the Blendling itself. Every asset is
generated by a script, so it always matches the level data.

```bash
cd web && node --experimental-strip-types scripts/export-room-json.ts > ../art/room.json
python3 scripts/sync-contract.py                     # room constants -> Blendlings.sol (tests check parity)
cd ..
blender -b --python art/backdrop.py -- art/build/backdrop.png 96                       # view through the window
blender -b --python art/room_assets.py -- art/room.json art/build/backdrop.png web/public/models/room.glb
blender -b --python art/mannequin.py -- web/public/models web/public/img art/build      # the Blendling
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
| Characters | 1, static | **a rigged, smooth, faceless mannequin** (11k triangles) with four paintable parts, a walk cycle, a wave and six poses |
| Surface detail | flat colour | plaster, plank and knit **detail + normal maps**, shared by surfaces and skins so camouflage stays fair |
| Rendered images | 1 key art | **3 key arts** (wide, close-up, cast), a portrait and six pose thumbnails, window landscape |

Rules the scripts follow:

- **Furniture** is built inside the exact volumes the contract uses for covered cells. A face that carries a hideable
  surface stays flat and is never covered. `prop_*` objects block shots; `decor_*` objects never do.
- **The Blendling** is a chubby mannequin of soft rounded shapes, subdivided and smooth shaded, with no face and a
  fully matte finish like the room's surfaces, so nothing but your paint can give you away. Its `Head`, `Torso`,
  `Arms` and `Legs` materials are repainted live with each part's colour and pattern, using the same texture function
  as the surfaces, so a match looks like a match. Once it sits on a spot its skin also takes the light of what it
  copies (legs shade like the surface, the rest like the backdrop), so a perfect paint job really vanishes instead of
  giving itself away with round shading. Poses are animation clips on its armature and cosmetic only.
- If any model fails to load, the game falls back to built-in shapes.

![Key art: eight Blendlings hide in plain sight in The Atelier, a ninth just got splattered](docs/keyart.jpg)
![Close-up: Blendlings curled on the armchair and plastered to the wall](docs/keyart-closeup.jpg)
![The cast: six poses, each part painted differently](docs/keyart-cast.jpg)

## Threat model and limits

- **The 120-second timers are client-side.** The contract enforces the rules, the costs and the five-shot limit, not
  the clock.
- **Visual detection is not the seeker's tool.** Rendering hidden Blendlings on a seeker's screen would leak their
  positions to the client, so seekers never see them. The camouflage score decides instead. That is the honest version
  of "spot the painted mannequin".
- **Seeks block slip-away until settled.** Otherwise a hider could leave between a catching seek and its settlement.
  Anyone can settle; a seek unsettled for 15 minutes can be cancelled by anyone.
- **Two minutes minimum in hiding.** Slipping away earlier reverts, so nobody can hop in to collect a fee share and
  leave before a seeker has a chance.
- **Front-running a seek.** After those two minutes, a hider who watches the mempool can slip away before a pending
  seek is mined. They keep their stake but give up that seek's fee share, and the seeker learns nothing about where
  they were. A delayed exit (announce, then leave a few blocks later) would close it.
- **Sybil seekers** learn as much as several players. Fees make that costly, not impossible.
- **Not audited.** Points only, no real value.

## Run it

```bash
cd contracts && npm ci && npm test          # SOLCJS=1 npm test if binaries.soliditylang.org is blocked
cd web && npm install && npm test && npm run dev
```

Practice mode works offline and plays the full map. Sepolia mode (`?live`) plays the house, its basement and its
garden, the 128 spots the contract is compiled for. For Sepolia, deploy from `/deploy.html` with your wallet (or see
`contracts/README.md`). Its Play button opens the game with `?contract=<address>`, which wins over the build's
address. To make it the default, set `VITE_CONTRACT_ADDRESS` and `VITE_DEPLOY_BLOCK` in `web/.env.production`.

`?seed=N` makes the practice room reproducible. `?xray` is a practice-only spectator view that shows where the bots
hide, which is useful for recording demos. `?relaxed` gives five times the time, for slow machines.

## Screenshots

| | |
|---|---|
| ![Walking into the living room](docs/screenshots/hide-walk.jpg)<br>Walking into the living room | ![Stuck to the sofa seat, the paint dock opens](docs/screenshots/hide-third.jpg)<br>Stuck to the sofa seat, the paint dock opens |
| ![Back on the title screen, your hidden Blendling](docs/screenshots/lobby.jpg)<br>Hidden, with perfect camouflage | ![What the chain sees: an empty house](docs/screenshots/chain-view.jpg)<br>What the chain sees: an empty house |
| ![Private scan on the house map](docs/screenshots/scan.jpg)<br>A private scan: two areas, counts only you can read | ![A paint ball on the delivery van](docs/screenshots/aim.jpg)<br>Throwing paint balls |
| ![Caught: the hider pops out where it hid](docs/screenshots/caught.jpg)<br>Caught: the hider pops out where it hid | ![Climbing the garage wall](docs/screenshots/climb.jpg)<br>Climb any wall |

On a phone: ![Title on a phone](docs/screenshots/phone-title.jpg) ![Paint dock on a phone](docs/screenshots/phone-dock.jpg)

## License

The contracts folder keeps the BSD-3-Clause-Clear license of the Zama template. Zama's libraries are patented and
commercial use of Zama technology requires a license from Zama.
