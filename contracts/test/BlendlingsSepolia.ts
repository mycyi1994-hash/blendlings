// End-to-end round on Sepolia with two funded accounts (mnemonic index 0 = hider, 1 = seeker).
// Run after deploying:  npx hardhat test --network sepolia test/BlendlingsSepolia.ts
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { deployments, ethers, fhevm } from "hardhat";

import { Blendlings } from "../types";

const LAYOUT = "0011002011102200102202002200220001133001103333001";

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

  it("plays one full round: hatch, hide, peek, resolve with a KMS proof", async function () {
    this.timeout(15 * 60_000);

    for (const s of [hider, seeker]) {
      if (!(await game.getPlayer(s.address)).joined) {
        step(`join ${s.address}`);
        await (await game.connect(s).join()).wait();
      }
    }

    const p = await game.getPlayer(hider.address);
    if (p.slot >= 0n) {
      step("hider already hiding, slipping away first");
      await (await game.connect(hider).slipAway()).wait();
    }
    if (!(await game.getPlayer(hider.address)).hasEgg) {
      step("hatch");
      await (await game.connect(hider).hatch()).wait();
    }
    const skin = Number(
      await fhevm.userDecryptEuint(FhevmType.euint8, await game.getEggSkin(hider.address), addr, hider),
    );
    // Hide exposed so that a single peek catches it.
    const tile = [...LAYOUT].findIndex((c) => Number(c) !== skin);
    step(`skin ${skin}, hiding exposed at tile ${tile}`);
    const e = await fhevm.createEncryptedInput(addr, hider.address).add8(tile).encrypt();
    await (await game.connect(hider).hide(e.handles[0], e.inputProof)).wait();

    step("seeker peeks the same tile");
    const q = await fhevm.createEncryptedInput(addr, seeker.address).add8(tile).encrypt();
    const t0 = Date.now();
    await (await game.connect(seeker).probe(q.handles[0], q.inputProof, false)).wait();
    const id = (await game.probeCount()) - 1n;
    const pr = await game.getProbe(id);

    step("public decryption of the caught-mask");
    const res = await fhevm.publicDecrypt([pr.encMask]);
    step("resolve onchain");
    const receipt = await (await game.connect(seeker).resolveProbe(id, res.abiEncodedClearValues, res.decryptionProof)).wait();
    console.log(`    probe -> resolved in ${((Date.now() - t0) / 1000).toFixed(1)} s, tx ${receipt!.hash}`);
    expect((await game.getProbe(id)).resolved).to.eq(true);
    expect((await game.getPlayer(hider.address)).slot).to.eq(-1n);
  });
});
