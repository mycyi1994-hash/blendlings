// Sepolia backend: the deployed Blendlings contract through the player's wallet.
// Pure logic, no browser globals: the browser wiring lives in browser.ts, and contracts/test/LiveGame.ts drives this
// same class against the FHEVM mock to check every call the website makes.
import { Contract, Interface, type EventLog, type Provider, type Signer } from "ethers";
import abi from "./abi.json" with { type: "json" };
import type { CaughtInfo, FeedItem, Hider, SeekResult, Shot } from "../game/engine.ts";
import { SHOTS } from "../game/engine.ts";
import { PATCHES, packPatterns, regionTable, unpackPatterns } from "../game/room.ts";

/** The encryption and decryption the game needs. Browser: relayer SDK. Tests: the FHEVM mock. */
export type FheAdapter = {
  encrypt8s(contract: string, user: string, values: number[]): Promise<{ handles: string[]; proof: string }>;
  publicDecrypt(handles: string[]): Promise<{ clearValues: Record<string, bigint | boolean | string>; abiEncodedClearValues: string; decryptionProof: string }>;
  userDecrypt(contract: string, user: string, handles: string[]): Promise<Record<string, bigint | boolean | string>>;
};

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** Seconds a hider must stay hidden before slipping away counts (the contract's MIN_HIDE). */
export const MIN_HIDE = 120;

export type Reveal = CaughtInfo;

export type LiveState = {
  account: string;
  joined: boolean;
  seeds: number;
  catches: number;
  escapes: number;
  best: number;
  /** escapeAt: unix seconds from when slipping away counts as an escape (the contract's MIN_HIDE). */
  mine: (Hider & { radius: number; bounty: number; escapeAt: number }) | null;
  slots: ({ owner: string; label: string; bounty: number; mine: boolean } | null)[];
  pendingSeeks: number;
  feed: FeedItem[];
  reveals: Reveal[];
  leaders: Leader[];
};

export type Leader = { name: string; catches: number; escapes: number; earned: number; me: boolean };

export type Step = (label: string) => void;

export class LiveGame {
  private game: Contract;
  private provider: Provider;
  private fhe: FheAdapter;
  private deployBlock: number;
  readonly account: string;
  readonly contract: string;

  constructor(provider: Provider, signer: Signer, account: string, contract: string, fhe: FheAdapter, deployBlock = 0) {
    this.provider = provider;
    this.account = account;
    this.contract = contract;
    this.fhe = fhe;
    this.deployBlock = deployBlock;
    this.game = new Contract(contract, abi, signer);
  }

  /** The contract must hold the same map as this website (an older deployment has another one, or none). */
  async checkMap() {
    const at = await this.game.getAddress();
    const where = `${at.slice(0, 6)}…${at.slice(-4)}`;
    if ((await this.provider.getCode(at)) === "0x")
      throw new Error(`There is no contract at ${where} on Sepolia. Check the link, deploy one from the deploy page, or play Practice.`);
    const table = await this.game.REGION_TABLE().catch(() => null);
    if (table === null) throw new Error(`${where} is not a Blendlings contract. Check the link, deploy one from the deploy page, or play Practice.`);
    if (String(table).toLowerCase() !== "0x" + regionTable())
      throw new Error("This contract was built for another version of the map. Deploy a fresh one from the deploy page, or play Practice.");
  }

  async load(): Promise<LiveState> {
    const g = this.game;
    const [p, slotsRaw, pending] = await Promise.all([g.getPlayer(this.account), g.getSlots(), g.pendingSeeks()]);
    const me = this.account.toLowerCase();
    const slots = (slotsRaw.owners as string[]).map((owner, i) =>
      /^0x0+$/.test(owner)
        ? null
        : { owner, label: owner.toLowerCase() === me ? "You" : short(owner), bounty: Number(slotsRaw.bounties[i]), mine: owner.toLowerCase() === me },
    );
    const slot = Number(p.slot);
    let mine: LiveState["mine"] = null;
    if (slot >= 0) {
      const s = await g.getSlot(slot);
      const hs = [...s.look, s.radius] as string[];
      const v = lower(await this.fhe.userDecrypt(this.contract, this.account, hs));
      const n = hs.map((h) => Number(v[h.toLowerCase()]));
      mine = { ...decodeLook(n), radius: n[9], bounty: Number(s.bounty), escapeAt: Number(s.hiddenAt) + MIN_HIDE };
    }
    const { feed, reveals, leaders } = await this.history();
    return {
      account: this.account,
      joined: p.joined,
      seeds: Number(p.seeds),
      catches: Number(p.catches),
      escapes: Number(p.escapes),
      best: Number(p.bestEscape),
      mine,
      slots,
      pendingSeeks: Number(pending),
      feed,
      reveals,
      leaders,
    };
  }

  private revealCache = new Map<string, Reveal>();

  private async decodeCaught(args: any): Promise<Reveal | null> {
    const hs = [...args.look] as string[];
    const key = String(hs[0]);
    const cached = this.revealCache.get(key);
    if (cached) return cached;
    try {
      const d = lower((await this.fhe.publicDecrypt(hs)).clearValues);
      const r: Reveal = { owner: args.hider, name: this.name(args.hider), ...decodeLook(hs.map((h) => Number(d[h.toLowerCase()]))), bounty: Number(args.bounty) };
      this.revealCache.set(key, r);
      return r;
    } catch {
      return null;
    }
  }

  private name = (a: string) => (a.toLowerCase() === this.account.toLowerCase() ? "You" : short(a));

  /** Public event feed: only what anyone can see onchain. */
  private async history(): Promise<{ feed: FeedItem[]; reveals: Reveal[]; leaders: Leader[] }> {
    const latest = await this.provider.getBlockNumber();
    const from = Math.max(this.deployBlock, latest - 45_000);
    const logs: EventLog[] = [];
    for (let start = from; start <= latest; start += 9_000) {
      const chunk = (await this.game.queryFilter("*", start, Math.min(latest, start + 8_999))) as EventLog[];
      logs.push(...chunk.filter((l) => "eventName" in l));
    }
    const feed: FeedItem[] = [];
    const reveals: Reveal[] = [];
    const tally = new Map<string, Leader>();
    const t = (a: string) => {
      const k = a.toLowerCase();
      if (!tally.has(k)) tally.set(k, { name: this.name(a), catches: 0, escapes: 0, earned: 0, me: k === this.account.toLowerCase() });
      return tally.get(k)!;
    };
    let id = 0;
    for (const l of logs) {
      const a = l.args;
      if (l.eventName === "Hid") feed.push({ id: ++id, kind: "hide", text: `${this.name(a.player)} vanished into the room.` });
      if (l.eventName === "Sought") feed.push({ id: ++id, kind: "seek", text: `${this.name(a.seeker)} fired a round of paint shots.` });
      if (l.eventName === "Scanned") feed.push({ id: ++id, kind: "seek", text: `${this.name(a.seeker)} scanned two areas.` });
      if (l.eventName === "SlippedAway") {
        t(a.player).escapes++;
        t(a.player).earned += Number(a.bounty);
      }
      if (l.eventName === "Caught") {
        t(a.seeker).catches++;
        t(a.seeker).earned += Number(a.bounty);
      }
      if (l.eventName === "SlippedAway") feed.push({ id: ++id, kind: "escape", text: `${this.name(a.player)} slipped away with ${a.bounty} seeds.` });
      if (l.eventName === "Caught") {
        const r = await this.decodeCaught(a);
        if (r) reveals.push(r);
        const where = r && PATCHES[r.region] ? ` on the ${PATCHES[r.region].name.toLowerCase()}` : "";
        feed.push({ id: ++id, kind: "catch", text: `${this.name(a.seeker)} splattered ${this.name(a.hider)}'s Blendling${where} for ${a.bounty} seeds.` });
      }
    }
    const leaders = [...tally.values()].sort((x, y) => y.earned - x.earned).slice(0, 6);
    return { feed: feed.reverse().slice(0, 60), reveals: reveals.reverse().slice(0, 8), leaders };
  }

  private async send(p: Promise<any>, step: Step, label = "Waiting for the block…") {
    const tx = await p;
    step(label);
    return tx.wait();
  }

  join = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.join(), step));
  refill = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.refill(), step));
  slipAway = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.slipAway(), step));

  async hide(h: Hider, step: Step) {
    step("Encrypting where you stand, your paint and pose in the browser…");
    const e = await this.fhe.encrypt8s(this.contract, this.account, encodeLook(h));
    step("Confirm in your wallet…");
    await this.send(this.game.hide(e.handles, e.proof), step, "Hiding… the chain only sees ciphertext");
  }

  async seek(shots: Shot[], step: Step): Promise<SeekResult> {
    step("Encrypting your paint balls…");
    const flat: number[] = [];
    for (let k = 0; k < SHOTS; k++) flat.push(shots[k]?.gx ?? 255, shots[k]?.gz ?? 255);
    const e = await this.fhe.encrypt8s(this.contract, this.account, flat);
    step("Confirm in your wallet…");
    const receipt = await this.send(this.game.seek(e.handles, e.proof), step, "Checking every hider under encryption…");
    const ev = receipt.logs.map((l: any) => this.game.interface.parseLog(l)).find((x: any) => x?.name === "Sought");
    const id = ev.args.seekId as bigint;
    const sk = await this.game.getSeek(id);
    step("Waiting for the decryption proof…");
    const d = await this.fhe.publicDecrypt([sk.encMask]);
    step("Settle the result (confirm in wallet)…");
    const r2 = await this.send(this.game.resolveSeek(id, d.abiEncodedClearValues, d.decryptionProof), step, "Verifying the proof onchain…");
    const caught: CaughtInfo[] = [];
    for (const l of r2.logs) {
      const x = this.game.interface.parseLog(l);
      if (x?.name !== "Caught") continue;
      step("Revealing what you caught…");
      const r = await this.decodeCaught(x.args);
      if (r) caught.push(r);
    }
    step("Reading your private rustles…");
    const v = lower(await this.fhe.userDecrypt(this.contract, this.account, [sk.rustles]));
    return { caught, rustles: Number(v[(sk.rustles as string).toLowerCase()] ?? 0) };
  }

  /** Scans one or two zones; the counts are decrypted for this player only. */
  async scan(zones: number[], step: Step): Promise<number[]> {
    step("Encrypting the areas you scan…");
    const e = await this.fhe.encrypt8s(this.contract, this.account, [zones[0] ?? 255, zones[1] ?? 255]);
    step("Confirm in your wallet…");
    const receipt = await this.send(this.game.scan(e.handles[0], e.handles[1], e.proof), step, "Counting hiders under encryption…");
    const ev = receipt.logs.map((l: any) => this.game.interface.parseLog(l)).find((x: any) => x?.name === "Scanned");
    const sc = await this.game.getScan(ev.args.scanId);
    step("Reading your private result…");
    const v = lower(await this.fhe.userDecrypt(this.contract, this.account, [sc.countA, sc.countB]));
    const counts = [Number(v[(sc.countA as string).toLowerCase()] ?? 0), Number(v[(sc.countB as string).toLowerCase()] ?? 0)];
    return counts.slice(0, zones.length);
  }

  /** Settles a stuck seek so hiders can leave. */
  async resolvePending(step: Step) {
    const n = Number(await this.game.seekCount());
    for (let i = n - 1; i >= Math.max(0, n - 20); i--) {
      const sk = await this.game.getSeek(i);
      if (sk.resolved) continue;
      step(`Decrypting seek #${i}…`);
      const d = await this.fhe.publicDecrypt([sk.encMask]);
      step("Confirm in your wallet…");
      await this.send(this.game.resolveSeek(i, d.abiEncodedClearValues, d.decryptionProof), step);
    }
  }
}

