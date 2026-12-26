export type Resource = 'wood' | 'brick' | 'sheep' | 'wheat' | 'ore';
export type Terrain = Resource | 'desert';
export type LayoutId = 'base' | 'ext56';
export type BuildingType = 'settlement' | 'city';

export const RESOURCES: readonly Resource[] = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
export const TERRAINS: readonly Terrain[] = [...RESOURCES, 'desert'];

/** A count of each resource, e.g. one player's payout for a roll. */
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
}

export interface RollEntry {
  roll: number;
  /** Cards each player collected, indexed by player. */
  paid: Hand[];
  /** What the robber's hex would have produced, per player. */
  blocked?: Hand[];
  /** When the roll was entered (ms since epoch) — lets other devices spot a new roll. */
  at?: number;
}

export interface GameState {
  version: 1;
  /** Random id given to each new game, so devices can tell a different game from an update. */
  gameId?: string;
  layout: LayoutId;
  hexes: HexTile[];
  /** Vertex key (from geometry) → building. */
  buildings: Record<string, Building>;
  robberHex: number | null;
  players: Player[];
  rollLog: RollEntry[];
  /** When true, settlements may be placed next to other buildings (to mirror the real board). */
  allowDistanceBreak?: boolean;
  /** Who holds largest army / longest road (player index), set by the game master. */
  awards?: { largestArmy: number | null; longestRoad: number | null };
}
