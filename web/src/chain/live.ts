// Sepolia backend: the deployed Blendlings contract through the player's wallet.
// Pure logic, no browser globals: the browser wiring lives in browser.ts, and contracts/test/LiveGame.ts drives this
// same class against the FHEVM mock to check every call the website makes.
import { Contract, Interface, getBytes, type EventLog, type Provider, type Signer } from "ethers";
import abi from "./abi.json" with { type: "json" };
import type { CaughtInfo, FeedItem, Hider, SeekResult, Shot, Target } from "../game/engine.ts";
import { SHOTS } from "../game/engine.ts";
import { GRID_MAP, PATCHES, WORST, camoError, catchRadius, inRegion, packPatterns, regionTable, unpackPatterns, type Extra } from "../game/room.ts";
import { openSkin, sealSkin } from "./skinbox.ts";

/** The encryption and decryption the game needs. Browser: the Zama SDK (fhe.ts). Tests: the FHEVM mock. */
export type FheAdapter = {
  /** Several euint8 under one proof, in order; with `key`, one euint128 after them (the last handle). */
  encrypt8s(contract: string, user: string, values: number[], key?: bigint): Promise<{ handles: string[]; proof: string }>;
  publicDecrypt(handles: string[]): Promise<{ clearValues: Record<string, bigint | boolean | string>; abiEncodedClearValues: string; decryptionProof: string }>;
  userDecrypt(contract: string, user: string, handles: string[]): Promise<Record<string, bigint | boolean | string>>;
};

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** Seconds a hider must stay hidden before slipping away counts (the contract's MIN_HIDE). */
export const MIN_HIDE = 120;
/** What a look shows in place of a hider who is not in the area looked into (the contract's NOT_HERE). */
export const NOT_HERE = 255;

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
  /** Paid to look into the room, not fired yet. */
  ticket: boolean;
  /** Whether this wallet holds Sepolia ETH for gas: none at all, less than the largest move may cost, or enough. */
  gas: Gas;
  slots: ({ owner: string; label: string; bounty: number; mine: boolean } | null)[];
  pendingSeeks: number;
  feed: FeedItem[];
  reveals: Reveal[];
  leaders: Leader[];
};

