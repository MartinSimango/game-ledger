export type Resource = 'wood' | 'brick' | 'sheep' | 'wheat' | 'ore';
export type Terrain = Resource | 'desert';
export type LayoutId = 'base' | 'ext56';
export type BuildingType = 'settlement' | 'city';

export const RESOURCES: readonly Resource[] = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
export const TERRAINS: readonly Terrain[] = [...RESOURCES, 'desert'];

export type Hand = Record<Resource, number>;

export interface HexTile {
  id: number;
  /** null = not yet set (blank board). */
  terrain: Terrain | null;
  /** 2–12 (never 7), or null for desert / unset. */
  number: number | null;
}

export interface Building {
  /** Player index. */
  player: number;
  type: BuildingType;
}

export interface Player {
  name: string;
  color: string;
  hand: Hand;
}

export interface RollEntry {
  roll: number;
  /** Cards actually paid, indexed by player. */
  paid: Hand[];
  /** Resources nobody (or only partially) received due to bank shortage. */
  shortages: Resource[];
}

export interface GameState {
  version: 1;
  layout: LayoutId;
  hexes: HexTile[];
  /** Vertex key (from geometry) → building. */
  buildings: Record<string, Building>;
  robberHex: number | null;
  players: Player[];
  bank: Hand;
  rollLog: RollEntry[];
  /** When true, settlements may be placed next to other buildings (to mirror the real board). */
  allowDistanceBreak?: boolean;
}
