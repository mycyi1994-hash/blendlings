// Mirrors contracts/Blendlings.sol. Keep in sync.
export const SIZE = 7;
export const TILES = 49;
export const MAX_SLOTS = 8;
export const LAYOUT = "0011002011102200102202002200220001133001103333001";

export const START_SEEDS = 300;
export const REFILL_SEEDS = 150;
export const HIDE_STAKE = 50;
export const PEEK_COST = 10;
export const POUNCE_COST = 30;

export type Terrain = 0 | 1 | 2 | 3;
export const TERRAINS: { name: string; skin: string; tile: string; dark: string }[] = [
  { name: "Leaf", skin: "#4fae5a", tile: "#7cc46b", dark: "#3f8a45" },
  { name: "Bloom", skin: "#e2649a", tile: "#f3a6c6", dark: "#c8517f" },
  { name: "Stone", skin: "#8a94a6", tile: "#b9c0cc", dark: "#6f7889" },
  { name: "Sand", skin: "#e0b54a", tile: "#f1d58a", dark: "#c39436" },
];

export const terrainAt = (tile: number): Terrain => Number(LAYOUT[tile]) as Terrain;
export const tileName = (tile: number) => `${"ABCDEFG"[tile % SIZE]}${Math.floor(tile / SIZE) + 1}`;
export const tilesOf = (t: Terrain) => [...Array(TILES).keys()].filter((i) => terrainAt(i) === t);
export const isBlended = (tile: number, skin: number) => terrainAt(tile) === skin;

/** Splits a probe fee across the other hiders exactly like the contract (dust to the first). */
export function splitFee(cost: number, victims: number): number[] {
  const share = Math.floor(cost / victims);
  const dust = cost - share * victims;
  return Array.from({ length: victims }, (_, i) => share + (i === 0 ? dust : 0));
}
