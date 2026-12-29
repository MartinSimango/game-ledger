import { describe, expect, it } from 'vitest';
import { endGame, placeBuilding, setAward } from '../src/engine/actions';
import { finishScrabble, newScrabbleGame, passTurn, playTiles, previewMove, currentPlayer } from '../src/engine/scrabble/actions';
import { headToHead, memberStats } from '../src/groups/stats';
import { summarize, withSummary } from '../src/groups/summary';
import type { GameSummary, Member } from '../src/types';
import { game, vertexOf } from './helpers';

const members: Member[] = [
  { id: 'a', name: 'Ann', color: '#d33' },
  { id: 'b', name: 'Bo', color: '#36c' },
  { id: 'c', name: 'Cy', color: '#3a4' },
];

describe('summaries', () => {
  it('summarise a Catan game: points, awards, buildings, winner', () => {
    let s = game('base', 3);
    s = { ...s, players: s.players.map((p, i) => ({ ...p, memberId: members[i].id })) };
    s = placeBuilding(s, vertexOf('base', [0, 1, 4]), 0);
    s = placeBuilding(s, vertexOf('base', [0, 1, 4]), 0); // city
    s = setAward(s, 'longestRoad', 0);
    s = endGame({ ...s, started: true }, 0);
    const sum = summarize(s);
    expect(sum.game).toBe('catan');
    expect(sum.winner).toBe(0);
    expect(sum.players[0]).toMatchObject({ memberId: 'a', score: 4, won: true, details: { cities: 1, longestRoad: 1, settlements: 0 } });
    expect(sum.players[1]).toMatchObject({ memberId: 'b', score: 0, won: false });
  });

  it('summarise a Scrabble game: scores after rack penalties, best word, bingos', () => {
    let s = newScrabbleGame([{ name: 'Ann', color: '#d33', memberId: 'a' }, { name: 'Bo', color: '#36c' }]);
    const p = previewMove(s, 7, 4, 'across', 'ABSENTS');
    s = playTiles(s, currentPlayer(s), p.tiles);
    s = passTurn(s, 1);
    s = finishScrabble(s, [0, 5], 0);
    const sum = summarize(s);
    expect(sum.game).toBe('scrabble');
    expect(sum.winner).toBe(0);
    expect(sum.players[0]).toMatchObject({ memberId: 'a', won: true, bestWord: 'ABSENTS', details: { plays: 1, bingos: 1 } });
    expect(sum.players[1].memberId).toBeUndefined();
    expect(sum.players[1].score).toBe(-5);
    expect(sum.players[0].score).toBe(sum.players[0].details.bestPlay + 5);
  });

  it('attaches to an ended game only', () => {
    const open = game('base', 2);
    expect(withSummary(open)).toBe(open);
    const ended = withSummary(endGame({ ...open, started: true }, null));
    expect(ended.ended?.summary?.winner).toBeNull();
  });
});

const g = (game: GameSummary['game'], rows: [string | undefined, number, boolean, Record<string, number>?, string?][]): GameSummary => ({
  game,
  endedAt: 1,
  winner: rows.findIndex((r) => r[2]),
  players: rows.map(([memberId, score, won, details = {}, bestWord], i) => ({ ...(memberId ? { memberId } : {}), name: `P${i}`, color: '#000', score, won, details, ...(bestWord ? { bestWord } : {}) })),
});

describe('member stats', () => {
  const games = [
    g('scrabble', [['a', 300, true, { plays: 10, bingos: 1, bestPlay: 70 }, 'QUIZZED'], ['b', 250, false, { plays: 9, bingos: 0, bestPlay: 40 }, 'JOKE']]),
    g('scrabble', [['a', 200, false, { plays: 8, bingos: 0, bestPlay: 30 }, 'HOUSE'], ['b', 260, true, { plays: 9, bingos: 2, bestPlay: 82 }, 'ABSENTS'], [undefined, 100, false]]),
    g('catan', [['a', 10, true, { longestRoad: 1, largestArmy: 0, cards: 40, settlements: 3, cities: 2 }], ['b', 6, false, { longestRoad: 0, largestArmy: 1, cards: 30, settlements: 4, cities: 0 }], ['c', 4, false, { cards: 20 }]]),
  ];

  it('counts games, wins and win rate overall and per game', () => {
    const [a, b, c] = memberStats(members, games);
    expect([a.games, a.wins, a.winRate]).toEqual([3, 2, 67]);
    expect([b.games, b.wins, b.winRate]).toEqual([3, 1, 33]);
    expect([c.games, c.wins]).toEqual([1, 0]);
    expect(a.byGame.scrabble).toEqual({ games: 2, wins: 1, averageScore: 250, bestScore: 300 });
    expect(a.byGame.catan).toEqual({ games: 1, wins: 1, averageScore: 10, bestScore: 10 });
  });

  it('works out Scrabble and Catan numbers', () => {
    const [a, b, c] = memberStats(members, games);
    expect(a.scrabble).toEqual({ plays: 18, bingos: 1, bestPlay: 70, bestWord: 'QUIZZED' });
    expect(b.scrabble).toMatchObject({ bingos: 2, bestPlay: 82, bestWord: 'ABSENTS' });
    expect(a.catan).toMatchObject({ longestRoads: 1, largestArmies: 0, cardsPerGame: 40, settlements: 3, cities: 2 });
    expect(b.catan?.largestArmies).toBe(1);
    expect(c.scrabble).toBeNull();
  });

  it('players without any games have empty stats', () => {
    const [none] = memberStats([{ id: 'z', name: 'Zed', color: '#fff' }], games);
    expect(none).toMatchObject({ games: 0, wins: 0, winRate: 0, byGame: {}, scrabble: null, catan: null });
  });

  it('head-to-head: higher score in the same game wins, only pairs that met', () => {
    const rows = headToHead(members, games);
    const ab = rows.find((r) => r.a === 'a' && r.b === 'b')!;
    expect(ab).toMatchObject({ games: 3, aWins: 2, bWins: 1, ties: 0 });
    const ac = rows.find((r) => r.a === 'a' && r.b === 'c')!;
    expect(ac).toMatchObject({ games: 1, aWins: 1 });
    expect(headToHead(members, [])).toEqual([]);
  });
});
