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
  /** Set when this seat is a permanent player of a group, so their stats can be tracked. */
  memberId?: string;
}

/** A permanent player: belongs to a group, and can be picked when starting any of its games. */
export interface Member {
  id: string;
  name: string;
  color: string;
  /** Hidden from the picker but kept, because past games refer to them. */
  archived?: boolean;
}

/** One player's result in a finished game. */
export interface GamePlayerSummary {
  memberId?: string;
  name: string;
  color: string;
  /** Final points (Catan) or score (Scrabble). */
  score: number;
  won: boolean;
  /** Numbers for the stats, named per game (e.g. `bingos`, `cards`). */
  details: Record<string, number>;
  /** Scrabble: their best word. */
  bestWord?: string;
}

/** What a finished game boils down to. Kept with the game, so stats never need the whole game. */
export interface GameSummary {
  game: GameKind;
  endedAt: number;
  winner: number | null;
  players: GamePlayerSummary[];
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

/** Which game a session is. Missing on older saves, which are all the hex-tile game. */
export type GameKind = 'catan' | 'scrabble';

/** One tile placed in a Scrabble play (a blank is worth 0 but stands for `letter`). */
export interface ScrabbleTile {
  r: number;
  c: number;
  letter: string;
  blank?: boolean;
}

/** One step of a Scrabble game, in order. The board and scores are worked out from these. */
export interface ScrabbleTurn {
  player: number;
  kind: 'play' | 'pass' | 'exchange' | 'skip' | 'adjust' | 'swap';
  tiles?: ScrabbleTile[];
  words?: { word: string; score: number }[];
  /** Blanks on the board swapped for the real letter tile before this step (house rule). */
  swaps?: { r: number; c: number }[];
  /** Points this step is worth (negative for an end-of-game penalty). */
  score: number;
  bingo?: boolean;
  /** The game master typed a different score from the one worked out. */
  override?: boolean;
  /** The play was challenged off: its tiles come off the board and it scores nothing. */
  rejected?: boolean;
  /** Plain-language reason for a skip or an adjustment. */
  note?: string;
  at: number;
}

export interface ScrabbleData {
  turns: ScrabbleTurn[];
}

export interface GameState {
  version: 1;
  /** Which game this is. Missing = the hex-tile game. */
  game?: GameKind;
  /** The group this game belongs to (its history and permanent players), if any. */
  groupId?: string;
  /** That group's name when the game started, so every device can show it. */
  groupName?: string;
  /** Scrabble only. */
  scrabble?: ScrabbleData;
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
  ended?: { at: number; winner: number | null; summary?: GameSummary };
}

export type LedgerKind =
  | 'created' | 'start' | 'map' | 'harbor' | 'settlement' | 'city' | 'road' | 'removed'
  | 'robber' | 'roll' | 'award' | 'option' | 'rewind' | 'end'
  | 'play' | 'pass' | 'exchange' | 'challenge' | 'adjust' | 'swap';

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
