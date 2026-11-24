import { FhevmType } from "@fhevm/hardhat-plugin";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import { Blendlings, Blendlings__factory } from "../types";

// Sepolia limits per transaction
const HCU_GLOBAL_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;

type Shot = { patch: number; cell: number };

describe("Blendlings", function () {
  let game: Blendlings;
  let addr: string;
  let hider: HardhatEthersSigner;
  let seeker: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let colors: number[];
  let patterns: bigint[];

  // JS mirror of the contract rules
  const patternOf = (patch: number) => patterns.findIndex((m) => ((m >> BigInt(patch)) & 1n) === 1n);
  const radiusOf = (patch: number, paint: number, pattern: number) => {
    const c = colors[patch];
    let dh = Math.abs((paint >> 3) - (c >> 3));
    if (dh > 16) dh = 32 - dh;
    const ds = Math.abs((paint & 7) - (c & 7));
    const err = Math.min(dh + ds, 8) + (patternOf(patch) === pattern ? 0 : 2);
    return 1 + Math.min(err >> 1, 2);
  };

  before(async function () {
    [, hider, seeker, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("Blendlings")) as Blendlings__factory;
    game = (await factory.deploy()) as Blendlings;
    addr = await game.getAddress();
    colors = [...ethers.getBytes(await game.PATCH_COLORS())];
    patterns = [await game.PATTERN_PLAIN(), await game.PATTERN_STRIPES(), await game.PATTERN_DOTS()];
    for (const s of [hider, seeker, carol]) await (await game.connect(s).join()).wait();
  });

  async function hide(signer: HardhatEthersSigner, patch: number, cell: number, paint: number, pattern: number) {
    const e = await fhevm.createEncryptedInput(addr, signer.address).add8(patch).add8(cell).add8(paint).add8(pattern).encrypt();
    const tx = await game.connect(signer).hide(e.handles[0], e.handles[1], e.handles[2], e.handles[3], e.inputProof);
    return tx.wait();
  }
  /** Perfect paint job for a patch. */
  const perfect = (patch: number) => ({ paint: colors[patch], pattern: patternOf(patch) });

  async function seek(signer: HardhatEthersSigner, shots: Shot[]) {
    const input = fhevm.createEncryptedInput(addr, signer.address);
    for (let k = 0; k < 5; k++) {
      const s = shots[k] ?? { patch: 255, cell: 0 };
      input.add8(s.patch).add8(s.cell);
    }
    const e = await input.encrypt();
    const receipt = await (await game.connect(signer).seek(e.handles, e.inputProof)).wait();
    return { id: Number((await game.seekCount()) - 1n), receipt: receipt! };
  }

  async function resolve(id: number) {
    const sk = await game.getSeek(id);
    const res = await fhevm.publicDecrypt([sk.encMask]);
    return game.resolveSeek(id, res.abiEncodedClearValues, res.decryptionProof);
  }

  async function rustles(id: number, signer: HardhatEthersSigner) {
    const sk = await game.getSeek(id);
    return Number(await fhevm.userDecryptEuint(FhevmType.euint8, sk.rustles, addr, signer));
  }

  async function myRadius(signer: HardhatEthersSigner, slot = 0) {
    const s = await game.getSlot(slot);
    return Number(await fhevm.userDecryptEuint(FhevmType.euint8, s.radius, addr, signer));
  }

  describe("room", function () {
    it("has 64 patch colours and three pattern masks that partition the patches", async function () {
      expect(colors.length).to.eq(64);
      expect(patterns[0] & patterns[1]).to.eq(0n);
      expect(patterns[1] & patterns[2]).to.eq(0n);
      expect(patterns[0] & patterns[2]).to.eq(0n);
      expect(patterns[0] | patterns[1] | patterns[2]).to.eq((1n << 64n) - 1n);
    });
  });

  describe("hiding and camouflage", function () {
    it("a perfect paint job gives the smallest catch radius", async function () {
      const { paint, pattern } = perfect(20);
      await hide(hider, 20, 5, paint, pattern);
      expect(await myRadius(hider)).to.eq(1);
    });

    it("forgives a near miss of one slider step but not three", async function () {
      const c = colors[30];
      const pat = patternOf(30);
      await hide(hider, 30, 5, ((c >> 3) * 8) | Math.min(7, (c & 7) + 1), pat); // one shade off
      expect(await myRadius(hider)).to.eq(1);
      await (await game.connect(hider).slipAway()).wait();
      await hide(hider, 30, 5, (((c >> 3) + 3) % 32) * 8 + (c & 7), pat); // three hues off
      expect(await myRadius(hider)).to.eq(2);
    });

    it("computes the radius under encryption exactly like the client rules", async function () {
      const cases = [
        [0, 0, 0, 0],
        [17, 9, 0x3b, 2],
        [40, 15, 0x00, 0],
        [63, 3, 0xf4, 1],
        [33, 7, 0xb9, 0],
        [5, 12, 0xd5, 2],
        [48, 1, 0x7f, 1],
        [30, 2, 0x29, 0],
        [52, 4, 0x40, 0],
      ];
      for (const [patch, cell, paint, pattern] of cases) {
        await hide(hider, patch, cell, paint, pattern);
        expect(await myRadius(hider), `patch ${patch} paint ${paint} pattern ${pattern}`).to.eq(radiusOf(patch, paint, pattern));
        await (await game.connect(hider).slipAway()).wait();
      }
    });

    it("lets only the hider read their spot and paint", async function () {
      await hide(hider, 30, 6, 0x15, 0);
      const s = await game.getSlot(0);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.patch, addr, hider)).to.eq(30n);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.cell, addr, hider)).to.eq(6n);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.paint, addr, hider)).to.eq(0x15n);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, s.patch, addr, seeker)).to.be.rejected;
      await expect(fhevm.publicDecrypt([s.patch])).to.be.rejected;
    });

    it("clamps out-of-range inputs", async function () {
      await hide(hider, 64 + 3, 16 + 2, 64 + 1, 9);
      const s = await game.getSlot(0);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.patch, addr, hider)).to.eq(3n);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.cell, addr, hider)).to.eq(2n);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.pattern, addr, hider)).to.eq(0n);
    });

    it("stays within Sepolia's HCU limits", async function () {
      const { paint, pattern } = perfect(20);
      const receipt = await hide(hider, 20, 5, paint, pattern);
      const hcu = fhevm.computeTransactionHCU(receipt!);
      console.log(`      hide: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth}), ${receipt!.gasUsed} gas`);
      expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
    });

    it("allows one Blendling per player and stakes seeds", async function () {
      await hide(hider, 1, 1, 1, 1);
      expect((await game.getPlayer(hider.address)).seeds).to.eq(260n);
      await expect(hide(hider, 2, 2, 2, 2)).to.be.revertedWithCustomError(game, "AlreadyHiding");
    });
  });

  describe("seeking", function () {
    it("catches a perfectly painted hider only within one cell", async function () {
      const { paint, pattern } = perfect(20);
      await hide(hider, 20, 5, paint, pattern); // row 1, col 1
      // cell 15 is (3,3): two away from (1,1), outside radius 1
      const miss = await seek(seeker, [{ patch: 20, cell: 15 }]);
      await expect(resolve(miss.id)).to.emit(game, "SeekResolved").withArgs(miss.id, 0);
      expect(await rustles(miss.id, seeker)).to.eq(0b1); // same patch: rustle

      // cell 10 is (2,2): diagonal neighbour, inside radius 1
      const hit = await seek(seeker, [{ patch: 7, cell: 0 }, { patch: 20, cell: 10 }]);
      await expect(resolve(hit.id)).to.emit(game, "Caught").withArgs(hit.id, seeker.address, hider.address, 0, 90n, anyValue, anyValue, anyValue, anyValue);
    });

    it("a sloppy paint job is caught anywhere on its patch", async function () {
      const c = colors[44];
      const wrongPaint = (((c >> 3) + 16) % 32) * 8 + (c & 7);
      await hide(hider, 44, 0, wrongPaint, (patternOf(44) + 1) % 3);
      expect(await myRadius(hider)).to.eq(3);
      const s = await seek(seeker, [{ patch: 44, cell: 15 }]);
      await expect(resolve(s.id)).to.emit(game, "Caught");
    });

    it("a hider under furniture is caught by any shot on that patch", async function () {
      // patch 14 is floor partly under the couch: BLOCKED[14] = 4080
      const covered = [...Array(16).keys()].find((c) => (4080 >> c) & 1)!;
      await hide(hider, 14, covered, colors[14], patternOf(14));
      expect(await myRadius(hider)).to.eq(1);
      const far = [...Array(16).keys()].find((c) => Math.max(Math.abs((c >> 2) - (covered >> 2)), Math.abs((c & 3) - (covered & 3))) >= 2)!;
      const s = await seek(seeker, [{ patch: 14, cell: far }]);
      await expect(resolve(s.id)).to.emit(game, "Caught");
    });

    it("a shot on another patch neither catches nor rustles", async function () {
      await hide(hider, 10, 0, 0, 0);
      const s = await seek(seeker, [{ patch: 11, cell: 0 }, { patch: 12, cell: 0 }]);
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, 0);
      expect(await rustles(s.id, seeker)).to.eq(0);
      await expect(rustles(s.id, carol)).to.be.rejected;
    });

    it("reveals the caught Blendling's spot and paint to everyone", async function () {
      await hide(hider, 50, 9, 0x2a, 1);
      const s = await seek(seeker, [{ patch: 50, cell: 9 }]);
      const receipt = await (await resolve(s.id)).wait();
      const ev = receipt!.logs.map((l) => game.interface.parseLog(l)).find((x) => x?.name === "Caught")!;
      const d = await fhevm.publicDecrypt([ev.args.patch, ev.args.cell, ev.args.paint, ev.args.pattern]);
      expect(Object.values(d.clearValues).map(Number)).to.deep.eq([50, 9, 0x2a, 1]);
      const p = await game.getPlayer(seeker.address);
      expect(p.catches).to.eq(1);
      expect(p.seeds).to.eq(300n - 25n + 65n);
      expect((await game.getPlayer(hider.address)).slot).to.eq(-1);
    });

    it("splits the fee across all hiders", async function () {
      await hide(hider, 1, 0, 0, 0);
      await hide(carol, 2, 0, 0, 0);
      const s = await seek(seeker, [{ patch: 3, cell: 0 }]);
      await resolve(s.id);
      expect((await game.getSlot(0)).bounty).to.eq(40n + 13n);
      expect((await game.getSlot(1)).bounty).to.eq(40n + 12n);
    });

    it("never targets your own Blendling", async function () {
      await hide(seeker, 5, 5, 0, 0);
      await expect(seek(seeker, [{ patch: 5, cell: 5 }])).to.be.revertedWithCustomError(game, "NothingToSeek");
    });

    it("rejects a forged decryption result and double settlement", async function () {
      await hide(hider, 5, 5, colors[5], patternOf(5));
      const s = await seek(seeker, [{ patch: 5, cell: 5 }]);
      const sk = await game.getSeek(s.id);
      const res = await fhevm.publicDecrypt([sk.encMask]);
      const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [0]);
      await expect(game.resolveSeek(s.id, forged, res.decryptionProof)).to.be.reverted;
      await resolve(s.id);
      await expect(resolve(s.id)).to.be.revertedWithCustomError(game, "AlreadyResolved");
    });

    it("handles a full room: 6 hiders x 5 shots within Sepolia's HCU limits", async function () {
      const signers = (await ethers.getSigners()).slice(4, 10);
      for (const s of signers) await (await game.connect(s).join()).wait();
      const cells = [0, 1, 4, 5, 6, 7];
      for (let i = 0; i < 6; i++) await hide(signers[i], 10 * i, cells[i], colors[10 * i], patternOf(10 * i));
      await expect(hide(carol, 1, 1, 1, 1)).to.be.revertedWithCustomError(game, "RoomFull");
      const shots = [0, 10, 20, 33, 63].map((patch) => ({ patch, cell: 0 }));
      const s = await seek(seeker, shots);
      const hcu = fhevm.computeTransactionHCU(s.receipt);
      console.log(`      seek 6x5: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth}), ${s.receipt.gasUsed} gas`);
      expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
      expect(hcu.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
      // hiders 0,1,2 sit at cells 0,1,4 of patches 0,10,20 with radius 1: a shot at cell 0 catches all three
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, 0b111);
      expect(await rustles(s.id, seeker)).to.eq(0b111);
    });

    it("rejects a malformed shot list", async function () {
      await hide(hider, 1, 1, 1, 1);
      const e = await fhevm.createEncryptedInput(addr, seeker.address).add8(1).add8(1).encrypt();
      await expect(game.connect(seeker).seek(e.handles, e.inputProof)).to.be.revertedWithCustomError(game, "BadShots");
    });
  });

  describe("scanning", function () {
    let zoneOf: (patch: number) => number;
    before(async function () {
      const masks: bigint[] = [];
      // ZONE_MASK is private: read the zones from the room module the contract constants are generated from
      const path = await import("path");
      const esm = new Function("p", "return import(p)") as (p: string) => Promise<any>;
      const room = await esm("file://" + path.resolve(__dirname, "../../web/src/game/room.ts"));
      for (const m of room.ZONE_MASKS) masks.push(m);
      zoneOf = (patch) => masks.findIndex((m) => ((m >> BigInt(patch)) & 1n) === 1n);
    });

    async function scan(signer: HardhatEthersSigner, a: number, b: number) {
      const e = await fhevm.createEncryptedInput(addr, signer.address).add8(a).add8(b).encrypt();
      const receipt = await (await game.connect(signer).scan(e.handles[0], e.handles[1], e.inputProof)).wait();
      const id = (await game.scanCount()) - 1n;
      const sc = await game.getScan(id);
      const read = async (h: string, who = signer) => Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, addr, who));
      return { sc, receipt: receipt!, a: await read(sc.countA), b: await read(sc.countB) };
    }

    it("privately counts the hiders in two zones", async function () {
      const [, , , , d] = await ethers.getSigners();
      await (await game.connect(d).join()).wait();
      await hide(hider, 31, 0, 0, 0); // couch seat
      await hide(carol, 32, 0, 0, 0); // couch seat
      await hide(d, 52, 0, 0, 0); // armchair seat
      const z1 = zoneOf(31);
      const z2 = zoneOf(52);
      expect(zoneOf(32)).to.eq(z1);
      const r = await scan(seeker, z1, z2);
      expect([r.a, r.b]).to.deep.eq([2, 1]);
      const empty = [0, 1, 2, 3, 4, 5].find((z) => z !== z1 && z !== z2)!;
      const r2 = await scan(seeker, empty, 9);
      expect([r2.a, r2.b]).to.deep.eq([0, 0]);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, r.sc.countA, addr, carol)).to.be.rejected;
      await expect(fhevm.publicDecrypt([r.sc.countA])).to.be.rejected;
    });

    it("costs seeds, pays the hiders, never counts yourself, and stays within HCU limits", async function () {
      await hide(hider, 31, 0, 0, 0);
      await hide(seeker, 32, 0, 0, 0);
      const r = await scan(seeker, zoneOf(31), zoneOf(32));
      expect([r.a, r.b]).to.deep.eq([1, 1].map((_, i) => (i === 0 ? 1 : zoneOf(32) === zoneOf(31) ? 1 : 0)));
      expect((await game.getPlayer(seeker.address)).seeds).to.eq(300n - 40n - 10n);
      expect((await game.getSlot(0)).bounty).to.eq(50n);
      const hcu = fhevm.computeTransactionHCU(r.receipt);
      console.log(`      scan: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth})`);
      expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
    });

    it("needs someone else to be hiding", async function () {
      const e = await fhevm.createEncryptedInput(addr, seeker.address).add8(0).add8(1).encrypt();
      await expect(game.connect(seeker).scan(e.handles[0], e.handles[1], e.inputProof)).to.be.revertedWithCustomError(game, "NothingToSeek");
    });
  });

  describe("leaving", function () {
    it("slips away with the bounty, only after pending seeks settle, and never reveals the spot", async function () {
      await hide(hider, 8, 8, 0, 0);
      const s = await seek(seeker, [{ patch: 9, cell: 0 }]);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "SeeksPending");
      await resolve(s.id);
      const slot = await game.getSlot(0);
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway").withArgs(hider.address, 0, 65n);
      expect((await game.getPlayer(hider.address)).escapes).to.eq(1);
      await expect(fhevm.publicDecrypt([slot.patch])).to.be.rejected;
    });

    it("lets anyone cancel a stale seek", async function () {
      await hide(hider, 8, 8, 0, 0);
      const s = await seek(seeker, [{ patch: 9, cell: 0 }]);
      await expect(game.connect(carol).cancelStaleSeek(s.id)).to.be.revertedWithCustomError(game, "SeekNotStale");
      await time.increase(15 * 60);
      await expect(game.connect(carol).cancelStaleSeek(s.id)).to.emit(game, "SeekCancelled");
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway");
    });
  });
});
