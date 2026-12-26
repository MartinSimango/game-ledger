import type { LayoutId, Terrain } from '../types';

export interface LayoutDef {
  id: LayoutId;
  label: string;
  /** Number of hexes in each row, top to bottom. */
  rows: number[];
  /** Cards of each resource in the bank. */
  bankPerResource: number;
  /** Standard tile mix — used only as a hint while entering the map. */
  terrainCounts: Record<Terrain, number>;
  /** Standard number-token mix — hint only. */
  numberCounts: Record<number, number>;
  minPlayers: number;
  maxPlayers: number;
}

export const LAYOUTS: Record<LayoutId, LayoutDef> = {
  base: {
    id: 'base',
    label: 'Standard board (19 hexes, 2–4 players)',
    rows: [3, 4, 5, 4, 3],
    bankPerResource: 19,
    terrainCounts: { wood: 4, brick: 3, sheep: 4, wheat: 4, ore: 3, desert: 1 },
    numberCounts: { 2: 1, 3: 2, 4: 2, 5: 2, 6: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 1 },
    minPlayers: 2,
    maxPlayers: 4,
  },
  ext56: {
    id: 'ext56',
    label: '5–6 player board (30 hexes)',
    rows: [3, 4, 5, 6, 5, 4, 3],
    bankPerResource: 24,
    terrainCounts: { wood: 6, brick: 5, sheep: 6, wheat: 6, ore: 5, desert: 2 },
    numberCounts: { 2: 2, 3: 3, 4: 3, 5: 3, 6: 3, 8: 3, 9: 3, 10: 3, 11: 3, 12: 2 },
    minPlayers: 2,
    maxPlayers: 6,
  },
};

export function hexCount(layout: LayoutId): number {
  return LAYOUTS[layout].rows.reduce((a, b) => a + b, 0);
}
