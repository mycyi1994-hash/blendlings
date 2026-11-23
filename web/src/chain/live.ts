// Sepolia backend: the deployed Blendlings contract through the player's wallet.
import { BrowserProvider, Contract, JsonRpcSigner, type EventLog } from "ethers";
import abi from "./abi.json";
import { encrypt8s, publicDecrypt, userDecrypt } from "./fhe.ts";
import type { CaughtInfo, FeedItem, Hider, SeekResult, Shot } from "../game/engine.ts";
import { SHOTS } from "../game/engine.ts";
import { PATCHES } from "../game/room.ts";

export const CONTRACT = (import.meta.env.VITE_CONTRACT_ADDRESS as string | undefined) ?? "";
const DEPLOY_BLOCK = Number(import.meta.env.VITE_DEPLOY_BLOCK ?? 0);
const SEPOLIA = 11155111n;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export type Reveal = CaughtInfo;

export type LiveState = {
  account: string;
  joined: boolean;
  seeds: number;
  catches: number;
  escapes: number;
  best: number;
  mine: (Hider & { radius: number; bounty: number }) | null;
  slots: ({ owner: string; label: string; bounty: number; mine: boolean } | null)[];
  pendingSeeks: number;
  feed: FeedItem[];
  reveals: Reveal[];
};

export type Step = (label: string) => void;

export class LiveGame {
  private provider!: BrowserProvider;
  private signer!: JsonRpcSigner;
  private game!: Contract;
  account = "";
  eth: any;

  static available() {
    return Boolean((window as any).ethereum) && /^0x[0-9a-fA-F]{40}$/.test(CONTRACT);
  }

  async connect() {
    this.eth = (window as any).ethereum;
    if (!this.eth) throw new Error("No browser wallet found. Install MetaMask or Rabby.");
    this.provider = new BrowserProvider(this.eth);
    await this.provider.send("eth_requestAccounts", []);
    if ((await this.provider.getNetwork()).chainId !== SEPOLIA) {
      await this.eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
      this.provider = new BrowserProvider(this.eth);
    }
    this.signer = await this.provider.getSigner();
    this.account = await this.signer.getAddress();
    this.game = new Contract(CONTRACT, abi, this.signer);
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
      const hs = [s.patch, s.cell, s.paint, s.pattern, s.radius] as string[];
      const v = await userDecrypt(this.eth, CONTRACT, this.account, hs);
      const n = (h: string) => Number(v[h.toLowerCase()]);
      mine = { patch: n(hs[0]), cell: n(hs[1]), paint: n(hs[2]), pattern: n(hs[3]), radius: n(hs[4]), bounty: Number(s.bounty) };
    }
    const { feed, reveals } = await this.history();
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
    };
  }

  private revealCache = new Map<string, Reveal>();

  private async decodeCaught(args: any): Promise<Reveal | null> {
    const key = String(args.patch);
    const cached = this.revealCache.get(key);
    if (cached) return cached;
    try {
      const hs = [args.patch, args.cell, args.paint, args.pattern] as string[];
      const d = await publicDecrypt(this.eth, hs);
      const n = (h: string) => Number(d.clearValues[h] ?? d.clearValues[h.toLowerCase() as `0x${string}`]);
      const r: Reveal = {
        owner: args.hider,
        name: this.name(args.hider),
        patch: n(hs[0]),
        cell: n(hs[1]),
        paint: n(hs[2]),
        pattern: n(hs[3]),
        bounty: Number(args.bounty),
      };
      this.revealCache.set(key, r);
      return r;
    } catch {
      return null;
    }
  }

  private name = (a: string) => (a.toLowerCase() === this.account.toLowerCase() ? "You" : short(a));

  /** Public event feed: only what anyone can see onchain. */
  private async history(): Promise<{ feed: FeedItem[]; reveals: Reveal[] }> {
    const latest = await this.provider.getBlockNumber();
    const from = Math.max(DEPLOY_BLOCK, latest - 45_000);
    const logs: EventLog[] = [];
    for (let start = from; start <= latest; start += 9_000) {
      const chunk = (await this.game.queryFilter("*", start, Math.min(latest, start + 8_999))) as EventLog[];
      logs.push(...chunk.filter((l) => "eventName" in l));
    }
    const feed: FeedItem[] = [];
    const reveals: Reveal[] = [];
    let id = 0;
    for (const l of logs) {
      const a = l.args;
      if (l.eventName === "Hid") feed.push({ id: ++id, kind: "hide", text: `${this.name(a.player)} vanished into the room.` });
      if (l.eventName === "Sought") feed.push({ id: ++id, kind: "seek", text: `${this.name(a.seeker)} fired a round of paint shots.` });
      if (l.eventName === "SlippedAway") feed.push({ id: ++id, kind: "escape", text: `${this.name(a.player)} slipped away with ${a.bounty} seeds.` });
      if (l.eventName === "Caught") {
        const r = await this.decodeCaught(a);
        if (r) reveals.push(r);
        const where = r ? ` on the ${PATCHES[r.patch].name.toLowerCase()}` : "";
        feed.push({ id: ++id, kind: "catch", text: `${this.name(a.seeker)} splattered ${this.name(a.hider)}'s Blendling${where} for ${a.bounty} seeds.` });
      }
    }
    return { feed: feed.reverse().slice(0, 60), reveals: reveals.reverse().slice(0, 8) };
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
    step("Encrypting your spot and paint in the browser…");
    const e = await encrypt8s(this.eth, CONTRACT, this.account, [h.patch, h.cell, h.paint, h.pattern]);
    step("Confirm in your wallet…");
    await this.send(this.game.hide(e.handles[0], e.handles[1], e.handles[2], e.handles[3], e.proof), step, "Hiding… the chain only sees ciphertext");
  }

  async seek(shots: Shot[], step: Step): Promise<SeekResult> {
    step("Encrypting your shots…");
    const flat: number[] = [];
    for (let k = 0; k < SHOTS; k++) flat.push(shots[k]?.patch ?? 255, shots[k]?.cell ?? 0);
    const e = await encrypt8s(this.eth, CONTRACT, this.account, flat);
    step("Confirm in your wallet…");
    const receipt = await this.send(this.game.seek(e.handles, e.proof), step, "Checking every hiding spot under encryption…");
    const ev = receipt.logs.map((l: any) => this.game.interface.parseLog(l)).find((x: any) => x?.name === "Sought");
    const id = ev.args.seekId as bigint;
    const sk = await this.game.getSeek(id);
    step("Waiting for the decryption proof…");
    const d = await publicDecrypt(this.eth, [sk.encMask]);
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
    const v = await userDecrypt(this.eth, CONTRACT, this.account, [sk.rustles]);
    return { caught, rustles: Number(v[(sk.rustles as string).toLowerCase()] ?? 0) };
  }

  /** Settles a stuck seek so hiders can leave. */
  async resolvePending(step: Step) {
    const n = Number(await this.game.seekCount());
    for (let i = n - 1; i >= Math.max(0, n - 20); i--) {
      const sk = await this.game.getSeek(i);
      if (sk.resolved) continue;
      step(`Decrypting seek #${i}…`);
      const d = await publicDecrypt(this.eth, [sk.encMask]);
      step("Confirm in your wallet…");
      await this.send(this.game.resolveSeek(i, d.abiEncodedClearValues, d.decryptionProof), step);
    }
  }
}
