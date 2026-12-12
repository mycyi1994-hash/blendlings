import { FhevmType } from "@fhevm/hardhat-plugin";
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

  it("plays one full round: hide, look, seek with 5 shots, settle with a KMS proof", async function () {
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

    // Region bytes: x0, x1, z0, z1, surface colour, backdrop colour, patterns (surface | backdrop << 2), area.
    // Legs match the surface, head, torso and arms the backdrop.
    const table = ethers.getBytes(await game.REGION_TABLE());
    const region = 21;
    const [x0, x1, z0, z1, surface, backdrop, pats, area] = table.slice(8 * region, 8 * region + 8);
    const at = { x: (x0 + x1) >> 1, z: (z0 + z1) >> 1 };
    const [surfacePat, backdropPat] = [pats & 3, (pats >> 2) & 3];
    step(`hide on region ${region} at (${at.x}, ${at.z}), perfect paint, pose 3, a small skin`);
    const h = await fhevm
      .createEncryptedInput(addr, hider.address)
      .add8(region)
      .add8(at.x)
      .add8(at.z)
      .add8(backdrop)
      .add8(backdrop)
      .add8(backdrop)
      .add8(surface)
      .add8(backdropPat | (backdropPat << 2) | (backdropPat << 4) | (surfacePat << 6))
      .add8(3)
      .add128(0x00112233445566778899aabbccddeeffn)
      .encrypt();
    let t = Date.now();
    await (await game.connect(hider).hide(h.handles.slice(0, 9), h.handles[9], "0x0102030405", h.inputProof)).wait();
    console.log(`    hide confirmed in ${((Date.now() - t) / 1000).toFixed(1)} s`);

    const slotNo = Number((await game.getPlayer(hider.address)).slot);
    const lookInto = async (where: number) => {
      const a = await fhevm.createEncryptedInput(addr, seeker.address).add8(where).encrypt();
      await (await game.connect(seeker).lookIn([a.handles[0]], a.inputProof)).wait();
      const view = await game.getView(seeker.address, slotNo);
      return fhevm.userDecryptEuint(FhevmType.euint8, view.look[0], addr, seeker);
    };
    step("seeker pays to look into another area: the hider stays dark (255)");
    expect(await lookInto((area + 1) % Number(await game.ZONES()))).to.eq(255n);
    step("seeker pays to look into the hider's area and reads where they stand");
    expect(await lookInto(area)).to.eq(BigInt(region));
    const seenX = await fhevm.userDecryptEuint(FhevmType.euint8, (await game.getView(seeker.address, slotNo)).look[1], addr, seeker);
    expect(seenX).to.eq(BigInt(at.x));

    step("seeker fires 5 shots, one next to the hider");
    const input = fhevm.createEncryptedInput(addr, seeker.address);
    for (const [x, z] of [[0, 0], [at.x + 1, at.z], [40, 3], [60, 1], [255, 255]]) input.add8(x).add8(z);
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
