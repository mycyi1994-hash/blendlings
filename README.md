# Blendlings

[![CI](https://github.com/mycyi1994-hash/blendlings/actions/workflows/ci.yml/badge.svg)](https://github.com/mycyi1994-hash/blendlings/actions/workflows/ci.yml)

**A 3D paint-yourself hide-and-seek where your hiding place is encrypted onchain, and a seeker sees only the room they
pay to look into.**

**In 30 seconds**

- **Hide.** Stop anywhere in a 3D house, paint your own body to match the floor and the wall behind you, and hide.
  Your spot, your paint and your pose go onchain as ciphertext.
- **Seek.** The house looks empty. Pay 15 seeds (to the hiders) to look into a room, and the contract decrypts, for you
  alone, only who stands in it. Spot them with your own eyes; you have five paint balls.
- **Settle.** The contract tests the encrypted balls against every encrypted catch box. The only thing ever made
  public is who was caught, with a KMS decryption proof that anyone can check.
- **Why FHE.** Make the state public and the game is over before it starts. No server holds the positions: the
  contract sells sight one room at a time.
- **Solo.** No one to play with? The **Solo** tab is a second contract where the house hides itself: it draws a spot
  with onchain FHE randomness (`FHE.randEuint8`) and reads it out of a table under encryption, so nobody knows where
  it stands, not the player and not us. One wallet plays a whole round.
- **Try it.** [Live demo](https://web-brown-pi-3qwqk5kg78.vercel.app/): the **Bots** tab plays at once with no wallet;
  **Online · Sepolia** plays the contract below ([a full round in about 10 minutes](#judge-a-full-round-on-sepolia-about-10-minutes)).

You walk into a house and its garden as a Blendling, a chubby, smooth, faceless little mannequin, in first or third
person. You have three minutes to stop wherever you like (a rug, the kitchen floor, the lawn, the garden path), press **E**,
strike a pose, turn, shrink if you like, and paint yourself to vanish: a base coat per body part, then a brush,
a paint bucket, a spray and a straight line right on your body for the edges, shadows and stripes behind you. Seekers walk the same house and **see you
standing there**, exactly as you painted yourself, if their eyes are good enough. They have five paint balls: aim,
click, splat.

Onchain, where you stand and how you look is ciphertext. Nobody watching the chain sees a thing. A seeker pays a fee to
every hider to look into **one area** of the house: which area is itself encrypted, and the contract fills in, under
encryption, only the hiders who stand there, for that seeker's eyes only. The rest of the house stays dark until they
point at another room and pay again. The contract then checks their encrypted shots against every encrypted position. How well your base coat matches is computed under encryption and decides how close a
ball must land. Only a catch is ever made public, with a KMS decryption proof.

Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5, Confidential Gaming. Runs on Ethereum Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

| | |
|---|---|
| Live demo | https://web-brown-pi-3qwqk5kg78.vercel.app/ (the bot match right away; **Online · Sepolia** at the top of the title screen plays the contract below) |
| Contract (Sepolia) | [`0x0fd4c07756b7d1D535646F0990905893C5188984`](https://sepolia.etherscan.io/address/0x0fd4c07756b7d1D535646F0990905893C5188984), deployed in block 12320305 (the House: 74 floor regions, positions on a 0.5 m grid). Source verified, exact match: [Etherscan](https://sepolia.etherscan.io/address/0x0fd4c07756b7d1D535646F0990905893C5188984#code), [Sourcify](https://repo.sourcify.dev/11155111/0x0fd4c07756b7d1D535646F0990905893C5188984), [Blockscout](https://eth-sepolia.blockscout.com/address/0x0fd4c07756b7d1D535646F0990905893C5188984?tab=contract) |
| Solo contract (Sepolia) | [`0x4f17C5eE91733F1de168Ed6Da2b0C90613F6d98b`](https://sepolia.etherscan.io/address/0x4f17C5eE91733F1de168Ed6Da2b0C90613F6d98b), deployed in block 12323711 ([`BlendlingsSolo.sol`](contracts/contracts/BlendlingsSolo.sol): the same game plus `houseHide()`; verify with `contracts/verify-standard-input-solo.json`) |
| Video | `TODO: 3-minute pitch` |
| X post | `TODO` |

![The title screen over the house: hide or seek](docs/screenshots/intro.jpg)

![Painted like the deck boards, the Blendling fades into the floor](docs/screenshots/hide-paint.jpg)

*Painted like the deck boards, the Blendling fades into the floor where it stands. This is what a seeker has to spot.*

## Judge a full round on Sepolia (about 10 minutes)

You can't seek yourself (the contract skips your own Blendling), so a round needs a hider and a seeker. If the room
already has hiders, one wallet is enough to seek. Otherwise use two wallets in two browser profiles (or a normal and a
private window), each with a little Sepolia ETH. No wallet at all? The **Bots** tab (the first one, top left) plays the same rules against bots. On the Online tab
the waiting room and the title screen show who hides in the room right now, read from the chain before you connect,
and **Invite a friend** copies the link to this same room.

1. **Hider, wallet A.** Open the live demo, pick your wallet, **Claim 300 seeds**, press **Hide**. Walk in, stop
   anywhere and press **E** (or the yellow **Hide on the …** button). Paint each body part (**Base coat**), draw on
   yourself with the **Brush**, turn, try **Mini**, pick a pose, then **Hide here** (one transaction with encrypted
   inputs). Click **hiding now** at the bottom and switch on **Show what the chain sees**: an observer gets an empty
   house.
2. **Seeker, wallet B.** Open the same link in the other profile, claim seeds, press **Seek** and walk in. The house
   looks empty. Point the crosshair into the area wallet A hid in and press **E** (**Look in the …**): one transaction
   (`lookIn` with the area encrypted, 15 seeds, paid to the hiders) and, once, a signature. (On the map, **Look**
   opens up to three rooms in that one transaction, 15 seeds each.) The site decrypts what the contract
   filled in for this wallet, and wallet A's Blendling is standing there in its paint. (Look into another area first
   to see the difference: the fee is paid and nobody appears.) Find it, put the crosshair on it and click: the ball
   splats and the Blendling lights up with its name. Up to five balls, then **Done**.
3. **Settle.** **Done** sends the balls encrypted (`seek`). The contract tests them against every encrypted catch
   box; the site fetches the KMS public decryption of the caught-mask and submits it with its proof (`resolveSeek`).
   A catch emits `Caught` and makes the hider's spot, paint and pose public; a miss reveals nothing.
4. **Slip away, wallet A.** After two minutes in hiding the hider can leave with their bounty. Earlier reverts with
   `TooSoon`.

Every step is on Etherscan: `Hid`, `Scanned`, `Looked`, `Sought`, `SeekResolved`, `Caught`, `SlippedAway`.

## Why this game can't exist without FHE

Hide-and-seek on a public chain is over the moment someone opens a block explorer. A game server doesn't fix it either:
whoever runs the server knows where everyone is, and decides who else gets to know. Commit-reveal fails too, because a
seeker needs to see the room *now* while the hider may be offline and has every reason never to reveal.

With FHE the contract holds the room as ciphertext and decides, by its own rules, who may open it:

- where you hide (the floor region under your feet and your x, z on a 0.5 m grid), the base coat of every body part
  and the pose are encrypted in the browser; your brush paint, facing and size ride along sealed with a key that is
  itself FHE-encrypted onchain;
- **sight is a paid, per-player, per-room computation.** `lookIn(area)` charges the seek fee, pays it to the hiders
  and, for every hider, computes `FHE.select(hider's area == the area asked, their look, nothing)` into a copy that
  only this seeker may decrypt. The area asked is encrypted too, so the chain does not learn where anyone looked, and
  the seeker never gets a handle to a hider outside the areas they paid for. No server hands out positions;
- the **camouflage score** (how far each part's base coat is from the floor or backdrop it must match) is computed
  onchain without decrypting either side, and turned into an encrypted **catch box** around you;
- the seeker's shots are encrypted too and each is tested against each box under encryption;
- only the bitmask of caught hiders is decrypted publicly, with a proof the contract verifies.

The chain, the indexers, the deployer and every player who has not paid to look see an empty house; a player who has
paid sees the rooms they paid for. Hiders who slip away were only ever seen by seekers who paid them and looked in the
right place.

## How to play

**Walk.** Both roles start outside the front door as a Blendling. WASD and the mouse (or the joystick on a phone),
Space to jump, hold Space against a wall to climb it (let go to hang, S to drop), **V** to switch between first and
third person. Space hops you onto a table or a bed for a better view, but you hide only on a floor.

**Hide (3 min): stop anywhere → paint, brush & pose → hide.**
1. Walk wherever you like in the 14 areas: the living room, the kitchen, the bedrooms, the garage, the patio, the
   lawn, the pond, the vegetable patch, the basement, the wine cellar. Every floor, rug, mat, path and lawn is a hiding
   place (74 floor regions on Sepolia); no piece of furniture is. A gold ring under your feet and a **Hide on the
   floorboards** button tell you what you are standing on. Press **E** (or tap the button) and you freeze right there.
   You never pick an object to hide in: you hide where you stand.
2. **Base coat.** Click a part of your own body (or the little body diagram) and paint it **by eye** with a colour bar (32 hues) and
   a light bar (8 levels), plus a pattern (plain, stripes, dots). **Legs** must match the floor under you; **head,
   torso and arms** must match the **backdrop** behind you: on the floorboards by the green wall that means wood legs
   and a green striped body. Orbit around yourself in third person to compare (once you settle, your skin takes the
   floor's light, so a perfect match vanishes). There is no swatch that equals a surface: colours sit between slider
   stops, so matching is a skill. Or press **Pick** (the eyedropper) and click anything, the floor, a wall, a rug: the
   part takes that colour **as you see it** on screen, light and shade included, snapped to the nearest paint. It
   usually lands within a step (Good or Perfect), and the pattern is still yours to choose.
3. **Brush.** The dock has one row of tools: the base coat, then the ones that draw straight on your body in any of
   the 256 paints: a free-hand
   brush in three sizes, a **paint bucket** that fills a patch up to the next stroke, a **spray** that leaves specks
   (gravel, grass, shadows), a **straight line** for the gap between two floorboards, an eraser, undo and wipe. The
   dark gap between two floorboards running up your leg, the edge where the rug ends, the shadow of the table. The base coat makes you the right colour; the brush is what breaks up
   your outline. It is for the seeker's eye only and never enters the maths.
4. **Turn** (A/D or the arrow buttons) to show your best side, toggle **Mini** to shrink to about 60 %, and pick a
   pose from the six cards (stand, crouch, sit, star, curl, lie). All cosmetic, all visible to seekers.
5. Stake 40 seeds and hide. The **worst-painted part of the base coat** sets how close a ball must land to splash
   you; the dock shows it live.

**Seek (8 min): walk → listen → look → find → shoot.**
1. **Look.** Walking in is free, and the house looks empty. Point the crosshair into any of the 14 areas (through a
   door, across the garden, up to 20 m away; the button names the room) and press **E** (**Look in the kitchen**):
   15 seeds, shared by everyone hiding, and whoever hides *in that area* is suddenly standing there in their paint.
   An empty room costs the same and shows nobody. What you have seen stays visible, and the map (M) marks the rooms
   you opened; the rest of the house stays dark until you look there too. A row of dots counts the hiders in sight.
   To save wallet confirmations, the map's **Look** tab opens up to three rooms in one transaction (15 seeds each).
2. Optionally **scan** two areas on the top-down map (M, then the **Scan** tab, 10 seeds) to know which rooms are worth a look: the contract
   counts, under encryption, how many Blendlings hide in each, and only you can decrypt the numbers.
3. **Shoot.** You have five paint balls a round, however many rooms you opened. Put the crosshair on what you think is a Blendling and click. A ball that
   hits one lights it up, name and all; a ball that hits a real lamp is a ball gone. A ball that lands next to one
   still splashes it when its paint is poor, within its catch box:
   - near-perfect base coat on every part (0–1 steps off) → the ball must land on its grid step or the next one
     (about **0.75 m**),
   - a part 2–3 steps off → within two steps (**1.25 m**),
   - a sloppy part or a wrong pattern → within three steps (**1.75 m**).
4. **Done** (or the last ball) sends your shots, encrypted, to the contract: it is the referee, and what it settles
   is what counts.

**Listen.** Every 20 seconds the hiders squeak, each from where it stands: left or right, ahead or muffled behind you,
louder when near (a countdown sits next to the timer). In the bot match every bot squeaks. Online, only the hiders your
looks have shown you do: the others' spots are ciphertext even to your own browser.

Boxes are measured on the floor plan (x, z), so a ball that lands on a tabletop still catches a Blendling hiding on the
floor next to it, and there is nowhere a ball can't reach. The basement and the cellar have their own floor plan, so balls upstairs never catch
anyone downstairs. Catches take the whole bounty and show the hider in its paint and pose to everyone. A ball that misses but
lands in the same 8 × 8 m square as a hider gives you a private **rustle**. Your rustles (the square is outlined) and
misses stay marked in the room, on your screen only.

**Earn.** Every scan and every look pays its fee to everyone hiding, wherever the seeker looked. After two minutes in hiding you can slip away with
your bounty, and where you hid is never revealed. While you hide, your screen tells you as it happens: a seeker paid to
look (your share), a round of balls flew and missed you, and, in the bot match, a **close call**: a seeker looked into
your very room, which pays 5 seeds more. Online that last one cannot exist: which room was looked into is encrypted,
from you too.

The timer pauses while the chain is working, so waiting for a block never costs you time.

**Also in the box:** touch controls, synthesized sound, a leaderboard from public events, and adaptive render quality.

### Decisions that make it a game

- **Hiders:** two skills, two rewards. A matching base coat shrinks your catch box from 1.75 m to 0.75 m, so a
  seeker has to actually hit you. The brush, the pose, the facing and Mini decide whether they notice you at all.
  Two-tone places (the floor by a wall, the edge of a rug) take more work than the middle of a lawn but are where a
  painted body disappears best. Busy areas get looked at more; quiet corners pay less but last longer. The longer you
  stay, the bigger your bounty.
- **Seekers:** which rooms to open is the game. Every look costs 15 seeds whether anyone is there or not, and pays
  your rivals; the whole house is 14 looks, 210 of the 300 seeds you start with. A 10-seed scan tells you how many hide in two
  areas, so scan, then open the room that counts, then find them with your own eyes: five balls, and every lamp, vase
  and coat stand looks suspicious.

Your first round shows its three steps at the top left (stand, paint, hide; look, spot, shoot) and then never again.
The result screen replays each catch (the camera circles the Blendling in the paint it hid in), has **Share on X**
(so does slipping away) and **Seek again** for another round straight away, and on a phone the paint dock folds away with
the handle on its top edge so you can see your whole body.

The interface is in English and Korean: it follows the browser's language, and the **EN / 한** button on the title
screen (or `?lang=en`, `?lang=ko`) switches it.

## What stays secret

| Data | Who can read it |
|---|---|
| Where you hide: floor region and x, z (0.5 m grid) | The hider, and seekers who paid to look into your area while you were hiding there. Public only if caught |
| Base coat of each body part (hue, brightness, pattern) and pose | Same |
| Brush paint, facing, exact spot inside the grid step, Mini | Same: sealed with a key that is FHE-encrypted onchain and shared the same way |
| Camouflage score / catch box | The hider only. Seekers work it out from the paint they see, by the public rules |
| Where a seeker shot | Nobody. Encrypted inputs |
| Which areas a seeker scanned, and the counts | Only that seeker |
| Which area a seeker looked into | Only that seeker (encrypted input). That they looked, and how many hiders were paid, is public |
| Rustles | The seeker who fired |
| Which hiders a seek caught | Everyone, after a KMS decryption proof |
| Seeds, bounties, who hid, who looked, who sought | Everyone (plaintext game points) |

A look shows who stands in that area when it is paid for. Someone who hides there afterwards is not in it, and neither
is anyone in another area: each takes another look.

## Judging criteria, and where to check them

### Gameplay and UX

- **Two skills, one per role.** Hiders paint (a base coat per body part judged onchain, then a brush, bucket, spray
  and line straight on the 3D body that only fools the eye); seekers choose which rooms to pay for, then have to
  actually spot a painted body against a busy room, with five balls.
- **Hide wherever you stand.** One key, no hiding spots to find, no object to pick: you hide on the floor you stand on.
- **Something happens on both sides.** Seekers hear the hiders squeak every 20 seconds, from where they stand; hiders
  see every look that paid them and every round of balls that missed them, as it happens.
- **Readable at a glance.** A live meter (Sloppy, Good, Perfect) and the catch distance while you paint; three steps
  at the top left on your first round; a first-visit pointer to the shortest way into a round (seek: one wallet is
  enough); a result card that replays every find, with **Share on X** and **Seek again**.
- **One wallet is a whole round.** On the **Solo** tab, **The house hides** puts a Blendling at a random spot (free,
  up to three at a time); then seek it like anyone else.
- **No wallet needed to try it.** The **Bots** tab plays the same rules against bots that also scan, on a bigger
  map (house, neighbours, street and park).
- **Plays on a phone.** Joystick, touch buttons, a paint dock that folds away. English and Korean.
- **Online, nothing fails silently.** A wallet with no Sepolia ETH is told so before any transaction, with two
  faucets; the lobby says whether the Zama relayer is answering; the timer pauses while the chain works.

### Confidentiality design ("Would the game break if the state were public?")

- **Yes, at once.** A public position is a found hider. See [What stays secret](#what-stays-secret).
- **Sight is computed and sold by the contract.** `lookIn(encrypted area)` pays the hiders and writes, with
  `FHE.select`, only the hiders of that area into a copy that this seeker alone may decrypt. A seeker never holds a
  handle to the rest of the house, and the chain never learns which room was looked into.
- **Scoring is blind.** Camouflage (paint vs floor and backdrop), the catch box, the hits and the scan counts are all
  computed on ciphertext.
- **One public bit per hider.** Only the caught-mask is decrypted for everyone; a hider who slips away is never
  revealed.
- **See it yourself.** *Show what the chain sees* in the room panel turns the house into what an observer gets.

### Fairness ("Is randomness generated onchain, and can players verify the outcome?")

- **Randomness: only where the house hides, and it is onchain.** In the Online room there are no dice, draws or
  shuffles: every outcome follows from what the players chose (where to stand, how to paint, where to throw). In the
  Solo room the house's spot is drawn with `FHE.randEuint8` inside the transaction and stays encrypted, so neither the
  caller, the deployer nor a validator can pick or see it. It is one of 128 spots in the public `SPOT_TABLE` (every one
  a clear floor step someone can walk to, spread over all 14 areas, checked by tests), and a catch reveals it.
- **Every outcome is verifiable.** A catch settles only through `FHE.checkSignatures` on the KMS proof; a forged
  result reverts (tested). Anyone can settle a seek, and every step is an event on Etherscan.
- **Nobody can claim better paint than they have.** Camouflage is computed onchain from the public map table.
- **Lying about your spot backfires.** A position outside the region it claims gets the whole map as its catch box.
- **Nowhere a ball can't reach.** Boxes are on the floor plan; tests check that every walkable point has a region
  under it and every region can be stood on.
- **The screen is a preview, the contract is the referee.** Seeds move only on its verdict. Five balls per paid look,
  enforced onchain.

### Functionality ("Can a full round be played and verified?")

- **Real rounds on Sepolia.** `web/scripts/sepolia-round.ts` drives the website's own Sepolia class and the Zama SDK
  with ten test wallets: hide, scan, look into one room and into three at once, hits and misses, public decrypt,
  settle, slip away, checking every private read against what was hidden. Its run on 2026-12-12 left 33 transactions
  (`Joined` 10, `Hid` 7, `Looked` 5, `Sought` 4, `SeekResolved` 4, `Caught` 2, `Scanned` 2, `SlippedAway` 1).
- **A room with people in it.** Test wallets hide in the room, so a judge with one wallet can usually seek straight
  away; the title screen and the room panel show who hides before you connect.
- **Source verified** (exact match) on Etherscan, Sourcify and Blockscout; `/deploy.html` deploys it from your wallet.
- `contracts/test/BlendlingsSepolia.ts` plays one real round on Sepolia from the command line.

### Code quality

- **47 contract tests on the FHEVM mock.** 34 on the rules (camouflage parity per part, catches at the exact edge, a
  claimed region you are not in, who can and cannot decrypt a hider before and after a look, look tickets, the sealed
  skin, the scanner, the 7-bit region lookup, the minimum hiding time, a forged proof, HCU budgets for a full room)
  8 on the solo room (the house's spot is unreadable by everyone, the table matches the map, a catch on
  the house, the HCU budget of `houseHide`), and 5 that drive the website's own Sepolia class (`web/src/chain/live.ts`)
  through whole rounds (a solo one included) and the kept history.
- **Website checks.** 15 rule tests, 3 for the sealed skin, 18 level tests (the map and the house's spots match the contracts' tables,
  every area is walkable, every region standable, paint quality matters), plus the backup node order, the relayer
  status and what an error report may carry.
- **CI** runs all of it, the type check and the build on every push. Typed frontend, one file per screen.
- **Limits written down.** See [Threat model and limits](#threat-model-and-limits).

### Demo quality

The 3-minute video in the table at the top.

## Architecture

```
blendlings/
├── contracts/            Hardhat + FHEVM
│   ├── contracts/Blendlings.sol
│   └── test/             mock tests and a Sepolia end-to-end test
└── web/                  Vite + React + Three.js + ethers + @zama-fhe/sdk (the Zama SDK)
    ├── scripts/gen-room.ts   generates the contract's room constants from room.ts
    └── src/
        ├── game/room.ts      picks the level: the Sepolia house (?live) or the full practice map
        ├── game/house.ts     The House: house, garden, street, park and underground, 22 areas, 143 floor regions
        ├── game/home.ts      the Sepolia map: the house, basement and garden, 74 regions (matches the contract)
        ├── game/kit.ts       the rules the contract mirrors: grid, regions, paint error, catch box, a hider's extras
        ├── game/atelier.ts   The Atelier, the first one-room map (?atelier, practice only)
        ├── game/engine.ts    practice mode: same rules as the contract, with bots
        ├── three/scene.ts    rendering, first/third-person controller, hiding where you stand, picking, splats
        ├── three/house.ts    builds The House from its level data (merged meshes, procedural textures)
        ├── three/avatar.ts   the mannequin: per-part paint, poses, walk cycle, Mini
        ├── three/skin.ts     the brush: per-point paint on the skinned body, strokes, undo, packing
        ├── chain/live.ts     the Sepolia game: hide, look, seek, settle, reveals, the public history
        ├── chain/skinbox.ts  seals a hider's brush paint, facing and size with a key that goes onchain FHE-encrypted
        ├── chain/rpc.ts      three public Sepolia nodes, asked one after another, for reads that need no wallet
        ├── chain/            wallet, encrypted inputs, user and public decryption, relayer status
        ├── report.ts         anonymous error reports, posted to web/api/report.js (a Vercel function)
        └── ui/               one file per screen: title, wallets, paint dock, map and scan, results, room drawer, help
```

Around the game, so a visitor is not stopped by something outside it:

- **Reads survive a node.** Who hides right now is read from a public Sepolia node before any wallet connects; if that
  node fails or stays silent for six seconds, the next of three is asked.
- **The history is read once.** The feed and the leaderboard come from the contract's events. The first visit reads
  them from the deploy block; after that the browser keeps what it read and asks only for the blocks since, and a
  caught hider's public decryption is kept too, so a return visit does not call the relayer for it. A wallet whose
  node refuses the log query gets it from a public node.
- **A failure is not silent.** When a move fails or the page throws, the built site posts one anonymous line to its
  own server: where it failed and the message, with every long hex string (addresses, handles, hashes) and long
  number cut out. A wallet refusal is not reported.

### The Zama stack

| Part | What it uses |
|---|---|
| Contract | `@fhevm/solidity` (`FHE`, `ZamaEthereumConfig`), built from Zama's `fhevm-hardhat-template` |
| Browser | The Zama SDK, `@zama-fhe/sdk` (`web/src/chain/fhe.ts`): `sdk.encrypt` for inputs, `sdk.permits` and `sdk.decryption.decryptValues` for a player's private reads, `sdk.decryption.decryptPublicValues` for the catch proofs. Encryption runs in the SDK's Web Worker, so the room keeps moving while the proof is made |
| Network | Sepolia, through the SDK's own preset: protocol addresses and the public testnet relayer. No API key and no server of ours |
| Not used, on purpose | Onchain random numbers (the game has no chance in it) and ERC-7984 confidential tokens (seeds are free game points kept by the contract, not a token) |

### Encrypted computation

The map is a grid of 0.5 m steps, one byte per axis (the basement and cellar get their own rows), and up to 128
floor regions (74 in the house and garden): rectangles on that grid with a surface colour, a backdrop colour, their patterns and an area. The table
(`REGION_TABLE`, 128 × 8 public bytes) is generated from the level data and checked against it by the tests.

**hide([region, x, z, head, torso, arms, legs, patterns, pose], skinKey, skin)**: nine encrypted bytes and one
encrypted 128-bit key under one proof, plus up to 12 kB of sealed bytes

1. Wrap the region (`and 127`); patterns are two bits per part, and an unknown pattern simply never matches.
2. Look up the region with an encrypted index: one 7-level binary tree of `FHE.select` over 128 public 64-bit words
   (box, surface colour, backdrop colour, patterns, area), so everything costs one lookup.
3. For each part: error = circular hue distance (of 32) + brightness distance (of 8), capped at 8, + 2 for a wrong
   pattern. Legs are compared with the surface, the other three with the backdrop. The worst part wins (`FHE.max`).
4. `inside` = x and z within the region's box. Outside, the error becomes the worst (10) and the catch box the whole map.
5. Radius = 1 + min(worst / 2, 2) grid steps; catch box = [x − r, x + r] × [z − r, z + r]; rustle tile =
   `(x & 0xf0) | (z >> 4)`; area = the region's area.
6. Store all of it encrypted. The hider can decrypt their own values. The pose is stored but never used in the maths.
7. **The skin.** Brush paint (one paint per painted point of the body mesh, deflated), facing, the exact spot inside
   the grid step and Mini are for the eye only, so they are not FHE data: the browser seals them with a fresh
   AES-GCM key and the bytes (padded to a multiple of 256, so their length says little) ride in the `Hid` event. The key is the `euint128`, stored in the slot. Whoever the
   contract lets decrypt the key can open the skin; nobody else can.

**lookIn(one to three encrypted areas)**: charges the seek fee for each area, splits it among the other hiders and
opens a *ticket* for one seek. For every other occupied slot it computes `here = (slot.area == area)` (an encrypted OR
over the areas asked) and writes
`FHE.select(here, value, 255-or-what-this-seeker-saw-before)` for each of the nine look bytes and the skin key into a
per-seeker **view**, allowed to the caller only. A hider elsewhere reads as region 255, "not here"; the slots' own
ciphertexts are never shared with a seeker. Earlier views of the same hide are kept, so rooms already opened stay
open; a new occupant of a slot starts dark. The catch box and the score are not in the view: the seeker's client
derives the box from the paint by the public rules.

**seek(5 × (x, z))**: needs an open ticket and uses it up (five balls a round, however many looks). For each hider and ball,
`hit = x0 ≤ sx ≤ x1 AND z0 ≤ sz ≤ z1` against its encrypted box, `rustle = tile == tile(ball)`; caught bits are OR-ed
into one `euint8` made publicly decryptable, rustle bits into one `euint8` shared with the seeker only. Unused balls
land off the map. The website shows each hit the moment the ball lands, from the same public rules; this transaction
is the referee.

**resolveSeek(id, cleartexts, proof)**: anyone settles with the KMS proof. Bounties move and the caught hiders'
positions, paint, pose and skin key become publicly decryptable for the reveal.

**scan(2 encrypted areas)**: for each hider `count[k] += (area == area[k])`. The counts are shared with the seeker
only.

**Measured on the FHEVM mock:** `hide` 14.7 M HCU (depth 1.9 M), `seek` with 6 hiders × 5 balls 14.0 M HCU (depth
0.5 M), `scan` 0.3 M HCU, `lookIn` with 6 hiders 3.6 M HCU (depth 0.1 M, 5.9 M gas), 4.6 M with three areas at once (depth 0.16 M). All under the 20 M
per-transaction and 5 M depth limits.

**Why the house and garden on Sepolia.** The region number is a 7-bit encrypted index into a public table of 128
entries: a lookup over N entries costs N − 1 selects at 55 k HCU each, 7 M for 128, leaving room for the paint maths.
The house, its basement and its garden use 74 of them (the rest are empty: nobody can be inside one). The practice
map's street, park and neighbours take it to 143, past the 7-bit index, so on Sepolia they are drawn around the garden
as scenery.

## Art

**The House is built from its level data**, procedurally: `web/src/game/house.ts` describes it and
`web/src/three/house.ts` draws it. 406 wall pieces, 222 solid props (furniture, cars, hedges, trees: they stop you
and paint balls) and 1,075 decor shapes (books, toys, tools, lamps, pots, garden clutter: looks only), merged per
material and per 24 m tile so whatever is behind the camera is skipped. Its floor regions (floors, rugs, mats, lawns,
paths, decks) are the only thing that matters for hiding; every object is scenery, so what you see never changes
where you can hide.

**Blender scripts make the Blendling and the surface textures.** Every asset is generated by a script:

```bash
blender -b --python art/mannequin.py -- web/public/models web/public/img art/build      # the Blendling
blender -b --python art/surfaces.py -- web/public/textures                              # pattern detail + normal maps
```

- **The Blendling** is a chubby mannequin of soft rounded shapes, subdivided and smooth shaded, with no face and a
  fully matte finish like the house's surfaces, so nothing but your paint can give you away. Its `Head`, `Torso`,
  `Arms` and `Legs` materials are repainted live with each part's colour and pattern, using the same texture function
  as the floors, so a match looks like a match. The brush paints per point of the mesh (subdivided once at load, tens of
  thousands of points), blended in the same shader, so strokes follow the body through every pose. Once it hides its skin also takes the light of what it copies (legs
  shade like the floor, the rest like the backdrop), so a perfect paint job really vanishes instead of giving itself
  away with round shading. Poses are animation clips on its armature and cosmetic only.
- **Surface detail** (plaster, plank and knit detail with normal maps) is shared by floors and skins, so camouflage
  stays fair: a painted Blendling and the floor under it use the same texture.
- If a model fails to load, the game falls back to built-in shapes.
- The same scripts built The Atelier, the first one-room prototype (`art/room_assets.py`, `art/backdrop.py`,
  `art/keyart.py`), and its key art.

![The cast: six poses, each part painted differently](docs/keyart-cast.jpg)

## Threat model and limits

- **The timers are client-side.** The contract enforces the rules, the costs and five balls per round, not the
  clock.
- **Your position comes from your client.** The contract checks it against the region you claim (outside it, any ball
  catches you), not against the walls. A modified client could claim a spot inside a sofa or under a bed, but boxes
  are on the floor plan, so a ball on the sofa still catches it.
- **A seeker who paid holds that room in the clear.** That is the point (they have to see you), and it is also the
  limit: for the areas they paid for, a modified client could outline every hider instead of drawing them in their
  paint, as in any game that renders hidden players on the seeker's machine, and a seeker can tell a friend what they
  saw. What FHE guarantees is how far anyone gets: the chain, the indexers, the deployer and everyone who has not paid
  see nothing; a seeker sees only the areas they paid for, because the contract never gives them a ciphertext of the
  rest; every look is a public, paid event (`Looked`) that puts seeds in the hiders' pockets; and a round is five
  balls. Keeping a room hidden from a paying seeker's own machine would need the contract to render their view, or a
  trusted enclave on their side.
- **Seeds are free testnet points.** A wallet starts with 300 and the whole house is 14 looks, 210 seeds; a broke wallet
  can only refill 150 every six hours, but fresh wallets are free, so someone determined can open the whole house as
  often as they like. The per-room fee is a real cost only where the points are scarce.
- **That a look happened is public; where is not.** `Looked` shows who looked, how many rooms and how many hiders were paid. The area
  is an encrypted input. A hider who sees a catch right after a look can guess the seeker was nearby, like in any
  hide-and-seek.
- **The hit you see is a preview.** The site tells you a ball hit as it lands, from the positions it decrypted and the
  public rules. Seeds move only on the contract's verdict over your encrypted shots, settled with the KMS proof.
- **The skin is not checked.** Brush paint, facing and Mini are sealed bytes the contract never reads. A modified
  client could send a skin that draws nothing, or far from where it stands; the hider would be invisible but still
  caught by any ball in its box, and the box of a poor base coat is 3.5 m wide. Mini only changes how big you are
  drawn.
- **Seeks block slip-away until settled.** Otherwise a hider could leave between a catching seek and its settlement.
  Anyone can settle; a seek unsettled for 15 minutes can be cancelled by anyone.
- **Two minutes minimum in hiding.** Slipping away earlier reverts, so nobody can hop in to collect a fee share and
  leave before a seeker has a chance.
- **Front-running a seek.** After those two minutes, a hider who watches the mempool can slip away before a pending
  seek is mined. They keep their stake but give up that seek's fee share, and the seeker learns nothing about where
  they were. A delayed exit (announce, then leave a few blocks later) would close it.
- **Sybil seekers** get five more balls per extra round. Fees make that costly, not impossible.
- **Error reports.** The line the site sends itself when something fails carries the message, the build, the
  language, the window size and the browser's user agent, never a wallet address. The host sees the request's IP
  address, as for any page it serves.
- **Not audited.** Points only, no real value.

## Run it

```bash
cd contracts && npm ci && npm test          # SOLCJS=1 npm test if binaries.soliditylang.org is blocked
cd web && npm install && npm test && npm run dev
```

The bot match works offline and plays the full map. Sepolia mode (`?live`) plays the house, its basement and its
garden, the 74 regions the contract is compiled for (the site checks the contract's `REGION_TABLE` before playing). For Sepolia, deploy from `/deploy.html` with your wallet (or see
`contracts/README.md`). Its Play button opens the game with `?contract=<address>`, which wins over the build's
address. To make it the default, set `VITE_CONTRACT_ADDRESS` and `VITE_DEPLOY_BLOCK` in `web/.env.production`.

`?seed=N` makes the practice room reproducible. `?xray` is a practice-only spectator view that marks where the bots
hide on the title screen, which is useful for recording demos. `?relaxed` gives five times the time, for slow machines.

## Screenshots

| | |
|---|---|
| ![Walking on the deck, the ring says you can hide here](docs/screenshots/hide-walk.jpg)<br>Stop anywhere: the gold ring means press E to hide right here | ![The paint dock in brush mode](docs/screenshots/hide-third.jpg)<br>Base coat per part, then the brush: here the seams between the boards, drawn down the body. Turn, Mini and the pose sit on the right |
| ![Back on the title screen, your hidden Blendling](docs/screenshots/lobby.jpg)<br>Hidden on the floorboards, with good camouflage | ![What the chain sees: an empty house](docs/screenshots/chain-view.jpg)<br>What the chain sees: an empty house |
| ![Private scan on the house map](docs/screenshots/scan.jpg)<br>A private scan, then two more: counts only you can read | ![The driveway before a look: nobody in sight, and a Look button](docs/screenshots/look.jpg)<br>Seeking: the house is dark until you pay to look into the room you point at (E, 15 seeds) |
| ![The same view after the look: a Blendling in driveway colours, arms out](docs/screenshots/aim.jpg)<br>The same spot after the look: someone was standing right there, painted like the driveway | ![A hit: the Blendling lights up with its name](docs/screenshots/found.jpg)<br>A hit: the cover is blown, with the hider's name |
| ![The result card with two finds](docs/screenshots/caught.jpg)<br>The contract's verdict: balls, finds and seeds | ![Climbing a wall](docs/screenshots/climb.jpg)<br>Climb any wall |

On a phone: ![Title on a phone](docs/screenshots/phone-title.jpg) ![Paint dock on a phone](docs/screenshots/phone-dock.jpg)

## License

The contracts folder keeps the BSD-3-Clause-Clear license of the Zama template. Zama's libraries are patented and
commercial use of Zama technology requires a license from Zama.
