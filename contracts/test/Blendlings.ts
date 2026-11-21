import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import { Blendlings, Blendlings__factory } from "../types";

const LAYOUT = "0011002011102200102202002200220001133001103333001";
const tilesOf = (terrain: number) => [...LAYOUT].flatMap((c, i) => (Number(c) === terrain ? [i] : []));

describe("Blendlings", function () {
  let game: Blendlings;
  let addr: string;
  let hider: HardhatEthersSigner;
  let seeker: HardhatEthersSigner;
  let carol: HardhatEthersSigner;

  before(async function () {
    [, hider, seeker, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("Blendlings")) as Blendlings__factory;
    game = (await factory.deploy()) as Blendlings;
    addr = await game.getAddress();
    for (const s of [hider, seeker, carol]) await (await game.connect(s).join()).wait();
  });

  async function encTile(signer: HardhatEthersSigner, tile: number) {
    return fhevm.createEncryptedInput(addr, signer.address).add8(tile).encrypt();
  }

  async function hatchSkin(signer: HardhatEthersSigner): Promise<number> {
    await (await game.connect(signer).hatch()).wait();
    const handle = await game.getEggSkin(signer.address);
    return Number(await fhevm.userDecryptEuint(FhevmType.euint8, handle, addr, signer));
  }

  async function hideAt(signer: HardhatEthersSigner, tile: number) {
    const e = await encTile(signer, tile);
    await (await game.connect(signer).hide(e.handles[0], e.inputProof)).wait();
  }

  /** Hide on a tile whose terrain matches (blended) or does not match (exposed) the hatched skin. */
  async function hatchAndHide(signer: HardhatEthersSigner, blended: boolean) {
    const skin = await hatchSkin(signer);
    const tile = blended ? tilesOf(skin)[0] : tilesOf((skin + 1) % 4)[0];
    await hideAt(signer, tile);
    return { skin, tile };
  }

  async function probe(signer: HardhatEthersSigner, tile: number, pounce: boolean) {
    const e = await encTile(signer, tile);
    await (await game.connect(signer).probe(e.handles[0], e.inputProof, pounce)).wait();
    return Number((await game.probeCount()) - 1n);
  }

  async function resolve(id: number) {
    const pr = await game.getProbe(id);
    const res = await fhevm.publicDecrypt([pr.encMask]);
    return game.resolveProbe(id, res.abiEncodedClearValues, res.decryptionProof);
  }

  async function rustleOf(id: number, signer: HardhatEthersSigner) {
    const pr = await game.getProbe(id);
    return fhevm.userDecryptEbool(pr.rustle, addr, signer);
  }

  describe("garden", function () {
    it("builds one terrain bitmask per terrain that covers all 49 tiles exactly once", async function () {
      let union = 0n;
      for (let t = 0; t < 4; t++) {
        const m = await game.terrainMask(t);
        expect(union & m).to.eq(0n);
        union |= m;
        for (const i of tilesOf(t)) expect((m >> BigInt(i)) & 1n).to.eq(1n);
      }
      expect(union).to.eq((1n << 49n) - 1n);
      expect(await game.terrainAt(48)).to.eq(Number(LAYOUT[48]));
    });
  });

  describe("seeds", function () {
    it("gives starter seeds once", async function () {
      expect((await game.getPlayer(hider.address)).seeds).to.eq(300n);
      await expect(game.connect(hider).join()).to.be.revertedWithCustomError(game, "AlreadyJoined");
    });

    it("refills only when dry and after the cooldown", async function () {
      await expect(game.connect(hider).refill()).to.be.revertedWithCustomError(game, "RefillNotReady");
    });
  });

  describe("hiding", function () {
    it("draws an encrypted skin in 0..3 that only the owner can read", async function () {
      const skin = await hatchSkin(hider);
      expect(skin).to.be.within(0, 3);
      const handle = await game.getEggSkin(hider.address);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, handle, addr, seeker)).to.be.rejected;
    });

    it("stores the encrypted tile and computes camouflage against the terrain", async function () {
      const { tile } = await hatchAndHide(hider, true);
      const s = await game.getSlot(0);
      expect(s.owner).to.eq(hider.address);
      expect(s.bounty).to.eq(50n);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.tile, addr, hider)).to.eq(BigInt(tile));
      expect(await fhevm.userDecryptEbool(s.blended, addr, hider)).to.eq(true);
      expect((await game.getPlayer(hider.address)).seeds).to.eq(250n);

      await hatchAndHide(carol, false);
      const c = await game.getSlot(1);
      expect(await fhevm.userDecryptEbool(c.blended, addr, carol)).to.eq(false);
    });

    it("keeps the hiding spot unreadable for other players", async function () {
      await hatchAndHide(hider, true);
      const s = await game.getSlot(0);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, s.tile, addr, seeker)).to.be.rejected;
      await expect(fhevm.publicDecrypt([s.tile])).to.be.rejected;
    });

    it("clamps an out-of-range tile to tile 0", async function () {
      await hatchSkin(hider);
      await hideAt(hider, 200);
      const s = await game.getSlot(0);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.tile, addr, hider)).to.eq(0n);
    });

    it("requires a hatched egg and allows one Blendling per player", async function () {
      const e = await encTile(hider, 3);
      await expect(game.connect(hider).hide(e.handles[0], e.inputProof)).to.be.revertedWithCustomError(game, "NoEgg");
      await hatchAndHide(hider, true);
      await expect(game.connect(hider).hatch()).to.be.revertedWithCustomError(game, "AlreadyHiding");
    });
  });

  describe("seeking", function () {
    it("a peek catches an exposed Blendling and reveals its spot", async function () {
      const { tile, skin } = await hatchAndHide(hider, false);
      const id = await probe(seeker, tile, false);
      // fee went into the hider's bounty
      expect((await game.getSlot(0)).bounty).to.eq(60n);

      await expect(resolve(id)).to.emit(game, "Caught").withArgs(id, seeker.address, hider.address, 0, 60n, anyValue, anyValue);
      expect((await game.getSlot(0)).owner).to.eq(ethers.ZeroAddress);
      const p = await game.getPlayer(seeker.address);
      expect(p.seeds).to.eq(300n - 10n + 60n);
      expect(p.catches).to.eq(1);
      expect((await game.getPlayer(hider.address)).slot).to.eq(-1);

      const s = await game.getSlot(0);
      expect(await fhevm.publicDecryptEuint(FhevmType.euint8, s.tile)).to.eq(BigInt(tile));
      expect(await fhevm.publicDecryptEuint(FhevmType.euint8, s.skin)).to.eq(BigInt(skin));
    });

    it("a peek on a camouflaged Blendling only rustles, privately, and a pounce catches it", async function () {
      const { tile } = await hatchAndHide(hider, true);
      const peek = await probe(seeker, tile, false);
      await expect(resolve(peek)).to.emit(game, "ProbeResolved").withArgs(peek, 0);
      expect(await rustleOf(peek, seeker)).to.eq(true);
      await expect(rustleOf(peek, carol)).to.be.rejected;

      const pounce = await probe(seeker, tile, true);
      await expect(resolve(pounce)).to.emit(game, "Caught");
    });

    it("a miss reveals nothing and pays every hider", async function () {
      const a = await hatchAndHide(hider, true);
      const b = await hatchAndHide(carol, false);
      const empty = [...Array(49).keys()].find((t) => t !== a.tile && t !== b.tile)!;
      const id = await probe(seeker, empty, true);
      await expect(resolve(id)).to.emit(game, "ProbeResolved").withArgs(id, 0);
      expect(await rustleOf(id, seeker)).to.eq(false);
      expect((await game.getSlot(0)).bounty).to.eq(65n);
      expect((await game.getSlot(1)).bounty).to.eq(65n);
    });

    it("catches several Blendlings sharing a tile with one pounce", async function () {
      const skinA = await hatchSkin(hider);
      const skinC = await hatchSkin(carol);
      const tile = tilesOf(skinA)[0];
      await hideAt(hider, tile);
      await hideAt(carol, tile);
      expect(skinC).to.be.within(0, 3);
      const id = await probe(seeker, tile, true);
      await expect(resolve(id)).to.emit(game, "ProbeResolved").withArgs(id, 0b11);
      expect((await game.getPlayer(seeker.address)).catches).to.eq(2);
    });

    it("never probes your own Blendling and needs someone to seek", async function () {
      await hatchAndHide(seeker, false);
      const e = await encTile(seeker, 0);
      await expect(game.connect(seeker).probe(e.handles[0], e.inputProof, false)).to.be.revertedWithCustomError(
        game,
        "NothingToSeek",
      );
    });

    it("rejects a forged decryption result", async function () {
      const { tile } = await hatchAndHide(hider, false);
      const id = await probe(seeker, tile, false);
      const pr = await game.getProbe(id);
      const res = await fhevm.publicDecrypt([pr.encMask]);
      const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [0]);
      await expect(game.resolveProbe(id, forged, res.decryptionProof)).to.be.reverted;
      await resolve(id);
      await expect(resolve(id)).to.be.revertedWithCustomError(game, "AlreadyResolved");
    });
  });

  describe("full garden", function () {
    it("handles 8 hiders, refuses a 9th, and a probe over all 8 stays within gas limits", async function () {
      const signers = (await ethers.getSigners()).slice(4, 13);
      for (const s of signers) await (await game.connect(s).join()).wait();
      await hatchAndHide(hider, true);
      await hatchAndHide(carol, false);
      for (const s of signers.slice(0, 6)) await hatchAndHide(s, true);
      await hatchSkin(signers[6]);
      const e = await encTile(signers[6], 1);
      await expect(game.connect(signers[6]).hide(e.handles[0], e.inputProof)).to.be.revertedWithCustomError(
        game,
        "GardenFull",
      );
      const p = await encTile(seeker, 24);
      const tx = await game.connect(seeker).probe(p.handles[0], p.inputProof, false);
      const receipt = await tx.wait();
      console.log(`      probe over 8 hiders: ${receipt!.gasUsed} gas`);
      expect(receipt!.gasUsed).to.be.lessThan(10_000_000n);
      await resolve(0);
    });
  });

  describe("leaving", function () {
    it("slips away with the bounty and never reveals the spot", async function () {
      await hatchAndHide(hider, true);
      await hatchAndHide(carol, true);
      const id = await probe(seeker, 48, true);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "ProbesPending");
      await resolve(id);
      const bounty = (await game.getSlot(0)).bounty;
      const s = await game.getSlot(0);
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway").withArgs(hider.address, 0, bounty);
      const p = await game.getPlayer(hider.address);
      expect(p.seeds).to.eq(250n + bounty);
      expect(p.escapes).to.eq(1);
      await expect(fhevm.publicDecrypt([s.tile])).to.be.rejected;
    });

    it("lets anyone cancel a stale probe so hiders are not locked in", async function () {
      await hatchAndHide(hider, true);
      const id = await probe(seeker, 0, false);
      await expect(game.connect(carol).cancelStaleProbe(id)).to.be.revertedWithCustomError(game, "ProbeNotStale");
      await time.increase(15 * 60);
      await expect(game.connect(carol).cancelStaleProbe(id)).to.emit(game, "ProbeCancelled");
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway");
    });

    it("bumps the slot nonce when a slot is reused", async function () {
      await hatchAndHide(hider, true);
      const before = (await game.getSlot(0)).nonce;
      await (await game.connect(hider).slipAway()).wait();
      await hatchAndHide(carol, true);
      expect((await game.getSlot(0)).nonce).to.eq(before + 1n);
    });
  });
});
