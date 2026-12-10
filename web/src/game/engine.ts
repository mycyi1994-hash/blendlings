// Offline practice room. Same rules and numbers as contracts/Blendlings.sol, with bot hiders and
// bot seekers, so anyone can play a full round in the browser without a wallet.
// Bots only act on information a real player would have onchain.
import { HOME } from "./home.ts";
import { GRID_MAP, LEVEL, PARTS, PATCHES, POSES, SCAN_ZONES, WORST, ZONE_NAMES, ZONE_OF, camoError, catchRadius, inRegion, isCaught, partTarget, regionBox, tileOf, type HidePos, type Look, type ShotPos } from "./room.ts";

export const ME = "you";
export const MAX_SLOTS = 6;
export const SHOTS = 5;
export const START_SEEDS = 300;
export const REFILL_SEEDS = 150;
export const HIDE_STAKE = 40;
export const SEEK_COST = 25;
export const SCAN_COST = 10;
export const HIDE_SECONDS = 120;
export const SEEK_SECONDS = 120;

/** Where a Blendling hides (region and grid step) plus the look: four part paints, four part patterns and a
 *  (cosmetic) pose. */
export type Hider = HidePos & Look;
/** inside: the position lies in the region it claims (otherwise any ball catches it, like onchain). */
export type Slot = Hider & { owner: string; radius: number; inside: boolean; bounty: number; hiddenAt: number };
export type Player = { name: string; seeds: number; catches: number; escapes: number; best: number; bot: boolean };
export type Shot = ShotPos;
export type CaughtInfo = Hider & { owner: string; name: string; bounty: number };
export type SeekResult = { caught: CaughtInfo[]; rustles: number };
export type FeedItem = { id: number; kind: "hide" | "seek" | "catch" | "escape" | "info"; text: string };

