// One real round on Sepolia with two funded accounts (mnemonic index 0 = hider, 1 = seeker).
// Run after deploying:  npx hardhat test --network sepolia test/BlendlingsSepolia.ts
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { deployments, ethers, fhevm } from "hardhat";

import { Blendlings } from "../types";

describe("BlendlingsSepolia", function () {
  let game: Blendlings;
  let addr: string;
  let hider: HardhatEthersSigner;
  let seeker: HardhatEthersSigner;
  let n = 0;
  const step = (m: string) => console.log(`    ${++n}. ${m}`);

  before(async function () {
    if (fhevm.isMock) this.skip();
    addr = (await deployments.get("Blendlings")).address;
    game = await ethers.getContractAt("Blendlings", addr);
    [hider, seeker] = await ethers.getSigners();
  });

  it("plays one full round: hide, seek with 5 shots, settle with a KMS proof", async function () {
    this.timeout(20 * 60_000);
    for (const s of [hider, seeker]) {
      if (!(await game.getPlayer(s.address)).joined) {
        step(`join ${s.address}`);
        await (await game.connect(s).join()).wait();
      }
    }
    if ((await game.getPlayer(hider.address)).slot >= 0n) {
      step("hider is already hiding: slipping away first");
      await (await game.connect(hider).slipAway()).wait();
    }

    const colors = ethers.getBytes(await game.PATCH_COLORS());
    const patch = 21;
    step(`hide on patch ${patch}, cell 5, perfect paint`);
    const h = await fhevm
      .createEncryptedInput(addr, hider.address)
      .add8(patch)
      .add8(5)
      .add8(colors[patch])
      .add8(Number((await game.PATTERN_STRIPES()) >> BigInt(patch) & 1n) ? 1 : (Number((await game.PATTERN_DOTS()) >> BigInt(patch) & 1n) ? 2 : 0))
      .encrypt();
    let t = Date.now();
    await (await game.connect(hider).hide(h.handles[0], h.handles[1], h.handles[2], h.handles[3], h.inputProof)).wait();
    console.log(`    hide confirmed in ${((Date.now() - t) / 1000).toFixed(1)} s`);

    step("seeker fires 5 shots, one on the hider");
    const input = fhevm.createEncryptedInput(addr, seeker.address);
    for (const [p, c] of [[0, 0], [patch, 10], [40, 3], [60, 1], [255, 0]]) input.add8(p).add8(c);
    const e = await input.encrypt();
    t = Date.now();
    await (await game.connect(seeker).seek(e.handles, e.inputProof)).wait();
    const id = (await game.seekCount()) - 1n;
    const sk = await game.getSeek(id);

    step("public decryption of the caught-mask");
    const res = await fhevm.publicDecrypt([sk.encMask]);
    step("settle onchain");
    const receipt = await (await game.connect(seeker).resolveSeek(id, res.abiEncodedClearValues, res.decryptionProof)).wait();
    console.log(`    seek -> settled in ${((Date.now() - t) / 1000).toFixed(1)} s, tx ${receipt!.hash}`);
    expect((await game.getSeek(id)).resolved).to.eq(true);
    expect((await game.getPlayer(hider.address)).slot).to.eq(-1n);
  });
});
