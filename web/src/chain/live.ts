// Sepolia backend: the deployed Blendlings contract through the player's wallet.
// Pure logic, no browser globals: the browser wiring lives in browser.ts, and contracts/test/LiveGame.ts drives this
// same class against the FHEVM mock to check every call the website makes.
import { Contract, Interface, getBytes, type EventLog, type Log, type Provider, type Signer } from "ethers";
import abi from "./abi.json" with { type: "json" };
import soloAbi from "./solo-abi.json" with { type: "json" };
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

/** Who owns a slot the house hides in (BlendlingsSolo's HOUSE). */
export const HOUSE = "0x000000000000000000000000000000484f555345";
export const isHouse = (a: string) => a.toLowerCase() === HOUSE;
const short = (a: string) => (isHouse(a) ? "The house" : `${a.slice(0, 6)}…${a.slice(-4)}`);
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
  /** Solo: how many Blendlings the house is hiding now. */
  house: number;
  feed: FeedItem[];
  reveals: Reveal[];
  leaders: Leader[];
};

export type Gas = "none" | "low" | "ok";
/** The largest move (a look with every slot taken) uses about this much gas. */
const BIGGEST_MOVE = 6_000_000n;

export type Leader = { name: string; catches: number; escapes: number; earned: number; me: boolean };

export type Step = (label: string) => void;

/** Where the public event history is kept between visits (the browser: localStorage). */
export type Store = { get(key: string): string | null; set(key: string, value: string): void };
/** A second way to the chain's public data: runs a read on a public node, for when the wallet's own node refuses a
 *  log query (rpc.ts in the browser). */
export type Backup = <T>(read: (p: Provider) => Promise<T>) => Promise<T>;

/** One public event, cut down to what the feed and the leaderboard use. */
type Entry = {
  /** Block and log index. */
  b: number;
  i: number;
  n: "Hid" | "Looked" | "Sought" | "Scanned" | "SlippedAway" | "Caught";
  /** The hider (Hid, SlippedAway) or the seeker (the others). */
  who: string;
  bounty?: number;
  // a catch: who was caught, and the handles the contract made public with it
  hider?: string;
  look?: string[];
  skinKey?: string;
  serial?: number;
  hidBlock?: number;
  /** What those handles decrypt to, once read (public after a catch): a later visit asks the relayer nothing. */
  seen?: number[];
  key?: string;
};
/** The history read so far: every event up to block `to` is counted in `tally` ([catches, escapes, seeds earned] by
 *  address), and the newest ones are kept whole for the feed. */
type Book = { v: 1; to: number; tally: Record<string, [number, number, number]>; recent: Entry[] };
/** Events kept whole (the feed shows 60). */
const RECENT = 120;
/** The newest blocks are read again on the next visit, in case the chain reorganises them. */
const UNSETTLED = 5;
/** A node may refuse a long range of blocks; below this many, a refusal is a real failure. */
const SHORTEST_RANGE = 2_000;

function toEntry(name: string, a: any, b: number, i: number): Entry | null {
  switch (name) {
    case "Hid":
      return { b, i, n: name, who: String(a.player) };
    case "Looked":
    case "Sought":
    case "Scanned":
      return { b, i, n: name, who: String(a.seeker) };
    case "SlippedAway":
      return { b, i, n: name, who: String(a.player), bounty: Number(a.bounty) };
    case "Caught":
      return { b, i, n: name, who: String(a.seeker), bounty: Number(a.bounty), hider: String(a.hider), look: Array.from(a.look as string[], String), skinKey: String(a.skinKey), serial: Number(a.serial), hidBlock: Number(a.hidBlock) };
    default:
      return null;
  }
}

function count(tally: Book["tally"], e: Entry) {
  if (e.n !== "SlippedAway" && e.n !== "Caught") return;
  const t = (tally[e.who] ??= [0, 0, 0]);
  t[e.n === "Caught" ? 0 : 1]++;
  t[2] += e.bounty ?? 0;
}

/** The contract's logs in a range of blocks. A node that refuses the range is asked for each half. */
async function logsBetween(p: Provider, address: string, from: number, to: number): Promise<Log[]> {
  if (to < from) return [];
  try {
    return await p.getLogs({ address, fromBlock: from, toBlock: to });
  } catch (e) {
    if (to - from < SHORTEST_RANGE) throw e;
    const mid = Math.floor((from + to) / 2);
    return [...(await logsBetween(p, address, from, mid)), ...(await logsBetween(p, address, mid + 1, to))];
  }
}

