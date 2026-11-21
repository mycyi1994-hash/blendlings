// Sepolia backend: talks to the deployed Blendlings contract through the user's wallet.
import { BrowserProvider, Contract, JsonRpcSigner, type EventLog } from "ethers";
import abi from "./abi.json";
import { encrypt8, publicDecrypt, userDecrypt } from "./fhe.ts";
import type { FeedItem, Note, ProbeResult, Reveal } from "../game/engine.ts";
import { tileName } from "../game/rules.ts";

export const CONTRACT = (import.meta.env.VITE_CONTRACT_ADDRESS as string | undefined) ?? "";
const DEPLOY_BLOCK = Number(import.meta.env.VITE_DEPLOY_BLOCK ?? 0);
const SEPOLIA = 11155111n;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export type LiveState = {
  account: string;
  joined: boolean;
  seeds: number;
  catches: number;
  escapes: number;
  best: number;
  hasEgg: boolean;
  egg: number | null;
  mySlot: number;
  mine: { tile: number; skin: number; blended: boolean; bounty: number } | null;
  slots: ({ owner: string; label: string; bounty: number; hiddenAt: number } | null)[];
  pendingProbes: number;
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
    const net = await this.provider.getNetwork();
    if (net.chainId !== SEPOLIA) {
      await this.eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
      this.provider = new BrowserProvider(this.eth);
    }
    this.signer = await this.provider.getSigner();
    this.account = await this.signer.getAddress();
    this.game = new Contract(CONTRACT, abi, this.signer);
  }

  private notesKey = () => `blendlings:notes:${CONTRACT.toLowerCase()}:${this.account.toLowerCase()}`;
  notes(): Record<number, Note> {
    try {
      return JSON.parse(localStorage.getItem(this.notesKey()) ?? "{}");
    } catch {
      return {};
    }
  }
  private setNote(tile: number, n: Note) {
    const all = this.notes();
    all[tile] = n;
    try {
      localStorage.setItem(this.notesKey(), JSON.stringify(all));
    } catch {
      /* ignore */
    }
  }

  async load(): Promise<LiveState> {
    const g = this.game;
    const [p, slotsRaw, pending] = await Promise.all([g.getPlayer(this.account), g.getSlots(), g.pendingProbes()]);
    const slots = (slotsRaw.owners as string[]).map((owner, i) =>
      /^0x0+$/.test(owner)
        ? null
        : {
            owner,
            label: owner.toLowerCase() === this.account.toLowerCase() ? "You" : short(owner),
            bounty: Number(slotsRaw.bounties[i]),
            hiddenAt: Number(slotsRaw.hiddenAt[i]),
          },
    );
    const mySlot = Number(p.slot);
    let egg: number | null = null;
    let mine: LiveState["mine"] = null;
    if (p.hasEgg) {
      const h = (await g.getEggSkin(this.account)) as string;
      const v = await userDecrypt(this.eth, CONTRACT, this.account, [h]);
      egg = Number(v[h.toLowerCase()]);
    }
    if (mySlot >= 0) {
      const s = await g.getSlot(mySlot);
      const hs = [s.tile, s.skin, s.blended] as string[];
      const v = await userDecrypt(this.eth, CONTRACT, this.account, hs);
      mine = {
        tile: Number(v[hs[0].toLowerCase()]),
        skin: Number(v[hs[1].toLowerCase()]),
        blended: Boolean(v[hs[2].toLowerCase()]),
        bounty: Number(s.bounty),
      };
    }
    const { feed, reveals } = await this.history();
    return {
      account: this.account,
      joined: p.joined,
      seeds: Number(p.seeds),
      catches: Number(p.catches),
      escapes: Number(p.escapes),
      best: Number(p.bestEscape),
      hasEgg: p.hasEgg,
      egg,
      mySlot,
      mine,
      slots,
      pendingProbes: Number(pending),
      feed,
      reveals,
    };
  }

  private revealCache: Record<string, Reveal> = {};

  /** Public event feed. Only what anyone can see onchain. */
  private async history(): Promise<{ feed: FeedItem[]; reveals: Reveal[] }> {
    const latest = await this.provider.getBlockNumber();
    const from = Math.max(DEPLOY_BLOCK, latest - 45_000);
    const logs: EventLog[] = [];
    for (let start = from; start <= latest; start += 9_000) {
      const end = Math.min(latest, start + 8_999);
      const chunk = (await this.game.queryFilter("*", start, end)) as EventLog[];
      logs.push(...chunk.filter((l) => "eventName" in l));
    }
    const name = (a: string) => (a.toLowerCase() === this.account.toLowerCase() ? "You" : short(a));
    const feed: FeedItem[] = [];
    const reveals: Reveal[] = [];
    let seq = 0;
    for (const l of logs) {
      const a = l.args;
      const at = l.blockNumber;
      switch (l.eventName) {
        case "Hid":
          feed.push({ id: ++seq, at, kind: "hide", text: `${name(a.player)} hid a Blendling somewhere.` });
          break;
        case "Probed":
          feed.push({ id: ++seq, at, kind: "probe", text: `${name(a.seeker)} ${a.pounce ? "pounced" : "peeked"} somewhere.` });
          break;
        case "Caught": {
          const key = `${a.tile}`;
          let r = this.revealCache[key];
          if (!r) {
            try {
              const d = await publicDecrypt(this.eth, [a.tile, a.skin]);
              r = { tile: Number(d.clearValues[a.tile]), skin: Number(d.clearValues[a.skin]), owner: a.hider, at };
              this.revealCache[key] = r;
            } catch {
              r = { tile: -1, skin: -1, owner: a.hider, at };
            }
          }
          if (r.tile >= 0) reveals.push(r);
          feed.push({
            id: ++seq,
            at,
            kind: "catch",
            text: `${name(a.seeker)} caught ${name(a.hider)}'s Blendling${r.tile >= 0 ? ` at ${tileName(r.tile)}` : ""}, worth ${a.bounty} seeds.`,
          });
          break;
        }
        case "SlippedAway":
          feed.push({ id: ++seq, at, kind: "escape", text: `${name(a.player)} slipped away with ${a.bounty} seeds.` });
          break;
        case "Joined":
          feed.push({ id: ++seq, at, kind: "info", text: `${name(a.player)} entered the garden.` });
          break;
      }
    }
    return { feed: feed.reverse().slice(0, 60), reveals: reveals.reverse().slice(0, 12) };
  }

  private async send(p: Promise<any>, step: Step, label = "Waiting for the block…") {
    const tx = await p;
    step(label);
    return tx.wait();
  }

  join = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.join(), step));
  refill = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.refill(), step));
  hatch = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.hatch(), step, "Drawing an encrypted random skin…"));
  slipAway = (step: Step) => (step("Confirm in your wallet…"), this.send(this.game.slipAway(), step));

  async hide(tile: number, step: Step) {
    step("Encrypting your hiding spot in the browser…");
    const e = await encrypt8(this.eth, CONTRACT, this.account, tile);
    step("Confirm in your wallet…");
    await this.send(this.game.hide(e.handle, e.proof), step, "Hiding… the chain only sees ciphertext");
  }

  async probe(tile: number, pounce: boolean, step: Step): Promise<ProbeResult> {
    step("Encrypting the tile you search…");
    const e = await encrypt8(this.eth, CONTRACT, this.account, tile);
    step("Confirm in your wallet…");
    const receipt = await this.send(this.game.probe(e.handle, e.proof, pounce), step, "Searching under encryption…");
    const ev = receipt.logs.map((l: any) => this.game.interface.parseLog(l)).find((x: any) => x?.name === "Probed");
    const id = ev.args.probeId as bigint;
    const pr = await this.game.getProbe(id);
    step("Waiting for the decryption proof…");
    const d = await publicDecrypt(this.eth, [pr.encMask]);
    step("Settle the result (confirm in wallet)…");
    const r2 = await this.send(this.game.resolveProbe(id, d.abiEncodedClearValues, d.decryptionProof), step, "Verifying the proof onchain…");
    const caughtLogs = r2.logs.map((l: any) => this.game.interface.parseLog(l)).filter((x: any) => x?.name === "Caught");
    const caught: ProbeResult["caught"] = [];
    for (const c of caughtLogs) {
      caught.push({ owner: c.args.hider, tile, skin: -1, bounty: Number(c.args.bounty) });
    }
    let rustle = false;
    if (!pounce && caught.length === 0) {
      step("Reading your private rustle…");
      const v = await userDecrypt(this.eth, CONTRACT, this.account, [pr.rustle]);
      rustle = Boolean(v[(pr.rustle as string).toLowerCase()]);
    }
    this.setNote(tile, caught.length ? "caught" : rustle ? "rustle" : "miss");
    return { caught, rustle };
  }

  /** Settles someone else's stuck probe so hiders can leave. */
  async resolvePending(step: Step) {
    const n = Number(await this.game.probeCount());
    for (let i = n - 1; i >= Math.max(0, n - 20); i--) {
      const pr = await this.game.getProbe(i);
      if (pr.resolved) continue;
      step(`Decrypting probe #${i}…`);
      const d = await publicDecrypt(this.eth, [pr.encMask]);
      step("Confirm in your wallet…");
      await this.send(this.game.resolveProbe(i, d.abiEncodedClearValues, d.decryptionProof), step);
    }
  }
}
