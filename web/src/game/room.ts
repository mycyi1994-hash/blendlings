// The level being played, plus everything shared by all levels (re-exported from kit.ts).
//   - Sepolia (?live): The Atelier, the one room the deployed contract knows.
//   - Practice: The House, a whole house and garden (about 20 times the area), simulated in the browser.
// Node scripts and tests get The Atelier unless BLENDLINGS_LEVEL=house.
import { ATELIER, ATELIER_ROOM, FURNITURE_FROM as ATELIER_FURNITURE_FROM, UPPER_WALLS as ATELIER_UPPER_WALLS } from "./atelier.ts";
import { HOUSE } from "./house.ts";
import { computeBlocked, type Level } from "./kit.ts";

export * from "./kit.ts";

function pickLevel(): Level {
  const env = (globalThis as any).process?.env?.BLENDLINGS_LEVEL;
  if (env) return env === "house" ? HOUSE : ATELIER;
  if (typeof location === "undefined") return ATELIER;
  return new URLSearchParams(location.search).has("live") ? ATELIER : HOUSE;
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
export const ZONE_MASKS = ZONE_NAMES.map((_, z) => PATCHES.reduce((m, p) => (ZONE_OF[p.id] === z ? m | (1n << BigInt(p.id)) : m), 0n));
export const SCAN_ZONES = 2;

export function isCaught(h: { patch: number; cell: number; radius: number }, shot: { patch: number; cell: number }) {
  if (h.patch !== shot.patch) return false;
  if (isBlocked(h.patch, h.cell)) return true;
  return Math.abs((h.cell >> 2) - (shot.cell >> 2)) <= h.radius && Math.abs((h.cell & 3) - (shot.cell & 3)) <= h.radius;
}
