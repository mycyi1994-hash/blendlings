# Blendlings

**A 3D paint-yourself hide-and-seek where your hiding place is encrypted onchain.**

You walk into a house and its garden as a Blendling, a chubby, smooth, faceless little mannequin, in first or third
person. You have 120 seconds to stop wherever you like (a rug, the kitchen floor, the lawn, a tabletop), press **E**,
strike a pose and paint your head, torso, arms and legs to vanish: legs like the floor under you, the rest like
what's behind you. Seekers walk the same house with five paint balls they can throw anywhere. The contract checks every
encrypted shot against every encrypted position. How well you painted yourself is computed under encryption and
decides how close a ball must land. Only a catch is ever revealed, with a KMS decryption proof.

Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5, Confidential Gaming. Runs on Ethereum Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

| | |
|---|---|
| Live demo | https://web-brown-pi-3qwqk5kg78.vercel.app/ (Practice right away; Sepolia with `?live` once the v3 contract is deployed) |
| Contract (Sepolia) | `TODO: v3 address` (the House: 128 floor regions, positions on a 0.5 m grid) |
| Video | `TODO: 3-minute pitch` |
| X post | `TODO` |

![The title screen over the house: hide or seek](docs/screenshots/intro.jpg)

![Painted like the floorboards, the Blendling melts into the floor](docs/screenshots/hide-paint.jpg)

*Painted like the floorboards, stripes and all, the Blendling melts into the floor where it stands. The red square is its catch box: perfect paint shrinks it to 1.5 m.*

## Judge a full round on Sepolia (about 10 minutes)

You can't seek yourself (the contract skips your own Blendling), so a round needs a hider and a seeker. If the room
already has hiders, one wallet is enough to seek. Otherwise use two wallets in two browser profiles (or a normal and a
private window), each with a little Sepolia ETH. No wallet at all? **Practice** plays the same rules against bots.

1. **Hider, wallet A.** Open the live demo, pick your wallet, **Claim 300 seeds**, press **Hide**. Walk in, stop
   anywhere and press **E** (or the yellow **Hide on the …** button), paint each body part, pick a pose, then **Hide
   here** (one transaction with encrypted inputs). Click **hiding now** at the bottom and switch on **Show what the
   chain sees**: an observer gets an empty house.
2. **Seeker, wallet B.** Open the same link in the other profile, claim seeds, press **Seek**. Optionally scan two
   areas on the map (one transaction and, once, a signature; the counts are readable only by you). Walk to where you
   think the hider is, throw up to five paint balls and fire.
3. **Settle.** The site fetches the KMS public decryption of the caught-mask and submits it with its proof
   (`resolveSeek`). A catch shows where the hider stood, its paint and pose and emits `Caught`; a miss reveals nothing.
4. **Slip away, wallet A.** After two minutes in hiding the hider can leave with their bounty. Earlier reverts with
   `TooSoon`.

Every step is on Etherscan: `Hid`, `Scanned`, `Sought`, `SeekResolved`, `Caught`, `SlippedAway`.

## Why this game can't exist without FHE

Hide-and-seek on a public chain is over the moment someone opens a block explorer. A game server doesn't fix it either:
whoever runs the server knows where everyone is. Commit-reveal fails too, because a seeker needs an answer *now* while
the hider may be offline and has every reason never to reveal.

With FHE the contract computes on ciphertexts:

- where you hide (the floor region under your feet and your x, z on a 0.5 m grid), the paint of every body part, the
  pose and the shots are encrypted in the browser;
