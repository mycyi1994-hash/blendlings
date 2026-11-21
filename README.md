# Blendlings

**Asynchronous hide-and-seek where your hiding spot is encrypted onchain.**

Hatch a little chameleon with a secret random skin, hide it somewhere in a shared garden, and earn seeds every time
someone searches and misses. Seekers search tiles they can't see into. The contract checks every search against every
hidden Blendling while everything stays encrypted. Only a catch is ever revealed, with a decryption proof.

Built on the Zama Protocol (FHEVM) for the Zama Developer Program Season 5, Confidential Gaming. Runs on Ethereum Sepolia.

> This project is not audited, endorsed or operated by Zama. Use at your own risk.

| | |
|---|---|
| Live demo | `TODO: Vercel URL` |
| Contract (Sepolia) | `TODO: address` |
| Video | `TODO: 3-minute pitch` |
| X post | `TODO` |

![Garden](docs/screenshots/garden.png)

## Why this game can't exist without FHE

Hide-and-seek on a public chain is over the moment someone opens a block explorer. Commit-reveal doesn't save it either:
a seeker needs to know *now* whether they found someone, while the hider has not revealed anything and may never come
back online.

With FHE the contract itself compares the encrypted search against each encrypted hiding spot. Nobody holds the
answers: not a server, not the deployer, not the other players. And hiders don't need to be online. The garden plays
asynchronously, so a judge can open the page, search, and get a verified result with no opponent in the room.

## How to play

1. **Hatch.** `hatch()` draws an encrypted random skin colour with `FHE.randEuint8`. Only you can decrypt it.
2. **Hide.** Pick one of 49 tiles. If the tile's terrain matches your skin you are **camouflaged**; otherwise you are
   **exposed**. The tile is an encrypted input. Camouflage is computed under encryption.
3. **Earn.** Every search pays its fee to all hiders. **Slip away** any time with your bounty. Your spot is never revealed.
4. **Seek.**
   - **Peek** (10 seeds) catches exposed Blendlings. On a camouflaged Blendling it only **rustles**, and only the seeker
     can decrypt that rustle.
   - **Pounce** (30 seeds) catches everything on the tile.
   - A catch takes the whole bounty and reveals the caught Blendling's spot and skin.

### The decisions that make it a game

- **Hiders:** camouflage is safe from cheap peeks, but your skin narrows where you can be. A Sand Blendling has only 6
  camouflaged tiles. Hiding exposed spreads you across 43 tiles, but one lucky peek ends you. And the longer you stay, the
  bigger your bounty and the bigger the target.
- **Seekers:** peek wide and cheap, or pounce hard on a hunch. A rustle is private information you paid for. Pounce on
  it before the hider slips away. Every miss pays your rivals.

## What stays secret

| Data | Who can read it |
|---|---|
| Your skin colour | You. Public only if you are caught |
| Your hiding tile | You. Public only if you are caught. Never revealed if you slip away |
| Whether you are camouflaged | You |
| Which tile a seeker searched | Nobody. It is an encrypted input |
| A rustle | The seeker who caused it |
| Which slots a search caught | Everyone, after a KMS decryption proof |
| Seeds, bounties, who hid, who searched | Everyone (plaintext game points) |

## Judging criteria, and where to check them

| Criterion | Evidence |
|---|---|
| Gameplay and UX | Practice garden with bots playable with no wallet. Hide, seek and slip away in one click each. Camouflage preview while choosing a tile |
| Confidentiality design | Table above. The "Show what the chain sees" toggle shows an observer's view. If the spots were public there would be no game |
| Fairness | Skins come from onchain `FHE.randEuint8`. Every probe result is settled with `FHE.checkSignatures` against the KMS proof; a forged result reverts (tested) |
| Functionality | Full round on Sepolia: `test/BlendlingsSepolia.ts` (hatch, hide, peek, public decrypt, resolve) |
| Code quality | 18 contract tests on the FHEVM mock, 6 engine tests, typed frontend, threat model below |

## Architecture

```
blendlings/
├── contracts/   Hardhat + FHEVM. Blendlings.sol, tests, deploy script
└── web/         Vite + React + ethers + @zama-fhe/relayer-sdk
    └── src/
        ├── game/    rules and the offline practice engine (mirrors the contract)
        ├── chain/   wallet, encrypted inputs, user and public decryption
        └── ui/      garden, panels, original SVG art
```

**Hide:** browser encrypts the tile → `hide(encTile, proof)` → contract clamps it to 0..48, picks the terrain bitmask for
the encrypted skin with `FHE.select`, and computes `blended = (mask >> tile) & 1` under encryption.

**Probe:** browser encrypts the tile → `probe(encTile, proof, pounce)` → for each of the up-to-8 hiders the contract
computes `here = eq(tile_i, probe)`, `caught_i = pounce ? here : here AND NOT blended_i`, and
`rustle |= here AND blended_i`. The caught bits are OR-ed into one encrypted `uint8` mask that is made publicly
decryptable. The rustle is shared with the seeker only. Fees are split across all other hiders.

**Resolve:** anyone fetches the public decryption of the mask with its KMS proof and calls `resolveProbe`. The contract
verifies the proof, pays bounties, and makes the caught spots and skins publicly decryptable. The frontend does this
automatically right after each probe.

## Threat model and limits

- **Probe fees are public, so are bounties.** That is deliberate: bounties are the lure.
- **Probes block slip-away until settled.** Otherwise a hider could leave between a catching probe and its settlement.
  Anyone can settle a probe. A probe left unsettled for 15 minutes can be cancelled by anyone.
- **Sybil seekers.** One person with many wallets learns as much as many players. Fees make that costly but not
  impossible. Rustles are per seeker, so information sharing is a social layer of the game, not a leak.
- **Probe results leak 1 bit per hider:** caught or not. A miss on a peek tells the seeker "no exposed Blendling here",
  which is the game.
- **Not audited.** Points only. No real value.

## Run it

```bash
# contracts
cd contracts && npm ci && npm test

# frontend
cd web && npm install
npm test                     # practice-engine tests
cp .env.example .env         # set VITE_CONTRACT_ADDRESS after deploying
npm run dev
```

## License

The contracts folder keeps the BSD-3-Clause-Clear license of the Zama template. Zama's libraries are patented and
commercial use of Zama technology requires a license from Zama.
