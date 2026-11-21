// One view model for both backends: the offline practice garden and the Sepolia contract.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as E from "../game/engine.ts";
import { POUNCE_COST, isBlended } from "../game/rules.ts";
import { LiveGame, type Step } from "../chain/live.ts";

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
  egg: number | null;
  mine: { tile: number; skin: number; blended: boolean; bounty: number } | null;
  slots: ({ label: string; bounty: number; mine: boolean } | null)[];
  notes: Record<number, E.Note>;
  reveals: E.Reveal[];
  feed: E.FeedItem[];
  pendingProbes: number;
  canRefill: boolean;
};

export type Actions = {
  connect: () => Promise<void>;
  join: () => Promise<void>;
  refill: () => Promise<void>;
  hatch: () => Promise<void>;
  hide: (tile: number) => Promise<void>;
  probe: (tile: number, pounce: boolean) => Promise<E.ProbeResult>;
  slipAway: () => Promise<void>;
  resolvePending: () => Promise<void>;
  reset: () => void;
};

export type Busy = { label: string } | null;
export type Alert = { kind: "caught-you"; by: string; bounty: number } | null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useGame(mode: Mode) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<Alert>(null);
  const [, force] = useState(0);
  const rerender = () => force((x) => x + 1);

  // ---------------- practice
  const rng = useRef<E.Rng>(E.mulberry32(Date.now() & 0xffffffff));
  const world = useRef<E.World>(E.newWorld(rng.current));

  useEffect(() => {
    if (mode !== "practice") return;
    const t = setInterval(() => {
      if (document.hidden) return;
      const r = E.tick(world.current, rng.current);
      if (r.youWereCaught) setAlert({ kind: "caught-you", ...r.youWereCaught });
      rerender();
    }, 2600);
    return () => clearInterval(t);
  }, [mode]);

  // ---------------- sepolia
  const live = useRef<LiveGame | null>(null);
  const [liveState, setLiveState] = useState<Awaited<ReturnType<LiveGame["load"]>> | null>(null);
  const refresh = useCallback(async () => {
    if (!live.current) return;
    setLiveState(await live.current.load());
  }, []);
  useEffect(() => {
    if (mode !== "sepolia" || !liveState) return;
    const t = setInterval(() => {
      if (!document.hidden) refresh().catch(() => {});
    }, 15000);
    return () => clearInterval(t);
  }, [mode, liveState, refresh]);

  const run = useCallback(async <T,>(label: string, fn: (step: Step) => Promise<T>): Promise<T> => {
    setError(null);
    setBusy({ label });
    try {
      return await fn((l) => setBusy({ label: l }));
    } catch (e: any) {
      const msg = e?.shortMessage ?? e?.reason ?? e?.message ?? String(e);
      setError(msg.length > 220 ? msg.slice(0, 220) + "…" : msg);
      throw e;
    } finally {
      setBusy(null);
    }
  }, []);

  const view: View = (() => {
    if (mode === "practice") {
      const w = world.current;
      const me = w.players[E.ME];
      const i = E.mySlot(w);
      const s = i >= 0 ? w.slots[i]! : null;
      return {
        mode,
        ready: true,
        joined: true,
        seeds: me.seeds,
        catches: me.catches,
        escapes: me.escapes,
        best: me.best,
        egg: w.egg,
        mine: s ? { tile: s.tile, skin: s.skin, blended: isBlended(s.tile, s.skin), bounty: s.bounty } : null,
        slots: w.slots.map((x) => (x ? { label: w.players[x.owner].name, bounty: x.bounty, mine: x.owner === E.ME } : null)),
        notes: w.notes,
        reveals: w.reveals.filter((r) => w.now - r.at < 8),
        feed: w.feed,
        pendingProbes: 0,
        canRefill: E.canRefill(w),
      };
    }
    const l = liveState;
    return {
      mode,
      ready: Boolean(l),
      account: l?.account,
      joined: l?.joined ?? false,
      seeds: l?.seeds ?? 0,
      catches: l?.catches ?? 0,
      escapes: l?.escapes ?? 0,
      best: l?.best ?? 0,
      egg: l?.egg ?? null,
      mine: l?.mine ?? null,
      slots: (l?.slots ?? Array(8).fill(null)).map((x) => (x ? { label: x.label, bounty: x.bounty, mine: x.label === "You" } : null)),
      notes: live.current?.notes() ?? {},
      reveals: l?.reveals ?? [],
      feed: l?.feed ?? [],
      pendingProbes: l?.pendingProbes ?? 0,
      canRefill: (l?.seeds ?? 0) < POUNCE_COST,
    };
  })();

  const actions: Actions = useMemo(() => {
    const w = () => world.current;
    const practice = <T,>(label: string, steps: string[], fn: () => T) =>
      run(label, async (step) => {
        for (const s of steps) {
          step(s);
          await sleep(450);
        }
        const r = fn();
        rerender();
        return r;
      });
    const chain = <T,>(label: string, fn: (g: LiveGame, step: Step) => Promise<T>) =>
      run(label, async (step) => {
        if (!live.current) throw new Error("Connect your wallet first.");
        const r = await fn(live.current, step);
        step("Refreshing the garden…");
        await refresh();
        return r;
      });

    if (mode === "practice")
      return {
        connect: async () => {},
        join: async () => {},
        refill: () => practice("Refill", [], () => E.refill(w())),
        hatch: () => practice("Hatching", ["Drawing a random skin…"], () => void E.hatch(w(), rng.current)),
        hide: (tile) => practice("Hiding", ["Encrypting your spot…", "Hiding…"], () => E.hide(w(), tile)),
        probe: (tile, pounce) =>
          practice("Searching", ["Encrypting the tile…", "Searching under encryption…", "Checking the proof…"], () => {
            const r = E.probe(w(), E.ME, tile, pounce);
            w().notes[tile] = r.caught.length ? "caught" : r.rustle ? "rustle" : "miss";
            return r;
          }),
        slipAway: () => practice("Slipping away", ["Sneaking out…"], () => void E.slipAway(w())),
        resolvePending: async () => {},
        reset: () => {
          world.current = E.newWorld(rng.current);
          rerender();
        },
      };

    return {
      connect: () =>
        run("Connecting", async (step) => {
          const g = new LiveGame();
          step("Connecting your wallet…");
          await g.connect();
          live.current = g;
          step("Reading the garden…");
          setLiveState(await g.load());
        }),
      join: () => chain("Join", (g, s) => g.join(s)),
      refill: () => chain("Refill", (g, s) => g.refill(s)),
      hatch: () => chain("Hatch", (g, s) => g.hatch(s)),
      hide: (tile) => chain("Hide", (g, s) => g.hide(tile, s)),
      probe: (tile, pounce) => chain("Search", (g, s) => g.probe(tile, pounce, s)),
      slipAway: () => chain("Slip away", (g, s) => g.slipAway(s)),
      resolvePending: () => chain("Resolve", (g, s) => g.resolvePending(s)),
      reset: () => {},
    };
  }, [mode, run, refresh]);

  return { view, actions, busy, error, setError, alert, setAlert };
}