export type Gas = "none" | "low" | "ok";
/** The largest move (a look with every slot taken) uses about this much gas. */
const BIGGEST_MOVE = 6_000_000n;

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
      throw new Error(`There is no contract at ${where} on Sepolia. Check the link, deploy one from the deploy page, or play the bot match.`);
    const table = await this.game.REGION_TABLE().catch(() => null);
    if (table === null) throw new Error(`${where} is not a Blendlings contract. Check the link, deploy one from the deploy page, or play the bot match.`);
    if (String(table).toLowerCase() !== "0x" + regionTable())
      throw new Error("This contract was built for another version of the map. Deploy a fresh one from the deploy page, or play the bot match.");
    // same map, older rules: a contract from before seekers could look into the room has no hide counter
    // (or from before one look could open several rooms: no MAX_LOOKS)
    if ((await this.game.hides().catch(() => null)) === null || (await this.game.MAX_LOOKS().catch(() => null)) === null)
      throw new Error("This contract is an older version of the game. Deploy a fresh one from the deploy page, or play the bot match.");
  }

  /** Every move is a transaction, so a wallet with no test ETH cannot even join: the lobby says so before a wallet
   *  shows its own error. A node that does not answer counts as enough. */
  private async gas(): Promise<Gas> {
    try {
      const [balance, fee] = await Promise.all([this.provider.getBalance(this.account), this.provider.getFeeData()]);
      if (balance === 0n) return "none";
      return balance < (fee.gasPrice ?? fee.maxFeePerGas ?? 0n) * BIGGEST_MOVE ? "low" : "ok";
    } catch {
      return "ok";
    }
  }

  async load(): Promise<LiveState> {
    const g = this.game;
    const [p, slotsRaw, pending, gas] = await Promise.all([g.getPlayer(this.account), g.getSlots(), g.pendingSeeks(), this.gas()]);
    const me = this.account.toLowerCase();
    const slots = (slotsRaw.owners as string[]).map((owner, i) =>
      /^0x0+$/.test(owner)
        ? null
        : { owner, label: owner.toLowerCase() === me ? "You" : short(owner), bounty: Number(slotsRaw.bounties[i]), mine: owner.toLowerCase() === me },
    );
    const slot = Number(p.slot);
    let mine: LiveState["mine"] = null;
    if (slot >= 0) {
      const [s, sk] = await Promise.all([g.getSlot(slot), g.getSkin(slot)]);
      const hs = [...s.look, s.radius] as string[];
      const known = this.skins.has(Number(sk.serial));
      const v = lower(await this.fhe.userDecrypt(this.contract, this.account, known ? hs : [...hs, sk.skinKey]));
      const n = hs.map((h) => Number(v[h.toLowerCase()]));
      const extra = await this.skin(Number(sk.serial), Number(sk.hidBlock), () => BigInt(v[(sk.skinKey as string).toLowerCase()] ?? 0));
      mine = { ...decodeLook(n), extra, radius: n[9], bounty: Number(s.bounty), escapeAt: Number(s.hiddenAt) + MIN_HIDE };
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
      ticket: p.ticket,
      gas,
      slots,
      pendingSeeks: Number(pending),
      feed,
      reveals,
      leaders,
    };
  }

  private revealCache = new Map<string, Reveal>();
  /** Skins already opened, by the hide's serial (a hide never changes once made). */
  private skins = new Map<number, Extra>();

  /** A hider's extras: the sealed bytes from their Hid event, opened with the key the contract lets us decrypt.
   *  Undefined when there is none or it does not open (they then stand plainly on their grid step). */
  private async skin(serial: number, hidBlock: number, key: () => bigint): Promise<Extra | undefined> {
    if (this.skins.has(serial)) return this.skins.get(serial);
    let extra: Extra | undefined;
    try {
      const logs = (await this.game.queryFilter(this.game.filters.Hid(), hidBlock, hidBlock)) as EventLog[];
      const ev = logs.find((l) => Number(l.args?.serial) === serial);
      if (!ev) return undefined; // the node has not caught up: ask again next time
      extra = (await openSkin(key(), getBytes(ev.args.skin))) ?? undefined;
    } catch {
      return undefined;
    }
    if (extra) this.skins.set(serial, extra);
    return extra;
  }

  private async decodeCaught(args: any): Promise<Reveal | null> {
    const hs = [...args.look] as string[];
    const key = String(hs[0]);
    const cached = this.revealCache.get(key);
    if (cached) return cached;
    try {
      const d = lower((await this.fhe.publicDecrypt(hs)).clearValues);
      // the skin key became public with the catch: anyone can now see them as they were painted
      const serial = Number(args.serial);
      const extra = this.skins.has(serial) ? this.skins.get(serial) : await this.skin(serial, Number(args.hidBlock), await this.publicKeyOf(args.skinKey));
      const r: Reveal = { owner: args.hider, name: this.name(args.hider), ...decodeLook(hs.map((h) => Number(d[h.toLowerCase()]))), extra, bounty: Number(args.bounty) };
      this.revealCache.set(key, r);
      return r;
    } catch {
      return null;
    }
  }

  private async publicKeyOf(handle: string): Promise<() => bigint> {
    try {
      const k = lower((await this.fhe.publicDecrypt([handle])).clearValues)[handle.toLowerCase()];
      return () => BigInt(k as bigint);
    } catch {
      return () => 0n;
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
      if (l.eventName === "Looked") feed.push({ id: ++id, kind: "seek", text: `${this.name(a.seeker)} looked into a room.` });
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
    const { key, blob } = await sealSkin(h.extra);
    const e = await this.fhe.encrypt8s(this.contract, this.account, encodeLook(h), key);
    step("Confirm in your wallet…");
    const receipt = await this.send(this.game.hide(e.handles.slice(0, 9), e.handles[9], blob, e.proof), step, "Hiding… the chain only sees ciphertext");
    const ev = receipt.logs.map((l: any) => this.game.interface.parseLog(l)).find((x: any) => x?.name === "Hid");
    if (ev && h.extra) this.skins.set(Number(ev.args.serial), h.extra);
  }

  /** Who this player's looks have shown them, by slot: the hide it was (serial) and what was decrypted. Kept for the
   *  browser session; the contract keeps the views themselves. */
  private seen = new Map<number, { serial: number; target: Target }>();

  /** The other occupied slots, with the serial of the hide in each. */
  private async others() {
    const raw = await this.game.getSlots();
    const me = this.account.toLowerCase();
    // plain arrays: an ethers Result is not safe to flatMap
    const owners = Array.from(raw.owners as string[], String);
    const bounties = Array.from(raw.bounties as bigint[], Number);
    const ids = owners.map((_, i) => i).filter((i) => !/^0x0+$/.test(owners[i]) && owners[i].toLowerCase() !== me);
    return Promise.all(ids.map(async (i) => ({ i, owner: owners[i], bounty: bounties[i], skin: await this.game.getSkin(i) })));
  }

  private stillThere(now: { i: number; bounty: number; skin: any }[]): Target[] {
    const out: Target[] = [];
    for (const x of now) {
      const s = this.seen.get(x.i);
      if (s && s.serial === Number(x.skin.serial)) out.push({ ...s.target, bounty: x.bounty });
    }
    for (const i of [...this.seen.keys()]) if (!out.some((t) => t.id === i)) this.seen.delete(i);
    return out;
  }

  /** Everyone earlier looks showed this player who is still hiding. No transaction, no fee. */
  async known(): Promise<Target[]> {
    return this.seen.size ? this.stillThere(await this.others()) : [];
  }

  /** Pays the seek fee to look into one area. The area goes to the contract encrypted: it fills in, on ciphertext,
   *  only the hiders who stand there, in a copy of the room that this player alone can decrypt. Resolves to everyone
   *  the player's looks have shown so far. The catch box follows from the paint, by the public rules. */
  async look(area: number | number[], step: Step): Promise<Target[]> {
    const areas = [...new Set(typeof area === "number" ? [area] : area)];
    step(areas.length > 1 ? "Encrypting which areas you look into…" : "Encrypting which area you look into…");
    const e = await this.fhe.encrypt8s(this.contract, this.account, areas);
    step("Confirm in your wallet…");
    await this.send(this.game.lookIn(e.handles, e.proof), step, "Looking in… the chain does not learn where");
    const now = await this.others();
    const views = await Promise.all(now.map(async (x) => ({ ...x, serial: Number(x.skin.serial), view: await this.game.getView(this.account, x.i) })));
    // a view of someone who has left the slot since is stale; someone already decrypted needs no second pass
    const fresh = views.filter((x) => Number(x.view.serial) === x.serial && this.seen.get(x.i)?.serial !== x.serial);
    if (fresh.length) {
      step("Decrypting who hides here, for your eyes only…");
      const v = lower(await this.fhe.userDecrypt(this.contract, this.account, fresh.flatMap((x) => [...(x.view.look as string[]), x.view.skinKey as string])));
      for (const x of fresh) {
        const n = (x.view.look as string[]).map((k) => Number(v[k.toLowerCase()]));
        if (n.some((b) => !Number.isFinite(b)) || n[0] === NOT_HERE) continue; // not in an area this player looked into
        const h = decodeLook(n);
        const extra = await this.skin(x.serial, Number(x.skin.hidBlock), () => BigInt(v[(x.view.skinKey as string).toLowerCase()] ?? 0));
        const patch = PATCHES[h.region];
        const inside = !!patch && inRegion(GRID_MAP, patch, h.gx, h.gz);
        const radius = catchRadius(inside ? camoError(patch, h) : WORST);
        this.seen.set(x.i, { serial: x.serial, target: { ...h, extra, id: x.i, owner: x.owner, name: this.name(x.owner), bounty: x.bounty, radius, inside } });
      }
    }
    return this.stillThere(now);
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
  NoTicket: "Look into a room first: a look is what buys your five balls.",
  BadLooks: "A look opens one to three areas at a time.",
  SkinTooBig: "That is more brush paint than a hide can carry. Wipe some and try again.",
  SeeksPending: "A seek on your Blendling is still being checked. Try again in a minute.",
  UnknownSeek: "That seek does not exist.",
  AlreadyResolved: "That seek is already settled.",
  SeekNotStale: "That seek is still being checked.",
  BadShots: "Those shots are not valid.",
  BadLook: "That paint job is not valid.",
  TooSoon: "Stay hidden a little longer before slipping away.",
};
const errors = new Interface(abi);

/** Turns a contract revert, a wallet refusal or an SDK failure into a sentence a player can act on, or null when it
 *  is something else. */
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
  // The Zama SDK's own failures, in words a player can act on.
  if (e?.code === "SIGNING_REJECTED") return "You declined the signature in your wallet. It is asked once, so this site can decrypt your own values.";
  if (e?.code === "ACTION_REJECTED" || /user (rejected|denied)/i.test(String(e?.message))) return "You cancelled the transaction in your wallet.";
  if (/^RELAYER_/.test(String(e?.code)) || /^(Relayer|EncryptionFailed)/.test(String(e?.name))) return "The Zama relayer did not answer. Check your connection and try again.";
  if (e?.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test([e?.message, e?.error?.message, e?.info?.error?.message].join(" ")))
    return "This wallet has no Sepolia ETH to pay for gas. Get some from a faucet (it is free), then try again.";
  if (e?.name === "NotEntitledError") return "The chain has not let this wallet read that value yet. Try again in a moment.";
  return null;
}
