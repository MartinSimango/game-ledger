/**
 * Random boards using the printed tile, token and harbor counts. Every function returns a new
 * state (one undoable change) and takes an `rng` so tests can be repeatable.
 */
import { buildBoard, isCoastal } from '../board/geometry';
import { LAYOUTS } from '../board/layouts';
import type { GameState, HarborKind, LayoutId, Terrain } from '../types';
import { cloneState } from './actions';
import { HARBOR_COUNTS, HARBOR_KINDS } from './harbors';

export type Rng = () => number;

export interface NumberOptions {
  /** Keep 6s and 8s off neighbouring hexes. */
  separateRed: boolean;
}

export interface ShuffleResult {
  state: GameState;
  /** Only when `separateRed` was asked for but no layout without touching reds was found. */
  redsTouch: boolean;
}

const MAX_TRIES = 5000;

function shuffled<T>(items: T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function terrainDeck(layout: LayoutId): Terrain[] {
  return (Object.entries(LAYOUTS[layout].terrainCounts) as [Terrain, number][]).flatMap(([t, n]) => Array<Terrain>(n).fill(t));
}

function tokenDeck(layout: LayoutId): number[] {
  return Object.entries(LAYOUTS[layout].numberCounts).flatMap(([k, n]) => Array<number>(n).fill(Number(k)));
}

const neighbourCache = new Map<LayoutId, Set<number>[]>();

/** Hexes that touch each hex (share a corner). */
export function hexNeighbours(layout: LayoutId): Set<number>[] {
  const cached = neighbourCache.get(layout);
  if (cached) return cached;
  const geom = buildBoard(layout);
  const sets = geom.hexes.map(() => new Set<number>());
  for (const v of geom.vertices) {
    for (const a of v.hexIds) for (const b of v.hexIds) if (a !== b) sets[a].add(b);
  }
  neighbourCache.set(layout, sets);
  return sets;
}

const isRed = (n: number | null) => n === 6 || n === 8;

/** Do any two 6/8 tokens sit on neighbouring hexes? */
export function redsTouch(state: GameState): boolean {
  const nb = hexNeighbours(state.layout);
  return state.hexes.some((h) => isRed(h.number) && [...nb[h.id]].some((o) => isRed(state.hexes[o].number)));
}

/**
 * Deal the printed terrain tiles across the board. Number tokens stay where their hex is still
 * land; tokens left on a new desert move to a hex that stopped being desert, so none are lost.
 */
export function shuffleTerrain(state: GameState, rng: Rng = Math.random): GameState {
  const tiles = shuffled(terrainDeck(state.layout), rng);
  const next = cloneState(state);
  const displaced: number[] = [];
  next.hexes.forEach((hex, i) => {
    hex.terrain = tiles[i] ?? null;
    if (hex.terrain === 'desert' && hex.number !== null) {
      displaced.push(hex.number);
      hex.number = null;
    }
  });
  for (const hex of next.hexes) {
    if (!displaced.length) break;
    // Only fill hexes that were desert before (they had no token), so numbers already in place stay put.
    if (hex.terrain !== 'desert' && hex.number === null && state.hexes[hex.id].terrain === 'desert') hex.number = displaced.shift()!;
  }
  for (const hex of next.hexes) {
    if (!displaced.length) break;
    if (hex.terrain !== 'desert' && hex.number === null) hex.number = displaced.shift()!;
  }
  const desert = next.hexes.find((h) => h.terrain === 'desert');
  if (desert) next.robberHex = desert.id;
  return next;
}

/** Deal the printed number tokens onto every hex that isn't desert. */
export function shuffleNumbers(state: GameState, opts: NumberOptions, rng: Rng = Math.random): ShuffleResult {
  const tokens = tokenDeck(state.layout);
  const land = state.hexes.filter((h) => h.terrain !== 'desert').map((h) => h.id);
  let next = state;
  for (let attempt = 0; attempt < (opts.separateRed ? MAX_TRIES : 1); attempt++) {
    const deal = shuffled(tokens, rng);
    next = cloneState(state);
    for (const hex of next.hexes) if (hex.terrain !== 'desert') hex.number = null;
    land.forEach((id, i) => { next.hexes[id].number = deal[i] ?? null; });
    if (!opts.separateRed || !redsTouch(next)) return { state: next, redsTouch: false };
  }
  return { state: next, redsTouch: true };
}

/** Terrain first, then numbers. */
export function shuffleMap(state: GameState, opts: NumberOptions, rng: Rng = Math.random): ShuffleResult {
  return shuffleNumbers(shuffleTerrain(state, rng), opts, rng);
}

/**
 * Harbors already placed: shuffle their kinds among the same spots. None yet: place the printed
 * set evenly round the coast (no two share a corner), starting at a random point.
 */
export function shuffleHarbors(state: GameState, rng: Rng = Math.random): GameState {
  const next = cloneState(state);
  const existing = Object.keys(state.harbors ?? {});
  if (existing.length) {
    const kinds = shuffled(Object.values(state.harbors!), rng);
    next.harbors = Object.fromEntries(existing.map((k, i) => [k, kinds[i]]));
    return next;
  }
  const geom = buildBoard(state.layout);
  const cx = geom.viewBox.x + geom.viewBox.w / 2;
  const cy = geom.viewBox.y + geom.viewBox.h / 2;
  const coast = geom.edges.filter(isCoastal)
    .map((e) => {
      const a = geom.vertexByKey.get(e.a)!;
      const b = geom.vertexByKey.get(e.b)!;
      return { key: e.key, angle: Math.atan2((a.y + b.y) / 2 - cy, (a.x + b.x) / 2 - cx) };
    })
    .sort((p, q) => p.angle - q.angle);
  const counts = HARBOR_COUNTS[state.layout];
  const kinds = shuffled(HARBOR_KINDS.flatMap((k) => Array.from({ length: counts[k] }, () => k)) as HarborKind[], rng);
  const start = Math.floor(rng() * coast.length);
  next.harbors = {};
  kinds.forEach((kind, i) => {
    const at = (start + Math.floor((i * coast.length) / kinds.length)) % coast.length;
    next.harbors![coast[at].key] = kind;
  });
  return next;
}
