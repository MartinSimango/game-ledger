import { buildBoard } from '../board/geometry';
import type { GameState } from '../types';

/** Longest Road needs a trail of at least this many roads. */
export const LONGEST_ROAD_MIN = 5;

/**
 * Each player's longest unbroken trail of roads. A trail uses each road once (loops count
 * once around) and can't pass through a corner holding another player's building.
 */
export function roadLengths(state: GameState): number[] {
  const geom = buildBoard(state.layout);
  const roads = state.roads ?? {};
  return state.players.map((_, player) => {
    // Corner → this player's roads touching it.
    const byVertex = new Map<string, string[]>();
    for (const [key, owner] of Object.entries(roads)) {
      if (owner !== player) continue;
      const edge = geom.edgeByKey.get(key);
      if (!edge) continue;
      for (const v of [edge.a, edge.b]) byVertex.set(v, [...(byVertex.get(v) ?? []), key]);
    }
    const blocked = (v: string) => {
      const b = state.buildings[v];
      return b !== undefined && b.player !== player;
    };

    let best = 0;
    const used = new Set<string>();
    const walk = (from: string, length: number) => {
      best = Math.max(best, length);
      if (length > 0 && blocked(from)) return; // an opponent's building ends the trail here
      for (const key of byVertex.get(from) ?? []) {
        if (used.has(key)) continue;
        const edge = geom.edgeByKey.get(key)!;
        used.add(key);
        walk(edge.a === from ? edge.b : edge.a, length + 1);
        used.delete(key);
      }
    };
    for (const v of byVertex.keys()) walk(v, 0);
    return best;
  });
}

/**
 * Who should hold Longest Road: the longest trail, if it's at least 5. On a tie the current
 * holder keeps it; a tie without a holder among them means nobody yet.
 */
export function suggestedLongestRoad(state: GameState, lengths = roadLengths(state)): number | null {
  const max = Math.max(0, ...lengths);
  if (max < LONGEST_ROAD_MIN) return null;
  const top = lengths.flatMap((n, i) => (n === max ? [i] : []));
  if (top.length === 1) return top[0];
  const holder = state.awards?.longestRoad ?? null;
  return holder !== null && top.includes(holder) ? holder : null;
}