/** hide() inputs: region, x, z (grid steps), paints of head, torso, arms, legs, packed patterns, pose. */
export const encodeLook = (h: Hider) => [h.region, h.gx, h.gz, ...h.paints.slice(0, 4), packPatterns(h.patterns), h.pose];
export const decodeLook = (n: number[]): Hider => ({ region: n[0], gx: n[1], gz: n[2], paints: n.slice(3, 7), patterns: unpackPatterns(n[7]), pose: n[8] });

function lower<T>(r: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(r)) out[k.toLowerCase()] = v;
  return out;
}

const FRIENDLY: Record<string, string> = {
  AlreadyJoined: "You have already joined.",
  NotJoined: "Join the game first.",
  NotEnoughSeeds: "Not enough seeds for that.",
  RefillNotReady: "Your daily seeds are not ready yet.",
  AlreadyHiding: "You already have a Blendling hiding.",
  RoomFull: "The house is full right now. Try again in a little while.",
  NotHiding: "You have no Blendling hiding.",
  NothingToSeek: "Nobody else is hiding right now.",
  SeeksPending: "A seek on your Blendling is still being checked. Try again in a minute.",
  UnknownSeek: "That seek does not exist.",
  AlreadyResolved: "That seek is already settled.",
  SeekNotStale: "That seek is still being checked.",
  BadShots: "Those shots are not valid.",
  BadLook: "That paint job is not valid.",
  TooSoon: "Stay hidden a little longer before slipping away.",
};
const errors = new Interface(abi);

/** Turns a contract revert into a sentence a player can act on, or null when it is something else. */
export function friendlyError(e: any): string | null {
  for (let x = e, i = 0; x && i < 5; x = x.error ?? x.info?.error ?? x.cause, i++) {
    if (x.revert?.name && FRIENDLY[x.revert.name]) return FRIENDLY[x.revert.name];
    const data = typeof x.data === "string" ? x.data : typeof x.data?.data === "string" ? x.data.data : null;
    if (data && data.length >= 10) {
      try {
        const name = errors.parseError(data)?.name;
        if (name && FRIENDLY[name]) return FRIENDLY[name];
      } catch {}
    }
  }
  if (e?.code === "ACTION_REJECTED" || /user (rejected|denied)/i.test(String(e?.message))) return "You cancelled the transaction in your wallet.";
  return null;
}
