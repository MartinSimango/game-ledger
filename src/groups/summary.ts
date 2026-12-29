/**
 * What a finished game boils down to, for the group's history and stats. Worked out once, when the
 * game master ends the game, and stored inside `state.ended`, so it travels with every save.
 */
import { pointsFor } from '../engine/points';
import { handTotal } from '../engine/production';
import { statsFor, totals } from '../engine/scrabble/actions';
import type { GameState, GameSummary } from '../types';

export function summarize(state: GameState): GameSummary {
  const winner = state.ended?.winner ?? null;
  const endedAt = state.ended?.at ?? Date.now();
  if (state.game === 'scrabble') {
    const sums = totals(state);
    const stats = statsFor(state);
    return {
      game: 'scrabble',
      endedAt,
      winner,
      players: state.players.map((p, i) => ({
        ...(p.memberId ? { memberId: p.memberId } : {}),
        name: p.name,
        color: p.color,
        score: sums[i],
        won: winner === i,
        details: { plays: stats[i].plays, bingos: stats[i].bingos, bestPlay: stats[i].best?.score ?? 0 },
        ...(stats[i].best?.word ? { bestWord: stats[i].best!.word } : {}),
      })),
    };
  }
  const points = pointsFor(state);
  return {
    game: 'catan',
    endedAt,
    winner,
    players: state.players.map((p, i) => ({
      ...(p.memberId ? { memberId: p.memberId } : {}),
      name: p.name,
      color: p.color,
      score: points[i].total,
      won: winner === i,
      details: {
        settlements: points[i].settlements,
        cities: points[i].cities,
        longestRoad: points[i].longestRoad ? 1 : 0,
        largestArmy: points[i].largestArmy ? 1 : 0,
        cards: state.rollLog.reduce((n, r) => n + (r.paid[i] ? handTotal(r.paid[i]) : 0), 0),
        rolls: state.rollLog.length,
      },
    })),
  };
}

/** An ended game with its summary attached (unchanged if the game hasn't ended). */
export function withSummary(state: GameState): GameState {
  if (!state.ended) return state;
  return { ...state, ended: { ...state.ended, summary: summarize(state) } };
}
