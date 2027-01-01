import { buildBoard, isCoastal } from '../board/geometry';
import { hexCount } from '../board/layouts';
import type { Feature, GameState, HarborKind, LayoutId, Terrain } from '../types';
import { computeProduction, type ProductionResult } from './production';

const MAX_LOG = 200;

/** Deep copy, except the ledger: its entries never change, so the array is shared. */
export function cloneState(state: GameState): GameState {
  const { ledger, ...rest } = state;
  const copy = structuredClone(rest) as GameState;
  if (ledger) copy.ledger = ledger;
  return copy;
}
const clone = cloneState;

export function newGame(
  layout: LayoutId,
  players: { name: string; color: string; memberId?: string }[],
  features: Partial<Record<Feature, boolean>> = {},
): GameState {
  return {
    version: 1,
    gameId: crypto.randomUUID(),
    layout,
    hexes: Array.from({ length: hexCount(layout) }, (_, id) => ({ id, terrain: null, number: null })),
    buildings: {},
    robberHex: null,
    players: players.map((p) => ({ name: p.name, color: p.color, ...(p.memberId ? { memberId: p.memberId } : {}) })),
    rollLog: [],
    roads: {},
    harbors: {},
    features: { roads: !!features.roads, harbors: !!features.harbors },
    started: false,
    mapLocked: false,
    ledger: [],
  };
}

// ── Game phases: setting up the board → started → map locked ───────────────

const hasBuilds = (s: GameState) => Object.keys(s.buildings).length > 0 || Object.keys(s.roads ?? {}).length > 0;

/** Every hex has terrain, and every non-desert hex has a number. */
export function mapComplete(state: GameState): boolean {
  return state.hexes.every((h) => h.terrain === 'desert' || (h.terrain !== null && h.number !== null));
}

/** Has the game master started the game? Older saves without the flag count as started once anything happened. */
export function gameStarted(state: GameState): boolean {
  return state.started ?? (hasBuilds(state) || state.rollLog.length > 0);
}

/** The map (hexes, numbers, harbors) can't change once the first build after the start is made. */
export function mapLocked(state: GameState): boolean {
  return state.mapLocked ?? (gameStarted(state) && hasBuilds(state));
}

export const canEditMap = (state: GameState) => !mapLocked(state);

/** Board is ready: start playing. Needs a complete map. */
export function startGame(state: GameState): GameState {
  if (gameStarted(state) || !mapComplete(state)) return state;
  return { ...clone(state), started: true, mapLocked: false };
}

export const gameEnded = (state: GameState) => !!state.ended;

/** Finish the game, naming the winner (or nobody). Needs a started game that hasn't ended. */
export function endGame(state: GameState, winner: number | null): GameState {
  if (!gameStarted(state) || gameEnded(state)) return state;
  if (winner !== null && !state.players[winner]) return state;
  return { ...clone(state), ended: { at: Date.now(), winner } };
}

/** A build after the start locks the map. */
function lockOnBuild(next: GameState): GameState {
  if (gameStarted(next) && !next.mapLocked) next.mapLocked = true;
  return next;
}

