import type { GameState } from '../types';

export const POINTS_TO_WIN = 10;
export const AWARD_POINTS = 2;

export interface PlayerPoints {
  settlements: number;
  cities: number;
  largestArmy: boolean;
  longestRoad: boolean;
  total: number;
}

/** Victory points everyone can see: settlements 1, cities 2, largest army 2, longest road 2. */
export function pointsFor(state: GameState): PlayerPoints[] {
  const points: PlayerPoints[] = state.players.map(() => ({
    settlements: 0,
    cities: 0,
    largestArmy: false,
    longestRoad: false,
    total: 0,
  }));
  for (const b of Object.values(state.buildings)) {
    const p = points[b.player];
    if (!p) continue;
    if (b.type === 'city') p.cities++;
    else p.settlements++;
  }
  const army = state.awards?.largestArmy ?? null;
  const road = state.awards?.longestRoad ?? null;
  if (army !== null && points[army]) points[army].largestArmy = true;
  if (road !== null && points[road]) points[road].longestRoad = true;
  for (const p of points) {
    p.total = p.settlements + 2 * p.cities + (p.largestArmy ? AWARD_POINTS : 0) + (p.longestRoad ? AWARD_POINTS : 0);
  }
  return points;
}

/** Index(es) of the player(s) with the most points; empty when nobody has any. */
export function leaders(points: PlayerPoints[]): number[] {
  const max = Math.max(0, ...points.map((p) => p.total));
  return max > 0 ? points.flatMap((p, i) => (p.total === max ? [i] : [])) : [];
}
