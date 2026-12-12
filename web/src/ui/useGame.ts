// One view model for both backends: the offline practice room and the Sepolia contract.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as E from "../game/engine.ts";
import { GRID_MAP, PATCHES, camoError, catchRadius } from "../game/room.ts";
import { LiveGame, friendlyError, type Gas, type Leader, type LiveState, type Step } from "../chain/live.ts";
import { connectLiveGame } from "../chain/browser.ts";
import { L } from "../i18n.ts";
import { report } from "../report.ts";

export type Mode = "practice" | "sepolia";

export type View = {
  mode: Mode;
  ready: boolean;
  account?: string;
  joined: boolean;
  seeds: number;
  catches: number;
  escapes: number;
  best: number;
  /** escapeAt (Sepolia): unix seconds from when you may slip away. */
  mine: (E.Hider & { radius: number; bounty: number; escapeAt?: number }) | null;
  /** You paid to look and have not fired yet. */
  ticket: boolean;
  /** Sepolia: whether the wallet holds test ETH for gas. Always "ok" in the bot match. */
  gas: Gas;
  slots: ({ label: string; bounty: number; mine: boolean } | null)[];
  feed: E.FeedItem[];
  reveals: E.CaughtInfo[];
  pendingSeeks: number;
  canRefill: boolean;
  othersHiding: number;
  roomFull: boolean;
  leaders: Leader[];
  /** Solo (Sepolia): Blendlings the house hides now; it hides MAX_HOUSE at most. */
  house: number;
};

export type Actions = {
  connect: (eth?: any) => Promise<void>;
  join: () => Promise<void>;
  refill: () => Promise<void>;
  hide: (h: E.Hider) => Promise<void>;
  /** Pay the seek fee to look into one area. Resolves to everyone your looks have shown you so far. */
  look: (area: number | number[]) => Promise<E.Target[]>;
  /** Everyone your earlier looks showed you who is still hiding (costs nothing). */
  known: () => Promise<E.Target[]>;
  seek: (shots: E.Shot[]) => Promise<E.SeekResult>;
  scan: (zones: number[]) => Promise<number[]>;
  slipAway: () => Promise<void>;
  resolvePending: () => Promise<void>;
  /** Solo: ask the house to hide a Blendling (the contract draws the spot with onchain randomness). */
  houseHide: () => Promise<void>;
};

export type Busy = { label: string } | null;
/** What happened to your Blendling while it hides, for you alone: a seeker paid to look (your share), a close call
 *  (a seeker looked into your very room: bot match only, onchain the room is encrypted), or a round of balls that
 *  missed you. */
