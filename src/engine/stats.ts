import type { GameState, Hand, RollEntry } from '../types';
import { computeProduction, emptyHand, handTotal } from './production';

export const ROLLS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const PRODUCING_ROLLS = ROLLS.filter((n) => n !== 7);

/** Chance of rolling `n` with two six-sided dice. */
export function rollProbability(n: number): number {
  return n < 2 || n > 12 ? 0 : (6 - Math.abs(7 - n)) / 36;
}

export interface RollCounts {
  counts: Record<number, number>;
  total: number;
  /** Number(s) rolled most often (several when tied); empty before the first roll. */
  mostRolled: number[];
}

export function rollCounts(log: RollEntry[]): RollCounts {
  const counts: Record<number, number> = Object.fromEntries(ROLLS.map((n) => [n, 0]));
  for (const e of log) counts[e.roll] = (counts[e.roll] ?? 0) + 1;
  const max = Math.max(...ROLLS.map((n) => counts[n]));
  return {
    counts,
    total: log.length,
    mostRolled: max > 0 ? ROLLS.filter((n) => counts[n] === max) : [],
  };
}

export interface RollYield {
  roll: number;
  /** What each player would collect on this roll right now (robber included). */
  paid: Hand[];
  /** Total cards per player. */
  totals: number[];
  /** Total cards across all players. */
  all: number;
}

/** What every producing number would pay each player with the board as it stands. */
export function yieldsByRoll(state: GameState): RollYield[] {
  return PRODUCING_ROLLS.map((roll) => {
    const { paid } = computeProduction(state, roll);
    const totals = paid.map(handTotal);
    return { roll, paid, totals, all: totals.reduce((a, b) => a + b, 0) };
  });
}

export interface PlayerOutlook {
  /** Roll(s) that pay this player the most (several when tied); empty if nothing pays them. */
  bestRolls: number[];
  bestCards: number;
  /** Average cards per dice roll (7s included as zero). */
  expectedPerRoll: number;
  /** Average of each resource per dice roll. */
  expectedByResource: Hand;
}

export function playerOutlooks(state: GameState, yields = yieldsByRoll(state)): PlayerOutlook[] {
  return state.players.map((_, i) => {
    const bestCards = Math.max(0, ...yields.map((y) => y.totals[i]));
    const expectedByResource = emptyHand();
    let expectedPerRoll = 0;
    for (const y of yields) {
      const p = rollProbability(y.roll);
      expectedPerRoll += p * y.totals[i];
      for (const r of Object.keys(expectedByResource) as (keyof Hand)[]) expectedByResource[r] += p * y.paid[i][r];
    }
    return {
      bestRolls: bestCards > 0 ? yields.filter((y) => y.totals[i] === bestCards).map((y) => y.roll) : [],
      bestCards,
      expectedPerRoll,
      expectedByResource,
    };
  });
}
