// The level being played, plus everything shared by all levels (re-exported from kit.ts).
//   - Sepolia (?live): The House with its basement and garden, 128 spots, the level the contract is compiled for.
//   - Practice: The House and the whole neighbourhood (street, underpass, park), simulated in the browser.
//   - ?atelier: the first level, a single room (practice only).
// Node scripts and tests get the Sepolia level unless BLENDLINGS_LEVEL says otherwise (house, atelier).
import { ATELIER, ATELIER_ROOM, FURNITURE_FROM as ATELIER_FURNITURE_FROM, UPPER_WALLS as ATELIER_UPPER_WALLS } from "./atelier.ts";
import { HOME } from "./home.ts";
import { HOUSE } from "./house.ts";
import { computeBlocked, type Level } from "./kit.ts";

export * from "./kit.ts";

function pickLevel(): Level {
  const env = (globalThis as any).process?.env?.BLENDLINGS_LEVEL;
  const byName: Record<string, Level> = { home: HOME, house: HOUSE, atelier: ATELIER };
  if (typeof location === "undefined") return byName[env] ?? HOME;
  const q = new URLSearchParams(location.search);
  return q.has("live") ? HOME : q.has("atelier") ? ATELIER : HOUSE;
}

export const LEVEL = pickLevel();
export const IS_ATELIER = LEVEL.id === "atelier";
export const PATCHES = LEVEL.patches;
export const PROPS = LEVEL.props;
export const ROOM = ATELIER_ROOM;
export const UPPER_WALLS = IS_ATELIER ? ATELIER_UPPER_WALLS : [];
/** Patches from this id on belong to furniture (The Atelier; the contract scripts use it). */
export const FURNITURE_FROM = ATELIER_FURNITURE_FROM;

export const BLOCKED = computeBlocked(PATCHES, PROPS);
export const isBlocked = (patch: number, cell: number) => ((BLOCKED[patch] >> cell) & 1) === 1;

// ---------------------------------------------------------------- zones (for the seeker's scanner)

/** Areas of the level. A scan privately counts the Blendlings hiding in an area. */
export const ZONE_NAMES = LEVEL.zones.map((z) => z.name);
export const ZONE_OF = LEVEL.zoneOf;
/** The level the contract plays (Sepolia). */
export const ONCHAIN = LEVEL.id === "home";
/** Each area as a range of spot ids: first, one past the last (spots are numbered area by area). */
export const ZONE_RANGES = ZONE_NAMES.map((_, z) => {
  const ids = PATCHES.filter((p) => ZONE_OF[p.id] === z).map((p) => p.id);
  return [Math.min(...ids), Math.max(...ids) + 1] as [number, number];
});
export const SCAN_ZONES = 2;

export function isCaught(h: { patch: number; cell: number; radius: number }, shot: { patch: number; cell: number }) {
  if (h.patch !== shot.patch) return false;
  if (isBlocked(h.patch, h.cell)) return true;
  return Math.abs((h.cell >> 2) - (shot.cell >> 2)) <= h.radius && Math.abs((h.cell & 3) - (shot.cell & 3)) <= h.radius;
}
