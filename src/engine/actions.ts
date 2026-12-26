import { buildBoard } from '../board/geometry';
import { hexCount } from '../board/layouts';
import { RESOURCES, type GameState, type Hand, type LayoutId, type Resource, type Terrain } from '../types';
import { emptyHand, fullBank } from './bank';
import { computeProduction, type ProductionResult } from './production';

export const COSTS = {
  road: { label: 'Road', cost: { wood: 1, brick: 1 } },
  settlement: { label: 'Settlement', cost: { wood: 1, brick: 1, sheep: 1, wheat: 1 } },
  city: { label: 'City', cost: { wheat: 2, ore: 3 } },
  dev: { label: 'Dev card', cost: { sheep: 1, wheat: 1, ore: 1 } },
} satisfies Record<string, { label: string; cost: Partial<Hand> }>;
export type CostKey = keyof typeof COSTS;

const MAX_LOG = 200;

function clone(state: GameState): GameState {
  return structuredClone(state);
}

export function newGame(layout: LayoutId, players: { name: string; color: string }[]): GameState {
  return {
    version: 1,
    layout,
    hexes: Array.from({ length: hexCount(layout) }, (_, id) => ({ id, terrain: null, number: null })),
    buildings: {},
    robberHex: null,
    players: players.map((p) => ({ ...p, hand: emptyHand() })),
    bank: fullBank(layout),
    rollLog: [],
  };
}

export function setHexTerrain(state: GameState, hexId: number, terrain: Terrain | null): GameState {
  if (state.hexes[hexId].terrain === terrain) return state;
  const next = clone(state);
  const hex = next.hexes[hexId];
  hex.terrain = terrain;
  if (terrain === 'desert') hex.number = null;
  // The robber starts on the (first) desert.
  if (terrain === 'desert' && next.robberHex === null) next.robberHex = hexId;
  return next;
}

export function setHexNumber(state: GameState, hexId: number, number: number | null): GameState {
  if (number !== null && (number < 2 || number > 12 || number === 7)) return state;
  if (state.hexes[hexId].terrain === 'desert' || state.hexes[hexId].number === number) return state;
  const next = clone(state);
  next.hexes[hexId].number = number;
  return next;
}

export function clearHex(state: GameState, hexId: number): GameState {
  return setHexNumber(setHexTerrain(state, hexId, null), hexId, null);
}

/** Distance rule: a new settlement can't be on a corner next to any existing building. */
export function violatesDistance(state: GameState, vertexKey: string): boolean {
  const vertex = buildBoard(state.layout).vertexByKey.get(vertexKey);
  return !!vertex && vertex.neighbors.some((k) => state.buildings[k] !== undefined);
}

export function setAllowDistanceBreak(state: GameState, allow: boolean): GameState {
  if (!!state.allowDistanceBreak === allow) return state;
  return { ...clone(state), allowDistanceBreak: allow };
}

/**
 * Empty vertex → settlement for `player`; settlement → city (keeps its owner); city → unchanged.
 * A new settlement that breaks the distance rule is refused (state returned unchanged)
 * unless `state.allowDistanceBreak` is on.
 */
export function placeBuilding(state: GameState, vertexKey: string, player: number): GameState {
  const existing = state.buildings[vertexKey];
  if (existing?.type === 'city') return state;
  if (!existing && !state.allowDistanceBreak && violatesDistance(state, vertexKey)) return state;
  const next = clone(state);
  next.buildings[vertexKey] = existing
    ? { player: existing.player, type: 'city' }
    : { player, type: 'settlement' };
  return next;
}

/** City → settlement; settlement → removed. */
export function removeBuilding(state: GameState, vertexKey: string): GameState {
  const existing = state.buildings[vertexKey];
  if (!existing) return state;
  const next = clone(state);
  if (existing.type === 'city') next.buildings[vertexKey] = { ...existing, type: 'settlement' };
  else delete next.buildings[vertexKey];
  return next;
}

export function moveRobber(state: GameState, hexId: number): GameState {
  if (state.robberHex === hexId) return state;
  const next = clone(state);
  next.robberHex = hexId;
  return next;
}

export function applyRoll(state: GameState, roll: number): { state: GameState; result: ProductionResult } {
  const result = computeProduction(state, roll);
  const next = clone(state);
  result.paid.forEach((hand, i) => {
    for (const r of RESOURCES) {
      next.players[i].hand[r] += hand[r];
      next.bank[r] -= hand[r];
    }
  });
  next.rollLog.unshift({ roll, paid: result.paid, shortages: result.shortages.map((s) => s.resource) });
  next.rollLog.length = Math.min(next.rollLog.length, MAX_LOG);
  return { state: next, result };
}

export function canAfford(hand: Hand, cost: Partial<Hand>): boolean {
  return RESOURCES.every((r) => hand[r] >= (cost[r] ?? 0));
}

/** Pay a build cost back to the bank. Returns null if the player can't afford it. */
export function spend(state: GameState, player: number, costKey: CostKey): GameState | null {
  const cost: Partial<Hand> = COSTS[costKey].cost;
  if (!canAfford(state.players[player].hand, cost)) return null;
  const next = clone(state);
  for (const r of RESOURCES) {
    const n = cost[r] ?? 0;
    next.players[player].hand[r] -= n;
    next.bank[r] += n;
  }
  return next;
}

/**
 * Move one card between a player's hand and the bank (delta +1 takes from the bank,
 * −1 returns to it). Covers discards, bank/port trades, and — as a −1 on one player
 * and +1 on another — steals and player trades. Returns state unchanged if impossible.
 */
export function adjustHand(state: GameState, player: number, res: Resource, delta: 1 | -1): GameState {
  const hand = state.players[player].hand;
  if (delta === -1 && hand[res] === 0) return state;
  if (delta === 1 && state.bank[res] === 0) return state;
  const next = clone(state);
  next.players[player].hand[res] += delta;
  next.bank[res] -= delta;
  return next;
}

// ── Undo history ────────────────────────────────────────────────────────────

export interface Session {
  state: GameState;
  history: GameState[];
}

export const MAX_HISTORY = 50;

export function commit(session: Session, next: GameState): Session {
  if (next === session.state) return session;
  const history = [...session.history, session.state].slice(-MAX_HISTORY);
  return { state: next, history };
}

export function undo(session: Session): Session {
  if (session.history.length === 0) return session;
  const history = session.history.slice(0, -1);
  return { state: session.history[session.history.length - 1], history };
}
