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
/** Paint byte and pattern of head, torso, arms, legs, and a cosmetic pose. */
type Look = { paints: number[]; patterns: number[]; pose: number };
const flat = (paint: number, pattern: number, pose = 0): Look => ({ paints: [paint, paint, paint, paint], patterns: [pattern, pattern, pattern, pattern], pose });
const packPatterns = (ps: number[]) => ps.reduce((m, p, k) => m | ((p & 3) << (2 * k)), 0);

describe("Blendlings", function () {
  let game: Blendlings;
  let addr: string;
  let hider: HardhatEthersSigner;
  let seeker: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let spots: number[];

  // JS mirror of the contract rules. Spot bytes: surface colour, backdrop colour, surface pattern, backdrop pattern.
  const surface = (patch: number) => ({ color: spots[4 * patch], pattern: spots[4 * patch + 2] });
  const backdrop = (patch: number) => ({ color: spots[4 * patch + 1], pattern: spots[4 * patch + 3] });
  const targetOf = (patch: number, part: number) => (part === 3 ? surface(patch) : backdrop(patch));
  const partError = (patch: number, part: number, paint: number, pattern: number) => {
    const t = targetOf(patch, part);
    let dh = Math.abs((paint >> 3) - (t.color >> 3));
    if (dh > 16) dh = 32 - dh;
    const ds = Math.abs((paint & 7) - (t.color & 7));
    return Math.min(dh + ds, 8) + (t.pattern === (pattern & 3) ? 0 : 2);
  };
  const radiusOf = (patch: number, look: Look) => {
    const err = Math.max(...[0, 1, 2, 3].map((k) => partError(patch, k, look.paints[k], look.patterns[k])));
    return 1 + Math.min(err >> 1, 2);
  };
  /** Perfect paint job for a spot: legs like the surface, the rest like the backdrop. */
  const perfect = (patch: number, pose = 0): Look => {
    const t = [0, 1, 2, 3].map((k) => targetOf(patch, k));
    return { paints: t.map((x) => x.color), patterns: t.map((x) => x.pattern), pose };
  };
  const twoTone = () => [...Array(128).keys()].filter((p) => surface(p).color !== backdrop(p).color);

  before(async function () {
    [, hider, seeker, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("Blendlings")) as Blendlings__factory;
    game = (await factory.deploy()) as Blendlings;
    addr = await game.getAddress();
    spots = [...ethers.getBytes(await game.SPOTS())];
    for (const s of [hider, seeker, carol]) await (await game.connect(s).join()).wait();
  });

  async function hide(signer: HardhatEthersSigner, patch: number, cell: number, look: Look) {
    const input = fhevm.createEncryptedInput(addr, signer.address).add8(patch).add8(cell);
    for (const p of look.paints) input.add8(p);
    const e = await input.add8(packPatterns(look.patterns)).add8(look.pose).encrypt();
    const tx = await game.connect(signer).hide(e.handles, e.inputProof);
    return tx.wait();
  }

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

  /** Slip away once the minimum hiding time has passed. */
  async function slip(signer: HardhatEthersSigner) {
    await time.increase(120);
    await (await game.connect(signer).slipAway()).wait();
  }

  async function myRadius(signer: HardhatEthersSigner, slot = 0) {
    const s = await game.getSlot(slot);
    return Number(await fhevm.userDecryptEuint(FhevmType.euint8, s.radius, addr, signer));
  }

  describe("the house", function () {
    it("has 128 spots, each with a surface and a backdrop, and many two-tone spots", async function () {
      expect(spots.length).to.eq(4 * 128);
      expect(await game.PATCHES()).to.eq(128);
      for (let p = 0; p < 128; p++) expect([surface(p).pattern, backdrop(p).pattern].every((x) => x < 3)).to.eq(true);
      expect(twoTone().length).to.be.greaterThan(15);
    });
  });

  describe("hiding and camouflage", function () {
    it("a perfect paint job gives the smallest catch radius", async function () {
      await hide(hider, 20, 5, perfect(20));
      expect(await myRadius(hider)).to.eq(1);
    });

    it("judges the legs against the surface and the upper body against the backdrop", async function () {
      const p = twoTone()
        .map((q) => ({ q, r: radiusOf(q, flat(surface(q).color, surface(q).pattern)) }))
        .sort((a, b) => b.r - a.r)[0].q;
      await hide(hider, p, 5, perfect(p));
      expect(await myRadius(hider)).to.eq(1);
      await slip(hider);
      // painted all over like the surface: the upper body stands out against the backdrop
      const s = surface(p);
      const allSurface = flat(s.color, s.pattern);
      await hide(hider, p, 5, allSurface);
      expect(await myRadius(hider)).to.eq(radiusOf(p, allSurface));
      expect(radiusOf(p, allSurface)).to.be.greaterThan(1);
    });

    it("the worst part sets the radius; one slider step is forgiven, three are not", async function () {
      const look = perfect(30);
      look.paints[3] = (look.paints[3] & ~7) | Math.min(7, (look.paints[3] & 7) + 1); // legs one shade off
      await hide(hider, 30, 5, look);
      expect(await myRadius(hider)).to.eq(1);
      await slip(hider);
      look.paints[0] = ((((look.paints[0] >> 3) + 3) % 32) << 3) | (look.paints[0] & 7); // head three hues off
      await hide(hider, 30, 5, look);
      expect(await myRadius(hider)).to.eq(2);
    });

    it("computes the radius under encryption exactly like the client rules", async function () {
      let seed = 7;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
      const patches = [0, 5, 17, 30, 63, 64, 77, 96, 111, 127];
      for (const patch of patches) {
        const base = perfect(patch);
        // near misses and outright mistakes on random parts
        const look: Look = {
          paints: base.paints.map((c) => (rnd(3) === 0 ? rnd(256) : ((((c >> 3) + rnd(3) - 1 + 32) % 32) << 3) | Math.min(7, Math.max(0, (c & 7) + rnd(3) - 1)))),
          patterns: base.patterns.map((x) => (rnd(5) === 0 ? rnd(4) : x)),
          pose: rnd(6),
        };
        await hide(hider, patch, rnd(16), look);
        expect(await myRadius(hider), `patch ${patch} look ${JSON.stringify(look)}`).to.eq(radiusOf(patch, look));
        await slip(hider);
      }
    });

    it("lets only the hider read their spot, paint and pose", async function () {
      await hide(hider, 30, 6, { paints: [0x15, 0x16, 0x17, 0x18], patterns: [0, 1, 2, 1], pose: 4 });
      const s = await game.getSlot(0);
      const read = (h: string) => fhevm.userDecryptEuint(FhevmType.euint8, h, addr, hider);
      const look: bigint[] = [];
      for (const h of s.look) look.push(await read(h));
      expect(look.map(Number)).to.deep.eq([30, 6, 0x15, 0x16, 0x17, 0x18, packPatterns([0, 1, 2, 1]), 4]);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, s.look[0], addr, seeker)).to.be.rejected;
      await expect(fhevm.publicDecrypt([s.look[0]])).to.be.rejected;
    });

    it("wraps out-of-range spots and never matches an unknown pattern", async function () {
      const look = perfect(3);
      look.patterns = [3, 3, 3, 3];
      await hide(hider, 128 + 3, 16 + 2, look);
      const s = await game.getSlot(0);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.look[0], addr, hider)).to.eq(3n);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.look[1], addr, hider)).to.eq(2n);
      expect(await myRadius(hider)).to.eq(2);
    });

    it("rejects a malformed look", async function () {
      const e = await fhevm.createEncryptedInput(addr, hider.address).add8(1).add8(1).encrypt();
      await expect(game.connect(hider).hide(e.handles, e.inputProof)).to.be.revertedWithCustomError(game, "BadLook");
    });

    it("stays within Sepolia's HCU limits", async function () {
      const receipt = await hide(hider, 30, 5, perfect(30));
      const hcu = fhevm.computeTransactionHCU(receipt!);
      console.log(`      hide: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth}), ${receipt!.gasUsed} gas`);
      expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
      expect(hcu.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
    });

    it("allows one Blendling per player and stakes seeds", async function () {
      await hide(hider, 1, 1, flat(1, 1));
      expect((await game.getPlayer(hider.address)).seeds).to.eq(260n);
      await expect(hide(hider, 2, 2, flat(2, 2))).to.be.revertedWithCustomError(game, "AlreadyHiding");
    });
  });

  describe("seeking", function () {
    it("catches a perfectly painted hider only within one cell", async function () {
      await hide(hider, 20, 5, perfect(20)); // row 1, col 1
      // cell 15 is (3,3): two away from (1,1), outside radius 1
      const miss = await seek(seeker, [{ patch: 20, cell: 15 }]);
      await expect(resolve(miss.id)).to.emit(game, "SeekResolved").withArgs(miss.id, 0);
      expect(await rustles(miss.id, seeker)).to.eq(0b1); // same patch: rustle

      // cell 10 is (2,2): diagonal neighbour, inside radius 1
      const hit = await seek(seeker, [{ patch: 7, cell: 0 }, { patch: 20, cell: 10 }]);
      await expect(resolve(hit.id)).to.emit(game, "Caught").withArgs(hit.id, seeker.address, hider.address, 0, 90n, anyValue);
    });

    it("a sloppy paint job is caught anywhere on its patch", async function () {
      const c = surface(44);
      await hide(hider, 44, 0, flat((((c.color >> 3) + 16) % 32) * 8 + (c.color & 7), (c.pattern + 1) % 3));
      expect(await myRadius(hider)).to.eq(3);
      const s = await seek(seeker, [{ patch: 44, cell: 15 }]);
      await expect(resolve(s.id)).to.emit(game, "Caught");
    });

    it("finds hiders on the last spots of the house too (the 7-bit lookup)", async function () {
      await hide(hider, 127, 6, perfect(127));
      expect(await myRadius(hider)).to.eq(1);
      await hide(carol, 100, 9, perfect(100));
      const s = await seek(seeker, [{ patch: 127, cell: 6 }, { patch: 100, cell: 10 }]);
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, 0b11);
    });

    it("a shot on another patch neither catches nor rustles", async function () {
      await hide(hider, 10, 0, flat(0, 0));
      const s = await seek(seeker, [{ patch: 11, cell: 0 }, { patch: 12, cell: 0 }]);
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, 0);
      expect(await rustles(s.id, seeker)).to.eq(0);
      await expect(rustles(s.id, carol)).to.be.rejected;
    });

    it("reveals the caught Blendling's spot, paint and pose to everyone", async function () {
      await hide(hider, 50, 9, { paints: [0x2a, 0x2b, 0x2c, 0x2d], patterns: [1, 1, 0, 2], pose: 3 });
      const s = await seek(seeker, [{ patch: 50, cell: 9 }]);
      const receipt = await (await resolve(s.id)).wait();
      const ev = receipt!.logs.map((l) => game.interface.parseLog(l)).find((x) => x?.name === "Caught")!;
      const handles = [...ev.args.look] as string[];
      const d = await fhevm.publicDecrypt(handles);
      expect(handles.map((h) => Number(d.clearValues[h as `0x${string}`]))).to.deep.eq([50, 9, 0x2a, 0x2b, 0x2c, 0x2d, packPatterns([1, 1, 0, 2]), 3]);
      const p = await game.getPlayer(seeker.address);
      expect(p.catches).to.eq(1);
      expect(p.seeds).to.eq(300n - 25n + 65n);
      expect((await game.getPlayer(hider.address)).slot).to.eq(-1);
    });

    it("splits the fee across all hiders", async function () {
      await hide(hider, 1, 0, flat(0, 0));
      await hide(carol, 2, 0, flat(0, 0));
      const s = await seek(seeker, [{ patch: 3, cell: 0 }]);
      await resolve(s.id);
      expect((await game.getSlot(0)).bounty).to.eq(40n + 13n);
      expect((await game.getSlot(1)).bounty).to.eq(40n + 12n);
    });

    it("never targets your own Blendling", async function () {
      await hide(seeker, 5, 5, flat(0, 0));
      await expect(seek(seeker, [{ patch: 5, cell: 5 }])).to.be.revertedWithCustomError(game, "NothingToSeek");
    });

    it("rejects a forged decryption result and double settlement", async function () {
      await hide(hider, 5, 5, perfect(5));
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
      for (let i = 0; i < 6; i++) await hide(signers[i], 10 * i, cells[i], perfect(10 * i));
      await expect(hide(carol, 1, 1, flat(1, 1))).to.be.revertedWithCustomError(game, "RoomFull");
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
      await hide(hider, 1, 1, flat(1, 1));
      const e = await fhevm.createEncryptedInput(addr, seeker.address).add8(1).add8(1).encrypt();
      await expect(game.connect(seeker).seek(e.handles, e.inputProof)).to.be.revertedWithCustomError(game, "BadShots");
    });
  });

  describe("scanning", function () {
    let zoneOf: (patch: number) => number;
    let ranges: [number, number][];
    before(async function () {
      // ZONE_RANGE is private: read the areas from the level module the contract constants are generated from
      const path = await import("path");
      const esm = new Function("p", "return import(p)") as (p: string) => Promise<any>;
      const room = await esm("file://" + path.resolve(__dirname, "../../web/src/game/room.ts"));
      ranges = room.ZONE_RANGES;
      zoneOf = (patch) => ranges.findIndex(([a, b]) => patch >= a && patch < b);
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
      // two in the first area of the first and the last spot, one in the basement
      const [a0, a1] = ranges[0];
      const basement = ranges[12][0];
      await hide(hider, a0, 0, flat(0, 0));
      await hide(carol, a1 - 1, 0, flat(0, 0));
      await hide(d, basement, 0, flat(0, 0));
      const z1 = zoneOf(a0);
      const z2 = zoneOf(basement);
      expect(zoneOf(a1 - 1)).to.eq(z1);
      expect(zoneOf(a1)).to.not.eq(z1);
      const r = await scan(seeker, z1, z2);
      expect([r.a, r.b]).to.deep.eq([2, 1]);
      // an empty area, and area numbers that do not exist, count nobody
      const r2 = await scan(seeker, 5, 14);
      expect([r2.a, r2.b]).to.deep.eq([0, 0]);
      const r3 = await scan(seeker, 15, 200);
      expect([r3.a, r3.b]).to.deep.eq([0, 0]);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, r.sc.countA, addr, carol)).to.be.rejected;
      await expect(fhevm.publicDecrypt([r.sc.countA])).to.be.rejected;
    });

    it("costs seeds, pays the hiders, never counts yourself, and stays within HCU limits", async function () {
      await hide(hider, 31, 0, flat(0, 0));
      await hide(seeker, 32, 0, flat(0, 0));
      const r = await scan(seeker, zoneOf(31), zoneOf(32));
      expect([r.a, r.b]).to.deep.eq([1, zoneOf(32) === zoneOf(31) ? 1 : 0]);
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
      await hide(hider, 8, 8, flat(0, 0));
      const s = await seek(seeker, [{ patch: 9, cell: 0 }]);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "SeeksPending");
      await resolve(s.id);
      const slot = await game.getSlot(0);
      await time.increase(120);
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway").withArgs(hider.address, 0, 65n);
      expect((await game.getPlayer(hider.address)).escapes).to.eq(1);
      await expect(fhevm.publicDecrypt([slot.look[0]])).to.be.rejected;
    });

    it("only counts as an escape after the minimum hiding time", async function () {
      await hide(hider, 8, 8, flat(0, 0));
      expect(await game.MIN_HIDE()).to.eq(120n);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "TooSoon");
      await time.increase(100);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "TooSoon");
      await time.increase(20);
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway");
    });

    it("lets anyone cancel a stale seek", async function () {
      await hide(hider, 8, 8, flat(0, 0));
      const s = await seek(seeker, [{ patch: 9, cell: 0 }]);
      await expect(game.connect(carol).cancelStaleSeek(s.id)).to.be.revertedWithCustomError(game, "SeekNotStale");
      await time.increase(15 * 60);
      await expect(game.connect(carol).cancelStaleSeek(s.id)).to.emit(game, "SeekCancelled");
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway");
    });
  });
});
