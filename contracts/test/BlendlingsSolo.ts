// BlendlingsSolo: the house hides a Blendling at a spot drawn with onchain FHE randomness; one player can find it.
// The rest of the rules are Blendlings' own (test/Blendlings.ts); these tests cover what the house adds.
import { FhevmType } from "@fhevm/hardhat-plugin";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import { BlendlingsSolo, BlendlingsSolo__factory } from "../types";

const HCU_GLOBAL_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;
const HOUSE = ethers.getAddress("0x000000000000000000000000000000484f555345");

type Spot = { x: number; z: number; region: number; upper: number; legs: number; patterns: number; zone: number };

describe("BlendlingsSolo", function () {
  let game: BlendlingsSolo;
  let addr: string;
  let player: HardhatEthersSigner;
  let other: HardhatEthersSigner;
  let spots: Spot[];
  let zones: number;

  before(async function () {
    [, player, other] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("BlendlingsSolo")) as BlendlingsSolo__factory;
    game = (await factory.deploy()) as BlendlingsSolo;
    addr = await game.getAddress();
    const t = [...ethers.getBytes(await game.SPOT_TABLE())];
    spots = [...Array(128).keys()].map((i) => {
      const b = t.slice(8 * i, 8 * i + 8);
      return { x: b[0], z: b[1], region: b[2], upper: b[3], legs: b[4], patterns: b[5], zone: b[6] };
    });
    zones = Number(await game.ZONES());
    for (const s of [player, other]) await (await game.connect(s).join()).wait();
  });

  const houseHide = async (signer = player) => (await (await game.connect(signer).houseHide()).wait())!;

  /** Looks into every area, three at a time (once), and returns what the looks showed of a slot. */
  async function lookEverywhere(signer: HardhatEthersSigner, slot: number, again = false) {
    if (!again)
      for (let a = 0; a < zones; a += 3) {
        const input = fhevm.createEncryptedInput(addr, signer.address);
        for (let k = a; k < Math.min(a + 3, zones); k++) input.add8(k);
        const e = await input.encrypt();
        await (await game.connect(signer).lookIn(e.handles, e.inputProof)).wait();
      }
    const v = await game.getView(signer.address, slot);
    const look: number[] = [];
    for (const h of v.look) look.push(Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, addr, signer)));
    return look;
  }

  async function fire(signer: HardhatEthersSigner, x: number, z: number) {
    const input = fhevm.createEncryptedInput(addr, signer.address).add8(x).add8(z);
    for (let k = 1; k < 5; k++) input.add8(255).add8(255);
    const e = await input.encrypt();
    await (await game.connect(signer).seek(e.handles, e.inputProof)).wait();
    const id = Number((await game.seekCount()) - 1n);
    const sk = await game.getSeek(id);
    const res = await fhevm.publicDecrypt([sk.encMask]);
    return { id, tx: game.resolveSeek(id, res.abiEncodedClearValues, res.decryptionProof) };
  }

  it("every spot is a perfect paint job inside a real region", async function () {
    const t = [...ethers.getBytes(await game.REGION_TABLE())];
    for (const s of spots) {
      const r = t.slice(8 * s.region, 8 * s.region + 8);
      expect(
        s.x >= r[0] && s.x <= r[1] && s.z >= r[2] && s.z <= r[3],
        `spot ${s.x},${s.z} in region ${s.region}`,
      ).to.eq(true);
      expect(s.upper).to.eq(r[5]);
      expect(s.legs).to.eq(r[4]);
      const back = (r[6] >> 2) & 3;
      expect(s.patterns).to.eq(back | (back << 2) | (back << 4) | ((r[6] & 3) << 6));
      expect(s.zone).to.eq(r[7]);
    }
    // every area has spots
    for (let z = 0; z < zones; z++)
      expect(
        spots.some((s) => s.zone === z),
        `area ${z}`,
      ).to.eq(true);
  });

  it("the house hides where nobody can read it, the caller included", async function () {
    await expect(game.connect(player).houseHide()).to.emit(game, "HouseHid").withArgs(player.address, 0);
    const s = await game.getSlot(0);
    expect(s.owner).to.eq(HOUSE);
    expect(s.bounty).to.eq(await game.HIDE_STAKE());
    expect(await game.houseHiding()).to.eq(1);
    for (const h of s.look) {
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, h, addr, player)).to.be.rejected;
      await expect(fhevm.publicDecrypt([h])).to.be.rejected;
    }
    // the player's own seeds are untouched: the house stakes for itself
    expect((await game.getPlayer(player.address)).seeds).to.eq(await game.START_SEEDS());
  });

  it("only joined players can ask, and the house takes at most three slots", async function () {
    const [, , , stranger] = await ethers.getSigners();
    await expect(game.connect(stranger).houseHide()).to.be.revertedWithCustomError(game, "NotJoined");
    for (let k = 0; k < 3; k++) await houseHide(k % 2 ? other : player);
    await expect(game.connect(player).houseHide()).to.be.revertedWithCustomError(game, "HouseFull");
    expect(await game.houseHiding()).to.eq(3);
  });

  it("a look shows the house's Blendling, standing on one of the spots, perfectly painted", async function () {
    await houseHide();
    const look = await lookEverywhere(player, 0);
    const spot = spots.find((s) => s.x === look[1] && s.z === look[2]);
    expect(spot, `the house stands at ${look[1]},${look[2]}`).to.not.eq(undefined);
    expect(look[0]).to.eq(spot!.region);
    expect(look.slice(3, 7)).to.deep.eq([spot!.upper, spot!.upper, spot!.upper, spot!.legs]);
    expect(look[7]).to.eq(spot!.patterns);
    expect(look[8]).to.be.lessThan(6);
  });

  it("a ball on the house's step catches it and reveals it to everyone; a ball two steps off misses", async function () {
    await houseHide();
    const look = await lookEverywhere(player, 0);
    const [x, z] = [look[1], look[2]];
    const miss = await fire(player, x + 2, z);
    await expect(miss.tx).to.emit(game, "SeekResolved").withArgs(miss.id, 0);
    // a new look buys a new ticket
    const input = fhevm
      .createEncryptedInput(addr, player.address)
      .add8(spots.find((s) => s.x === x && s.z === z)!.zone);
    const e = await input.encrypt();
    await (await game.connect(player).lookIn(e.handles, e.inputProof)).wait();
    const hit = await fire(player, x + 1, z);
    await expect(hit.tx)
      .to.emit(game, "Caught")
      .withArgs(hit.id, player.address, HOUSE, 0, anyValue, anyValue, anyValue, anyValue, anyValue);
    expect((await game.getSlot(0)).owner).to.eq(ethers.ZeroAddress);
    expect(await game.houseHiding()).to.eq(0);
    expect((await game.getPlayer(player.address)).catches).to.eq(1);
    // the catch makes the spot public
    const ev = (await game.queryFilter(game.filters.Caught()))[0];
    const shown = await fhevm.publicDecrypt([...ev.args.look, ev.args.skinKey]);
    expect(Number(shown.clearValues[ev.args.look[1]])).to.eq(x);
    expect(Number(shown.clearValues[ev.args.look[2]])).to.eq(z);
    expect(BigInt(shown.clearValues[ev.args.skinKey] as bigint)).to.eq(0n);
  });

  it("draws different spots", async function () {
    for (let k = 0; k < 3; k++) await houseHide();
    const seen = new Set<string>();
    for (let k = 0; k < 3; k++) {
      const look = await lookEverywhere(other, k, k > 0);
      seen.add(`${look[1]},${look[2]}`);
    }
    expect(seen.size).to.be.greaterThan(1);
  });

  it("stays within Sepolia's HCU limits", async function () {
    const receipt = await houseHide();
    const hcu = fhevm.computeTransactionHCU(receipt);
    console.log(`      houseHide: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth}), ${receipt.gasUsed} gas`);
    expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
    expect(hcu.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
  });

  it("players still hide and seek each other as in Blendlings", async function () {
    await houseHide();
    const look = { region: spots[0].region, x: spots[0].x, z: spots[0].z };
    const input = fhevm.createEncryptedInput(addr, other.address).add8(look.region).add8(look.x).add8(look.z);
    for (let k = 0; k < 3; k++) input.add8(spots[0].upper);
    const e = await input.add8(spots[0].legs).add8(spots[0].patterns).add8(0).add128(0n).encrypt();
    await (await game.connect(other).hide(e.handles.slice(0, 9), e.handles[9], "0x", e.inputProof)).wait();
    const seen = await lookEverywhere(player, 1);
    expect(seen.slice(0, 3)).to.deep.eq([look.region, look.x, look.z]);
  });
});