- the **camouflage score** (how far each part's paint is from the floor or backdrop it must match) is computed
  onchain without decrypting either side, and turned into an encrypted **catch box** around you;
- each shot is tested against each box under encryption;
- only the bitmask of caught hiders is decrypted, with a proof the contract verifies.

Nobody, including the deployer, ever sees where an uncaught Blendling is. Hiders who slip away keep their secret forever.

## How to play

**Walk.** Both roles start outside the front door as a Blendling. WASD and the mouse (or the joystick on a phone),
Space to jump or to hop onto a table, a bed or a bench in front of you (up to 1.5 m), hold Space against a wall to
climb it (let go to hang, S to drop), **V** to switch between first and third person.

**Hide (120 s): stop anywhere → paint & pose → hide.**
1. Walk wherever you like in the 14 areas: the living room, the kitchen, the bedrooms, the garage, the patio, the
   lawn, the pond, the vegetable patch, the basement, the wine cellar. Every floor, rug, lawn and tabletop you can
   stand on is a hiding place (128 floor regions on Sepolia). A gold ring under your feet and a **Hide on the
   floorboards** button tell you what you are standing on. Press **E** (or tap the button) and you freeze right there.
   You never pick an object to hide in: you hide where you stand.
2. Click a part of your own body (or the little body diagram) and paint it **by eye** with a colour bar (32 hues) and
   a light bar (8 levels), plus a pattern (plain, stripes, dots). **Legs** must match the floor under you; **head,
   torso and arms** must match the **backdrop** behind you: on the floorboards by the green wall that means wood legs
   and a green striped body. Orbit around yourself in third person to compare (once you settle, your skin takes the
   floor's light, so a perfect match vanishes). There is no swatch that equals a surface: colours sit between slider
   stops, so matching is a skill.
3. Pick a pose from the six cards (stand, crouch, sit, star, curl, lie). Poses are cosmetic: they show at the
   reveal, never in the maths.
4. Stake 40 seeds and hide. The **worst-painted part** sets your catch box, drawn in red on the floor around you
   while you paint (only you see it).

**Seek (120 s): scan → throw → fire.**
1. **Scan** two of the 14 areas on the top-down map (M, 10 seeds). The contract counts, under encryption, how many
   Blendlings hide in each, and only you can decrypt the numbers. Nobody learns which areas you scanned. Scanned
   floors glow warm or cold.
2. **Throw** up to five paint balls by clicking anything: a floor, a rug, a wall, the top of a table. A ball lands
   where it hits (on the same 0.5 m grid). Climb furniture for a better angle (E hops onto the top you aim at).
3. **Fire** (25 seeds) to send all five, encrypted. A hider is caught when a ball lands inside its catch box, a square
   around where it stands:
   - near-perfect paint on every part (0–1 steps off) → within **1.5 m**,
   - a part 2–3 steps off → within **2.5 m**,
   - a sloppy part or a wrong pattern → within **3.5 m**.

Boxes are measured on the floor plan (x, z), so a ball on a tabletop catches a Blendling right under it, and there is
nowhere a ball can't reach. The basement and the cellar have their own floor plan, so balls upstairs never catch
anyone downstairs. Catches take the whole bounty and pop the hider out in its paint and pose. A ball that misses but
lands in the same 8 × 8 m square as a hider gives you a private **rustle**. Your rustles (the square is outlined) and
misses stay marked in the room, on your screen only.

**Earn.** Every scan and seek pays its fee to everyone hiding. After two minutes in hiding you can slip away with
your bounty, and where you hid is never revealed.

The timer pauses while the chain is working, so waiting for a block never costs you time.

**Also in the box:** touch controls, synthesized sound, a leaderboard from public events, and adaptive render quality.

### Decisions that make it a game

- **Hiders:** a perfect paint job shrinks your catch box from 3.5 m to 1.5 m, but only your eye tells you how close
  you are, part by part. Two-tone places (the floor by a wall, a sofa seat in front of its back rest) take more work
  than the middle of a lawn but are where seekers look last. Busy areas get scanned and shot at; quiet corners pay less
  but last longer. The longer you stay, the bigger your bounty.
- **Seekers:** spend seeds on information or on shots. Scan two areas, then commit five shots where the numbers say,
  or skip the scan and gamble. Every miss pays your rivals.

## What stays secret

| Data | Who can read it |
|---|---|
| Where you hide: floor region and x, z (0.5 m grid) | The hider. Public only if caught. Never revealed if they slip away |
| Paint of each body part (hue, brightness, pattern) and pose | The hider. Public only if caught |
| Camouflage score / catch box | The hider |
| Where a seeker shot | Nobody. Encrypted inputs |
| Which areas a seeker scanned, and the counts | Only that seeker |
| Rustles | The seeker who fired |
| Which hiders a seek caught | Everyone, after a KMS decryption proof |
| Seeds, bounties, who hid, who sought | Everyone (plaintext game points) |

## Judging criteria, and where to check them

| Criterion | Evidence |
|---|---|
| Gameplay and UX | A full-screen game: title screen over the live 3D house, first or third person, hide wherever you stand with one key (no object to pick), a paint dock where you click your own body to pick a part and mix its colour by eye against the floor and the backdrop, your catch box drawn around you as you paint, six pose cards, paint balls you can throw at anything with a crosshair, a top-down map to scan two areas privately, a catch splash with the hider popping out. Practice mode with bots that also scan; no wallet needed; touch controls on phones. Sepolia plays the house, its basement and its garden (14 areas, 128 floor regions); practice adds the neighbours' bungalow and pool, a street with an underpass and a park with a corner shop (about 100 × 95 m, 22 areas, 246 regions). Hop onto tables and beds, climb any wall. A 20-second waiting room loads the map before the round |
| Confidentiality design | The table above. "Show what the chain sees" (room panel) turns the room into what an observer gets. Make the state public and the game is over |
| Fairness | **No chance involved:** there are no dice, draws or shuffles, so there is no randomness to trust. Every outcome follows from what the players chose (position, paint, pose, shots). Every catch settles through `FHE.checkSignatures` on the KMS proof; forged results revert (tested). Camouflage is computed onchain from public map data, so nobody can claim a better paint job than they have. A position outside the region it claims gets the whole map as its catch box, so lying about where you stand only gets you caught. Boxes are on the floor plan, so no hiding place is out of a ball's reach; tests check that every walkable point has a region under it and every region can be stood on |
| Functionality | The deploy page (`/deploy.html`) deploys the contract from your wallet and hands the game its address. `contracts/test/BlendlingsSepolia.ts` plays one real round on Sepolia (hide, 5-shot seek, public decrypt, settle) |
| Code quality | 27 contract tests on the FHEVM mock including per-part camouflage parity, box catches at the exact edge, a claimed region you are not in, HCU budgets, the scanner, the 7-bit region lookup and the minimum hiding time; 3 tests that drive the website's own Sepolia-mode class (`web/src/chain/live.ts`) through full rounds against the mock, including the map check; 11 rule tests; 15 level tests for the Sepolia map and the practice map (map–contract parity, every area walkable from the spawn, stairs and underground included, a region under every walkable point, every region standable, paint quality matters to the bots); typed frontend |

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
        ├── game/house.ts     The House: house, garden, street, park and underground, 22 areas, 246 floor regions
        ├── game/home.ts      the Sepolia map: the house, basement and garden, 128 regions (matches the contract)
        ├── game/kit.ts       the rules the contract mirrors: grid, regions, paint error, catch box
        ├── game/atelier.ts   The Atelier, the first one-room map (?atelier, practice only)
        ├── game/engine.ts    practice mode: same rules as the contract, with bots
        ├── three/scene.ts    rendering, first/third-person controller, hiding where you stand, picking, splats
        ├── three/house.ts    builds The House from its level data (merged meshes, procedural textures)
        ├── three/avatar.ts   the mannequin: per-part paint, poses, walk cycle
        ├── chain/            wallet, encrypted inputs, user and public decryption
        └── ui/               screens and panels
```

### Encrypted computation

The map is a grid of 0.5 m steps, one byte per axis (the basement and cellar get their own rows), and 128 floor
regions: rectangles on that grid with a surface colour, a backdrop colour, their patterns and an area. The table
(`REGION_TABLE`, 128 × 8 public bytes) is generated from the level data and checked against it by the tests.

**hide([region, x, z, head, torso, arms, legs, patterns, pose])**, nine encrypted bytes under one proof

1. Wrap the region (`and 127`); patterns are two bits per part, and an unknown pattern simply never matches.
2. Look up the region with an encrypted index: one 7-level binary tree of `FHE.select` over 128 public 64-bit words
   (box, surface colour, backdrop colour, patterns, area), so everything costs one lookup.
3. For each part: error = circular hue distance (of 32) + brightness distance (of 8), capped at 8, + 2 for a wrong
   pattern. Legs are compared with the surface, the other three with the backdrop. The worst part wins (`FHE.max`).
4. `inside` = x and z within the region's box. Outside, the error becomes the worst (10) and the catch box the whole map.
5. Radius = 3 + 2 · min(worst / 2, 2) grid steps; catch box = [x − r, x + r] × [z − r, z + r]; rustle tile =
   `(x & 0xf0) | (z >> 4)`; area = the region's area.
6. Store all of it encrypted. The hider can decrypt their own values. The pose is stored but never used in the maths.

**seek(5 × (x, z))**: for each hider and ball, `hit = x0 ≤ sx ≤ x1 AND z0 ≤ sz ≤ z1` against its encrypted box,
`rustle = tile == tile(ball)`; caught bits are OR-ed into one `euint8` made publicly decryptable, rustle bits into one
`euint8` shared with the seeker only. Unused balls land off the map.

**resolveSeek(id, cleartexts, proof)**: anyone settles with the KMS proof. Bounties move and the caught hiders'
positions, paint and pose become publicly decryptable for the reveal.

**scan(2 encrypted areas)**: for each hider `count[k] += (area == area[k])`. The counts are shared with the seeker
only.

**Measured on the FHEVM mock:** `hide` 14.7 M HCU (depth 1.9 M), `seek` with 6 hiders × 5 balls 14.0 M HCU (depth
0.5 M), `scan` 0.3 M HCU. All under the 20 M per-transaction and 5 M depth limits.

**Why 128 regions on Sepolia.** An encrypted lookup over N public entries costs N − 1 selects at 55 k HCU each: 7 M for
128 regions, leaving room for the paint maths. The practice map's 246 regions would need about 21 M HCU in all, over
the 20 M limit, so Sepolia plays the house, its basement and its garden, and the rest of the neighbourhood is drawn
around it as scenery.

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

- **Furniture** is built inside the exact volumes of the level data, so what you see is what you walk on and what
  balls hit. `prop_*` objects block shots; `decor_*` objects never do.
- **The Blendling** is a chubby mannequin of soft rounded shapes, subdivided and smooth shaded, with no face and a
  fully matte finish like the room's surfaces, so nothing but your paint can give you away. Its `Head`, `Torso`,
  `Arms` and `Legs` materials are repainted live with each part's colour and pattern, using the same texture function
  as the surfaces, so a match looks like a match. Once it settles to hide its skin also takes the light of what it
  copies (legs shade like the floor, the rest like the backdrop), so a perfect paint job really vanishes instead of
  giving itself away with round shading. Poses are animation clips on its armature and cosmetic only.
- If any model fails to load, the game falls back to built-in shapes.

![Key art: eight Blendlings hide in plain sight in The Atelier, a ninth just got splattered](docs/keyart.jpg)
![Close-up: Blendlings curled on the armchair and plastered to the wall](docs/keyart-closeup.jpg)
![The cast: six poses, each part painted differently](docs/keyart-cast.jpg)

## Threat model and limits

- **The 120-second timers are client-side.** The contract enforces the rules, the costs and the five-shot limit, not
  the clock.
- **Your position comes from your client.** The contract checks it against the region you claim (outside it, any ball
  catches you), not against the walls. A modified client could claim a spot inside a sofa or under a bed, but boxes
  are on the floor plan, so a ball on the sofa still catches it.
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
garden, the 128 regions the contract is compiled for (the site checks the contract's `REGION_TABLE` before playing). For Sepolia, deploy from `/deploy.html` with your wallet (or see
`contracts/README.md`). Its Play button opens the game with `?contract=<address>`, which wins over the build's
address. To make it the default, set `VITE_CONTRACT_ADDRESS` and `VITE_DEPLOY_BLOCK` in `web/.env.production`.

`?seed=N` makes the practice room reproducible. `?xray` is a practice-only spectator view that shows where the bots
hide, which is useful for recording demos. `?relaxed` gives five times the time, for slow machines.

## Screenshots

| | |
|---|---|
| ![Walking in the living room, the ring says you can hide here](docs/screenshots/hide-walk.jpg)<br>Stop anywhere: the gold ring means press E to hide right here | ![The paint dock and the pose cards](docs/screenshots/hide-third.jpg)<br>Paint each part by eye; pick a pose from the cards |
| ![Back on the title screen, your hidden Blendling](docs/screenshots/lobby.jpg)<br>Hidden, with perfect camouflage | ![What the chain sees: an empty house](docs/screenshots/chain-view.jpg)<br>What the chain sees: an empty house |
| ![Private scan on the house map](docs/screenshots/scan.jpg)<br>A private scan: two areas, counts only you can read | ![Paint balls on the pool deck, each with its square](docs/screenshots/aim.jpg)<br>Throwing paint balls: the white square is what each ball covers |
| ![Caught on the pool deck](docs/screenshots/caught.jpg)<br>Caught: the hider pops out where it stood | ![Climbing the garage wall](docs/screenshots/climb.jpg)<br>Climb any wall |

On a phone: ![Title on a phone](docs/screenshots/phone-title.jpg) ![Paint dock on a phone](docs/screenshots/phone-dock.jpg)

## License

The contracts folder keeps the BSD-3-Clause-Clear license of the Zama template. Zama's libraries are patented and
commercial use of Zama technology requires a license from Zama.