export type Notice = { id: number; kind: "paid" | "close" | "survived"; seeds: number };
export type Alert = { by: string; bounty: number; hider: E.Hider } | null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** paused: you are seeking, so the practice room holds still (what you see is what the referee will judge). */
export function useGame(mode: Mode, paused = false) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<Alert>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeId = useRef(0);
  const notify = (kind: Notice["kind"], seeds: number) => setNotices((n) => [...n, { id: ++noticeId.current, kind, seeds }].slice(-4));
  const dropNotice = useCallback((id: number) => setNotices((n) => n.filter((x) => x.id !== id)), []);
  const [, force] = useState(0);
  const rerender = () => force((x) => x + 1);

  // ---------------- practice
  const seedParam = typeof location !== "undefined" ? Number(new URLSearchParams(location.search).get("seed")) : 0;
  const rng = useRef<E.Rng>(E.mulberry32(seedParam || (Date.now() & 0xffffffff) >>> 0));
  const world = useRef<E.World>(E.newWorld(rng.current));
  const reveals = useRef<E.CaughtInfo[]>([]);

  const lastMine = useRef(0);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    if (mode !== "practice") return;
    const t = setInterval(() => {
      if (document.hidden || pausedRef.current) return;
      const w = world.current;
      const mine = w.slots.find((s) => s?.owner === E.ME);
      const before = mine?.bounty ?? 0;
      const r = E.tick(w, rng.current);
      if (r.youWereCaught && mine) setAlert({ ...r.youWereCaught, hider: mine });
      const fresh = w.mine.filter((m) => m.id > lastMine.current);
      if (w.mine.length) lastMine.current = w.mine[w.mine.length - 1].id;
      const still = w.slots.find((s) => s?.owner === E.ME);
      if (mine && still) {
        const gain = still.bounty - before;
        if (fresh.some((m) => m.kind === "close")) notify("close", gain);
        else if (gain > 0) notify("paid", gain);
        if (fresh.some((m) => m.kind === "survived")) notify("survived", 0);
      }
      rerender();
    }, 3500);
    return () => clearInterval(t);
  }, [mode]);

  // ---------------- sepolia
  const live = useRef<LiveGame | null>(null);
  /** Rounds of balls fired by others while you hide, not settled yet: once they are and you are still there, you made it. */
  const shotsAtMe = useRef(0);
  const [liveState, setLiveState] = useState<LiveState | null>(null);
  const refresh = useCallback(async () => {
    if (!live.current) return;
    const before = liveState?.mine;
    const next = await live.current.load();
    if (before && !next.mine) {
      shotsAtMe.current = 0;
      const r = next.reveals.find((x) => x.owner.toLowerCase() === next.account.toLowerCase());
      if (r) setAlert({ by: "A seeker", bounty: r.bounty, hider: before });
    }
    if (before && next.mine) {
      // your share of every look and scan (onchain nobody, you included, learns which room was looked into)
      const gain = next.mine.bounty - before.bounty;
      if (gain > 0) notify("paid", gain);
      const seen = Math.max(0, ...(liveState?.feed ?? []).map((f) => f.id));
      shotsAtMe.current += next.feed.filter((f) => f.id > seen && /fired a round of paint shots/.test(f.text) && !f.text.startsWith("You ")).length;
      if (shotsAtMe.current && next.pendingSeeks === 0) {
        shotsAtMe.current = 0;
        notify("survived", 0);
      }
    }
    setLiveState(next);
  }, [liveState]);
  // While you hide, the chain is read every 8 s, also in a background tab, so a catch reaches you quickly;
  // otherwise every 20 s while the tab is in front.
  const hidingLive = !!liveState?.mine;
  useEffect(() => {
    if (mode !== "sepolia" || !liveState) return;
    const t = setInterval(
      () => {
        if (hidingLive || !document.hidden) refresh().catch(() => {});
      },
      hidingLive ? 8000 : 20000,
    );
    return () => clearInterval(t);
  }, [mode, liveState, refresh, hidingLive]);

  // Back from another tab (a faucet, the wallet): read the chain at once, not at the next beat.
  useEffect(() => {
    if (mode !== "sepolia" || !liveState) return;
    const back = () => {
      if (!document.hidden) refresh().catch(() => {});
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [mode, liveState, refresh]);

  const run = useCallback(async <T,>(label: string, fn: (step: Step) => Promise<T>): Promise<T> => {
    setError(null);
    setBusy({ label });
    try {
      return await fn((l) => setBusy({ label: l }));
    } catch (e: any) {
      const friendly = friendlyError(e);
      const msg = friendly ?? e?.shortMessage ?? e?.reason ?? e?.message ?? String(e);
      setError(msg.length > 240 ? msg.slice(0, 240) + "…" : msg);
      report(`${mode}:${label}`, e, friendly); // anonymous, and never a wallet refusal
      throw e;
    } finally {
      setBusy(null);
    }
  }, [mode]);

  let view: View;
  if (mode === "practice") {
    const w = world.current;
    const me = w.players[E.ME];
    const s = w.slots.find((x) => x?.owner === E.ME) ?? null;
    view = {
      mode,
      ready: true,
      joined: true,
      seeds: me.seeds,
      catches: me.catches,
      escapes: me.escapes,
      best: me.best,
      mine: s ? { region: s.region, gx: s.gx, gz: s.gz, paints: s.paints, patterns: s.patterns, pose: s.pose, extra: s.extra, radius: s.radius, bounty: s.bounty } : null,
      ticket: !!me.ticket,
      gas: "ok",
      slots: w.slots.map((x) => (x ? { label: w.players[x.owner].name, bounty: x.bounty, mine: x.owner === E.ME } : null)),
      feed: w.feed,
      reveals: reveals.current,
      pendingSeeks: 0,
      canRefill: E.canRefill(w),
      othersHiding: E.others(w, E.ME),
      roomFull: w.slots.every(Boolean),
      leaders: Object.entries(w.players)
        .map(([k, p]) => ({ name: p.name, catches: p.catches, escapes: p.escapes, earned: p.seeds - E.START_SEEDS, me: k === E.ME }))
        .sort((a, b) => b.catches * 3 + b.escapes - (a.catches * 3 + a.escapes) || b.earned - a.earned)
        .slice(0, 6),
      house: 0,
    };
  } else {
    const l = liveState;
    const slots = l?.slots ?? Array(E.MAX_SLOTS).fill(null);
    view = {
      mode,
      ready: Boolean(l),
      account: l?.account,
      joined: l?.joined ?? false,
      seeds: l?.seeds ?? 0,
      catches: l?.catches ?? 0,
      escapes: l?.escapes ?? 0,
      best: l?.best ?? 0,
      mine: l?.mine ?? null,
      ticket: l?.ticket ?? false,
      gas: l?.gas ?? "ok",
      slots: slots.map((x) => (x ? { label: x.label, bounty: x.bounty, mine: x.mine } : null)),
      feed: l?.feed ?? [],
      reveals: l?.reveals ?? [],
      pendingSeeks: l?.pendingSeeks ?? 0,
      canRefill: (l?.seeds ?? 0) < E.SEEK_COST,
      othersHiding: slots.filter((x) => x && !x.mine).length,
      roomFull: slots.every(Boolean),
      leaders: l?.leaders ?? [],
      house: l?.house ?? 0,
    };
  }

  const actions: Actions = useMemo(() => {
    const w = () => world.current;
    const practice = <T,>(label: string, steps: string[], fn: () => T) =>
      run(label, async (step) => {
        for (const s of steps) {
          step(s);
          await sleep(500);
        }
        const r = fn();
        rerender();
        return r;
      });
    const chain = <T,>(label: string, fn: (g: LiveGame, step: Step) => Promise<T>) =>
      run(label, async (step) => {
        if (!live.current) throw new Error("Connect your wallet first.");
        const r = await fn(live.current, step);
        step("Refreshing the room…");
        setLiveState(await live.current.load());
        return r;
      });

    if (mode === "practice")
      return {
        connect: async () => {},
        join: async () => {},
        refill: () => practice("Refill", [], () => E.refill(w())),
        hide: (h) => practice("Hiding", ["Encrypting your spot, paint and pose…", "Hiding…"], () => void E.hide(w(), E.ME, h)),
        look: (area: number | number[]) =>
          practice("Looking", ["Looking in, for your eyes only…"], () => {
            E.look(w(), E.ME, area);
            return E.targetsOf(w(), E.ME);
          }),
        known: async () => E.targetsOf(w(), E.ME),
        seek: (shots) =>
          practice("Settling", ["Encrypting your shots…", "Checking every hiding spot under encryption…"], () => {
            const r = E.seek(w(), E.ME, shots);
            reveals.current = [...r.caught, ...reveals.current].slice(0, 8);
            return r;
          }),
        scan: (zones) => practice("Scanning", ["Encrypting the areas…", "Counting hiders under encryption…"], () => E.scan(w(), E.ME, zones)),
        slipAway: () => practice("Slipping away", ["Sneaking out…"], () => void E.slipAway(w(), E.ME)),
        resolvePending: async () => {},
        houseHide: async () => {},
      };

    return {
      connect: (eth) =>
        run("Connecting", async (step) => {
          step("Confirm in your wallet…");
          const g = await connectLiveGame(eth);
          step("Checking the contract…");
          await g.checkMap();
          live.current = g;
          step("Reading the room…");
          setLiveState(await g.load());
        }),
      join: () => chain("Join", (g, s) => g.join(s)),
      refill: () => chain("Refill", (g, s) => g.refill(s)),
      hide: (h) => chain("Hide", (g, s) => g.hide(h, s)),
      look: (area: number | number[]) => chain("Look", (g, s) => g.look(area, s)),
      known: async () => (live.current ? live.current.known() : []),
      seek: (shots) => chain("Seek", (g, s) => g.seek(shots, s)),
      scan: (zones) => chain("Scan", (g, s) => g.scan(zones, s)),
      slipAway: () => chain("Slip away", (g, s) => g.slipAway(s)),
      resolvePending: () => chain("Settle", (g, s) => g.resolvePending(s)),
      houseHide: () => chain("The house hides", (g, s) => g.houseHide(s)),
    };
  }, [mode, run]);

  // Practice-only spectator view (?xray): shows where the bots hide. Handy for demos and tests.
  const xray = mode === "practice" && typeof location !== "undefined" && location.search.includes("xray")
    ? world.current.slots.filter((s): s is E.Slot => !!s && s.owner !== E.ME)
    : [];

  // Practice-only test hook: the simulated room (bots' spots are local data in practice mode).
  if (mode === "practice" && typeof window !== "undefined") {
    (window as any).__world = world.current;
    (window as any).__patches = PATCHES;
    (window as any).__grid = GRID_MAP;
  }

  /** Bot match: every Blendling hiding but yours (for the squeaks a seeker hears; the bots' spots are local data). */
  const hiders = useCallback(
    (): E.Target[] =>
      mode === "practice"
        ? world.current.slots.flatMap((s, id) => (s && s.owner !== E.ME ? [{ ...s, id, name: world.current.players[s.owner].name }] : []))
        : [],
    [mode],
  );

  return { view, actions, busy, error, setError, alert, setAlert, xray, notices, dropNotice, hiders };
}

/** Camouflage grade shown after hiding. */
export function grade(radius: number) {
  return radius <= 1 ? { label: L("Perfect", "완벽"), tone: "good" } : radius <= 2 ? { label: L("Good", "좋음"), tone: "ok" } : { label: L("Sloppy", "엉성"), tone: "warn" };
}

export const previewRadius = (h: E.Hider) => catchRadius(camoError(PATCHES[h.region], h));