export function setHexTerrain(state: GameState, hexId: number, terrain: Terrain | null): GameState {
  if (state.hexes[hexId].terrain === terrain || mapLocked(state)) return state;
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
  if (state.hexes[hexId].terrain === 'desert' || state.hexes[hexId].number === number || mapLocked(state)) return state;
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
 * Empty vertex → settlement for `player`; settlement → city (keeps its owner); city → removed.
 * A new settlement that breaks the distance rule is refused (state returned unchanged)
 * unless `state.allowDistanceBreak` is on.
 */
export function placeBuilding(state: GameState, vertexKey: string, player: number): GameState {
  const existing = state.buildings[vertexKey];
  if (!existing && !state.allowDistanceBreak && violatesDistance(state, vertexKey)) return state;
  const next = clone(state);
  if (existing?.type === 'city') delete next.buildings[vertexKey];
  else next.buildings[vertexKey] = existing ? { player: existing.player, type: 'city' } : { player, type: 'settlement' };
  return lockOnBuild(next);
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

// ── Roads, harbors and optional features ────────────────────────────────────

export const featureOn = (state: GameState, feature: Feature) => !!state.features?.[feature];

/** Show or hide roads / harbors. Hiding keeps what was placed, so turning it back on restores it. */
export function setFeature(state: GameState, feature: Feature, on: boolean): GameState {
  if (featureOn(state, feature) === on) return state;
  const next = clone(state);
  next.features = { ...next.features, [feature]: on };
  return next;
}

/** Empty edge → road for `player`; another player's road → reassigned (to fix a mistake). */
export function placeRoad(state: GameState, edgeKey: string, player: number): GameState {
  if (!buildBoard(state.layout).edgeByKey.has(edgeKey) || !state.players[player]) return state;
  if (state.roads?.[edgeKey] === player) return state;
  const next = clone(state);
  next.roads = { ...next.roads, [edgeKey]: player };
  return lockOnBuild(next);
}

export function removeRoad(state: GameState, edgeKey: string): GameState {
  if (state.roads?.[edgeKey] === undefined) return state;
  const next = clone(state);
  delete next.roads![edgeKey];
  return next;
}

/** Put a harbor on a coastal edge, or remove it with `null`. Inland edges are refused. */
export function setHarbor(state: GameState, edgeKey: string, kind: HarborKind | null): GameState {
  const edge = buildBoard(state.layout).edgeByKey.get(edgeKey);
  if (!edge || !isCoastal(edge) || mapLocked(state)) return state;
  if ((state.harbors?.[edgeKey] ?? null) === kind) return state;
  const next = clone(state);
  next.harbors = { ...next.harbors };
  if (kind === null) delete next.harbors[edgeKey];
  else next.harbors[edgeKey] = kind;
  return next;
}

/** Tapping a harbor spot with the chosen kind: empty or different → place it; same → remove it. */
export function toggleHarbor(state: GameState, edgeKey: string, kind: HarborKind): GameState {
  return setHarbor(state, edgeKey, state.harbors?.[edgeKey] === kind ? null : kind);
}

// ── Undo / redo history ─────────────────────────────────────────────────────

export interface Session {
  state: GameState;
  /** Earlier states, oldest first. Their ledgers are left out (see `ledgerSize`). */
  history: GameState[];
  /** States undone and available to redo, most recent last. Cleared by any new change. Ledgers left out. */
  future?: GameState[];
  /** While there's something to redo: the ledger as it was before the first undo. */
  ledgerAhead?: GameState['ledger'];
}

/** An undo-history copy: same game, ledger replaced by its length. */
function snapshot(state: GameState): GameState {
  const { ledger, ...rest } = state;
  return { ...rest, ledgerSize: ledger?.length ?? 0 };
}

/** Bring a history copy back, cutting its ledger from a longer one on the same timeline. */
function restore(copy: GameState, ledger: GameState['ledger']): GameState {
  if (copy.ledger) return copy; // saved before ledgers were left out
  const { ledgerSize, ...rest } = copy;
  return { ...rest, ledger: (ledger ?? []).slice(0, ledgerSize ?? 0) };
}

export const MAX_HISTORY = 50;

export function commit(session: Session, next: GameState): Session {
  if (next === session.state) return session;
  const history = [...session.history, snapshot(session.state)].slice(-MAX_HISTORY);
  return { state: next, history, future: [] };
}

export function undo(session: Session): Session {
  if (session.history.length === 0) return session;
  const ahead = session.ledgerAhead ?? session.state.ledger;
  const history = session.history.slice(0, -1);
  const future = [...(session.future ?? []), snapshot(session.state)].slice(-MAX_HISTORY);
  const state = restore(session.history[session.history.length - 1], ahead);
  return { state, history, future, ledgerAhead: ahead };
}

export function redo(session: Session): Session {
  const future = session.future ?? [];
  if (future.length === 0) return session;
  const ahead = session.ledgerAhead ?? session.state.ledger;
  const history = [...session.history, snapshot(session.state)].slice(-MAX_HISTORY);
  const rest = future.slice(0, -1);
  const state = restore(future[future.length - 1], ahead);
  return rest.length ? { state, history, future: rest, ledgerAhead: ahead } : { state, history, future: rest };
}

export const canUndo = (s: Session) => s.history.length > 0;
export const canRedo = (s: Session) => (s.future?.length ?? 0) > 0;