export class LiveGame {
  private game: Contract;
  private provider: Provider;
  private fhe: FheAdapter;
  private deployBlock: number;
  private store?: Store;
  private backup?: Backup;
  readonly account: string;
  readonly contract: string;
  /** BlendlingsSolo: the same game, plus a house that hides. */
  readonly solo: boolean;

  constructor(provider: Provider, signer: Signer, account: string, contract: string, fhe: FheAdapter, deployBlock = 0, keep: { store?: Store; backup?: Backup; solo?: boolean } = {}) {
    this.provider = provider;
    this.account = account;
    this.contract = contract;
    this.fhe = fhe;
    this.deployBlock = deployBlock;
    this.store = keep.store;
    this.backup = keep.backup;
    this.solo = !!keep.solo;
    this.game = new Contract(contract, this.solo ? soloAbi : abi, signer);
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
    if (this.solo && (await this.game.SPOT_TABLE().catch(() => null)) === null)
      throw new Error(`${where} is the multiplayer room, not the solo one. Deploy a solo room from the deploy page, or play online.`);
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
      house: (slotsRaw.owners as string[]).filter((o) => isHouse(String(o))).length,
      feed,
      reveals,
      leaders,
    };
  }

  /** Catches already decrypted this session, by the first handle of the caught look. */
  private revealCache = new Map<string, { reveal: Reveal; seen: number[]; key?: string }>();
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

  /** A caught hider as they stood and were painted. The look and the skin key became public with the catch; what
   *  they decrypt to is written back onto the entry, so the history kept in the browser needs no second decryption. */
  private async decodeCaught(e: Entry): Promise<Reveal | null> {
    const look = e.look ?? [];
    const cached = this.revealCache.get(look[0]);
    if (cached) {
      e.seen ??= cached.seen;
      e.key ??= cached.key;
      return cached.reveal;
    }
    try {
      if (!e.seen) {
        const d = lower((await this.fhe.publicDecrypt(look)).clearValues);
        e.seen = look.map((h) => Number(d[h.toLowerCase()]));
      }
      const serial = e.serial ?? 0;
      let extra = this.skins.get(serial);
      if (!this.skins.has(serial)) {
        e.key ??= await this.publicKeyOf(e.skinKey ?? "");
        extra = await this.skin(serial, e.hidBlock ?? 0, () => BigInt(e.key ?? 0));
      }
      const reveal: Reveal = { owner: e.hider ?? "", name: this.name(e.hider ?? ""), ...decodeLook(e.seen), extra, bounty: e.bounty ?? 0 };
      this.revealCache.set(look[0], { reveal, seen: e.seen, key: e.key });
      return reveal;
    } catch {
      return null;
    }
  }

  /** A skin key the contract made public, as a decimal string; undefined while it cannot be read. */
  private async publicKeyOf(handle: string): Promise<string | undefined> {
    try {
      return BigInt(lower((await this.fhe.publicDecrypt([handle])).clearValues)[handle.toLowerCase()] as bigint).toString();
    } catch {
      return undefined;
    }
  }

  private name = (a: string) => (a.toLowerCase() === this.account.toLowerCase() ? "You" : short(a));

  private book: Book | null = null;
  private saved = "";
  private bookKey = () => `blendlings:history:${this.contract.toLowerCase()}`;

  /** The history this browser already holds for this contract, or an empty one from the deploy block. */
  private openBook(): Book {
    try {
      const raw = this.store?.get(this.bookKey());
      const k = raw ? (JSON.parse(raw) as Book) : null;
      if (k && k.v === 1 && Number.isInteger(k.to) && k.to >= this.deployBlock - 1 && Array.isArray(k.recent) && k.tally && typeof k.tally === "object") {
        this.saved = raw!;
        return k;
      }
    } catch {
      /* unreadable: start over from the deploy block */
    }
    return { v: 1, to: this.deployBlock - 1, tally: {}, recent: [] };
  }

  private keepBook(book: Book) {
    const now = JSON.stringify(book);
    if (now === this.saved) return;
    this.saved = now;
    try {
      this.store?.set(this.bookKey(), now);
    } catch {
      /* storage full or switched off: the history is read again next visit */
    }
  }

  /** The contract's logs from the wallet's node; if it refuses, from a public node, up to the block that one has. */
  private async logs(from: number, to: number): Promise<{ logs: Log[]; to: number }> {
    try {
      return { logs: await logsBetween(this.provider, this.contract, from, to), to };
    } catch (e) {
      if (!this.backup) throw e;
      return this.backup(async (p) => {
        const head = Math.min(to, await p.getBlockNumber());
        return { logs: await logsBetween(p, this.contract, from, head), to: head };
      });
    }
  }

  /** Public event feed: only what anyone can see onchain. Read once from the deploy block, then only the blocks
   *  since the last read: the rest is kept (in this object, and in the browser between visits). */
  private async history(): Promise<{ feed: FeedItem[]; reveals: Reveal[]; leaders: Leader[] }> {
    const book = (this.book ??= this.openBook());
    const latest = await this.provider.getBlockNumber();
    let fresh: Entry[] = [];
    if (latest > book.to) {
      const read = await this.logs(book.to + 1, latest);
      for (const l of read.logs) {
        const x = this.game.interface.parseLog({ topics: [...l.topics], data: l.data });
        const e = x && toEntry(x.name, x.args, l.blockNumber, l.index);
        if (e) fresh.push(e);
      }
      const settled = read.to - UNSETTLED;
      if (settled > book.to) {
        for (const e of fresh) {
          if (e.b > settled) continue;
          count(book.tally, e);
          book.recent.push(e);
        }
        book.recent = book.recent.slice(-RECENT);
        book.to = settled;
        fresh = fresh.filter((e) => e.b > settled);
      }
    }
    const entries = [...book.recent, ...fresh];
    const tally: Book["tally"] = {};
    for (const [k, v] of Object.entries(book.tally)) tally[k] = [...v];
    for (const e of fresh) count(tally, e);

    // the newest catches are shown as they were painted: decrypted together, and only once
    const shown = await Promise.all(entries.filter((e) => e.n === "Caught").slice(-8).map((e) => this.decodeCaught(e)));
    const reveals = shown.filter((r): r is Reveal => !!r).reverse();
    this.keepBook(book);

    const feed: FeedItem[] = entries.map((e) => {
      const id = e.b * 10_000 + e.i;
      const who = this.name(e.who);
      if (e.n === "Hid") return { id, kind: "hide", text: `${who} vanished into the room.` };
      if (e.n === "Looked") return { id, kind: "seek", text: `${who} looked into a room.` };
      if (e.n === "Sought") return { id, kind: "seek", text: `${who} fired a round of paint shots.` };
      if (e.n === "Scanned") return { id, kind: "seek", text: `${who} scanned two areas.` };
      if (e.n === "SlippedAway") return { id, kind: "escape", text: `${who} slipped away with ${e.bounty} seeds.` };
      const patch = e.seen ? PATCHES[e.seen[0]] : undefined;
      const where = patch ? ` on the ${patch.name.toLowerCase()}` : "";
      return { id, kind: "catch", text: `${who} splattered ${this.name(e.hider ?? "")}'s Blendling${where} for ${e.bounty} seeds.` };
    });
    const me = this.account.toLowerCase();
    const leaders = Object.entries(tally)
      .map(([a, [catches, escapes, earned]]) => ({ name: this.name(a), catches, escapes, earned, me: a.toLowerCase() === me }))
      .sort((x, y) => y.earned - x.earned)
      .slice(0, 6);
    return { feed: feed.reverse().slice(0, 60), reveals, leaders };
  }

  private async send(p: Promise<any>, step: Step, label = "Waiting for the block…") {
    const tx = await p;
    step(label);
    return tx.wait();
  }

  join = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.join(), step));
  refill = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.refill(), step));
  slipAway = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.slipAway(), step));
  /** Solo: the house hides a Blendling at a spot the contract draws with onchain FHE randomness. Free. */
  houseHide = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.houseHide(), step, "The house is hiding… nobody learns where"));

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
      const e = toEntry("Caught", x.args, l.blockNumber, l.index);
      const r = e && (await this.decodeCaught(e));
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
  HouseFull: "The house already hides three. Find them first.",
};
// the solo contract's errors are Blendlings' own plus HouseFull
const errors = new Interface(soloAbi);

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
