// Drives the website's own Sepolia-mode class (web/src/chain/live.ts) against the FHEVM mock,
// so every contract call, event parse and decryption step the frontend makes is exercised.
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { ethers, fhevm } from "hardhat";

import path from "path";

import type { FheAdapter, LiveGame as LiveGameT } from "../../web/src/chain/live";
import type { Grid, Look, Patch } from "../../web/src/game/room";

// The web package is native ESM: load it with a real import() (TypeScript would turn a plain one into require()).
const esm = new Function("p", "return import(p)") as (p: string) => Promise<any>;
const web = (f: string) => "file://" + path.resolve(__dirname, "../../web/src", f);
let LiveGame: typeof LiveGameT;
let PATCHES: Patch[];
let perfectLook: (p: Patch, pose?: number) => Look;
let regionBox: (g: Grid, p: Patch) => [number, number, number, number];
let tileOf: (gx: number, gz: number) => number;
let GRID_MAP: Grid;
const flat = { paints: [0, 0, 0, 0], patterns: [0, 0, 0, 0], pose: 0 };

function adapter(signer: HardhatEthersSigner): FheAdapter {
  return {
    async encrypt8s(contract, user, values) {
      const input = fhevm.createEncryptedInput(contract, user);
      for (const v of values) input.add8(v);
      const e = await input.encrypt();
      return { handles: e.handles.map((h) => ethers.hexlify(h)), proof: ethers.hexlify(e.inputProof) };
    },
    async publicDecrypt(handles) {
      return fhevm.publicDecrypt(handles);
    },
    async userDecrypt(contract, _user, handles) {
      const out: Record<string, bigint> = {};
      for (const h of handles) out[h] = await fhevm.userDecryptEuint(FhevmType.euint8, h, contract, signer);
      return out;
    },
  };
}

describe("LiveGame (frontend Sepolia logic) against the FHEVM mock", function () {
  let hiderGame: LiveGameT;
  let seekerGame: LiveGameT;

  before(async function () {
    ({ LiveGame } = await esm(web("chain/live.ts")));
    ({ PATCHES, perfectLook, regionBox, tileOf, GRID_MAP } = await esm(web("game/room.ts")));
  });
  const steps: string[] = [];
  const step = (s: string) => steps.push(s);

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const [, hider, seeker] = await ethers.getSigners();
    const c = await (await ethers.getContractFactory("Blendlings")).deploy();
    const addr = await c.getAddress();
    hiderGame = new LiveGame(ethers.provider, hider, hider.address, addr, adapter(hider));
    seekerGame = new LiveGame(ethers.provider, seeker, seeker.address, addr, adapter(seeker));
  });

  it("plays a full round exactly the way the website does", async function () {
    await hiderGame.checkMap(); // the contract holds the website's map
    await hiderGame.join(step);
    await seekerGame.join(step);

    const rug = PATCHES.find((p) => p.name === "Living room rug")!;
    const [x0, , z0] = regionBox(GRID_MAP, rug);
    const at = { region: rug.id, gx: x0 + 4, gz: z0 + 2 };
    const look = { ...perfectLook(rug), pose: 3 };
    await hiderGame.hide({ ...at, ...look }, step);

    let h = await hiderGame.load();
    expect(h.mine).to.deep.include({ ...at, ...look, radius: 3, bounty: 40 });
    expect(h.slots.filter(Boolean)).to.have.length(1);
    expect(h.feed[0].text).to.match(/You vanished/);

    let s = await seekerGame.load();
    expect(s.mine).to.eq(null);
    expect(s.slots.find(Boolean)!.mine).to.eq(false);

    // a miss far away, then a miss 4 steps off in the same 8 m tile: a private rustle on shot #2
    const sameTile = { gx: at.gx + 4, gz: at.gz };
    expect(tileOf(sameTile.gx, sameTile.gz)).to.eq(tileOf(at.gx, at.gz));
    const miss = await seekerGame.seek([{ gx: at.gx + 40, gz: at.gz + 40 }, sameTile], step);
    expect(miss.caught).to.have.length(0);
    expect(miss.rustles).to.eq(0b10);

    // hiding player sees the bounty grow, cannot leave while nothing is pending? (nothing pending now)
    h = await hiderGame.load();
    expect(h.mine!.bounty).to.eq(65);
    expect(h.pendingSeeks).to.eq(0);

    // catch, and the reveal decodes the true spot and paint
    const hit = await seekerGame.seek([{ gx: at.gx - 2, gz: at.gz + 3 }], step);
    expect(hit.caught).to.have.length(1);
    expect(hit.caught[0]).to.deep.include({ ...at, ...look, bounty: 90 });

    s = await seekerGame.load();
    expect(s.catches).to.eq(1);
    expect(s.seeds).to.eq(300 - 25 - 25 + 90);
    expect(s.reveals[0]).to.deep.include(at);
    expect(s.feed[0].text).to.match(/splattered/);

    h = await hiderGame.load();
    expect(h.mine).to.eq(null);
  });

  it("scans zones the way the website does", async function () {
    await hiderGame.join(step);
    await seekerGame.join(step);
    const { ZONE_OF } = await esm(web("game/room.ts"));
    const couch = PATCHES.find((p) => p.name === "Living room rug")!;
    const [cx, , cz] = regionBox(GRID_MAP, couch);
    await hiderGame.hide({ region: couch.id, gx: cx + 1, gz: cz + 1, ...flat }, step);
    const z = ZONE_OF[couch.id];
    const counts = await seekerGame.scan([z, (z + 3) % 14], step);
    expect(counts).to.deep.eq([1, 0]);
    const s = await seekerGame.load();
    expect(s.seeds).to.eq(300 - 10);
    expect(s.feed[0].text).to.match(/scanned/);
  });

  it("lets a hider slip away and keeps the spot secret", async function () {
    await hiderGame.join(step);
    await seekerGame.join(step);
    const [x0, , z0] = regionBox(GRID_MAP, PATCHES[3]);
    await hiderGame.hide({ region: 3, gx: x0, gz: z0, ...flat }, step);
    await seekerGame.seek([{ gx: x0 + 60, gz: z0 + 60 }], step);
    await time.increase(120); // the minimum hiding time
    await hiderGame.slipAway(step);
    const h = await hiderGame.load();
    expect(h.mine).to.eq(null);
    expect(h.escapes).to.eq(1);
    expect(h.seeds).to.eq(300 - 40 + 65);
    expect(h.reveals).to.have.length(0);
    expect(h.feed[0].text).to.match(/slipped away with 65/);
  });
});
