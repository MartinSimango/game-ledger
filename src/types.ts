export type Resource = 'wood' | 'brick' | 'sheep' | 'wheat' | 'ore';
export type Terrain = Resource | 'desert';
export type LayoutId = 'base' | 'ext56';
export type BuildingType = 'settlement' | 'city';
/** A harbor trades 3:1 for anything ('any') or 2:1 for one resource. */
export type HarborKind = Resource | 'any';
/** Optional parts of the game the game master can turn on or off. */
export type Feature = 'roads' | 'harbors';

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
  /** Edge key (from geometry) → player index. */
  roads?: Record<string, number>;
  /** Coastal edge key → harbor kind. */
  harbors?: Record<string, HarborKind>;
  /** Which optional parts are shown. Missing = off. Turning one off keeps its data. */
  features?: Partial<Record<Feature, boolean>>;
  /** The game master pressed Start game (board set up). Missing on older saves: inferred. */
  started?: boolean;
  /** Set by the first build after the start; from then on the map can't be edited. */
  mapLocked?: boolean;
  /** Everything that happened, oldest first. Append-only, so any earlier point is a prefix. */
  ledger?: LedgerEntry[];
  /** Undo-history copies only: how long the ledger was (the entries themselves aren't stored twice). */
  ledgerSize?: number;
  /** Set when the game master ends the game; play stops. Undo reopens it. */
  ended?: { at: number; winner: number | null };
}

export type LedgerKind =
  | 'created' | 'start' | 'map' | 'harbor' | 'settlement' | 'city' | 'road' | 'removed'
  | 'robber' | 'roll' | 'award' | 'option' | 'rewind' | 'end';

export interface LedgerEntry {
  /** Unique, so an entry can be matched to the saved board it belongs to. */
  id: string;
  /** ms since epoch. */
  at: number;
  kind: LedgerKind;
  /** The player it's about (owner of the piece, holder of an award). */
  player?: number;
  /** What happened, written to follow the player's name (or on its own when there's no player). */
  text?: string;
  /** Rolls: the number and what each player collected / lost to the robber. */
  roll?: number;
  paid?: Hand[];
  blocked?: Hand[];
}
