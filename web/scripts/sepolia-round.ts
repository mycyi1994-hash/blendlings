// Plays real rounds on Sepolia with test wallets, through the website's own Sepolia class (src/chain/live.ts) and the
// Zama SDK: the same calls the site makes, each one a real transaction on the deployed contract. It exercises join,
// hide, scan, look (one area and three at once), seek (hits and misses), public decrypt, settle and slip away, checks
// every private read against what was hidden, and leaves four hiders in the room for a visitor with one wallet.
//
//   node --experimental-strip-types --no-warnings scripts/sepolia-round.ts <wallets.json> status|fund|play|keep|leave <name>|chain|map
//
// `keep` looks after the room between visits: when fewer than three hide (KEEP=n for another number), test wallets
// that are free hide on rugs and mats until three do, never taking the last two places, which stay free for visitors.
// KEEP_EVERY=1800 repeats it every half hour until stopped; KEEP_DRY=1 only says what it would do.
//
// wallets.json: { "wallets": [{ "name", "address", "privateKey" }, ...] } with ten TEST wallets (A to J). Fund A with
// a little Sepolia ETH; `fund` shares it out. Sepolia only: the script refuses any other network. Keep that file out
// of the repository. `play` remembers the steps it finished (wallets.json.state.json) and resumes after a failure.
import { JsonRpcProvider, Wallet, formatEther, Interface } from "ethers";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/ethers";
import { sepolia } from "@zama-fhe/sdk/chains";
import abi from "../src/chain/abi.json" with { type: "json" };
import { LiveGame, friendlyError, type FheAdapter } from "../src/chain/live.ts";
import { SEPOLIA_RPCS } from "../src/chain/rpc.ts";
import { GRID_MAP, PATCHES, ZONE_NAMES, ZONE_OF, perfectLook, regionBox } from "../src/game/room.ts";

