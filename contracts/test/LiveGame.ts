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
let ZONE_OF: number[];
let ZONE_NAMES: string[];
const flat = { paints: [0, 0, 0, 0], patterns: [0, 0, 0, 0], pose: 0 };

function adapter(signer: HardhatEthersSigner): FheAdapter {
  return {
    async encrypt8s(contract, user, values, key) {
      const input = fhevm.createEncryptedInput(contract, user);
      for (const v of values) input.add8(v);
      if (key !== undefined) input.add128(key);
      const e = await input.encrypt();
      return { handles: e.handles.map((h) => ethers.hexlify(h)), proof: ethers.hexlify(e.inputProof) };
    },
    async publicDecrypt(handles) {
      return fhevm.publicDecrypt(handles);
    },
    async userDecrypt(contract, _user, handles) {
      const out: Record<string, bigint> = {};
      // a handle carries its type in its second-to-last byte (6: euint128, the skin key)
      for (const h of handles) out[h] = await fhevm.userDecryptEuint(h.slice(62, 64) === "06" ? FhevmType.euint128 : FhevmType.euint8, h, contract, signer);
      return out;
    },
  };
}

describe("LiveGame (frontend Sepolia logic) against the FHEVM mock", function () {
  let hiderGame: LiveGameT;
  let seekerGame: LiveGameT;

  before(async function () {
    ({ LiveGame } = await esm(web("chain/live.ts")));
    ({ PATCHES, perfectLook, regionBox, tileOf, GRID_MAP, ZONE_OF, ZONE_NAMES } = await esm(web("game/room.ts")));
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
    // what only the eye cares about: facing, the exact spot inside the grid step, size, brush paint
    const extra = { yaw: 1.25, ox: 0.2, oz: -0.1, mini: true, brush: new Uint8Array([1, 9, 8, 7, 6, 5]) };
    await hiderGame.hide({ ...at, ...look, extra }, step);

    let h = await hiderGame.load();
    expect(h.mine).to.deep.include({ ...at, ...look, radius: 1, bounty: 40 });
    expect(h.mine!.extra).to.deep.eq(extra);
    expect(h.slots.filter(Boolean)).to.have.length(1);
    expect(h.feed[0].text).to.match(/You vanished/);
    // on another device the hider gets the extras back from the chain: the sealed skin and its encrypted key
    const [, hider, , stranger] = await ethers.getSigners();
    const again = await new LiveGame(ethers.provider, hider, hider.address, hiderGame.contract, adapter(hider)).load();
    expect(again.mine!.extra).to.deep.eq(extra);

    let s = await seekerGame.load();
    expect(s.mine).to.eq(null);
    expect(s.ticket).to.eq(false);
    expect(s.slots.find(Boolean)!.mine).to.eq(false);

    // the seeker looks into another area first: the fee is paid, and nobody shows up
    const area = ZONE_OF[rug.id];
    const elsewhere = (area + 5) % ZONE_NAMES.length;
    expect(await seekerGame.known()).to.deep.eq([]);
    expect(await seekerGame.look(elsewhere, step)).to.deep.eq([]);
    s = await seekerGame.load();
    expect([s.seeds, s.ticket]).to.deep.eq([285, true]);
    // then into the hider's area: there they are, exactly as painted, for the seeker's eyes only
    const seen = await seekerGame.look(area, step);
    expect(seen).to.have.length(1);
    expect(seen[0]).to.deep.include({ ...at, ...look, id: 0, radius: 1, inside: true, bounty: 70 });
    expect(seen[0].extra).to.deep.eq(extra);
    expect((await seekerGame.load()).seeds).to.eq(270);
    expect(steps.filter((x) => /Looking in/.test(x))).to.have.length(2);
    // walking back in later costs nothing: what the looks showed is remembered
    expect(await seekerGame.known()).to.deep.eq(seen);
    // someone who has not looked cannot read the hider's skin key, nor the seeker's copy of it
    const chain = await ethers.getContractAt("Blendlings", hiderGame.contract);
    await expect(fhevm.userDecryptEuint(FhevmType.euint128, (await chain.getSkin(0)).skinKey, hiderGame.contract, stranger)).to.be.rejected;
    await expect(fhevm.userDecryptEuint(FhevmType.euint128, (await chain.getView(seekerGame.account, 0)).skinKey, hiderGame.contract, stranger)).to.be.rejected;

    // a miss far away, then a miss 4 steps off in the same 8 m tile: a private rustle on shot #2
    const sameTile = { gx: at.gx + 4, gz: at.gz };
    expect(tileOf(sameTile.gx, sameTile.gz)).to.eq(tileOf(at.gx, at.gz));
    const miss = await seekerGame.seek([{ gx: at.gx + 40, gz: at.gz + 40 }, sameTile], step);
    expect(miss.caught).to.have.length(0);
    expect(miss.rustles).to.eq(0b10);

    h = await hiderGame.load();
    expect(h.mine!.bounty).to.eq(70);
    expect(h.pendingSeeks).to.eq(0);

    // the ticket is used up: five more balls need another look (two areas in one transaction this time)
    await expect(seekerGame.seek([{ gx: at.gx, gz: at.gz }], step)).to.be.rejected;
    expect(await seekerGame.look([area, elsewhere], step)).to.have.length(1);

    // catch (a ball on the next grid step), and the reveal decodes the true spot, paint and skin
    const hit = await seekerGame.seek([{ gx: at.gx - 1, gz: at.gz + 1 }], step);
    expect(hit.caught).to.have.length(1);
    expect(hit.caught[0]).to.deep.include({ ...at, ...look, bounty: 100 });
    expect(hit.caught[0].extra).to.deep.eq(extra);
    expect(await seekerGame.known()).to.deep.eq([]);

    s = await seekerGame.load();
    expect(s.catches).to.eq(1);
    expect(s.seeds).to.eq(300 - 4 * 15 + 100);
    expect(s.reveals[0]).to.deep.include(at);
    expect(s.feed[0].text).to.match(/splattered/);
    // after the catch the skin is public: a bystander's feed shows the caught Blendling as it was painted
    const watcher = await new LiveGame(ethers.provider, stranger, stranger.address, hiderGame.contract, adapter(stranger)).load();
    expect(watcher.reveals[0].extra).to.deep.eq(extra);

    h = await hiderGame.load();
    expect(h.mine).to.eq(null);
  });

  it("scans zones the way the website does", async function () {
    await hiderGame.join(step);
    await seekerGame.join(step);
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
    const seen = await seekerGame.look(ZONE_OF[3], step);
    expect(seen[0].extra).to.deep.eq({ yaw: 0, ox: 0, oz: 0, mini: false, brush: null }); // hid with no extras
    await seekerGame.seek([{ gx: x0 + 60, gz: z0 + 60 }], step);
    await time.increase(120); // the minimum hiding time
    await hiderGame.slipAway(step);
    const h = await hiderGame.load();
    expect(h.mine).to.eq(null);
    expect(h.escapes).to.eq(1);
    expect(h.seeds).to.eq(300 - 40 + 55);
    expect(h.reveals).to.have.length(0);
    expect(h.feed[0].text).to.match(/slipped away with 55/);
  });

  it("keeps the public history between visits and reads only the new blocks", async function () {
    await hiderGame.join(step);
    await seekerGame.join(step);
    const rug = PATCHES.find((p) => p.name === "Living room rug")!;
    const [x0, , z0] = regionBox(GRID_MAP, rug);
    const at = { region: rug.id, gx: x0 + 2, gz: z0 + 2 };
    const extra = { yaw: 0.5, ox: 0, oz: 0, mini: false, brush: new Uint8Array([4, 3, 2, 1]) };
    await hiderGame.hide({ ...at, ...perfectLook(rug), extra }, step);
    await seekerGame.look(ZONE_OF[rug.id], step);
    expect((await seekerGame.seek([{ gx: at.gx, gz: at.gz }], step)).caught).to.have.length(1);
    await ethers.provider.send("hardhat_mine", ["0x1770"]); // 6,000 blocks: the round is long settled

    const [, , , stranger] = await ethers.getSigners();
    const kept = new Map<string, string>();
    const store = { get: (k: string) => kept.get(k) ?? null, set: (k: string, v: string) => void kept.set(k, v) };
    // what the history asks of the node, and of the relayer
    const asked: { fromBlock: number; toBlock: number }[] = [];
    const node = (refuse: (f: { fromBlock: number; toBlock: number }) => boolean) =>
      new Proxy(ethers.provider, {
        get(t, k) {
          if (k === "getLogs")
            return async (f: any) => {
              asked.push(f);
              if (refuse(f)) throw new Error("range refused");
              return t.getLogs(f);
            };
          const v = Reflect.get(t, k, t);
          return typeof v === "function" ? v.bind(t) : v;
        },
      }) as typeof ethers.provider;
    let decryptions = 0;
    const counting = { ...adapter(stranger), publicDecrypt: (hs: string[]) => (decryptions++, fhevm.publicDecrypt(hs)) };
    const visit = (p: typeof ethers.provider, keep: object) => new LiveGame(p, stranger, stranger.address, hiderGame.contract, counting, 0, keep).load();

    // first visit: a node that refuses more than 2,500 blocks at once is asked for halves until it answers
    const first = await visit(node((f) => f.toBlock - f.fromBlock > 2500), { store });
    expect(asked.length).to.be.greaterThan(2);
    expect(first.feed[0].text).to.match(/splattered .* on the living room rug for 55 seeds/);
    expect(first.feed.map((x) => x.kind)).to.deep.eq(["catch", "seek", "seek", "hide"]);
    expect(first.leaders).to.deep.eq([{ name: first.leaders[0].name, catches: 1, escapes: 0, earned: 55, me: false }]);
    expect(first.reveals[0]).to.deep.include(at);
    expect(first.reveals[0].extra).to.deep.eq(extra);
    expect(decryptions).to.eq(2); // the caught look and its skin key
    expect(kept.size).to.eq(1);

    // second visit, another object: the same history, only the newest blocks read, nothing decrypted again
    asked.length = 0;
    decryptions = 0;
    const head = await ethers.provider.getBlockNumber();
    const second = await visit(node(() => false), { store });
    expect(asked).to.have.length(1);
    expect(asked[0].fromBlock).to.eq(head - 4);
    expect(decryptions).to.eq(0);
    expect(second.feed).to.deep.eq(first.feed);
    expect(second.leaders).to.deep.eq(first.leaders);
    expect(second.reveals[0]).to.deep.include(at);
    expect(second.reveals[0].extra).to.deep.eq(extra);

    // a wallet whose node refuses every log query: the history comes from the backup node
    const third = await visit(node(() => true), { backup: (read: any) => read(ethers.provider) });
    expect(third.feed).to.deep.eq(first.feed);
    // and with no backup the refusal is not swallowed
    let refused = false;
    await visit(node(() => true), {}).catch(() => (refused = true));
    expect(refused).to.eq(true);
  });

  it("solo: the house hides, one player finds it and settles the catch, the way the website does", async function () {
    const [, , seeker] = await ethers.getSigners();
    const c = await (await ethers.getContractFactory("BlendlingsSolo")).deploy();
    const addr = await c.getAddress();
    const solo = new LiveGame(ethers.provider, seeker, seeker.address, addr, adapter(seeker), 0, { solo: true });
    await solo.checkMap();
    // the multiplayer room is told apart
    await expect(new LiveGame(ethers.provider, seeker, seeker.address, hiderGame.contract, adapter(seeker), 0, { solo: true }).checkMap()).to.be.rejectedWith(/not the solo one/);
    await solo.join(step);
    await solo.houseHide(step);
    let s = await solo.load();
    expect(s.house).to.eq(1);
    expect(s.slots[0]!.label).to.eq("The house");
    expect(s.feed[0].text).to.match(/The house vanished/);

    // look into every area, three at a time, until the house shows up
    let found: any[] = [];
    for (let a = 0; a < ZONE_NAMES.length && !found.length; a += 3) {
      found = await solo.look([a, a + 1, a + 2].filter((z) => z < ZONE_NAMES.length), step);
      if (!found.length) {
        // an empty look still buys a ticket; spend it so the next look starts clean
        await solo.seek([], step);
      }
    }
    expect(found).to.have.length(1);
    const t = found[0];
    expect(t.name).to.eq("The house");
    expect(t.inside).to.eq(true);
    expect(t.radius).to.eq(1);
    expect(t.paints).to.deep.eq(perfectLook(PATCHES[t.region]).paints);

    const r = await solo.seek([{ gx: t.gx, gz: t.gz }], step);
    expect(r.caught).to.have.length(1);
    expect(r.caught[0].name).to.eq("The house");
    expect(r.caught[0]).to.deep.include({ region: t.region, gx: t.gx, gz: t.gz });
    s = await solo.load();
    expect(s.house).to.eq(0);
    expect(s.catches).to.eq(1);
    expect(s.feed[0].text).to.match(/splattered The house's Blendling/);
  });
});
