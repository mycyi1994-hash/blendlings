// Offline practice garden. Same rules as the contract, with bot hiders and bot seekers,
// so anyone can play a full round in the browser without a wallet.
// Bots only use information a real player would have onchain.
import {
  HIDE_STAKE,
  MAX_SLOTS,
  PEEK_COST,
  POUNCE_COST,
  REFILL_SEEDS,
  START_SEEDS,
  TILES,
  isBlended,
  splitFee,
  terrainAt,
  tileName,
  tilesOf,
  type Terrain,
} from "./rules.ts";

export const ME = "you";

export type Slot = { owner: string; tile: number; skin: number; bounty: number; hiddenAt: number };
export type Player = { name: string; seeds: number; catches: number; escapes: number; best: number; bot: boolean };
export type Note = "miss" | "rustle" | "caught";
export type FeedItem = { id: number; at: number; kind: "hide" | "probe" | "catch" | "escape" | "info"; text: string };
export type Reveal = { tile: number; skin: number; owner: string; at: number };
export type ProbeResult = { caught: { owner: string; tile: number; skin: number; bounty: number }[]; rustle: boolean };

export type World = {
  now: number;
  slots: (Slot | null)[];
  players: Record<string, Player>;
  egg: number | null; // your hatched skin
  notes: Record<number, Note>; // your private seeker notes
  botNotes: Record<string, Record<number, Note>>;
  feed: FeedItem[];
  reveals: Reveal[];
  seq: number;
};

const BOTS = ["Mossy", "Pip", "Fern", "Clover", "Pebble", "Dune", "Petal", "Sprig", "Juniper", "Rook"];

export type Rng = () => number;
export const mulberry32 = (seed: number): Rng => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(rng: Rng, xs: T[]): T => xs[Math.floor(rng() * xs.length)];

export function newWorld(rng: Rng, botHiders = 5): World {
  const w: World = { now: 0, slots: Array(MAX_SLOTS).fill(null), players: {}, egg: null, notes: {}, botNotes: {}, feed: [], reveals: [], seq: 0 };
  w.players[ME] = { name: "You", seeds: START_SEEDS, catches: 0, escapes: 0, best: 0, bot: false };
  for (const b of BOTS) {
    w.players[b] = { name: b, seeds: START_SEEDS, catches: 0, escapes: 0, best: 0, bot: true };
    w.botNotes[b] = {};
  }
  const order = [...BOTS].sort(() => rng() - 0.5);
  for (const b of order.slice(0, botHiders)) botHide(w, rng, b, true);
  log(w, "info", "The garden wakes up. Some Blendlings are already hiding.");
  return w;
}

function log(w: World, kind: FeedItem["kind"], text: string) {
  w.feed = [{ id: ++w.seq, at: w.now, kind, text }, ...w.feed].slice(0, 60);
}

export const mySlot = (w: World) => w.slots.findIndex((s) => s?.owner === ME);
export const activeHiders = (w: World) => w.slots.filter(Boolean).length;
export const canRefill = (w: World) => w.players[ME].seeds < POUNCE_COST;

export function refill(w: World) {
  if (!canRefill(w)) throw new Error("You still have seeds.");
  w.players[ME].seeds += REFILL_SEEDS;
  log(w, "info", `You picked up ${REFILL_SEEDS} fresh seeds.`);
}

export function hatch(w: World, rng: Rng): number {
  if (mySlot(w) !== -1) throw new Error("Your Blendling is already hiding.");
  if (w.egg !== null) throw new Error("You already hatched one.");
  w.egg = Math.floor(rng() * 4);
  return w.egg;
}

function place(w: World, owner: string, tile: number, skin: number) {
  const free = w.slots.findIndex((s) => s === null);
  if (free === -1) throw new Error("The garden is full. Wait for someone to leave or be caught.");
  const p = w.players[owner];
  if (p.seeds < HIDE_STAKE) throw new Error("Not enough seeds to hide.");
  p.seeds -= HIDE_STAKE;
  w.slots[free] = { owner, tile, skin, bounty: HIDE_STAKE, hiddenAt: w.now };
  log(w, "hide", `${p.name} hid a Blendling somewhere.`);
  return free;
}

export function hide(w: World, tile: number) {
  if (w.egg === null) throw new Error("Hatch first.");
  if (tile < 0 || tile >= TILES) tile = 0;
  place(w, ME, tile, w.egg);
  w.egg = null;
}