type Hex = `0x${string}`;
const RPC = process.env.SEPOLIA_RPC ?? SEPOLIA_RPCS[0];
const env = Object.fromEntries(
  readFileSync(new URL("../.env.production", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("="))
    .map((l) => l.split("=").map((x) => x.trim()) as [string, string]),
);
const CONTRACT = env.VITE_CONTRACT_ADDRESS;
const BLOCK = Number(env.VITE_DEPLOY_BLOCK || 0);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const say = (who: string, s: string) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${who.padEnd(5)} ${s}`);

/** The same three calls as src/chain/fhe.ts, with the SDK's Node transport in place of the browser one. */
function adapter(signer: Wallet): FheAdapter {
  let made: ZamaSDK | null = null;
  const sdk = () => (made ??= new ZamaSDK(createConfig({ chains: [{ ...sepolia, network: RPC }], signer, relayers: { [sepolia.id]: node() } })));
  const retry = async <T>(fn: () => Promise<T>, attempts = 12): Promise<T> => {
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (e) {
        last = e;
        await sleep(Math.min(2500 * (i + 1), 10_000));
      }
    }
    throw last;
  };
  return {
    async encrypt8s(contract, user, values, key) {
      const { encryptedValues, inputProof } = await retry(
        () =>
          sdk().encrypt({
            values: [...values.map((v) => ({ type: "euint8" as const, value: BigInt(v) })), ...(key !== undefined ? [{ type: "euint128" as const, value: key }] : [])],
            contractAddress: contract as Hex,
            userAddress: user as Hex,
          }),
        3,
      );
      return { handles: [...encryptedValues] as string[], proof: inputProof as string };
    },
    publicDecrypt: (handles) => retry(() => sdk().decryption.decryptPublicValues(handles as Hex[])) as any,
    async userDecrypt(contract, _user, handles) {
      const live = handles.filter((h) => !/^0x0+$/.test(h));
      if (!live.length) return {};
      await sdk().permits.grantPermit([contract as Hex]);
      const out = await retry(() => sdk().decryption.decryptValues(live.map((h) => ({ encryptedValue: h as Hex, contractAddress: contract as Hex }))));
      return Object.fromEntries(Object.entries(out).map(([h, v]) => [h.toLowerCase(), v as bigint]));
    },
  };
}

const file = process.argv[2];
const cmd = process.argv[3] ?? "status";
if (!file) throw new Error("usage: sepolia-round.ts <wallets.json> status|fund|play|keep|chain|map");
const provider = new JsonRpcProvider(RPC);
const players = (JSON.parse(readFileSync(file, "utf8")).wallets as { name: string; privateKey: string }[]).map((w) => {
  const signer = new Wallet(w.privateKey, provider);
  return { name: w.name, signer, game: new LiveGame(provider, signer, signer.address, CONTRACT, adapter(signer), BLOCK) };
});
type Player = (typeof players)[number];
const P = Object.fromEntries(players.map((p) => [p.name, p])) as Record<string, Player>;
const step = (who: string) => (label: string) => say(who, label);

/** Where a test hider stands: the middle of a rug or a mat (always clear floor), painted to match or left plain. */
const spot = (region: number, pose: number, perfect: boolean, yaw: number) => {
  const p = PATCHES[region];
  const [x0, x1, z0, z1] = regionBox(GRID_MAP, p);
  const look = perfect ? { ...perfectLook(p), pose } : { paints: [0, 0, 0, 0], patterns: [0, 0, 0, 0], pose };
  return { region, gx: (x0 + x1) >> 1, gz: (z0 + z1) >> 1, ...look, extra: { yaw, ox: 0, oz: 0, mini: false, brush: null } };
};
type Spot = ReturnType<typeof spot>;
const RUG = spot(0, 3, true, 1.2); // living room rug, painted to match
const KITCHEN = spot(4, 1, false, 0.4); // kitchen rug, plain: easy to spot
const HALL = spot(7, 0, true, 2.6); // hall runner, painted to match
const BATH = spot(13, 2, false, 0); // bath mat, plain: easy to spot
const zone = (s: Spot) => ZONE_OF[s.region];
const zoneNamed = (name: string) => ZONE_NAMES.indexOf(name);
const FAR = { gx: 20, gz: 20 }; // the garage floor: nobody hides there
const same = (t: { region: number; gx: number; gz: number; pose: number; paints: number[] } | null | undefined, s: Spot) =>
  !!t && t.region === s.region && t.gx === s.gx && t.gz === s.gz && t.pose === s.pose && String(t.paints) === String(s.paints);
const where = (s: Spot) => `"${PATCHES[s.region].name}" (${ZONE_NAMES[zone(s)]})`;

async function status() {
  console.log(`contract ${CONTRACT} (block ${BLOCK}) | head ${await provider.getBlockNumber()}`);
  for (const p of players) {
    const s = await p.game.load();
    const m = s.mine ? `hiding on "${PATCHES[s.mine.region]?.name}" (${ZONE_NAMES[ZONE_OF[s.mine.region]]}), bounty ${s.mine.bounty}` : "not hiding";
    console.log(`${p.name} ${p.signer.address} ${formatEther(await provider.getBalance(p.signer.address)).slice(0, 9).padEnd(9)} ETH | seeds ${String(s.seeds).padStart(3)} catches ${s.catches} escapes ${s.escapes} | ${m}`);
  }
  const s = await players[0].game.load();
  console.log(`room: ${s.slots.filter(Boolean).length} hiding | ${s.slots.map((x) => (x ? x.label : "-")).join(" ")}`);
}

/** Shares A's Sepolia ETH out evenly, so every test wallet can pay its own gas. */
async function fund() {
  const a = players[0];
  const bal = await provider.getBalance(a.signer.address);
  const share = bal / BigInt(players.length + 1); // one spare share stays with A for the transfer fees
  if (share === 0n) throw new Error(`wallet A (${a.signer.address}) holds no Sepolia ETH yet`);
  say("A", `holds ${formatEther(bal)} ETH: ${formatEther(share)} for each wallet`);
  for (const p of players.slice(1)) {
    const has = await provider.getBalance(p.signer.address);
    if (has >= share / 2n) continue;
    const tx = await a.signer.sendTransaction({ to: p.signer.address, value: share - has });
    await tx.wait();
    say("A", `-> ${p.name} ${formatEther(share - has)} ETH (${tx.hash})`);
  }
}

// ---------------------------------------------------------------- the rounds, resumable
const stateFile = file + ".state.json";
const done = new Set<string>(existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")).done : []);
async function once(name: string, fn: () => Promise<void>) {
  if (done.has(name)) return say("skip", name);
  say("step", name);
  await fn();
  done.add(name);
  writeFileSync(stateFile, JSON.stringify({ done: [...done] }, null, 2));
}

async function hide(p: Player, at: Spot) {
  if (!(await p.game.load()).mine) await p.game.hide(at, step(p.name));
  // reading it back is a private decrypt of the hider's own values
  const ok = same((await p.game.load()).mine, at);
  say(p.name, `hides on ${where(at)}; read back privately: ${ok ? "matches" : "DOES NOT MATCH"}`);
  if (!ok) throw new Error(`${p.name}'s private read does not match what was hidden`);
}

