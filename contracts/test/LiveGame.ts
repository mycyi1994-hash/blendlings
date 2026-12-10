// Drives the website's own Sepolia-mode class (web/src/chain/live.ts) against the FHEVM mock,
// so every contract call, event parse and decryption step the frontend makes is exercised.
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { ethers, fhevm } from "hardhat";

import path from "path";

import type { FheAdapter, LiveGame as LiveGameT } from "../../web/src/chain/live";
import type { Look, Patch } from "../../web/src/game/room";

// The web package is native ESM: load it with a real import() (TypeScript would turn a plain one into require()).
const esm = new Function("p", "return import(p)") as (p: string) => Promise<any>;
const web = (f: string) => "file://" + path.resolve(__dirname, "../../web/src", f);
let LiveGame: typeof LiveGameT;
let PATCHES: Patch[];
let perfectLook: (p: Patch, pose?: number) => Look;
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
    ({ PATCHES, perfectLook } = await esm(web("game/room.ts")));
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
    await hiderGame.join(step);
    await seekerGame.join(step);

    const rug = PATCHES.find((p) => p.name === "Living room rug")!;
    const look = { ...perfectLook(rug), pose: 3 };
    await hiderGame.hide({ patch: rug.id, cell: 5, ...look }, step);

    let h = await hiderGame.load();
    expect(h.mine).to.deep.include({ patch: rug.id, cell: 5, ...look, radius: 1, bounty: 40 });
    expect(h.slots.filter(Boolean)).to.have.length(1);
    expect(h.feed[0].text).to.match(/You vanished/);

    let s = await seekerGame.load();
    expect(s.mine).to.eq(null);
    expect(s.slots.find(Boolean)!.mine).to.eq(false);

    // miss, but on the right surface: a private rustle on shot #2
    const miss = await seekerGame.seek([{ patch: (rug.id + 1) % 128, cell: 0 }, { patch: rug.id, cell: 15 }], step);
    expect(miss.caught).to.have.length(0);
    expect(miss.rustles).to.eq(0b10);

    // hiding player sees the bounty grow, cannot leave while nothing is pending? (nothing pending now)
    h = await hiderGame.load();
    expect(h.mine!.bounty).to.eq(65);
    expect(h.pendingSeeks).to.eq(0);

    // catch, and the reveal decodes the true spot and paint
    const hit = await seekerGame.seek([{ patch: rug.id, cell: 10 }], step);
    expect(hit.caught).to.have.length(1);
    expect(hit.caught[0]).to.deep.include({ patch: rug.id, cell: 5, ...look, bounty: 90 });

    s = await seekerGame.load();
    expect(s.catches).to.eq(1);
    expect(s.seeds).to.eq(300 - 25 - 25 + 90);
    expect(s.reveals[0]).to.deep.include({ patch: rug.id, cell: 5 });
    expect(s.feed[0].text).to.match(/splattered/);

    h = await hiderGame.load();
    expect(h.mine).to.eq(null);
  });

  it("scans zones the way the website does", async function () {
    await hiderGame.join(step);
    await seekerGame.join(step);
    const { ZONE_OF } = await esm(web("game/room.ts"));
    const couch = PATCHES.find((p) => p.name === "Sofa seat")!;
    await hiderGame.hide({ patch: couch.id, cell: 3, ...flat }, step);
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
    await hiderGame.hide({ patch: 3, cell: 0, ...flat }, step);
    await seekerGame.seek([{ patch: 9, cell: 9 }], step);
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