/** Same logic as Blendlings.probe + resolveProbe. */
export function probe(w: World, seeker: string, tile: number, pounce: boolean): ProbeResult {
  const p = w.players[seeker];
  const cost = pounce ? POUNCE_COST : PEEK_COST;
  if (p.seeds < cost) throw new Error("Not enough seeds.");
  const targets = w.slots.map((s, i) => ({ s, i })).filter((x) => x.s && x.s.owner !== seeker) as { s: Slot; i: number }[];
  if (targets.length === 0) throw new Error("Nobody else is hiding right now.");

  p.seeds -= cost;
  const shares = splitFee(cost, targets.length);
  targets.forEach((x, k) => (x.s.bounty += shares[k]));

  const result: ProbeResult = { caught: [], rustle: false };
  for (const { s, i } of targets) {
    if (s.tile !== tile) continue;
    const blended = isBlended(s.tile, s.skin);
    if (pounce || !blended) {
      result.caught.push({ owner: s.owner, tile: s.tile, skin: s.skin, bounty: s.bounty });
      p.seeds += s.bounty;
      p.catches += 1;
      w.slots[i] = null;
      w.reveals = [{ tile: s.tile, skin: s.skin, owner: s.owner, at: w.now }, ...w.reveals].slice(0, 12);
    } else {
      result.rustle = true;
    }
  }

  const verb = pounce ? "pounced" : "peeked";
  if (result.caught.length) {
    for (const c of result.caught) {
      log(w, "catch", `${p.name} ${verb} and caught ${w.players[c.owner].name}'s Blendling at ${tileName(c.tile)}, worth ${c.bounty} seeds.`);
    }
  } else {
    log(w, "probe", `${p.name} ${verb} somewhere. Every hider earned a little.`);
  }
  return result;
}

export function slipAway(w: World, owner = ME) {
  const i = w.slots.findIndex((s) => s?.owner === owner);
  if (i === -1) throw new Error("Not hiding.");
  const s = w.slots[i]!;
  const p = w.players[owner];
  p.seeds += s.bounty;
  p.escapes += 1;
  p.best = Math.max(p.best, s.bounty);
  w.slots[i] = null;
  log(w, "escape", `${p.name} slipped away with ${s.bounty} seeds. Their spot stays secret forever.`);
  return s.bounty;
}

// ---------------------------------------------------------------- bots

/** Bot hiders mostly camouflage, but sometimes hide exposed to avoid crowded colours. */
function botHide(w: World, rng: Rng, bot: string, quiet = false) {
  const skin = Math.floor(rng() * 4) as Terrain;
  const blend = rng() < 0.75;
  const options = blend ? tilesOf(skin) : [...Array(TILES).keys()].filter((t) => terrainAt(t) !== skin);
  const tile = pick(rng, options);
  place(w, bot, tile, skin);
  if (quiet) w.feed = w.feed.slice(1);
}

function botSeek(w: World, rng: Rng, bot: string) {
  const notes = w.botNotes[bot];
  const rustles = Object.entries(notes).filter(([, n]) => n === "rustle").map(([t]) => Number(t));
  const p = w.players[bot];
  let tile: number;
  let pounce = false;
  if (rustles.length && p.seeds >= POUNCE_COST) {
    tile = rustles[0];
    pounce = true;
  } else {
    const fresh = [...Array(TILES).keys()].filter((t) => !notes[t]);
    tile = pick(rng, fresh.length ? fresh : [...Array(TILES).keys()]);
  }
  const r = probe(w, bot, tile, pounce);
  notes[tile] = r.caught.length ? "caught" : r.rustle ? "rustle" : "miss";
  if (r.caught.length) delete notes[tile];
}

/** One simulated beat of the garden. Returns what happened to your Blendling, if anything. */
export function tick(w: World, rng: Rng): { youWereCaught?: { by: string; bounty: number } } {
  w.now += 1;
  const out: { youWereCaught?: { by: string; bounty: number } } = {};
  const idle = Object.keys(w.botNotes).filter((b) => !w.slots.some((s) => s?.owner === b));
  const myBefore = mySlot(w) !== -1 ? w.slots[mySlot(w)]!.bounty : 0;

  // seekers
  const seekers = Object.keys(w.botNotes).filter((b) => w.players[b].seeds >= PEEK_COST);
  if (seekers.length && rng() < 0.7) {
    const bot = pick(rng, seekers);
    const others = w.slots.filter((s) => s && s.owner !== bot).length;
    if (others > 0) {
      const before = mySlot(w);
      botSeek(w, rng, bot);
      if (before !== -1 && mySlot(w) === -1) out.youWereCaught = { by: w.players[bot].name, bounty: myBefore };
    }
  }
  // hiders arrive
  if (idle.length && activeHiders(w) < MAX_SLOTS - (w.egg !== null || mySlot(w) === -1 ? 2 : 1) && rng() < 0.25) {
    const bot = pick(rng, idle);
    if (w.players[bot].seeds >= HIDE_STAKE) botHide(w, rng, bot);
  }
  // hiders cash out
  for (const s of w.slots) {
    if (s && s.owner !== ME && s.bounty > 70 && rng() < 0.08) {
      slipAway(w, s.owner);
      break;
    }
  }
  // broke bots get a refill
  for (const b of Object.keys(w.botNotes)) if (w.players[b].seeds < PEEK_COST && rng() < 0.1) w.players[b].seeds += REFILL_SEEDS;
  return out;
}