async function look(p: Player, areas: number | number[], expect: Spot[]) {
  const seen = await p.game.look(areas, step(p.name));
  const names = (Array.isArray(areas) ? areas : [areas]).map((z) => ZONE_NAMES[z]).join(" + ");
  const ok = seen.length === expect.length && expect.every((s) => seen.some((t) => same(t, s)));
  say(p.name, `looked into ${names}: saw ${seen.length}${expect.length ? (ok ? ", exactly as painted" : "") : ""}${ok ? "" : " — EXPECTED " + expect.length}`);
  if (!ok) throw new Error(`${p.name}'s view of ${names} is not what hides there: ${JSON.stringify(seen)}`);
}

async function shoot(p: Player, shots: { gx: number; gz: number }[], expectCaught: number) {
  const res = await p.game.seek(shots, step(p.name));
  say(p.name, `fired ${shots.length}: caught ${res.caught.length}${res.caught.length ? " on " + res.caught.map((x) => `"${PATCHES[x.region].name}" (bounty ${x.bounty})`).join(", ") : ""}, rustles ${res.rustles.toString(2)}`);
  if (res.caught.length !== expectCaught) throw new Error(`${p.name} caught ${res.caught.length}, expected ${expectCaught}`);
}

async function scan(p: Player, zones: number[], expect: number[]) {
  const counts = await p.game.scan(zones, step(p.name));
  say(p.name, `scanned ${zones.map((z) => ZONE_NAMES[z]).join(" + ")}: ${counts.join(", ")} hiding`);
  if (String(counts) !== String(expect)) throw new Error(`${p.name}'s scan says ${counts}, expected ${expect}`);
}

async function play() {
  const { A, B, C, D, E, F, G, H, I, J } = P;
  await A.game.checkMap();
  say("all", "the contract holds the website's map");
  await once("everyone joins", async () => {
    await Promise.all(players.map(async (p) => ((await p.game.load()).joined ? null : p.game.join(step(p.name)))));
  });
  const bedroom = zoneNamed("Bedroom");

  await once("round 1: A, B and C hide", async () => {
    await hide(A, RUG);
    await hide(B, KITCHEN);
    await hide(C, HALL);
  });
  await once("round 1: D looks into an empty room", () => look(D, bedroom, []));
  await once("round 1: D looks into the living room and sees A", () => look(D, zone(RUG), [RUG]));
  await once("round 1: D misses once, then hits A", () => shoot(D, [FAR, { gx: RUG.gx, gz: RUG.gz }], 1));

  await once("round 2: E scans the kitchen and the bedroom", () => scan(E, [zone(KITCHEN), bedroom], [1, 0]));
  await once("round 2: E looks into the kitchen and sees B", () => look(E, zone(KITCHEN), [KITCHEN]));
  await once("round 2: E misses with every ball", () => shoot(E, [FAR, { gx: FAR.gx + 6, gz: FAR.gz + 6 }], 0));

  await once("round 3: A hides again, F hides", async () => {
    await hide(A, RUG);
    await hide(F, BATH);
  });
  await once("round 3: G looks into three rooms in one transaction", () => look(G, [zone(BATH), zone(HALL), bedroom], [BATH, HALL]));
  await once("round 3: G hits F", () => shoot(G, [{ gx: BATH.gx, gz: BATH.gz }], 1));

  await once("round 4: H looks into the hallway and sees C", () => look(H, zone(HALL), [HALL]));
  await once("round 4: H misses", () => shoot(H, [FAR], 0));

  await once("B slips away with the bounty", async () => {
    const mine = (await B.game.load()).mine;
    if (mine) {
      const wait = mine.escapeAt * 1000 + 20_000 - Date.now();
      if (wait > 0) {
        say("B", `can leave in ${Math.ceil(wait / 1000)} s`);
        await sleep(wait);
      }
      await B.game.slipAway(step("B"));
    }
    const s = await B.game.load();
    say("B", `slipped away: escapes ${s.escapes}, seeds ${s.seeds}`);
    if (s.mine || s.escapes < 1) throw new Error("B is still hiding or has no escape on record");
  });
  await once("the room is filled again: B and I hide", async () => {
    await hide(B, KITCHEN);
    await hide(I, BATH);
  });
  await once("J scans the living room and the kitchen", () => scan(J, [zone(RUG), zone(KITCHEN)], [1, 1]));
  await status();
  await chain();
}

/** More clear floor for `keep`: [region, pose, painted to match]. Every other one is left plain, so a first-time
 *  seeker has someone easy to spot. */
