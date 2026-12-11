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

type Shot = { x: number; z: number };
/** Paint byte and pattern of head, torso, arms, legs, and a cosmetic pose. */
type Look = { paints: number[]; patterns: number[]; pose: number };
type Region = { x0: number; x1: number; z0: number; z1: number; color: number; back: number; pattern: number; backPattern: number; zone: number };
const flat = (paint: number, pattern: number, pose = 0): Look => ({ paints: [paint, paint, paint, paint], patterns: [pattern, pattern, pattern, pattern], pose });
const packPatterns = (ps: number[]) => ps.reduce((m, p, k) => m | ((p & 3) << (2 * k)), 0);
const tileOf = (x: number, z: number) => (x & 0xf0) | (z >> 4);

describe("Blendlings", function () {
  let game: Blendlings;
  let addr: string;
  let hider: HardhatEthersSigner;
  let seeker: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let regions: Region[];

  // JS mirror of the contract rules.
  const surface = (r: number) => ({ color: regions[r].color, pattern: regions[r].pattern });
  const backdrop = (r: number) => ({ color: regions[r].back, pattern: regions[r].backPattern });
  const targetOf = (r: number, part: number) => (part === 3 ? surface(r) : backdrop(r));
  const partError = (r: number, part: number, paint: number, pattern: number) => {
    const t = targetOf(r, part);
    let dh = Math.abs((paint >> 3) - (t.color >> 3));
    if (dh > 16) dh = 32 - dh;
    const ds = Math.abs((paint & 7) - (t.color & 7));
    return Math.min(dh + ds, 8) + (t.pattern === (pattern & 3) ? 0 : 2);
  };
  const inside = (r: number, x: number, z: number) => x >= regions[r].x0 && x <= regions[r].x1 && z >= regions[r].z0 && z <= regions[r].z1;
  const radiusOf = (r: number, look: Look, x = mid(r).x, z = mid(r).z) => {
    const err = inside(r, x, z) ? Math.max(...[0, 1, 2, 3].map((k) => partError(r, k, look.paints[k], look.patterns[k]))) : 10;
    return 3 + 2 * Math.min(err >> 1, 2);
  };
  const mid = (r: number) => ({ x: (regions[r].x0 + regions[r].x1) >> 1, z: (regions[r].z0 + regions[r].z1) >> 1 });
  /** Perfect paint job for a region: legs like the surface, the rest like the backdrop. */
  const perfect = (r: number, pose = 0): Look => {
    const t = [0, 1, 2, 3].map((k) => targetOf(r, k));
    return { paints: t.map((x) => x.color), patterns: t.map((x) => x.pattern), pose };
  };
  const twoTone = () => [...Array(128).keys()].filter((r) => regions[r].x0 <= regions[r].x1 && surface(r).color !== backdrop(r).color);
  /** A region whose middle leaves room for a ball 4 steps east in the same rustle tile. */
  const roomy = () => [...Array(128).keys()].find((r) => (mid(r).x & 15) <= 10 && regions[r].x1 >= regions[r].x0)!;

  before(async function () {
    [, hider, seeker, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    const factory = (await ethers.getContractFactory("Blendlings")) as Blendlings__factory;
    game = (await factory.deploy()) as Blendlings;
    addr = await game.getAddress();
    const t = [...ethers.getBytes(await game.REGION_TABLE())];
    regions = [...Array(128).keys()].map((i) => {
      const b = t.slice(8 * i, 8 * i + 8);
      return { x0: b[0], x1: b[1], z0: b[2], z1: b[3], color: b[4], back: b[5], pattern: b[6] & 3, backPattern: (b[6] >> 2) & 3, zone: b[7] };
    });
    for (const s of [hider, seeker, carol]) await (await game.connect(s).join()).wait();
  });

  async function hide(signer: HardhatEthersSigner, region: number, look: Look, at = mid(region % 128)) {
    const input = fhevm.createEncryptedInput(addr, signer.address).add8(region).add8(at.x).add8(at.z);
    for (const p of look.paints) input.add8(p);
    const e = await input.add8(packPatterns(look.patterns)).add8(look.pose).encrypt();
    const tx = await game.connect(signer).hide(e.handles, e.inputProof);
    return tx.wait();
  }

  async function seek(signer: HardhatEthersSigner, shots: Shot[]) {
    const input = fhevm.createEncryptedInput(addr, signer.address);
    for (let k = 0; k < 5; k++) {
      const s = shots[k] ?? { x: 255, z: 255 };
      input.add8(s.x).add8(s.z);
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
    it("has room for 128 regions on the grid; the floors use 74, each with a surface, a backdrop and an area", async function () {
      expect(await game.REGIONS()).to.eq(128);
      const used = regions.filter((r) => r.x0 <= r.x1);
      expect(used.length).to.eq(74);
      // the unused entries are empty rectangles: nobody can be inside one
      for (const r of regions.slice(used.length)) expect(r.x0 > r.x1 && r.z0 > r.z1, JSON.stringify(r)).to.eq(true);
      for (const r of used) {
        expect(r.x0 >= 8 && r.z0 >= 8 && r.x1 <= 247 && r.z1 <= 247, JSON.stringify(r)).to.eq(true);
        expect(r.zone).to.be.lessThan(14);
        expect(r.pattern < 3 && r.backPattern < 3).to.eq(true);
      }
      expect(twoTone().length).to.be.greaterThan(10);
    });
  });

  describe("hiding and camouflage", function () {
    it("a perfect paint job gives the smallest catch box", async function () {
      await hide(hider, 20, perfect(20));
      expect(await myRadius(hider)).to.eq(3);
    });

    it("judges the legs against the surface and the upper body against the backdrop", async function () {
      const r = twoTone()
        .map((q) => ({ q, rad: radiusOf(q, flat(surface(q).color, surface(q).pattern)) }))
        .sort((a, b) => b.rad - a.rad)[0].q;
      await hide(hider, r, perfect(r));
      expect(await myRadius(hider)).to.eq(3);
      await slip(hider);
      // painted all over like the surface: the upper body stands out against the backdrop
      const s = surface(r);
      const allSurface = flat(s.color, s.pattern);
      await hide(hider, r, allSurface);
      expect(await myRadius(hider)).to.eq(radiusOf(r, allSurface));
      expect(radiusOf(r, allSurface)).to.be.greaterThan(3);
    });

    it("the worst part sets the box; one slider step is forgiven, three are not", async function () {
      const look = perfect(30);
      look.paints[3] = (look.paints[3] & ~7) | Math.min(7, (look.paints[3] & 7) + 1); // legs one shade off
      await hide(hider, 30, look);
      expect(await myRadius(hider)).to.eq(3);
      await slip(hider);
      look.paints[0] = ((((look.paints[0] >> 3) + 3) % 32) << 3) | (look.paints[0] & 7); // head three hues off
      await hide(hider, 30, look);
      expect(await myRadius(hider)).to.eq(5);
    });

    it("computes the box under encryption exactly like the client rules", async function () {
      let seed = 7;
      const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
      const picks = [0, 5, 17, 30, 41, 52, 63, 70, regions.filter((r) => r.x0 <= r.x1).length - 1];
      for (const r of picks) {
        const base = perfect(r);
        // near misses and outright mistakes on random parts, anywhere in the region (or just outside it)
        const look: Look = {
          paints: base.paints.map((c) => (rnd(3) === 0 ? rnd(256) : ((((c >> 3) + rnd(3) - 1 + 32) % 32) << 3) | Math.min(7, Math.max(0, (c & 7) + rnd(3) - 1)))),
          patterns: base.patterns.map((x) => (rnd(5) === 0 ? rnd(4) : x)),
          pose: rnd(6),
        };
        const g = regions[r];
        const at = { x: g.x0 + rnd(g.x1 - g.x0 + 3) - 1, z: g.z0 + rnd(g.z1 - g.z0 + 1) };
        await hide(hider, r, look, at);
        expect(await myRadius(hider), `region ${r} at ${JSON.stringify(at)} look ${JSON.stringify(look)}`).to.eq(radiusOf(r, look, at.x, at.z));
        await slip(hider);
      }
    });

    it("lets only the hider read their region, position, paint and pose", async function () {
      await hide(hider, 30, { paints: [0x15, 0x16, 0x17, 0x18], patterns: [0, 1, 2, 1], pose: 4 }, { x: mid(30).x, z: mid(30).z });
      const s = await game.getSlot(0);
      const read = (h: string) => fhevm.userDecryptEuint(FhevmType.euint8, h, addr, hider);
      const look: bigint[] = [];
      for (const h of s.look) look.push(await read(h));
      expect(look.map(Number)).to.deep.eq([30, mid(30).x, mid(30).z, 0x15, 0x16, 0x17, 0x18, packPatterns([0, 1, 2, 1]), 4]);
      await expect(fhevm.userDecryptEuint(FhevmType.euint8, s.look[1], addr, seeker)).to.be.rejected;
      await expect(fhevm.publicDecrypt([s.look[1]])).to.be.rejected;
    });

    it("wraps region numbers and never matches an unknown pattern", async function () {
      const look = perfect(3);
      look.patterns = [3, 3, 3, 3];
      await hide(hider, 128 + 3, look, mid(3));
      const s = await game.getSlot(0);
      expect(await fhevm.userDecryptEuint(FhevmType.euint8, s.look[0], addr, hider)).to.eq(3n);
      expect(await myRadius(hider)).to.eq(5);
    });

    it("a Blendling outside the region it claims has the worst box, and any ball anywhere catches it", async function () {
      const r = 40;
      const away = { x: regions[r].x1 + 20, z: regions[r].z1 + 20 };
      await hide(hider, r, perfect(r), away);
      expect(await myRadius(hider)).to.eq(7);
      const s = await seek(seeker, [{ x: 0, z: 0 }]);
      await expect(resolve(s.id)).to.emit(game, "Caught");
    });

    it("rejects a malformed look", async function () {
      const e = await fhevm.createEncryptedInput(addr, hider.address).add8(1).add8(1).encrypt();
      await expect(game.connect(hider).hide(e.handles, e.inputProof)).to.be.revertedWithCustomError(game, "BadLook");
    });

    it("stays within Sepolia's HCU limits", async function () {
      const receipt = await hide(hider, 30, perfect(30));
      const hcu = fhevm.computeTransactionHCU(receipt!);
      console.log(`      hide: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth}), ${receipt!.gasUsed} gas`);
      expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
      expect(hcu.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
    });

    it("allows one Blendling per player and stakes seeds", async function () {
      await hide(hider, 1, flat(1, 1));
      expect((await game.getPlayer(hider.address)).seeds).to.eq(260n);
      await expect(hide(hider, 2, flat(2, 2))).to.be.revertedWithCustomError(game, "AlreadyHiding");
    });
  });

  describe("seeking", function () {
    it("catches a perfectly painted hider only within 1.5 m (3 steps); a near miss in its tile rustles", async function () {
      const r = roomy();
      const at = mid(r);
      await hide(hider, r, perfect(r), at);
      const miss = await seek(seeker, [{ x: at.x + 4, z: at.z }]);
      expect(tileOf(at.x + 4, at.z)).to.eq(tileOf(at.x, at.z));
      await expect(resolve(miss.id)).to.emit(game, "SeekResolved").withArgs(miss.id, 0);
      expect(await rustles(miss.id, seeker)).to.eq(0b1);

      const hit = await seek(seeker, [{ x: 0, z: 0 }, { x: at.x + 3, z: at.z - 3 }]);
      await expect(resolve(hit.id)).to.emit(game, "Caught").withArgs(hit.id, seeker.address, hider.address, 0, 90n, anyValue);
    });

    it("a sloppy paint job is caught 3.5 m away (7 steps), not 4 m", async function () {
      const c = surface(44);
      const at = mid(44);
      await hide(hider, 44, flat((((c.color >> 3) + 16) % 32) * 8 + (c.color & 7), (c.pattern + 1) % 3), at);
      expect(await myRadius(hider)).to.eq(7);
      const far = await seek(seeker, [{ x: at.x - 8, z: at.z }]);
      await expect(resolve(far.id)).to.emit(game, "SeekResolved").withArgs(far.id, 0);
      const s = await seek(seeker, [{ x: at.x - 7, z: at.z + 7 }]);
      await expect(resolve(s.id)).to.emit(game, "Caught");
    });

    it("finds hiders in the last regions of the house too (the 7-bit lookup)", async function () {
      const last = regions.filter((r) => r.x0 <= r.x1).length - 1;
      await hide(hider, last, perfect(last));
      expect(await myRadius(hider)).to.eq(3);
      await hide(carol, 100, perfect(100));
      const s = await seek(seeker, [mid(last), mid(100)]);
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, 0b11);
    });

    it("a ball in another tile neither catches nor rustles", async function () {
      const at = mid(10);
      await hide(hider, 10, flat(0, 0), at);
      const s = await seek(seeker, [{ x: (at.x + 32) & 255, z: at.z }, { x: at.x, z: (at.z + 40) & 255 }]);
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, 0);
      expect(await rustles(s.id, seeker)).to.eq(0);
      await expect(rustles(s.id, carol)).to.be.rejected;
    });

    it("reveals the caught Blendling's region, position, paint and pose to everyone", async function () {
      const at = mid(50);
      await hide(hider, 50, { paints: [0x2a, 0x2b, 0x2c, 0x2d], patterns: [1, 1, 0, 2], pose: 3 }, at);
      const s = await seek(seeker, [at]);
      const receipt = await (await resolve(s.id)).wait();
      const ev = receipt!.logs.map((l) => game.interface.parseLog(l)).find((x) => x?.name === "Caught")!;
      const handles = [...ev.args.look] as string[];
      const d = await fhevm.publicDecrypt(handles);
      expect(handles.map((h) => Number(d.clearValues[h as `0x${string}`]))).to.deep.eq([50, at.x, at.z, 0x2a, 0x2b, 0x2c, 0x2d, packPatterns([1, 1, 0, 2]), 3]);
      const p = await game.getPlayer(seeker.address);
      expect(p.catches).to.eq(1);
      expect(p.seeds).to.eq(300n - 25n + 65n);
      expect((await game.getPlayer(hider.address)).slot).to.eq(-1);
    });

    it("splits the fee across all hiders", async function () {
      await hide(hider, 1, flat(0, 0));
      await hide(carol, 2, flat(0, 0));
      const s = await seek(seeker, [{ x: 0, z: 0 }]);
      await resolve(s.id);
      expect((await game.getSlot(0)).bounty).to.eq(40n + 13n);
      expect((await game.getSlot(1)).bounty).to.eq(40n + 12n);
    });

    it("never targets your own Blendling", async function () {
      await hide(seeker, 5, flat(0, 0));
      await expect(seek(seeker, [mid(5)])).to.be.revertedWithCustomError(game, "NothingToSeek");
    });

    it("rejects a forged decryption result and double settlement", async function () {
      await hide(hider, 5, perfect(5));
      const s = await seek(seeker, [mid(5)]);
      const sk = await game.getSeek(s.id);
      const res = await fhevm.publicDecrypt([sk.encMask]);
      const forged = ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [0]);
      await expect(game.resolveSeek(s.id, forged, res.decryptionProof)).to.be.reverted;
      await resolve(s.id);
      await expect(resolve(s.id)).to.be.revertedWithCustomError(game, "AlreadyResolved");
    });

    it("handles a full room: 6 hiders x 5 balls within Sepolia's HCU limits", async function () {
      const signers = (await ethers.getSigners()).slice(4, 10);
      for (const s of signers) await (await game.connect(s).join()).wait();
      const picks = [0, 10, 20, 33, 63, 70];
      for (let i = 0; i < 6; i++) await hide(signers[i], picks[i], perfect(picks[i]));
      await expect(hide(carol, 1, flat(1, 1))).to.be.revertedWithCustomError(game, "RoomFull");
      // balls on the first three hiders (2 steps off), and two far from everyone
      const shots = [0, 10, 20].map((r) => ({ x: mid(r).x + 2, z: mid(r).z - 2 })).concat([{ x: 250, z: 9 }, { x: 9, z: 250 }]);
      const s = await seek(seeker, shots);
      const hcu = fhevm.computeTransactionHCU(s.receipt);
      console.log(`      seek 6x5: ${hcu.globalHCU} HCU (depth ${hcu.maxHCUDepth}), ${s.receipt.gasUsed} gas`);
      expect(hcu.globalHCU).to.be.lessThan(HCU_GLOBAL_LIMIT);
      expect(hcu.maxHCUDepth).to.be.lessThan(HCU_DEPTH_LIMIT);
      const near = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) <= 3 && Math.abs(a.z - b.z) <= 3;
      let mask = 0;
      picks.forEach((r, i) => shots.some((sh) => near(sh, mid(r))) && (mask |= 1 << i));
      expect(mask & 0b111).to.eq(0b111);
      await expect(resolve(s.id)).to.emit(game, "SeekResolved").withArgs(s.id, mask);
    });

    it("rejects a malformed shot list", async function () {
      await hide(hider, 1, flat(1, 1));
      const e = await fhevm.createEncryptedInput(addr, seeker.address).add8(1).add8(1).encrypt();
      await expect(game.connect(seeker).seek(e.handles, e.inputProof)).to.be.revertedWithCustomError(game, "BadShots");
    });
  });

  describe("scanning", function () {
    const zoneOf = (r: number) => regions[r].zone;

    async function scan(signer: HardhatEthersSigner, a: number, b: number) {
      const e = await fhevm.createEncryptedInput(addr, signer.address).add8(a).add8(b).encrypt();
      const receipt = await (await game.connect(signer).scan(e.handles[0], e.handles[1], e.inputProof)).wait();
      const id = (await game.scanCount()) - 1n;
      const sc = await game.getScan(id);
      const read = async (h: string, who = signer) => Number(await fhevm.userDecryptEuint(FhevmType.euint8, h, addr, who));
      return { sc, receipt: receipt!, a: await read(sc.countA), b: await read(sc.countB) };
    }

    it("privately counts the hiders in two areas", async function () {
      const [, , , , d] = await ethers.getSigners();
      await (await game.connect(d).join()).wait();
      // two in the first area, one in the basement
      const first = regions.findIndex((r) => r.zone === 0);
      const firstAgain = regions.findIndex((r, i) => i > first && r.zone === 0);
      const basement = regions.findIndex((r) => r.zone === 12);
      await hide(hider, first, flat(0, 0));
      await hide(carol, firstAgain, flat(0, 0));
      await hide(d, basement, flat(0, 0));
      const r = await scan(seeker, 0, 12);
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
      await hide(hider, 31, flat(0, 0));
      await hide(seeker, 32, flat(0, 0));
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
      await hide(hider, 8, flat(0, 0));
      const s = await seek(seeker, [{ x: 0, z: 0 }]);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "SeeksPending");
      await resolve(s.id);
      const slot = await game.getSlot(0);
      await time.increase(120);
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway").withArgs(hider.address, 0, 65n);
      expect((await game.getPlayer(hider.address)).escapes).to.eq(1);
      await expect(fhevm.publicDecrypt([slot.look[1]])).to.be.rejected;
    });

    it("only counts as an escape after the minimum hiding time", async function () {
      await hide(hider, 8, flat(0, 0));
      expect(await game.MIN_HIDE()).to.eq(120n);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "TooSoon");
      await time.increase(100);
      await expect(game.connect(hider).slipAway()).to.be.revertedWithCustomError(game, "TooSoon");
      await time.increase(20);
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway");
    });

    it("lets anyone cancel a stale seek", async function () {
      await hide(hider, 8, flat(0, 0));
      const s = await seek(seeker, [{ x: 0, z: 0 }]);
      await expect(game.connect(carol).cancelStaleSeek(s.id)).to.be.revertedWithCustomError(game, "SeekNotStale");
      await time.increase(15 * 60);
      await expect(game.connect(carol).cancelStaleSeek(s.id)).to.emit(game, "SeekCancelled");
      await expect(game.connect(hider).slipAway()).to.emit(game, "SlippedAway");
    });
  });
});
