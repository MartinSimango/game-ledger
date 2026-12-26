import { buildBoard } from '../board/geometry';
import { hexCount } from '../board/layouts';
import type { GameState, LayoutId, Terrain } from '../types';
import { computeProduction, type ProductionResult } from './production';

const MAX_LOG = 200;

function clone(state: GameState): GameState {
  return structuredClone(state);
}

export function newGame(layout: LayoutId, players: { name: string; color: string }[]): GameState {
  return {
    version: 1,
    gameId: crypto.randomUUID(),
    layout,
    hexes: Array.from({ length: hexCount(layout) }, (_, id) => ({ id, terrain: null, number: null })),
    buildings: {},
    robberHex: null,
    players: players.map((p) => ({ name: p.name, color: p.color })),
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

/**
 * Work out what each player collects for `roll` and add it to the roll log.
 * Hands aren't tracked (resources are secret at the table), so nothing else changes.
 */
export function applyRoll(state: GameState, roll: number): { state: GameState; result: ProductionResult } {
  const result = computeProduction(state, roll);
  const next = clone(state);
  next.rollLog.unshift({ roll, paid: result.paid, blocked: result.blocked, at: Date.now() });
  next.rollLog.length = Math.min(next.rollLog.length, MAX_LOG);
  return { state: next, result };
}

// ── Awards ──────────────────────────────────────────────────────────────────

export type AwardKind = 'largestArmy' | 'longestRoad';

/** Give largest army / longest road to a player (or nobody). Only one player holds each. */
export function setAward(state: GameState, kind: AwardKind, player: number | null): GameState {
  const current = state.awards?.[kind] ?? null;
  if (current === player) return state;
  const next = clone(state);
  next.awards = { largestArmy: null, longestRoad: null, ...next.awards, [kind]: player };
  return next;
}

// ── Undo / redo history ─────────────────────────────────────────────────────

export interface Session {
  state: GameState;
  /** Earlier states, oldest first. */
  history: GameState[];
  /** States undone and available to redo, most recent last. Cleared by any new change. */
  future?: GameState[];
}

export const MAX_HISTORY = 50;

export function commit(session: Session, next: GameState): Session {
  if (next === session.state) return session;
  const history = [...session.history, session.state].slice(-MAX_HISTORY);
  return { state: next, history, future: [] };
}

export function undo(session: Session): Session {
  if (session.history.length === 0) return session;
  const history = session.history.slice(0, -1);
  const future = [...(session.future ?? []), session.state].slice(-MAX_HISTORY);
  return { state: session.history[session.history.length - 1], history, future };
}

export function redo(session: Session): Session {
  const future = session.future ?? [];
  if (future.length === 0) return session;
  const history = [...session.history, session.state].slice(-MAX_HISTORY);
  return { state: future[future.length - 1], history, future: future.slice(0, -1) };
}

export const canUndo = (s: Session) => s.history.length > 0;
export const canRedo = (s: Session) => (s.future?.length ?? 0) > 0;