const MORE: [number, number, boolean][] = [
  [11, 2, false], // bedroom rug
  [2, 1, true], // reading rug
  [15, 4, false], // puzzle mat
  [35, 5, true], // deck boards
  [72, 1, false], // cellar flagstones
  [60, 0, true], // greenhouse gravel
];
const KEEP_SPOTS = [RUG, KITCHEN, HALL, BATH, ...MORE.map(([r, pose, painted], i) => spot(r, pose, painted, i * 0.9))];
const HIDE_STAKE = 40;

/** Tops the room up to `target` hiders with free test wallets. Returns how many it hid. */
async function keep(target: number, dry: boolean) {
  const states = await Promise.all(players.map((p) => p.game.load()));
  const slots = states[0].slots;
  const hiding = slots.filter(Boolean).length;
  const need = Math.min(target - hiding, slots.length - 2 - hiding);
  say("keep", `${hiding} hiding, ${states.filter((x) => x.mine).length} of them test wallets; target ${target}`);
  if (need <= 0) return 0;
  const taken = new Set(states.flatMap((x) => (x.mine ? [zone(KEEP_SPOTS.find((k) => k.region === x.mine!.region) ?? spot(x.mine.region, 0, false, 0))] : [])));
  const free = KEEP_SPOTS.filter((k) => !taken.has(zone(k)));
  const idle: Player[] = [];
  for (const [i, p] of players.entries()) {
    if (states[i].mine || !states[i].joined || states[i].seeds < HIDE_STAKE) continue;
    if ((await provider.getBalance(p.signer.address)) > 0n) idle.push(p);
  }
  let hid = 0;
  for (let i = 0; i < need; i++) {
    const p = idle[i];
    const at = free[i];
    if (!p || !at) {
      say("keep", `nobody left to hide: ${idle.length} free test wallets with seeds and gas, ${free.length} free spots`);
      break;
    }
    if (dry) say("keep", `would hide ${p.name} on ${where(at)}${at.paints.some(Boolean) ? ", painted to match" : ", plain"}`);
    else await hide(p, at);
    hid++;
  }
  return hid;
}

/** What the rounds left on the chain: transactions and events of the contract since it was deployed. */
async function chain() {
  const iface = new Interface(abi as any);
  const head = await provider.getBlockNumber();
  const count: Record<string, number> = {};
  const txs = new Set<string>();
  for (let from = BLOCK; from <= head; from += 5000) {
    for (const l of await provider.getLogs({ address: CONTRACT, fromBlock: from, toBlock: Math.min(from + 4999, head) })) {
      txs.add(l.transactionHash);
      const name = iface.parseLog(l)?.name ?? "?";
      count[name] = (count[name] ?? 0) + 1;
    }
  }
  console.log(`onchain since block ${BLOCK}: ${txs.size} transactions with events | ${Object.entries(count).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`https://sepolia.etherscan.io/address/${CONTRACT}`);
}

try {
  if ((await provider.getNetwork()).chainId !== 11155111n) throw new Error("this script only runs on Sepolia");
  if (cmd === "status") await status();
  else if (cmd === "fund") await fund();
  else if (cmd === "play") await play();
  else if (cmd === "keep") {
    const every = Number(process.env.KEEP_EVERY ?? 0);
    for (;;) {
      await keep(Number(process.env.KEEP ?? 3), !!process.env.KEEP_DRY).catch((e) => {
        if (!every) throw e;
        say("keep", `failed, will try again: ${friendlyError(e) ?? e?.shortMessage ?? e?.message}`);
      });
      if (!every) break;
      await sleep(every * 1000);
    }
  } else if (cmd === "leave") {
    // one test wallet slips away (by name: leave C), for instance to change who hides where
    const p = P[process.argv[4] ?? ""];
    if (!p) throw new Error("leave needs the name of a test wallet, for example: leave C");
    await p.game.slipAway(step(p.name));
    const st = await p.game.load();
    say(p.name, `left the room: escapes ${st.escapes}, seeds ${st.seeds}`);
  } else if (cmd === "chain") await chain();
  else if (cmd === "map") for (const p of PATCHES) console.log(String(p.id).padStart(3), ZONE_NAMES[ZONE_OF[p.id]].padEnd(16), p.name, JSON.stringify(regionBox(GRID_MAP, p)));
  else throw new Error(`unknown command ${cmd}`);
  process.exit(0);
} catch (e: any) {
  console.error("FAILED:", friendlyError(e) ?? e?.shortMessage ?? e?.message ?? e);
  if (process.env.DEBUG) console.error(e);
  process.exit(1);
}