export type World = {
  now: number;
  slots: (Slot | null)[];
  players: Record<string, Player>;
  feed: FeedItem[];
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

export function newWorld(rng: Rng, botHiders = 4): World {
  const w: World = { now: 0, slots: Array(MAX_SLOTS).fill(null), players: {}, feed: [], seq: 0 };
  w.players[ME] = { name: "You", seeds: START_SEEDS, catches: 0, escapes: 0, best: 0, bot: false };
  for (const b of BOTS) w.players[b] = { name: b, seeds: START_SEEDS, catches: 0, escapes: 0, best: 0, bot: true };
  const order = [...BOTS].sort(() => rng() - 0.5);
  for (const b of order.slice(0, botHiders)) botHide(w, rng, b);
  w.feed = [];
  log(w, "info", `${LEVEL.title} opens. ${botHiders} Blendlings are already hiding somewhere.`);
  return w;
}

function log(w: World, kind: FeedItem["kind"], text: string) {
  w.feed = [{ id: ++w.seq, kind, text }, ...w.feed].slice(0, 60);
}

export const mySlot = (w: World) => w.slots.findIndex((s) => s?.owner === ME);
export const others = (w: World, who: string) => w.slots.filter((s) => s && s.owner !== who).length;
export const canRefill = (w: World) => w.players[ME].seeds < SEEK_COST;

export function refill(w: World) {
  if (!canRefill(w)) throw new Error("You still have seeds.");
  w.players[ME].seeds += REFILL_SEEDS;
  log(w, "info", `You picked up ${REFILL_SEEDS} fresh seeds.`);
}

export function hide(w: World, owner: string, h: Hider) {
  if (w.slots.some((s) => s?.owner === owner)) throw new Error("Already hiding.");
  const free = w.slots.findIndex((s) => s === null);
  if (free === -1) throw new Error("The room is full. Wait for someone to leave or be caught.");
  const p = w.players[owner];
  if (p.seeds < HIDE_STAKE) throw new Error("Not enough seeds to hide.");
  const region = h.region % PATCHES.length;
  const look: Look = { paints: PARTS.map((_, k) => (h.paints[k] ?? 0) & 255), patterns: PARTS.map((_, k) => (h.patterns[k] ?? 0) & 3), pose: h.pose & 255 };
  p.seeds -= HIDE_STAKE;
  const inside = inRegion(GRID_MAP, PATCHES[region], h.gx, h.gz);
  const radius = catchRadius(inside ? camoError(PATCHES[region], look) : WORST);
  w.slots[free] = { owner, region, gx: h.gx, gz: h.gz, ...look, radius, inside, bounty: HIDE_STAKE, hiddenAt: w.now };
  log(w, "hide", `${p.name} vanished into the room.`);
  return w.slots[free]!;
}

/** Splits a fee across the other hiders, dust to the first (same as the contract). */
function payHiders(w: World, seeker: string, cost: number) {
  const targets = w.slots.filter((s) => s && s.owner !== seeker) as Slot[];
  if (!targets.length) throw new Error("Nobody else is hiding right now.");
  const p = w.players[seeker];
  if (p.seeds < cost) throw new Error("Not enough seeds.");
  p.seeds -= cost;
  const share = Math.floor(cost / targets.length);
  let dust = cost - share * targets.length;
  for (const t of targets) {
    t.bounty += share + dust;
    dust = 0;
  }
}

/** Same logic as Blendlings.scan: how many others hide in each zone. Private to the seeker. */
export function scan(w: World, seeker: string, zones: number[]): number[] {
  if (zones.length < 1 || zones.length > SCAN_ZONES) throw new Error("Scan one or two areas.");
  payHiders(w, seeker, SCAN_COST);
  const counts = zones.map((z) => w.slots.filter((s) => s && s.owner !== seeker && ZONE_OF[s.region] === z).length);
  if (seeker !== ME) return counts;
  log(w, "seek", `You scanned ${zones.map((z) => ZONE_NAMES[z]).join(" and ")}.`);
  return counts;
}

/** Same logic as Blendlings.seek + resolveSeek. */
export function seek(w: World, seeker: string, shots: Shot[]): SeekResult {
  const p = w.players[seeker];
  if (shots.length < 1 || shots.length > SHOTS) throw new Error("Fire 1 to 5 shots.");
  if (p.seeds < SEEK_COST) throw new Error("Not enough seeds.");
  const targets = w.slots.map((s, i) => ({ s, i })).filter((x) => x.s && x.s.owner !== seeker) as { s: Slot; i: number }[];
  if (!targets.length) throw new Error("Nobody else is hiding right now.");

  p.seeds -= SEEK_COST;
  const share = Math.floor(SEEK_COST / targets.length);
  let dust = SEEK_COST - share * targets.length;
  for (const t of targets) {
    t.s.bounty += share + dust;
    dust = 0;
  }

  const res: SeekResult = { caught: [], rustles: 0 };
  for (const { s, i } of targets) {
    let hit = false;
    shots.forEach((shot, k) => {
      if (tileOf(shot.gx, shot.gz) === tileOf(s.gx, s.gz)) res.rustles |= 1 << k;
      if (isCaught(s, shot)) hit = true;
    });
    if (hit) {
      res.caught.push({ owner: s.owner, name: w.players[s.owner].name, region: s.region, gx: s.gx, gz: s.gz, paints: s.paints, patterns: s.patterns, pose: s.pose, bounty: s.bounty });
      p.seeds += s.bounty;
      p.catches += 1;
      w.slots[i] = null;
    }
  }
  if (res.caught.length)
    for (const c of res.caught)
      log(w, "catch", `${p.name} splattered ${c.name}'s Blendling on the ${PATCHES[c.region].name.toLowerCase()} and took ${c.bounty} seeds.`);
  else log(w, "seek", `${p.name} fired ${shots.length} paint shots and hit nobody. Every hider earned a little.`);
  return res;
}

export function slipAway(w: World, owner: string) {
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

/** Bots can spot hiders by eye in The House (a big map, so blind balls almost never land).
 *  Chance to spot a hider in the area they search, by catch box 3 (perfect paint), 5 or 7 (sloppy). */
const EYES = LEVEL.id === "house";
const SPOT_CHANCE: Record<number, number> = { 3: 0.08, 5: 0.3, 7: 0.65 };
const randomIn = (rng: Rng, region: number): ShotPos => {
  const [x0, x1, z0, z1] = regionBox(GRID_MAP, PATCHES[region]);
  return { gx: x0 + Math.floor(rng() * (x1 - x0 + 1)), gz: z0 + Math.floor(rng() * (z1 - z0 + 1)) };
};

/** Where bots like to hide: furniture tops, and (on the big practice map) the house and its garden three times as
 *  often as the streets and the park, like people do. Without it a seeker's two-area scan came back empty two times
 *  in three. */
const HOME_AREAS = new Set(HOME.zones.map((z) => z.name));
const HOME_WEIGHT = 3;
const BOT_WEIGHTS = PATCHES.flatMap((p) => Array((p.furniture ? 3 : 1) * (HOME_AREAS.has(ZONE_NAMES[ZONE_OF[p.id]]) ? HOME_WEIGHT : 1)).fill(p.id) as number[]);

/** About a third of the bots paint every part well; others are a few steps off, forget the backdrop, or pick a wrong
 *  pattern somewhere. */
function botHide(w: World, rng: Rng, bot: string) {
  const weighted = BOT_WEIGHTS;
  const patch = PATCHES[pick(rng, weighted)];
  const at = randomIn(rng, patch.id);
  const q = rng();
  const nudge = (k: number) => Math.floor(rng() * k) + 1;
  const lazyBackdrop = q > 0.5 && rng() < 0.4; // paints everything like the surface
  const paints: number[] = [];
  const patterns: number[] = [];
  PARTS.forEach((_, k) => {
    const t = lazyBackdrop ? { color: patch.color, pattern: patch.pattern } : partTarget(patch, k);
    let paint = t.color;
    if (q > 0.33 && rng() < (q > 0.66 ? 0.9 : 0.5)) {
      const span = q > 0.66 ? 4 : 2;
      const hue = ((t.color >> 3) + (rng() < 0.5 ? nudge(span) : 32 - nudge(span))) % 32;
      const shade = Math.max(0, Math.min(7, (t.color & 7) + (rng() < 0.5 ? 1 : -1) * nudge(q > 0.66 ? 3 : 1)));
      paint = hue * 8 + shade;
    } else if (rng() < 0.3) {
      paint = (t.color & ~7) | Math.max(0, Math.min(7, (t.color & 7) + (rng() < 0.5 ? 1 : -1)));
    }
    paints.push(paint);
    patterns.push(q > 0.8 && rng() < 0.4 ? (t.pattern + 1) % 3 : t.pattern);
  });
  hide(w, bot, { region: patch.id, ...at, paints, patterns, pose: Math.floor(rng() * POSES.length) });
}

function botSeek(w: World, rng: Rng, bot: string) {
  const weighted = PATCHES.flatMap((p) => (p.furniture ? [p.id, p.id] : [p.id]));
  const nz = ZONE_NAMES.length;
  // Scan two areas first when affordable, then aim at the busy one.
  let pool = weighted;
  let busy: number[] = [];
  if (w.players[bot].seeds >= SCAN_COST + SEEK_COST && rng() < 0.7) {
    const zones = [Math.floor(rng() * nz), Math.floor(rng() * nz)];
    if (zones[0] === zones[1]) zones[1] = (zones[1] + 1) % nz;
    const counts = scan(w, bot, zones);
    busy = zones.filter((_, k) => counts[k] > 0);
    if (busy.length) pool = weighted.filter((id) => busy.includes(ZONE_OF[id]));
  }
  const shots: Shot[] = [];
  if (EYES && busy.length) {
    // In the big house a bot walks to the busy area and looks around, like a player would: a sloppy paint job is
    // easy to spot, a perfect one hardly ever. Spotted hiders draw a ball at (or right next to) them.
    for (const s of w.slots) {
      if (!s || s.owner === bot || !busy.includes(ZONE_OF[s.region]) || shots.length >= SHOTS) continue;
      if (rng() < (SPOT_CHANCE[s.radius] ?? 0.65)) shots.push({ gx: s.gx + Math.floor(rng() * 5) - 2, gz: s.gz + Math.floor(rng() * 5) - 2 });
    }
  }
  while (shots.length < SHOTS) shots.push(randomIn(rng, pick(rng, pool)));
  return seek(w, bot, shots);
}

/** One simulated beat of the room. Reports if your Blendling was caught. */
export function tick(w: World, rng: Rng): { youWereCaught?: { by: string; bounty: number } } {
  w.now += 1;
  const out: { youWereCaught?: { by: string; bounty: number } } = {};
  const idle = BOTS.filter((b) => !w.slots.some((s) => s?.owner === b));
  const myBounty = mySlot(w) >= 0 ? w.slots[mySlot(w)]!.bounty : 0;

  const seekers = BOTS.filter((b) => w.players[b].seeds >= SEEK_COST && others(w, b) > 0);
  if (seekers.length && rng() < 0.25) {
    const bot = pick(rng, seekers);
    const before = mySlot(w);
    botSeek(w, rng, bot);
    if (before !== -1 && mySlot(w) === -1) out.youWereCaught = { by: w.players[bot].name, bounty: myBounty };
  }
  const reserve = mySlot(w) === -1 ? 1 : 0; // keep a slot free for you
  const used = w.slots.filter(Boolean).length;
  if (idle.length && used < MAX_SLOTS - reserve && rng() < 0.3) {
    const bot = pick(rng, idle);
    if (w.players[bot].seeds >= HIDE_STAKE) botHide(w, rng, bot);
  }
  for (const s of w.slots) {
    if (s && s.owner !== ME && s.bounty > 90 && rng() < 0.1) {
      slipAway(w, s.owner);
      break;
    }
  }
  for (const b of BOTS) if (w.players[b].seeds < SEEK_COST && rng() < 0.1) w.players[b].seeds += REFILL_SEEDS;
  return out;
}
