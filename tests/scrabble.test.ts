import { describe, expect, it } from 'vitest';
import { addEntries, describeChange, withLedger } from '../src/engine/ledger';
import { commit, gameStarted, redo, undo, type Session } from '../src/engine/actions';
import {
  blanksOnBoard, boardOf, canRejectLastPlay, currentPlayer, exchangeTiles, finishScrabble, newScrabbleGame, passTurn,
  playTiles, previewMove, rackValue, rejectLastPlay, skipTurn, statsFor, swapBlanks, totals, unseenTiles,
} from '../src/engine/scrabble/actions';
import { emptyBoard, layOut, parseTyped, premiumAt, scoreMove, TILE_COUNTS } from '../src/engine/scrabble/rules';

const players = [{ name: 'Ann', color: '#d33' }, { name: 'Bo', color: '#36c' }, { name: 'Cy', color: '#3a4' }];
const fresh = () => newScrabbleGame(players);

/** Play `typed` from (r, c) as the current player. */
function play(s: ReturnType<typeof fresh>, r: number, c: number, dir: 'across' | 'down', typed: string, override?: number) {
  const p = previewMove(s, r, c, dir, typed);
  expect(p.error).toBeNull();
  return playTiles(s, currentPlayer(s), p.tiles, override);
}

describe('board', () => {
  it('has the standard premium squares', () => {
    expect(premiumAt(0, 0)).toBe('TW');
    expect(premiumAt(7, 7)).toBe('DW');
    expect(premiumAt(1, 5)).toBe('TL');
    expect(premiumAt(0, 3)).toBe('DL');
    expect(premiumAt(7, 8)).toBeNull();
    const counts = { TW: 0, DW: 0, TL: 0, DL: 0 };
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) { const p = premiumAt(r, c); if (p) counts[p]++; }
    expect(counts).toEqual({ TW: 8, DW: 17, TL: 12, DL: 24 });
  });
  it('the tile set has 100 tiles', () => {
    expect(Object.values(TILE_COUNTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it('is symmetric', () => {
    for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) expect(premiumAt(r, c)).toBe(premiumAt(c, r));
  });
});

describe('typing', () => {
  it('reads letters and blanks', () => {
    expect(parseTyped('ca?t')).toEqual([{ letter: 'C' }, { letter: 'A' }, { letter: 'T', blank: true }]);
    expect(parseTyped('a1 b')).toEqual([{ letter: 'A' }, { letter: 'B' }]);
  });
  it('steps over tiles already on the board', () => {
    let s = fresh();
    s = play(s, 7, 6, 'across', 'CAT'); // C(7,6) A(7,7) T(7,8)
    const laid = layOut(boardOf(s), 6, 7, 'down', parseTyped('XS'));
    expect(laid.tiles.map((t) => [t.r, t.c, t.letter])).toEqual([[6, 7, 'X'], [8, 7, 'S']]);
  });
  it('rejects a word that runs off the board', () => {
    expect(layOut(emptyBoard(), 7, 13, 'across', parseTyped('CAT')).error).toMatch(/edge/);
  });
});

describe('scoring', () => {
  it('first word doubles on the centre star', () => {
    const s = play(fresh(), 7, 6, 'across', 'CAT'); // (3+1+1) x2
    expect(totals(s)[0]).toBe(10);
  });
  it('premiums count only for new tiles', () => {
    let s = play(fresh(), 7, 6, 'across', 'CAT');
    s = play(s, 7, 9, 'across', 'S'); // CATS: 3+1+1+1, the centre star is already used
    expect(totals(s)[1]).toBe(6);
  });
  it('doubles a word on a double-word square and its cross-word', () => {
    const board = emptyBoard();
    board[0][1] = { letter: 'A' }; // a tile above (1,1) so the play connects
    const tiles = parseTyped('QUIZ').map((cell, i) => ({ ...cell, r: 1, c: 1 + i }));
    const result = scoreMove(board, tiles);
    if ('error' in result) throw new Error(result.error);
    // QUIZ = 10+1+1+10 = 22, doubled by (1,1) = 44. Cross-word AQ = 1+10 = 11, doubled = 22.
    expect(result.words.map((w) => [w.word, w.score])).toEqual([['QUIZ', 44], ['AQ', 22]]);
    expect(result.total).toBe(66);
  });
  it('a blank scores zero but its square still multiplies the word', () => {
    const tiles = [{ letter: 'C', r: 7, c: 6 }, { letter: 'A', blank: true, r: 7, c: 7 }, { letter: 'T', r: 7, c: 8 }];
    const r = scoreMove(emptyBoard(), tiles);
    if ('error' in r) throw new Error(r.error);
    expect(r.words[0]).toEqual({ word: 'CaT', score: (3 + 0 + 1) * 2 });
  });
  it('seven tiles earn the 50-point bingo', () => {
    const s = play(fresh(), 7, 4, 'across', 'ABSENTS'); // (7,4)..(7,10), covers the centre
    const t = s.scrabble!.turns[0];
    expect(t.bingo).toBe(true);
    expect(t.score).toBe(t.words![0].score + 50);
  });
  it('scores cross-words made by a play', () => {
    let s = play(fresh(), 7, 6, 'across', 'CAT');
    s = play(s, 8, 6, 'across', 'OX'); // O under C, X under A: makes OX, CO and AX
    expect(s.scrabble!.turns[1].words!.map((w) => w.word).sort()).toEqual(['AX', 'CO', 'OX']);
  });
  it('lets the game master override a score', () => {
    const s = play(fresh(), 7, 6, 'across', 'CAT', 12);
    expect(totals(s)[0]).toBe(12);
    expect(s.scrabble!.turns[0].override).toBe(true);
  });
});

describe('validation', () => {
  it('first word must cover the centre and have two letters', () => {
    expect(previewMove(fresh(), 0, 0, 'across', 'CAT').error).toMatch(/centre/);
    expect(previewMove(fresh(), 7, 7, 'across', 'A').error).toMatch(/two letters/);
  });
  it('later words must connect', () => {
    const s = play(fresh(), 7, 6, 'across', 'CAT');
    expect(previewMove(s, 0, 0, 'across', 'DOG').error).toMatch(/connect/);
  });
  it('rejects gaps and mixed lines', () => {
    const board = emptyBoard();
    expect(scoreMove(board, [{ letter: 'A', r: 7, c: 7 }, { letter: 'B', r: 8, c: 8 }])).toHaveProperty('error');
    expect(scoreMove(board, [{ letter: 'A', r: 7, c: 6 }, { letter: 'B', r: 7, c: 8 }])).toHaveProperty('error');
  });
  it('an invalid play changes nothing', () => {
    const s = fresh();
    const bad = previewMove(s, 0, 0, 'across', 'CAT');
    expect(playTiles(s, 0, bad.tiles)).toBe(s);
  });
});

describe('turns', () => {
  it('rotates players and handles pass / exchange / skip', () => {
    let s = fresh();
    expect(currentPlayer(s)).toBe(0);
    s = passTurn(s, 0);
    expect(currentPlayer(s)).toBe(1);
    s = exchangeTiles(s, 1);
    expect(currentPlayer(s)).toBe(2);
    s = skipTurn(s, 2, 'lost a turn');
    expect(currentPlayer(s)).toBe(0);
    expect(totals(s)).toEqual([0, 0, 0]);
  });
  it('a rejected play comes off the board and scores nothing', () => {
    let s = play(fresh(), 7, 6, 'across', 'CAT');
    expect(canRejectLastPlay(s)).toBe(true);
    s = rejectLastPlay(s);
    expect(totals(s)[0]).toBe(0);
    expect(boardOf(s)[7][7]).toBeNull();
    expect(canRejectLastPlay(s)).toBe(false);
    expect(currentPlayer(s)).toBe(1); // the turn is still lost
  });
});

describe('swapping a blank for the real letter', () => {
  /** Ann plays C, a blank A and T across the centre (blank A at (7,7)). */
  const withBlank = () => play(fresh(), 7, 6, 'across', 'c?at');

  it('the swapped square becomes an ordinary tile that scores its letter', () => {
    let s = withBlank();
    expect(blanksOnBoard(s)).toEqual([{ r: 7, c: 7, letter: 'A' }]);
    expect(totals(s)[0]).toBe((3 + 0 + 1) * 2);
    // Bo swaps the blank A for a real A and adds an S: CATS now counts the A as 1 point.
    const p = previewMove(s, 7, 9, 'across', 's', [{ r: 7, c: 7 }]);
    expect(p.error).toBeNull();
    expect(p.score!.words[0]).toEqual({ word: 'CATS', score: 3 + 1 + 1 + 1 });
    s = playTiles(s, 1, p.tiles, undefined, [{ r: 7, c: 7 }]);
    expect(boardOf(s)[7][7]).toEqual({ letter: 'A' });
    expect(blanksOnBoard(s)).toEqual([]);
    expect(s.scrabble!.turns[1].swaps).toEqual([{ r: 7, c: 7 }]);
  });

  it('a swap-only turn scores nothing and uses the turn', () => {
    let s = withBlank();
    s = swapBlanks(s, 1, [{ r: 7, c: 7 }]);
    expect(s.scrabble!.turns[1]).toMatchObject({ kind: 'swap', score: 0 });
    expect(totals(s)).toEqual([8, 0, 0]);
    expect(currentPlayer(s)).toBe(2);
    expect(blanksOnBoard(s)).toEqual([]);
  });

  it('only a blank can be swapped', () => {
    const s = withBlank();
    expect(swapBlanks(s, 1, [{ r: 7, c: 6 }])).toBe(s); // the C is a real tile
    expect(swapBlanks(s, 1, [])).toBe(s);
    expect(previewMove(s, 7, 9, 'across', 's', [{ r: 7, c: 6 }]).error).toMatch(/blank/);
    expect(playTiles(s, 1, previewMove(s, 7, 9, 'across', 's').tiles, undefined, [{ r: 7, c: 6 }])).toBe(s);
  });

  it('keeps the tile counts honest: the blank goes back to the rack, the letter is on the board', () => {
    let s = withBlank();
    expect(unseenTiles(s)['?']).toBe(1); // one blank on the board
    s = swapBlanks(s, 1, [{ r: 7, c: 7 }]);
    expect(unseenTiles(s)['?']).toBe(2); // back in someone's rack
    expect(unseenTiles(s).A).toBe(8);
  });

  it('is undone with the turn it belongs to, and a rejected play takes its swaps back too', () => {
    let s = withBlank();
    s = playTiles(s, 1, previewMove(s, 7, 9, 'across', 's', [{ r: 7, c: 7 }]).tiles, undefined, [{ r: 7, c: 7 }]);
    s = rejectLastPlay(s);
    expect(blanksOnBoard(s)).toEqual([{ r: 7, c: 7, letter: 'A' }]);
  });

  it('is written in the ledger', () => {
    const a = withBlank();
    const swapOnly = withLedger(a, swapBlanks(a, 1, [{ r: 7, c: 7 }]));
    expect(swapOnly.ledger!.at(-1)).toMatchObject({ kind: 'swap', player: 1, text: 'swapped the blank A for a real A' });
    const both = withLedger(a, playTiles(a, 1, previewMove(a, 7, 9, 'across', 's', [{ r: 7, c: 7 }]).tiles, undefined, [{ r: 7, c: 7 }]));
    expect(both.ledger!.at(-1)?.text).toBe('swapped the blank A for a real A and played CATS for 6 points');
  });
});

describe('end of the game', () => {
  it('takes rack points off, gives them to the player who went out, and names a winner', () => {
    let s = play(fresh(), 7, 6, 'across', 'CAT'); // Ann 10
    s = passTurn(s, 1);
    s = passTurn(s, 2);
    s = finishScrabble(s, [0, 4, 6], 0);
    expect(totals(s)).toEqual([20, -4, -6]);
    expect(s.ended?.winner).toBe(0);
    expect(finishScrabble(s, [0, 0, 0], null)).toBe(s);
  });
  it('a tie has no winner, and with nobody out only penalties apply', () => {
    const s = finishScrabble(passTurn(fresh(), 0), [2, 2, 2], null);
    expect(totals(s)).toEqual([-2, -2, -2]);
    expect(s.ended?.winner).toBeNull();
  });
  it('counts a rack from its letters', () => {
    expect(rackValue('QZ?')).toBe(20);
    expect(rackValue('')).toBe(0);
  });
  it('freezes play after the end', () => {
    const s = finishScrabble(fresh(), [0, 0, 0], null);
    expect(passTurn(s, 0)).toBe(s);
  });
});

describe('stats and tiles', () => {
  it('works out averages, bingos and the best play', () => {
    let s = play(fresh(), 7, 4, 'across', 'ABSENTS');
    s = passTurn(s, 1);
    const st = statsFor(s);
    expect(st[0]).toMatchObject({ plays: 1, bingos: 1 });
    expect(st[0].best?.word).toBe('ABSENTS');
    expect(st[1].plays).toBe(0);
  });
  it('counts unseen tiles', () => {
    const left = unseenTiles(play(fresh(), 7, 6, 'across', 'CAT'));
    expect(left.C).toBe(1);
    expect(left.A).toBe(8);
    expect(left.T).toBe(5);
    expect(left.E).toBe(12);
  });
});

describe('ledger and undo', () => {
  it('starts already running', () => {
    expect(gameStarted(fresh())).toBe(true);
  });
  it('writes each turn in plain words', () => {
    const a = fresh();
    const b = withLedger(a, play(a, 7, 6, 'across', 'CAT'));
    expect(b.ledger![0]).toMatchObject({ kind: 'play', player: 0, text: 'played CAT for 10 points' });
    const c = withLedger(b, passTurn(b, 1));
    expect(c.ledger!.at(-1)).toMatchObject({ kind: 'pass', text: 'passed' });
    const rej = withLedger(b, rejectLastPlay(b));
    expect(rej.ledger!.at(-1)).toMatchObject({ kind: 'challenge', player: 0 });
    const end = withLedger(b, finishScrabble(b, [0, 3, 0], null));
    expect(end.ledger!.map((x) => x.kind)).toEqual(['play', 'adjust', 'end']);
    expect(end.ledger!.at(-1)?.text).toBe('won the game with 10 points');
  });
  it('describes a bingo', () => {
    const a = fresh();
    const entries = describeChange(a, play(a, 7, 4, 'across', 'ABSENTS'));
    expect(entries[0].text).toMatch(/^played ABSENTS for \d+ points \(\+50 for using all seven tiles\)$/);
  });
  it('undo and redo take back a play', () => {
    const base = addEntries(fresh(), [{ kind: 'created', text: 'New game' }]);
    let session: Session = { state: base, history: [], future: [] };
    session = commit(session, withLedger(session.state, play(session.state, 7, 6, 'across', 'CAT')));
    expect(totals(session.state)[0]).toBe(10);
    session = undo(session);
    expect(totals(session.state)[0]).toBe(0);
    expect(session.state.ledger).toHaveLength(1);
    session = redo(session);
    expect(totals(session.state)[0]).toBe(10);
    expect(session.state.ledger).toHaveLength(2);
  });
});
